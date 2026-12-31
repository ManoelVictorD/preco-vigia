import type { AppConfig } from "../config.js";
import type { AlertKind, AlertRow, CheckStatus, PrecoDb, ProductRow } from "../db.js";
import { safeFetch } from "../fetcher.js";
import { extractPriceFromHtml, formatBrl } from "../price.js";
import { RobotsChecker, USER_AGENT } from "../robots.js";
import { pinnedFetch } from "../pinned-fetch.js";
import { assertPublicUrl, resolvePublicUrl, SsrfBlockedError, type DnsLookupFn } from "../ssrf.js";

/**
 * Checador — o coração do vigia.
 *
 * Para cada produto:
 *   1. valida o destino (SSRF) — URL para IP interno/metadata é recusada
 *      antes de qualquer requisição;
 *   2. verifica o robots.txt da origem — caminho bloqueado não é buscado;
 *   3. busca a página (timeout curto, teto de tamanho, redirects revalidados);
 *   4. extrai o preço (JSON-LD → meta → seletor → fallback);
 *   5. grava o ponto de preço (o log de checagens e a base do gráfico);
 *   6. avalia as regras de alerta contra o preço anterior;
 *   7. dispara os alertas (webhook e/ou link wa.me) e registra tudo.
 *
 * Nenhuma falha esperada derruba o checador: ela vira ponto de preço com
 * status e evento de auditoria. O servidor nunca expõe detalhe interno.
 */

export interface CheckerOptions {
  db: PrecoDb;
  config: AppConfig;
  fetchImpl?: typeof fetch;
  robots?: RobotsChecker;
  /** Lookup DNS injetável (testes usam DNS falso). */
  lookup?: DnsLookupFn;
  /** Relógio injetável (testes). */
  now?: () => number;
}

export interface CheckResult {
  productId: string;
  status: CheckStatus;
  priceCents: number | null;
  source: string | null;
  detail: string;
  alerts: AlertRow[];
}

function log(level: "info" | "warn" | "error", msg: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "erro desconhecido";
}

export function buildWaLink(whatsappNumber: string, message: string): string {
  return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;
}

export class Checker {
  private db: PrecoDb;
  private config: AppConfig;
  private fetchImpl: typeof fetch | undefined;
  private robots: RobotsChecker;
  private lookup?: DnsLookupFn;
  private now: () => number;
  private lastHostFetch = new Map<string, number>();

  constructor(options: CheckerOptions) {
    this.db = options.db;
    this.config = options.config;
    this.fetchImpl = options.fetchImpl;
    this.robots =
      options.robots ??
      new RobotsChecker(this.fetchImpl, options.config.robotsCacheTtlMs, {
        lookup: options.lookup,
        dnsTimeoutMs: options.config.dnsTimeoutMs,
        allowPrivateHosts: options.config.allowPrivateHosts,
      });
    this.lookup = options.lookup;
    this.now = options.now ?? Date.now;
  }

  /** Atraso mínimo entre duas buscas ao mesmo host (educação com o site). */
  private async throttleHost(origin: string): Promise<void> {
    const delay = this.config.minHostDelayMs;
    if (delay <= 0) return;
    if (this.lastHostFetch.size > 500) {
      const cutoff = this.now() - Math.max(delay, 60_000);
      for (const [k, v] of this.lastHostFetch) {
        if (v < cutoff) this.lastHostFetch.delete(k);
      }
      if (this.lastHostFetch.size > 500) this.lastHostFetch.clear();
    }
    const last = this.lastHostFetch.get(origin);
    const now = this.now();
    if (last !== undefined && now - last < delay) {
      await new Promise((resolve) => setTimeout(resolve, delay - (now - last)));
    }
    this.lastHostFetch.set(origin, this.now());
  }

