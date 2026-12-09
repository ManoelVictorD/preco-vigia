/**
 * Respeito a robots.txt (uso responsável — ver README).
 *
 * Antes de buscar a página de um produto, o vigia baixa o robots.txt da
 * origem e verifica se o caminho está liberado para o user-agent
 * `preco-vigia`. Caminho bloqueado = checagem registrada como
 * `blocked_robots`, sem buscar a página. Falha ao baixar o robots.txt
 * (404, erro de rede, timeout) = liberado (comportamento padrão dos
 * crawlers). O conteúdo é cacheado por origem (TTL configurável).
 */

export const USER_AGENT = "preco-vigia/1.0";
export const USER_AGENT_STRING =
  "preco-vigia/1.0 (+https://github.com/ManoelVictorD/preco-vigia)";

interface RobotsRule {
  pattern: string;
  allow: boolean;
}

interface RobotsGroup {
  agents: string[];
  rules: RobotsRule[];
}

export function parseRobotsTxt(content: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.split("#")[0].trim();
    if (line === "") continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === "user-agent") {
      if (current !== null && current.rules.length > 0) {
        groups.push(current);
        current = null;
      }
      if (current === null) current = { agents: [], rules: [] };
      current.agents.push(value.toLowerCase());
    } else if (field === "allow" || field === "disallow") {
      if (current === null) continue;
      // Disallow vazio = permite tudo (regra da especificação).
      if (field === "disallow" && value === "") continue;
      current.rules.push({ pattern: value, allow: field === "allow" });
    }
    // Crawl-delay e Sitemap são ignorados nesta versão (o atraso mínimo por
    // host já é aplicado pelo agendador — ver PRECO_MIN_HOST_DELAY_MS).
  }
  if (current !== null) groups.push(current);
  return groups;
}

/** Converte um padrão robots (`*`, `$`) em RegExp ancorada no início. */
function patternToRegExp(pattern: string): RegExp {
  // O `$` final é âncora (não literal): separar antes de escapar.
  const anchoredEnd = pattern.endsWith("$");
  const core = anchoredEnd ? pattern.slice(0, -1) : pattern;
  const escaped = core.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}${anchoredEnd ? "$" : ""}`);
}

/**
 * Decide se `path` pode ser buscado. Regra da especificação: vale o grupo
 * do user-agent mais específico; dentro do grupo, a regra mais longa vence;
 * em empate, Allow vence Disallow.
 */
export function isPathAllowed(
  robotsTxt: string,
  userAgent: string,
  path: string,
): boolean {
  const groups = parseRobotsTxt(robotsTxt);
  const ua = userAgent.toLowerCase();
  const matching = groups.filter(
    (g) => g.agents.includes("*") || g.agents.some((a) => a === ua || ua.startsWith(a)),
  );
  if (matching.length === 0) return true;
  // Grupo mais específico = o que tem o user-agent mais longo (não `*`).
  const group = matching.reduce((best, g) => {
    const bestSpecific = Math.max(...best.agents.map((a) => (a === "*" ? 0 : a.length)));
    const gSpecific = Math.max(...g.agents.map((a) => (a === "*" ? 0 : a.length)));
    return gSpecific > bestSpecific ? g : best;
  });
  let bestRule: RobotsRule | null = null;
  for (const rule of group.rules) {
    let matches: boolean;
    try {
      matches = patternToRegExp(rule.pattern).test(path);
    } catch {
      matches = false;
    }
    if (!matches) continue;
    if (bestRule === null || rule.pattern.length > bestRule.pattern.length) {
      bestRule = rule;
    } else if (
      rule.pattern.length === bestRule.pattern.length &&
      rule.allow &&
      !bestRule.allow
    ) {
      bestRule = rule;
    }
  }
  return bestRule === null ? true : bestRule.allow;
}

export interface RobotsFetch {
  (url: string, init?: { signal?: AbortSignal }): Promise<{
    status: number;
    text: () => Promise<string>;
  }>;
}

export class RobotsChecker {
  private cache = new Map<string, { content: string | null; fetchedAt: number }>();
  private ttlMs: number;
  private fetchImpl: RobotsFetch;

  constructor(fetchImpl: RobotsFetch, ttlMs = 3_600_000) {
    this.fetchImpl = fetchImpl;
    this.ttlMs = ttlMs;
  }

  /** Retorna true quando o caminho pode ser buscado (ou não há robots.txt). */
  async isAllowed(targetUrl: URL): Promise<boolean> {
    const origin = targetUrl.origin;
    const cached = this.cache.get(origin);
    let content: string | null;
    if (cached !== undefined && Date.now() - cached.fetchedAt < this.ttlMs) {
      content = cached.content;
    } else {
      content = await this.fetchRobots(origin);
      this.cache.set(origin, { content, fetchedAt: Date.now() });
    }
    if (content === null) return true;
    const path = `${targetUrl.pathname}${targetUrl.search}`;
    return isPathAllowed(content, USER_AGENT, path);
  }

  private async fetchRobots(origin: string): Promise<string | null> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5_000);
      try {
        // O sinal de abort TEM que ir junto: sem ele o timeout de 5 s não
        // interrompia nada e uma origem lenta travava a checagem.
        const res = await this.fetchImpl(`${origin}/robots.txt`, {
          signal: controller.signal,
        });
        if (res.status !== 200) return null;
        const text = await res.text();
        // Teto de 100 KB de robots.txt (A20).
        return text.length > 100_000 ? text.slice(0, 100_000) : text;
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      return null;
    }
  }
}
