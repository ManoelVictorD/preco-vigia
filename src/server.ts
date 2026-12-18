import fastifyStatic from "@fastify/static";
import fastifySwagger from "@fastify/swagger";
import Fastify, { type FastifyInstance } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, type AppConfig } from "./config.js";
import { PrecoDb } from "./db.js";
import { ApiError } from "./errors.js";
import { apiRoutes } from "./routes/api.js";
import { Checker } from "./services/checker.js";
import { Scheduler } from "./services/scheduler.js";

export interface BuildAppOptions {
  config?: AppConfig;
  /** Banco em memória quando true (testes); senão usa config.dbPath. */
  inMemoryDb?: boolean;
  fetchImpl?: typeof fetch;
  /** Desativa o rate limit (testes de API que fazem muitas chamadas). */
  disableRateLimit?: boolean;
  /** Desativa o loop contínuo do agendador (testes controlam manualmente). */
  manualScheduler?: boolean;
}

export interface BuiltApp {
  app: FastifyInstance;
  config: AppConfig;
  db: PrecoDb;
  checker: Checker;
  scheduler: Scheduler;
}

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Rate limit simples em memória (janela fixa por chave de API). */
function createRateLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { count: number; windowStart: number }>();
  return (key: string): boolean => {
    const now = Date.now();
    if (hits.size > 10_000) {
      for (const [k, v] of hits) {
        if (now - v.windowStart >= windowMs) hits.delete(k);
      }
    }
    const entry = hits.get(key);
    if (entry === undefined || now - entry.windowStart >= windowMs) {
      hits.set(key, { count: 1, windowStart: now });
      return true;
    }
    entry.count += 1;
    return entry.count <= max;
  };
}

/** Comparação em tempo constante (evita timing attack na chave). */
function keysEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

const SECURITY_HEADERS: Record<string, string> = {
  // A7 — headers de segurança em toda resposta.
  "content-security-policy":
    "default-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; " +
    "object-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
    "connect-src 'self'; font-src 'self'",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "cross-origin-opener-policy": "same-origin",
};

