import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Configuração por variáveis de ambiente. Falha fechada: quando não há
 * PRECO_API_KEY, a chave é gerada no primeiro boot e salva em
 * `<pasta-do-banco>/.api-key` (modo 0600, só o dono lê) e reutilizada nos
 * boots seguintes — nunca impressa no log, nunca no código. Em produção,
 * fixe PRECO_API_KEY no ambiente.
 */
export interface AppConfig {
  port: number;
  host: string;
  apiKey: string;
  apiKeyGenerated: boolean;
  /** Caminho do arquivo onde a chave gerada foi salva (null quando veio do ambiente ou o banco é em memória). */
  apiKeyFile: string | null;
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

function parseIntEnv(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min = 1,
  max = 86_400_000,
): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`Variável ${name} inválida: "${raw}" (esperado inteiro >= ${min})`);
  }
  const parsed = Number(raw.trim());
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`Variável ${name} fora da faixa ${min}..${max}: "${raw}"`);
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

/**
 * Resolve a chave de API. Com PRECO_API_KEY definida, usa ela (sem arquivo).
 * Sem ela: lê `<pasta-do-banco>/.api-key` se existir (e corrige a permissão
 * para 0600); senão gera uma chave nova e a salva com modo 0600. Arquivo
 * vazio ou malformado é descartado e regenerado. Banco em memória não tem
 * arquivo — a chave é efêmera (só aquele boot).
 */
function resolveApiKey(
  apiKeyFromEnv: string | undefined,
  dbPath: string,
): { apiKey: string; apiKeyFile: string | null } {
  if (apiKeyFromEnv !== undefined && apiKeyFromEnv !== "") {
    return { apiKey: apiKeyFromEnv, apiKeyFile: null };
  }
  if (dbPath === ":memory:") {
    return { apiKey: randomBytes(24).toString("hex"), apiKeyFile: null };
  }
  const keyFile = join(dirname(dbPath), ".api-key");
  mkdirSync(dirname(keyFile), { recursive: true });
  // Sem existsSync (TOCTOU — CodeQL js/file-system-race): tenta ler e
  // decide pelo erro; a criação usa flag "wx" (falha se outro processo
  // criou o arquivo no meio do caminho) com releitura em caso de EEXIST.
  try {
    const saved = readFileSync(keyFile, "utf8").trim();
    if (/^[0-9a-f]{48}$/.test(saved)) {
      chmodSync(keyFile, 0o600);
      return { apiKey: saved, apiKeyFile: keyFile };
    }
    // Arquivo malformado: descarta e regenera abaixo (sobrescreve).
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    // Arquivo não existe: gera abaixo.
  }
  const generated = randomBytes(24).toString("hex");
  try {
    writeFileSync(keyFile, `${generated}\n`, { mode: 0o600, flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    // Outro processo criou o arquivo entre a leitura e a escrita: relê.
    const saved = readFileSync(keyFile, "utf8").trim();
    if (/^[0-9a-f]{48}$/.test(saved)) {
      chmodSync(keyFile, 0o600);
      return { apiKey: saved, apiKeyFile: keyFile };
    }
    // Criado malformado por outro processo: sobrescreve.
    writeFileSync(keyFile, `${generated}\n`, { mode: 0o600 });
  }
  return { apiKey: generated, apiKeyFile: keyFile };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const apiKeyFromEnv = env.PRECO_API_KEY?.trim();
  const dbPath = env.PRECO_DB_PATH ?? "./data/preco-vigia.db";
  // Chave gerada: persiste em arquivo 0600 ao lado do banco e é reutilizada
  // nos boots seguintes (a chave nunca muda sozinha e nunca vai para o log).
  // Banco em memória (:memory:) não tem onde persistir — chave efêmera.
  const { apiKey, apiKeyFile } = resolveApiKey(apiKeyFromEnv, dbPath);
  if (apiKeyFromEnv !== undefined && apiKeyFromEnv !== "" && apiKeyFromEnv.length < 16) {
    throw new Error("PRECO_API_KEY deve ter ao menos 16 caracteres");
  }
  const whatsappRaw = env.PRECO_WHATSAPP_NUMBER?.replace(/\D/g, "") ?? "";
  if (whatsappRaw !== "" && (whatsappRaw.length < 10 || whatsappRaw.length > 15)) {
    throw new Error("PRECO_WHATSAPP_NUMBER deve ter DDI+DDD+número (10 a 15 dígitos)");
  }
  const webhookRaw = env.PRECO_WEBHOOK_URL?.trim() ?? "";
  if (webhookRaw !== "" && !webhookRaw.startsWith("https://")) {
    throw new Error("PRECO_WEBHOOK_URL deve ser https://");
  }
  return {
    port: parseIntEnv(env, "PORT", 3000, 1, 65535),
    host: env.HOST ?? "127.0.0.1", // padrão loopback (A55): expor exige HOST explícito + proxy TLS
    apiKey,
    apiKeyGenerated: apiKeyFromEnv === undefined || apiKeyFromEnv === "",
    apiKeyFile,
    dbPath,
    schedulerTickMs: parseIntEnv(env, "PRECO_SCHEDULER_TICK_MS", 15_000),
    checkConcurrency: parseIntEnv(env, "PRECO_CHECK_CONCURRENCY", 2, 1, 50),
    fetchTimeoutMs: parseIntEnv(env, "PRECO_FETCH_TIMEOUT_MS", 15_000),
    dnsTimeoutMs: parseIntEnv(env, "PRECO_DNS_TIMEOUT_MS", 5_000),
    maxBodyBytes: parseIntEnv(env, "PRECO_MAX_BODY_BYTES", 1_048_576, 1024, 10_485_760),
    minHostDelayMs: parseIntEnv(env, "PRECO_MIN_HOST_DELAY_MS", 30_000, 0),
    robotsCacheTtlMs: parseIntEnv(env, "PRECO_ROBOTS_CACHE_TTL_MS", 3_600_000),
    whatsappNumber: whatsappRaw === "" ? null : whatsappRaw,
    defaultWebhookUrl: webhookRaw === "" ? null : webhookRaw,
    rateLimitMax: parseIntEnv(env, "PRECO_RATE_LIMIT_MAX", 120, 1, 100_000),
    rateLimitWindowMs: parseIntEnv(env, "PRECO_RATE_LIMIT_WINDOW_MS", 60_000),
    seedDemo: parseBoolEnv(env, "PRECO_SEED_DEMO", false),
    allowPrivateHosts: parseBoolEnv(env, "PRECO_ALLOW_PRIVATE_HOSTS", false),
  };
}