  async checkProduct(product: ProductRow, now = this.now()): Promise<CheckResult> {
    const db = this.db;
    const finish = (
      status: CheckStatus,
      priceCents: number | null,
      source: string | null,
      detail: string,
      alerts: AlertRow[] = [],
    ): CheckResult => {
      const nextCheckAt = now + product.check_interval_minutes * 60_000;
      db.markChecked(product.id, now, nextCheckAt, status, priceCents);
      return { productId: product.id, status, priceCents, source, detail, alerts };
    };

    let url: URL;
    try {
      url = this.config.allowPrivateHosts
        ? new URL(product.url)
        : await assertPublicUrl(product.url, this.lookup, this.config.dnsTimeoutMs);
    } catch (error) {
      if (error instanceof SsrfBlockedError) {
        db.insertPricePoint({
          productId: product.id,
          priceCents: null,
          status: "blocked_ssrf",
          source: null,
          detail: "destino bloqueado pela proteção SSRF",
          checkedAt: now,
        });
        db.insertEvent(product.id, "check_blocked_ssrf", "URL recusada pela proteção SSRF", now);
        log("warn", "checagem bloqueada (SSRF)", { productId: product.id });
        return finish("blocked_ssrf", null, null, "destino bloqueado pela proteção SSRF");
      }
      if (error instanceof TypeError) {
        return finish("error", null, null, "URL do produto inválida");
      }
      throw error;
    }

    // Respeito a robots.txt — caminho bloqueado não é buscado.
    try {
      const allowed = await this.robots.isAllowed(url);
      if (!allowed) {
        db.insertPricePoint({
          productId: product.id,
          priceCents: null,
          status: "blocked_robots",
          source: null,
          detail: "caminho bloqueado pelo robots.txt do site",
          checkedAt: now,
        });
        db.insertEvent(product.id, "check_blocked_robots", url.pathname, now);
        log("info", "checagem bloqueada (robots.txt)", { productId: product.id, path: url.pathname });
        return finish("blocked_robots", null, null, "caminho bloqueado pelo robots.txt do site");
      }
    } catch (error) {
      // Erro no robots.txt nunca derruba a checagem (A10): segue sem ele.
      log("warn", "falha ao verificar robots.txt, seguindo sem a checagem", {
        productId: product.id,
        error: errorMessage(error),
      });
    }

    await this.throttleHost(url.origin);

    let fetched: { status: number; body: string };
    try {
      fetched = await safeFetch(product.url, {
        timeoutMs: this.config.fetchTimeoutMs,
        dnsTimeoutMs: this.config.dnsTimeoutMs,
        maxBytes: this.config.maxBodyBytes,
        fetchImpl: this.fetchImpl,
        lookup: this.lookup,
        allowPrivateHosts: this.config.allowPrivateHosts,
      });
    } catch (error) {
      const detail =
        error instanceof SsrfBlockedError
          ? "destino bloqueado pela proteção SSRF"
          : "falha ao buscar a página do produto";
      const status: CheckStatus =
        error instanceof SsrfBlockedError ? "blocked_ssrf" : "fetch_error";
      db.insertPricePoint({
        productId: product.id,
        priceCents: null,
        status,
        source: null,
        detail,
        checkedAt: now,
      });
      db.insertEvent(product.id, `check_${status}`, null, now);
      log("warn", "falha na busca da página", { productId: product.id, status });
      return finish(status, null, null, detail);
    }

    if (fetched.status < 200 || fetched.status >= 300) {
      db.insertPricePoint({
        productId: product.id,
        priceCents: null,
        status: "fetch_error",
        source: null,
        detail: `site respondeu HTTP ${fetched.status}`,
        checkedAt: now,
      });
      db.insertEvent(product.id, "check_fetch_error", `HTTP ${fetched.status}`, now);
      return finish("fetch_error", null, null, `site respondeu HTTP ${fetched.status}`);
    }

    const extracted = extractPriceFromHtml(fetched.body, product.selector ?? undefined);
    if (extracted === null) {
      db.insertPricePoint({
        productId: product.id,
        priceCents: null,
        status: "no_price",
        source: null,
        detail: "nenhum preço encontrado na página",
        checkedAt: now,
      });
      db.insertEvent(product.id, "check_no_price", null, now);
      return finish("no_price", null, null, "nenhum preço encontrado na página");
    }

    const prev = this.db.lastPricedPoint(product.id);
    const prevCents = prev === null ? null : prev.price_cents;
    db.insertPricePoint({
      productId: product.id,
      priceCents: extracted.priceCents,
      status: "ok",
      source: extracted.source,
      detail: null,
      checkedAt: now,
    });
    db.insertEvent(
      product.id,
      "check_ok",
      `preço ${formatBrl(extracted.priceCents)} (fonte: ${extracted.source})`,
      now,
    );

    const alerts = await this.evaluateAlerts(product, prevCents, extracted.priceCents, now);
    return finish("ok", extracted.priceCents, extracted.source, "preço atualizado", alerts);
  }

