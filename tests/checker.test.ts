import { describe, expect, it } from "vitest";
import { PrecoDb } from "../src/db.js";
import { Checker } from "../src/services/checker.js";
import { buildTestChecker, createMockFetch, fakeLookup, productPage, testConfig } from "./helpers.js";

function setup(pages: Record<string, { status: number; body: string; headers?: Record<string, string>; location?: string }>) {
  const config = testConfig();
  const db = new PrecoDb(":memory:");
  const checker = buildTestChecker(db, config, pages);
  return { config, db, checker };
}

function addProduct(db: PrecoDb, overrides: Record<string, unknown> = {}) {
  return db.insertProduct(
    {
      name: "Fone X200",
      url: "https://loja.exemplo.com/produto/fone-x200",
      selector: null,
      targetPriceCents: null,
      dropPercent: 5,
      notifyOnChange: false,
      checkIntervalMinutes: 60,
      webhookUrl: null,
      enabled: true,
      ...overrides,
    },
    Date.now(),
  );
}

describe("Checker — fluxo completo", () => {
  it("checa, extrai o preço e grava o ponto de preço", async () => {
    const { db, checker } = setup({
      "https://loja.exemplo.com/robots.txt": { status: 404, body: "" },
      "https://loja.exemplo.com/produto/fone-x200": { status: 200, body: productPage("199,90") },
    });
    const product = addProduct(db);
    const result = await checker.checkProduct(product);
    expect(result.status).toBe("ok");
    expect(result.priceCents).toBe(19990);
    expect(result.source).toBe("json-ld");
    const { points } = db.listPricePoints(product.id, 10);
    expect(points).toHaveLength(1);
    expect(points[0].price_cents).toBe(19990);
    const updated = db.getProduct(product.id);
    expect(updated?.last_price_cents).toBe(19990);
    expect(updated?.last_status).toBe("ok");
  });

  it("bloqueia quando o robots.txt proíbe o caminho (sem buscar a página)", async () => {
    const fetchSpy = createMockFetch({
      "https://loja.exemplo.com/robots.txt": {
        status: 200,
        body: "User-agent: *\nDisallow: /produto/\n",
      },
      "https://loja.exemplo.com/produto/fone-x200": { status: 200, body: productPage("199,90") },
    });
    const config = testConfig();
    const db = new PrecoDb(":memory:");
    const checker = new Checker({
      db,
      config,
      fetchImpl: fetchSpy,
      lookup: fakeLookup,
    });
    const product = addProduct(db);
    const result = await checker.checkProduct(product);
    expect(result.status).toBe("blocked_robots");
    expect(result.priceCents).toBeNull();
    const { points } = db.listPricePoints(product.id, 10);
    expect(points[0].status).toBe("blocked_robots");
  });

  it("bloqueia URL para metadata (SSRF) sem fazer a requisição", async () => {
    const { db, checker } = setup({});
    const product = addProduct(db, { url: "http://169.254.169.254/latest/meta-data/" });
    const result = await checker.checkProduct(product);
    expect(result.status).toBe("blocked_ssrf");
    const { points } = db.listPricePoints(product.id, 10);
    expect(points[0].status).toBe("blocked_ssrf");
  });

  it("bloqueia redirect para IP privado", async () => {
    const { db, checker } = setup({
      "https://loja.exemplo.com/robots.txt": { status: 404, body: "" },
      "https://loja.exemplo.com/produto/fone-x200": {
        status: 302,
        body: "",
        location: "http://10.0.0.5/interno",
      },
    });
    const product = addProduct(db);
    const result = await checker.checkProduct(product);
    expect(result.status).toBe("blocked_ssrf");
  });

  it("registra no_price quando a página não tem preço", async () => {
    const { db, checker } = setup({
      "https://loja.exemplo.com/robots.txt": { status: 404, body: "" },
      "https://loja.exemplo.com/produto/fone-x200": {
        status: 200,
        body: "<html><body><p>produto esgotado</p></body></html>",
      },
    });
    const product = addProduct(db);
    const result = await checker.checkProduct(product);
    expect(result.status).toBe("no_price");
  });

  it("registra fetch_error quando o site responde 500", async () => {
    const { db, checker } = setup({
      "https://loja.exemplo.com/robots.txt": { status: 404, body: "" },
      "https://loja.exemplo.com/produto/fone-x200": { status: 500, body: "erro" },
    });
    const product = addProduct(db);
    const result = await checker.checkProduct(product);
    expect(result.status).toBe("fetch_error");
  });

  it("registra fetch_error quando a busca falha (rede)", async () => {
    const config = testConfig();
    const db = new PrecoDb(":memory:");
    const failingFetch = (async () => {
      throw new Error("ECONNREFUSED");
    }) as typeof fetch;
    const checker = new Checker({ db, config, fetchImpl: failingFetch, lookup: fakeLookup });
    const product = addProduct(db);
    const result = await checker.checkProduct(product);
    // robots.txt também falha (fetch quebrado) → permitido; a busca falha.
    expect(result.status).toBe("fetch_error");
  });
});

