import { assertPublicUrl, SsrfBlockedError, type DnsLookupFn } from "./ssrf.js";
import { USER_AGENT_STRING } from "./robots.js";

/**
 * Busca HTTP segura (B10 + A20): só destino público, timeout curto, teto de
 * tamanho, redirects revalidados um a um (nunca seguir redirect para IP
 * interno). User-Agent identificável, como pede o uso responsável.
 */

export interface SafeFetchOptions {
  timeoutMs?: number;
  /** Tempo máximo da resolução DNS antes de bloquear o destino (ms). */
  dnsTimeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  lookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
  /** Quando true, pula a checagem SSRF (escape hatch de teste local). */
  allowPrivateHosts?: boolean;
}

export interface SafeFetchResult {
  url: string;
  status: number;
  contentType: string;
  body: string;
}

const MAX_REDIRECTS_DEFAULT = 3;

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxBytes = options.maxBytes ?? 1_048_576;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS_DEFAULT;
  const fetchImpl = options.fetchImpl ?? fetch;
  const allowPrivate = options.allowPrivateHosts === true;

  let current = rawUrl;
  let redirects = 0;
  for (;;) {
    let url: URL;
    if (allowPrivate) {
      try {
        url = new URL(current);
      } catch {
        throw new SsrfBlockedError("URL inválida");
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new SsrfBlockedError("só HTTP e HTTPS são permitidos");
      }
    } else {
      url = await assertPublicUrl(current, options.lookup, options.dnsTimeoutMs);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetchImpl(url.toString(), {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "user-agent": USER_AGENT_STRING,
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "accept-language": "pt-BR,pt;q=0.9",
        },
      });
    } catch (error) {
      clearTimeout(timeout);
      if (error instanceof Error && error.name === "AbortError") {
        throw new Error(`tempo esgotado ao buscar ${url.hostname} (${timeoutMs} ms)`, { cause: error });
      }
      throw new Error(`falha ao buscar ${url.hostname}: ${errorMessage(error)}`, { cause: error });
    }

    if (res.status >= 300 && res.status < 400) {
      clearTimeout(timeout);
      await res.body?.cancel().catch(() => undefined);
      const location = res.headers.get("location");
      if (location === null || location === "") {
        throw new Error(`redirect sem destino (HTTP ${res.status})`);
      }
      redirects += 1;
      if (redirects > maxRedirects) {
        throw new Error(`redirects demais (limite ${maxRedirects})`);
      }
      // O destino do redirect é revalidado na próxima volta do loop.
      current = new URL(location, url).toString();
      continue;
    }

    const contentType = res.headers.get("content-type") ?? "";
    try {
      // O timeout cobre também a leitura do corpo (gotejamento lento).
      const body = await readBodyWithCap(res, maxBytes);
      return { url: url.toString(), status: res.status, contentType, body };
    } finally {
      clearTimeout(timeout);
    }
  }
}

async function readBodyWithCap(res: Response, maxBytes: number): Promise<string> {
  if (res.body === null) {
    const text = await res.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new Error(`resposta excede o limite de ${maxBytes} bytes`);
    }
    return text;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value !== undefined) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`resposta excede o limite de ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(merged);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "erro desconhecido";
}