  /**
   * Regras de alerta (contra o preço anterior):
   *   - below_target: preço atingiu ou ficou abaixo do limite — dispara na
   *     travessia para baixo do limite (ou quando cai mais estando abaixo);
   *   - price_drop: queda maior ou igual ao percentual configurado;
   *   - price_change: qualquer mudança (só quando o produto pede).
   */
  private async evaluateAlerts(
    product: ProductRow,
    prevCents: number | null,
    newCents: number,
    now: number,
  ): Promise<AlertRow[]> {
    const fired: { kind: AlertKind; message: string }[] = [];
    const target = product.target_price_cents;
    if (
      target !== null &&
      newCents <= target &&
      (prevCents === null || prevCents > target || newCents < prevCents)
    ) {
      fired.push({
        kind: "below_target",
        message:
          `Preço Vigia: ${product.name} está ${formatBrl(newCents)}` +
          ` (limite ${formatBrl(target)}), ${product.url}`,
      });
    }
    if (prevCents !== null && newCents < prevCents) {
      const dropPercent = ((prevCents - newCents) / prevCents) * 100;
      if (dropPercent >= product.drop_percent) {
        fired.push({
          kind: "price_drop",
          message:
            `Preço Vigia: ${product.name} caiu ${dropPercent.toFixed(1).replace(".", ",")}%` +
            `, de ${formatBrl(prevCents)} para ${formatBrl(newCents)}, ${product.url}`,
        });
      }
    }
    if (
      product.notify_on_change === 1 &&
      prevCents !== null &&
      newCents !== prevCents
    ) {
      fired.push({
        kind: "price_change",
        message:
          `Preço Vigia: ${product.name} mudou de preço` +
          `, de ${formatBrl(prevCents)} para ${formatBrl(newCents)}, ${product.url}`,
      });
    }

    const alerts: AlertRow[] = [];
    for (const { kind, message } of fired) {
      alerts.push(await this.dispatchAlert(product, kind, prevCents, newCents, message, now));
    }
    return alerts;
  }