describe("Checker — regras de alerta", () => {
  it("alerta below_target quando o preço atinge o limite (canal wa_link)", async () => {
    const { db, checker } = setup({
      "https://loja.exemplo.com/robots.txt": { status: 404, body: "" },
      "https://loja.exemplo.com/produto/fone-x200": { status: 200, body: productPage("189,90") },
    });
    const product = addProduct(db, { targetPriceCents: 19900 });
    db.insertPricePoint({
      productId: product.id,
      priceCents: 24990,
      status: "ok",
      source: "json-ld",
      detail: null,
      checkedAt: Date.now() - 1000,
    });
    const result = await checker.checkProduct(product);
    expect(result.alerts).toHaveLength(2); // below_target + price_drop (24% de queda)
    expect(result.alerts.map((a) => a.kind)).toContain("below_target");
    expect(result.alerts.map((a) => a.kind)).toContain("price_drop");
    const below = result.alerts.find((a) => a.kind === "below_target");
    expect(below?.channel).toBe("wa_link");
    expect(below?.delivery_status).toBe("link_ready");
    expect(below?.delivery_detail).toContain("https://wa.me/5511999999999?text=");
  });

  it("não alerta below_target quando o preço já estava abaixo e não caiu", async () => {
    const { db, checker } = setup({
      "https://loja.exemplo.com/robots.txt": { status: 404, body: "" },
      "https://loja.exemplo.com/produto/fone-x200": { status: 200, body: productPage("189,90") },
    });
    const product = addProduct(db, { targetPriceCents: 19900 });
    db.insertPricePoint({
      productId: product.id,
      priceCents: 18990,
      status: "ok",
      source: "json-ld",
      detail: null,
      checkedAt: Date.now() - 1000,
    });
    const result = await checker.checkProduct(product);
    expect(result.alerts).toHaveLength(0);
  });

  it("alerta price_drop só quando a queda atinge o percentual configurado", async () => {
    const { db, checker } = setup({
      "https://loja.exemplo.com/robots.txt": { status: 404, body: "" },
      "https://loja.exemplo.com/produto/fone-x200": { status: 200, body: productPage("240,00") },
    });
    const product = addProduct(db, { dropPercent: 5 });
    db.insertPricePoint({
      productId: product.id,
      priceCents: 24990,
      status: "ok",
      source: "json-ld",
      detail: null,
      checkedAt: Date.now() - 1000,
    });
    // Queda de 249,90 → 240,00 = 3,9% < 5% → sem alerta.
    const result = await checker.checkProduct(product);
    expect(result.alerts).toHaveLength(0);
  });

  it("alerta price_change quando notify_on_change e o preço muda (para cima)", async () => {
    const { db, checker } = setup({
      "https://loja.exemplo.com/robots.txt": { status: 404, body: "" },
      "https://loja.exemplo.com/produto/fone-x200": { status: 200, body: productPage("259,90") },
    });
    const product = addProduct(db, { notifyOnChange: true });
    db.insertPricePoint({
      productId: product.id,
      priceCents: 24990,
      status: "ok",
      source: "json-ld",
      detail: null,
      checkedAt: Date.now() - 1000,
    });
    const result = await checker.checkProduct(product);
    expect(result.alerts).toHaveLength(1);
    expect(result.alerts[0].kind).toBe("price_change");
  });

  it("envia webhook quando configurado (e registra sent)", async () => {
    const webhookCalls: { url: string; body: string }[] = [];
    const config = testConfig();
    const db = new PrecoDb(":memory:");
    const pages = {
      "https://loja.exemplo.com/robots.txt": { status: 404, body: "" },
      "https://loja.exemplo.com/produto/fone-x200": { status: 200, body: productPage("179,90") },
    };
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "https://webhook.exemplo.com/alertas") {
        webhookCalls.push({ url, body: String(init?.body ?? "") });
        return new Response("ok", { status: 200 });
      }
      const page = pages[url as keyof typeof pages];
      if (page === undefined) return new Response("não encontrado", { status: 404 });
      return new Response(page.body, { status: page.status });
    }) as typeof fetch;
    const checker = new Checker({ db, config, fetchImpl, lookup: fakeLookup });
    const product = addProduct(db, {
      targetPriceCents: 19900,
      webhookUrl: "https://webhook.exemplo.com/alertas",
    });
    db.insertPricePoint({
      productId: product.id,
      priceCents: 24990,
      status: "ok",
      source: "json-ld",
      detail: null,
      checkedAt: Date.now() - 1000,
    });
    const result = await checker.checkProduct(product);
    expect(webhookCalls).toHaveLength(2);
    expect(result.alerts.every((a) => a.channel === "webhook")).toBe(true);
    expect(result.alerts.every((a) => a.delivery_status === "sent")).toBe(true);
    const payload = JSON.parse(webhookCalls[0].body) as Record<string, unknown>;
    expect(payload.event).toBe("price_alert");
    expect(payload.new_price_cents).toBe(17990);
  });
});
