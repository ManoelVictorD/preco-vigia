import { loadConfig, type AppConfig } from "../src/config.js";
import { PrecoDb } from "../src/db.js";
import { Checker } from "../src/services/checker.js";
import { buildApp, type BuiltApp } from "../src/server.js";

/** Config de teste: sem atraso por host, com número de WhatsApp fictício. */
export function testConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({
    PRECO_API_KEY: "chave-de-teste-1234567890",
    PRECO_MIN_HOST_DELAY_MS: "0",
    PRECO_FETCH_TIMEOUT_MS: "5000",
    PRECO_WHATSAPP_NUMBER: "5511999999999",
    PRECO_SCHEDULER_TICK_MS: "60000",
    ...overrides,
  });
}

/** DNS falso: todo hostname resolve para um IP público fixo. */
export const fakeLookup = async (): Promise<{ address: string; family: number }[]> => [
  { address: "93.184.216.34", family: 4 },
];

export interface MockPage {
  status: number;
  body: string;
  headers?: Record<string, string>;
  location?: string;
}

/** fetch falso que serve páginas por URL exata (ou prefixo). */
export function createMockFetch(pages: Record<string, MockPage>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input.toString();
    const page = pages[url];
    if (page === undefined) {
      return new Response("não encontrado", { status: 404 });
    }
    const headers: Record<string, string> = { ...(page.headers ?? {}) };
    if (page.location !== undefined) headers.location = page.location;
    return new Response(page.body, { status: page.status, headers });
  }) as typeof fetch;
}

/** Página de produto sintética com preço em JSON-LD. */
export function productPage(price: string, extra = ""): string {
  return `<!doctype html><html lang="pt-BR"><head><title>Produto</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Produto Teste","offers":{"@type":"Offer","price":"${price}","priceCurrency":"BRL"}}</script>
</head><body><h1>Produto Teste</h1><p>Preço: R$ ${price}</p>${extra}</body></html>`;
}

export function buildTestApp(overrides: Record<string, string> = {}): BuiltApp {
  const config = testConfig(overrides);
  return buildApp({
    config,
    inMemoryDb: true,
    disableRateLimit: true,
    manualScheduler: true,
  });
}

export function buildTestChecker(
  db: PrecoDb,
  config: AppConfig,
  pages: Record<string, MockPage>,
): Checker {
  return new Checker({ db, config, fetchImpl: createMockFetch(pages), lookup: fakeLookup });
}

export const AUTH = { "x-api-key": "chave-de-teste-1234567890" };