  /**
   * Disparo do alerta. Canais, nesta ordem:
   *   1. webhook (URL do produto ou padrão global) — POST JSON com timeout;
   *   2. link wa.me — quando há número de WhatsApp configurado e nenhum
   *      webhook: o link é gerado e registrado (o usuário abre e envia);
   *   3. só painel — sem webhook e sem número: o alerta fica visível no painel.
   *
   * O alerta padrão NUNCA usa API não oficial de WhatsApp (ver README).
   */
  private async dispatchAlert(
    product: ProductRow,
    kind: AlertKind,
    oldPriceCents: number | null,
    newPriceCents: number,
    message: string,
    now: number,
  ): Promise<AlertRow> {
    const webhookUrl = product.webhook_url ?? this.config.defaultWebhookUrl;
    const waLink =
      this.config.whatsappNumber !== null
        ? buildWaLink(this.config.whatsappNumber, message)
        : null;

    if (webhookUrl !== null) {
      const payload = {
        event: "price_alert",
        kind,
        product: { id: product.id, name: product.name, url: product.url },
        old_price_cents: oldPriceCents,
        new_price_cents: newPriceCents,
        old_price: oldPriceCents === null ? null : formatBrl(oldPriceCents),
        new_price: formatBrl(newPriceCents),
        message,
        wa_link: waLink,
        checked_at: new Date(now).toISOString(),
      };
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10_000);
        try {
          // Redirect manual revalidado por salto (B10): webhook que
          // redireciona para IP interno/metadata nunca é seguido.
          let currentUrl = webhookUrl;
          let res: Response | null = null;
          for (let hop = 0; hop <= 3; hop++) {
            // HTTPS em TODOS os saltos (catálogo 6/30): redirect https->http
            // nunca recebe o POST (payload leva wa_link com o número).
            if (new URL(currentUrl).protocol !== "https:") {
              throw new SsrfBlockedError("webhook só aceita https, inclusive em redirect");
            }
            // Resolve uma vez e pina a conexão nos IPs validados.
            const resolved = this.config.allowPrivateHosts
              ? null
              : await resolvePublicUrl(currentUrl, this.lookup, this.config.dnsTimeoutMs);
            const headers = {
              "content-type": "application/json",
              "user-agent": `${USER_AGENT}/1.0`,
            };
            const body = JSON.stringify(payload);
            res =
              this.fetchImpl !== undefined
                ? await this.fetchImpl(currentUrl, {
                    method: "POST",
                    headers,
                    body,
                    signal: controller.signal,
                    redirect: "manual",
                  })
                : resolved !== null
                  ? await pinnedFetch(resolved, {
                      method: "POST",
                      headers,
                      body,
                      signal: controller.signal,
                    })
                  : await fetch(currentUrl, {
                      method: "POST",
                      headers,
                      body,
                      signal: controller.signal,
                      redirect: "manual",
                    });
            if (res.status >= 300 && res.status < 400) {
              const location = res.headers.get("location");
              await res.body?.cancel().catch(() => undefined); // ESP-17: resposta do webhook ja teve o status lido; cancelar so solta a conexao // ESP-17: corpo do redirect do webhook nao e lido; o destino ja saiu do cabecalho
              if (!location || hop === 3) break;
              currentUrl = new URL(location, currentUrl).toString();
              continue;
            }
            break;
          }
          if (res === null) throw new Error("webhook sem resposta");
          await res.body?.cancel().catch(() => undefined);
          const delivered = res.status >= 200 && res.status < 300;
          const alert = this.db.insertAlert({
            productId: product.id,
            kind,
            oldPriceCents,
            newPriceCents,
            message,
            channel: "webhook",
            deliveryStatus: delivered ? "sent" : "failed",
            deliveryDetail: delivered ? `HTTP ${res.status}` : `webhook respondeu HTTP ${res.status}`,
            createdAt: now,
          });
          this.db.insertEvent(product.id, "alert_dispatched", `${kind} via webhook`, now);
          return alert;
        } finally {
          clearTimeout(timeout);
        }
      } catch (error) {
        log("warn", "falha ao disparar webhook de alerta", {
          productId: product.id,
          error: errorMessage(error),
        });
        const alert = this.db.insertAlert({
          productId: product.id,
          kind,
          oldPriceCents,
          newPriceCents,
          message,
          channel: "webhook",
          deliveryStatus: "failed",
          deliveryDetail: "falha ao chamar o webhook",
          createdAt: now,
        });
        this.db.insertEvent(product.id, "alert_failed", `${kind} via webhook`, now);
        return alert;
      }
    }

    if (waLink !== null) {
      const alert = this.db.insertAlert({
        productId: product.id,
        kind,
        oldPriceCents,
        newPriceCents,
        message,
        channel: "wa_link",
        deliveryStatus: "link_ready",
        deliveryDetail: waLink,
        createdAt: now,
      });
      this.db.insertEvent(product.id, "alert_dispatched", `${kind} via link wa.me`, now);
      return alert;
    }

    const alert = this.db.insertAlert({
      productId: product.id,
      kind,
      oldPriceCents,
      newPriceCents,
      message,
      channel: "panel",
      deliveryStatus: "panel_only",
      deliveryDetail: "sem webhook e sem número de WhatsApp configurados",
      createdAt: now,
    });
    this.db.insertEvent(product.id, "alert_dispatched", `${kind} só no painel`, now);
    return alert;
  }
}
