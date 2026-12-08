import { randomBytes } from "node:crypto";

/**
 * Configuração por variáveis de ambiente. Falha fechada: a chave de API é
 * gerada no primeiro boot e impressa UMA vez no log (nunca persistida em
 * arquivo, nunca no código). Em produção, fixe PRECO_API_KEY no ambiente.
 */
export interface AppConfig {
  port: number;
  host: string;
  apiKey: string;
  apiKeyGenerated: boolean;
  dbPath: string;
  /** Intervalo entre varreduras do agendador (ms). */
  schedulerTickMs: number;
  /** Concorrência das checagens (quantos produtos por passada). */
  checkConcurrency: number;
  /** Timeout da busca da página do produto (ms). */
  fetchTimeoutMs: number;
  /** Tempo máximo da resolução DNS antes de bloquear o destino (ms). */
  dnsTimeoutMs: number;
  /** Teto do corpo da página buscada (bytes). */
  maxBodyBytes: number;
  /** Atraso mínimo entre duas buscas ao mesmo host (ms) — educação com o site. */
  minHostDelayMs: number;
  /** Tempo de vida do cache de robots.txt por origem (ms). */
  robotsCacheTtlMs: number;
  /** Número de WhatsApp (só dígitos, com DDI) para o link wa.me dos alertas. */
  whatsappNumber: string | null;
  /** Webhook padrão dos alertas (quando o produto não tem um próprio). */
  defaultWebhookUrl: string | null;
  rateLimitMax: number;
  rateLimitWindowMs: number;
  /** Enfileira produtos de demonstração (dados sintéticos) no primeiro boot. */
  seedDemo: boolean;
  /**
   * ESCAPE HATCH DE TESTE (nunca em produção): quando true, a proteção SSRF
   * é desativada e hosts privados/locais podem ser buscados — só para a
   * verificação funcional local contra uma página de teste própria.
   * O servidor registra um aviso em destaque a cada boot com ele ligado.
   */
  allowPrivateHosts: boolean;
}

function parseIntEnv(env: NodeJS.ProcessEnv, name: string, fallback: number, min = 1): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed < min) {
    throw new Error(`Variável ${name} inválida: "${raw}" (esperado inteiro >= ${min})`);
  }
  return parsed;
}

function parseBoolEnv(env: NodeJS.ProcessEnv, name: string, fallback: boolean): boolean {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  throw new Error(`Variável ${name} inválida: "${raw}" (esperado true/false)`);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const apiKeyFromEnv = env.PRECO_API_KEY?.trim();
  const apiKey =
    apiKeyFromEnv !== undefined && apiKeyFromEnv !== ""
      ? apiKeyFromEnv
      : randomBytes(24).toString("hex");
  const whatsappRaw = env.PRECO_WHATSAPP_NUMBER?.replace(/\D/g, "") ?? "";
  const webhookRaw = env.PRECO_WEBHOOK_URL?.trim() ?? "";
  return {
    port: parseIntEnv(env, "PORT", 3000),
    host: env.HOST ?? "0.0.0.0",
    apiKey,
    apiKeyGenerated: apiKeyFromEnv === undefined || apiKeyFromEnv === "",
    dbPath: env.PRECO_DB_PATH ?? "./data/preco-vigia.db",
    schedulerTickMs: parseIntEnv(env, "PRECO_SCHEDULER_TICK_MS", 15_000),
    checkConcurrency: parseIntEnv(env, "PRECO_CHECK_CONCURRENCY", 2),
    fetchTimeoutMs: parseIntEnv(env, "PRECO_FETCH_TIMEOUT_MS", 15_000),
    dnsTimeoutMs: parseIntEnv(env, "PRECO_DNS_TIMEOUT_MS", 5_000),
    maxBodyBytes: parseIntEnv(env, "PRECO_MAX_BODY_BYTES", 1_048_576),
    minHostDelayMs: parseIntEnv(env, "PRECO_MIN_HOST_DELAY_MS", 30_000, 0),
    robotsCacheTtlMs: parseIntEnv(env, "PRECO_ROBOTS_CACHE_TTL_MS", 3_600_000),
    whatsappNumber: whatsappRaw === "" ? null : whatsappRaw,
    defaultWebhookUrl: webhookRaw === "" ? null : webhookRaw,
    rateLimitMax: parseIntEnv(env, "PRECO_RATE_LIMIT_MAX", 120),
    rateLimitWindowMs: parseIntEnv(env, "PRECO_RATE_LIMIT_WINDOW_MS", 60_000),
    seedDemo: parseBoolEnv(env, "PRECO_SEED_DEMO", false),
    allowPrivateHosts: parseBoolEnv(env, "PRECO_ALLOW_PRIVATE_HOSTS", false),
  };
}