export function buildApp(options: BuildAppOptions = {}): BuiltApp {
  const config = options.config ?? loadConfig();
  if (!options.inMemoryDb) ensureDataDir(config.dbPath);
  const db = new PrecoDb(options.inMemoryDb ? ":memory:" : config.dbPath);
  const checker = new Checker({ db, config, fetchImpl: options.fetchImpl });
  const scheduler = new Scheduler({
    db,
    config,
    checker,
    manual: options.manualScheduler ?? false,
  });

  const app = Fastify({
    logger: process.env.LOG_JSON === '1' ? { redact: ['req.headers.authorization', 'req.headers["x-api-key"]'] } : false, // ESP-20 log JSON opt-in sem PII/segredo
    genReqId: (req) => { const h = req.headers['x-request-id']; return typeof h === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(h) ? h : Math.random().toString(36).slice(2, 10); },
    // A20 — limite de payload (1 MB por body) + timeout de conexão.
    bodyLimit: 1024 * 1024,
    connectionTimeout: 30_000,
    requestTimeout: 30_000,
  }).withTypeProvider<ZodTypeProvider>();

  // Observabilidade (ESP-05/20): request-id em toda resposta + métricas RED básicas.
  const metricas = { requisicoes: 0, erros5xx: 0 };
  app.addHook('onRequest', async (request, reply) => {
    metricas.requisicoes += 1;
    void reply.header('x-request-id', request.id);
  });
  app.addHook('onResponse', async (_request, reply) => {
    if (reply.statusCode >= 500) metricas.erros5xx += 1;
  });

  // Compressão gzip (ESP-05/15) sem dependência nova: só corpo textual
  // >1 KB, quando o cliente aceita e ainda não há content-encoding.
  app.addHook('onSend', async (request, reply, payload) => {
    const aceita = String(request.headers['accept-encoding'] ?? '').includes('gzip');
    const tipo = String(reply.getHeader('content-type') ?? '');
    if (aceita && typeof payload === 'string' && payload.length > 1024 &&
        /(json|text|javascript|css)/.test(tipo) && !reply.getHeader('content-encoding')) {
      const { gzipSync } = await import('node:zlib');
      void reply.header('content-encoding', 'gzip');
      void reply.header('vary', 'Accept-Encoding');
      reply.removeHeader('content-length');
      return gzipSync(payload);
    }
    return payload;
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Corpo vazio com content-type JSON (ex.: POST sem body) = {} — nunca 500 (A10).
  app.addContentTypeParser(
    "application/json",
    { parseAs: "string" },
    (request, body, done) => {
      if (body === "" || body === null || body === undefined) {
        done(null, {});
        return;
      }
      try {
        done(null, JSON.parse(body as string));
      } catch (error) {
        done(error as Error, undefined);
      }
    },
  );

  // OpenAPI 3.1 gerado a partir dos esquemas Zod das rotas.
  void app.register(fastifySwagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "preco-vigia",
        version: "1.0.0",
        description:
          "Vigia de preços de concorrente com alerta no WhatsApp, auto-hospedado: cadastre URLs de produtos, acompanhe o histórico de preços e receba alerta quando o preço cair abaixo do limite ou mudar. Respeita robots.txt e termos do site monitorado.",
      },
      servers: [{ url: `http://localhost:${config.port}`, description: "Local" }],
      components: {
        securitySchemes: {
          apiKey: {
            type: "apiKey",
            name: "X-Api-Key",
            in: "header",
            description: "Chave de API do vigia (gerada no primeiro boot ou via PRECO_API_KEY).",
          },
        },
      },
      security: [{ apiKey: [] }],
    },
    transform: jsonSchemaTransform,
  });

  // Painel web (estático, sem build, sem dependência externa).
  void app.register(fastifyStatic, {
    root: join(__dirname, "panel"),
    prefix: "/panel/",
    decorateReply: false,
  });

  app.get("/", async (_request, reply) => reply.redirect("/panel/"));

  app.get("/openapi.json", async () => app.swagger());

  // ---- headers de segurança + no-store em API e painel ----------------------
  app.addHook("onSend", async (_request, reply, payload) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      void reply.header(name, value);
    }
    void reply.header("cache-control", "no-store");
    return payload;
  });

  // ---- rate limit: /v1/*, por IP e ANTES da autenticação (B8) ----------------
  const allowRequest = options.disableRateLimit
    ? () => true
    : createRateLimiter(config.rateLimitMax, config.rateLimitWindowMs);
  app.addHook("onRequest", async (request, reply) => {
    if (!request.url.startsWith("/v1/") && request.url !== "/openapi.json") return;
    if (request.url === "/v1/health" || request.url.startsWith("/v1/health?")) return;
    const key = request.ip;
    if (!allowRequest(key)) {
      void reply.header("retry-after", String(Math.ceil(config.rateLimitWindowMs / 1000)));
      throw ApiError.tooManyRequests();
    }
  });

  // ---- autenticação: X-Api-Key em /v1 (exceto /health) e /openapi.json -------
  app.addHook("onRequest", async (request, _reply) => {
    if (!request.url.startsWith("/v1/") && request.url !== "/openapi.json") return;
    if (request.url === "/v1/health" || request.url.startsWith("/v1/health?")) return;
    const apiKey = request.headers["x-api-key"];
    if (typeof apiKey !== "string" || !keysEqual(apiKey, config.apiKey)) {
      throw ApiError.unauthorized();
    }
  });

  // ---- handler de erro global (A8): genérico para o cliente ------------------
  app.setErrorHandler((error, request, reply) => {
    const requestId = request.id;
    if (error instanceof ApiError) {
      void reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message, request_id: requestId },
      });
      return;
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      void reply.status(400).send({
        error: {
          code: "validation_error",
          message: "Entrada inválida",
          request_id: requestId,
          details: error.validation.map((issue) => ({
            field: issue.instancePath.replace(/^\//, "") || issue.params?.missingProperty,
            message: issue.message,
          })),
        },
      });
      return;
    }
    // Erros do parser de conteúdo (A20): payload grande ou JSON inválido.
    const parserCode = (error as { code?: unknown }).code;
    if (parserCode === "FST_ERR_CTP_BODY_TOO_LARGE") {
      void reply.status(413).send({
        error: {
          code: "payload_too_large",
          message: "Payload excede o limite de 1 MB",
          request_id: requestId,
        },
      });
      return;
    }
    if (parserCode === "FST_ERR_CTP_INVALID_JSON_BODY" || error instanceof SyntaxError) {
      void reply.status(400).send({
        error: { code: "invalid_json", message: "Corpo JSON inválido", request_id: requestId },
      });
      return;
    }
    // Erro inesperado: detalhe só no log interno, nunca na resposta.
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: "error",
        msg: "erro interno não tratado",
        requestId,
        route: request.url,
        errorName: error instanceof Error ? error.name : "unknown",
      }),
    );
    void reply.status(500).send({
      error: {
        code: "internal_error",
        message: "Erro interno. Tente novamente.",
        request_id: requestId,
      },
    });
  });

  app.get('/v1/metrics', async () => ({ ...metricas, uptime_s: Math.round(process.uptime()) }));

  void app.register(apiRoutes, { config, db, checker });

  return { app, config, db, checker, scheduler };
}

