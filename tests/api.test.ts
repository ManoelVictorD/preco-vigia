import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BuiltApp } from "../src/server.js";
import { AUTH, buildTestApp } from "./helpers.js";

let app: BuiltApp;

beforeEach(() => {
  app = buildTestApp();
});

afterEach(async () => {
  app.scheduler.stop();
  await app.app.close();
  app.db.close();
});

const validProduct = {
  name: "Fone X200",
  url: "https://loja.exemplo.com/produto/fone-x200",
  target_price_cents: 19900,
  drop_percent: 5,
  check_interval_minutes: 60,
};

describe("API — saúde e estatísticas", () => {
  it("GET /v1/health responde ok sem autenticação", async () => {
    const res = await app.app.inject({ method: "GET", url: "/v1/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("ok");
  });

  it("GET /v1/stats exige chave", async () => {
    const res = await app.app.inject({ method: "GET", url: "/v1/stats" });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("unauthorized");
  });
});

describe("API — produtos (CRUD)", () => {
  it("cria, busca, lista, atualiza e exclui um produto", async () => {
    const created = await app.app.inject({
      method: "POST",
      url: "/v1/products",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: validProduct,
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().product.id as string;

    const fetched = await app.app.inject({ method: "GET", url: `/v1/products/${id}`, headers: AUTH });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json().product.name).toBe("Fone X200");

    const listed = await app.app.inject({ method: "GET", url: "/v1/products", headers: AUTH });
    expect(listed.json().total).toBe(1);

    const updated = await app.app.inject({
      method: "PATCH",
      url: `/v1/products/${id}`,
      headers: { ...AUTH, "content-type": "application/json" },
      payload: { target_price_cents: 17900 },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().product.target_price_cents).toBe(17900);

    const deleted = await app.app.inject({ method: "DELETE", url: `/v1/products/${id}`, headers: AUTH });
    expect(deleted.statusCode).toBe(200);
    const gone = await app.app.inject({ method: "GET", url: `/v1/products/${id}`, headers: AUTH });
    expect(gone.statusCode).toBe(404);
  });

  it("rejeita URL inválida, protocolo não-http e alvo fora da faixa", async () => {
    for (const payload of [
      { ...validProduct, url: "não é url" },
      { ...validProduct, url: "ftp://loja.exemplo.com/produto" },
      { ...validProduct, target_price_cents: 0 },
      { ...validProduct, drop_percent: 0 },
      { ...validProduct, drop_percent: 101 },
      { ...validProduct, check_interval_minutes: 1 },
      { ...validProduct, webhook_url: "http://inseguro.exemplo.com/hook" },
      { ...validProduct, name: "" },
    ]) {
      const res = await app.app.inject({
        method: "POST",
        url: "/v1/products",
        headers: { ...AUTH, "content-type": "application/json" },
        payload,
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe("validation_error");
    }
  });

  it("rejeita id inválido e produto inexistente com 400/404 (nunca 500)", async () => {
    const badId = await app.app.inject({ method: "GET", url: "/v1/products/não-uuid", headers: AUTH });
    expect(badId.statusCode).toBe(400);
    const missing = await app.app.inject({
      method: "GET",
      url: "/v1/products/00000000-0000-4000-8000-000000000000",
      headers: AUTH,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe("not_found");
  });

  it("PATCH vazio é rejeitado (400)", async () => {
    const created = await app.app.inject({
      method: "POST",
      url: "/v1/products",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: validProduct,
    });
    const id = created.json().product.id as string;
    const res = await app.app.inject({
      method: "PATCH",
      url: `/v1/products/${id}`,
      headers: { ...AUTH, "content-type": "application/json" },
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("API — checagem manual, histórico, alertas e log", () => {
  it("POST /v1/products/:id/check em produto sem fetch real retorna blocked_ssrf (DNS real falha)", async () => {
    const created = await app.app.inject({
      method: "POST",
      url: "/v1/products",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: validProduct,
    });
    const id = created.json().product.id as string;
    // Sem mock de fetch, o DNS real de loja.exemplo.com não resolve → SSRF
    // (hostname sem endereço) ou fetch_error — nunca 500 e sempre registrado.
    const res = await app.app.inject({
      method: "POST",
      url: `/v1/products/${id}/check`,
      headers: AUTH,
    });
    expect(res.statusCode).toBe(200);
    expect(["blocked_ssrf", "fetch_error"]).toContain(res.json().status);
    const history = await app.app.inject({
      method: "GET",
      url: `/v1/products/${id}/history`,
      headers: AUTH,
    });
    expect(history.json().total).toBe(1);
  });

  it("produto pausado não pode ser checado manualmente (400)", async () => {
    const created = await app.app.inject({
      method: "POST",
      url: "/v1/products",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: { ...validProduct, enabled: false },
    });
    const id = created.json().product.id as string;
    const res = await app.app.inject({
      method: "POST",
      url: `/v1/products/${id}/check`,
      headers: AUTH,
    });
    expect(res.statusCode).toBe(400);
  });

  it("GET /v1/alerts e /v1/checks respondem vazios no início", async () => {
    const alerts = await app.app.inject({ method: "GET", url: "/v1/alerts", headers: AUTH });
    expect(alerts.statusCode).toBe(200);
    expect(alerts.json().alerts).toEqual([]);
    const checks = await app.app.inject({ method: "GET", url: "/v1/checks", headers: AUTH });
    expect(checks.statusCode).toBe(200);
    expect(checks.json().checks).toEqual([]);
  });
});

describe("API — erros e limites (A8/A10/A20)", () => {
  it("JSON inválido → 400, nunca 500", async () => {
    const res = await app.app.inject({
      method: "POST",
      url: "/v1/products",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: "{json quebrado",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("invalid_json");
  });

  it("payload gigante → 413", async () => {
    const big = "x".repeat(2 * 1024 * 1024);
    const res = await app.app.inject({
      method: "POST",
      url: "/v1/products",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: JSON.stringify({ ...validProduct, name: big }),
    });
    expect(res.statusCode).toBe(413);
  });

  it("chave errada → 401 e erro não vaza detalhe interno", async () => {
    const res = await app.app.inject({
      method: "GET",
      url: "/v1/products",
      headers: { "x-api-key": "chave-errada" },
    });
    expect(res.statusCode).toBe(401);
    expect(JSON.stringify(res.json())).not.toContain("stack");
    expect(JSON.stringify(res.json())).not.toContain("/home/");
  });

  it("headers de segurança presentes em toda resposta", async () => {
    const res = await app.app.inject({ method: "GET", url: "/v1/health" });
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("painel é servido em /panel/", async () => {
    const res = await app.app.inject({ method: "GET", url: "/panel/" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.body).toContain("PREÇO VIGIA");
  });
});

describe("API — rate limiting (B8)", () => {
  it("rajada acima do limite → 429 com Retry-After", async () => {
    const { buildApp } = await import("../src/server.js");
    const { testConfig } = await import("./helpers.js");
    const config = testConfig({ PRECO_RATE_LIMIT_MAX: "3", PRECO_RATE_LIMIT_WINDOW_MS: "60000" });
    const app2 = buildApp({ config, inMemoryDb: true, manualScheduler: true });
    try {
      let lastStatus = 200;
      for (let i = 0; i < 5; i++) {
        const res = await app2.app.inject({ method: "GET", url: "/v1/products", headers: AUTH });
        lastStatus = res.statusCode;
      }
      expect(lastStatus).toBe(429);
      const res = await app2.app.inject({ method: "GET", url: "/v1/products", headers: AUTH });
      expect(res.headers["retry-after"]).toBeDefined();
      expect(res.json().error.code).toBe("rate_limited");
    } finally {
      app2.scheduler.stop();
      await app2.app.close();
      app2.db.close();
    }
  });
});