export function seedDemoProducts(db: PrecoDb): void {
  if (db.countProducts() > 0) return;
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  // Dados SINTÉTICOS, claramente marcados como demonstração: produtos
  // pausados (nunca checados de verdade) com histórico fictício, só para o
  // painel mostrar o gráfico e as regras na primeira abertura.
  const demos = [
    {
      name: "Fone sem fio X200 (DEMO)",
      url: "https://exemplo.com/produto/fone-x200-demo",
      target: 19900,
      prices: [28990, 27990, 26990, 25990, 24990, 22990, 21990, 19990],
    },
    {
      name: "Cafeteira Espresso Pro (DEMO)",
      url: "https://exemplo.com/produto/cafeteira-pro-demo",
      target: 89900,
      prices: [99900, 99900, 94900, 94900, 92900, 89900, 89900, 87900],
    },
  ];
  for (const demo of demos) {
    const product = db.insertProduct(
      {
        name: demo.name,
        url: demo.url,
        selector: null,
        targetPriceCents: demo.target,
        dropPercent: 5,
        notifyOnChange: true,
        checkIntervalMinutes: 60,
        webhookUrl: null,
        enabled: false,
      },
      now,
    );
    demo.prices.forEach((price, i) => {
      db.insertPricePoint({
        productId: product.id,
        priceCents: price,
        status: "ok",
        source: "demo",
        detail: "dado sintético de demonstração",
        checkedAt: now - (demo.prices.length - 1 - i) * day,
      });
    });
    db.markChecked(product.id, now - day, now + 60 * 60_000, "ok", demo.prices.at(-1) ?? null);
  }
}

async function main(): Promise<void> {
  const { app, config, db, scheduler } = buildApp();
  if (config.seedDemo) seedDemoProducts(db);
  if (config.apiKeyGenerated) {
    console.info(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: "warn",
        msg:
          config.apiKeyFile !== null
            ? "PRECO_API_KEY não definida — chave gerada e salva em arquivo (modo 0600, só o dono lê); leia o arquivo para copiar a chave"
            : "PRECO_API_KEY não definida — chave gerada só para esta execução (banco em memória)",
        keyFile: config.apiKeyFile,
      }),
    );
  }
  if (config.allowPrivateHosts) {
    console.warn(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: "warn",
        msg: "ATENÇÃO: PRECO_ALLOW_PRIVATE_HOSTS=true — proteção SSRF DESATIVADA (só para teste local, nunca em produção)",
      }),
    );
  }
  try {
    await app.listen({ host: config.host, port: config.port });
    console.info(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: "info",
        msg: "preco-vigia no ar",
        url: `http://localhost:${config.port}`,
        panel: `http://localhost:${config.port}/panel/`,
      }),
    );
  } catch (error) {
    scheduler.stop();
    db.close();
    throw error;
  }
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "falha ao iniciar");
    process.exit(1);
  });
}

export function ensureDataDir(dbPath: string): void {
  if (dbPath === ":memory:") return;
  const dir = dirname(dbPath);
  if (dir !== "." && dir !== "") mkdirSync(dir, { recursive: true });
}
