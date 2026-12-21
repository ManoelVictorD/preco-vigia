import { describe, expect, it } from "vitest";
import { safeFetch } from "../src/fetcher.js";
import { buildWaLink } from "../src/services/checker.js";
import { createMockFetch, fakeLookup, productPage, testConfig } from "./helpers.js";
import { PrecoDb } from "../src/db.js";
import { Checker } from "../src/services/checker.js";

/**
 * Teste adversário (A21): tenta quebrar o vigia — SSRF por formas
 * alternativas de URL, redirect em cadeia, payload hostil e dado sujo.
 * Cada vetor tem que ser bloqueado ou tratado, nunca executado.
 */

describe("Adversário — SSRF por formas alternativas de URL", () => {
  const cases: [string, string][] = [
    ["metadata por IP", "http://169.254.169.254/latest/meta-data/iam/security-credentials/"],
    ["loopback por IP", "http://127.0.0.1:3000/v1/products"],
    ["loopback por nome", "http://localhost:3000/v1/products"],
    ["rede privada", "http://192.168.1.1/admin"],
    ["CGNAT", "http://100.64.0.10/"],
    ["IP decimal", "http://2130706433/"],
    ["IP hexadecimal", "http://0x7f000001/"],
    ["IP octal", "http://0177.0.0.1/"],
    ["IP com porta e usuário", "http://" + "usuario:senha" + "@127.0.0.1/"],
    ["IPv6 loopback", "http://[::1]/"],
    ["IPv6 link-local", "http://[fe80::1]/"],
    ["protocolo file", "file:///etc/passwd"],
    ["protocolo gopher", "gopher://127.0.0.1/"],
    ["URL com @ confuso", "https://" + "loja.exemplo.com" + "@127.0.0.1/"],
  ];

  it.each(cases)("%s → bloqueado", async (_label, url) => {
    const config = testConfig();
    const db = new PrecoDb(":memory:");
    const checker = new Checker({ db, config, fetchImpl: createMockFetch({}), lookup: fakeLookup });
    const product = db.insertProduct(
      {
        name: "Adversário",
        url,
        selector: null,
        targetPriceCents: null,
        dropPercent: 5,
        notifyOnChange: false,
        checkIntervalMinutes: 60,
        webhookUrl: null,
        enabled: true,
      },
      Date.now(),
    );
    const result = await checker.checkProduct(product);
    expect(result.status).toBe("blocked_ssrf");
    expect(result.priceCents).toBeNull();
    db.close();
  });
});

describe("Adversário — redirects e respostas hostis", () => {
  it("redirect em cadeia para IP privado é bloqueado na 2ª volta", async () => {
    const fetchImpl = createMockFetch({
      "https://loja.exemplo.com/produto/1": {
        status: 302,
        body: "",
        location: "https://loja.exemplo.com/intermediario",
      },
      "https://loja.exemplo.com/intermediario": {
        status: 302,
        body: "",
        location: "http://172.16.0.9/secreto",
      },
    });
    await expect(
      safeFetch("https://loja.exemplo.com/produto/1", {
        fetchImpl,
        lookup: fakeLookup,
        timeoutMs: 5000,
      }),
    ).rejects.toThrow(/bloqueado pela proteção SSRF/);
  });

  it("redirect em loop é cortado pelo limite", async () => {
    const fetchImpl = createMockFetch({
      "https://loja.exemplo.com/a": { status: 302, body: "", location: "https://loja.exemplo.com/b" },
      "https://loja.exemplo.com/b": { status: 302, body: "", location: "https://loja.exemplo.com/a" },
    });
    await expect(
      safeFetch("https://loja.exemplo.com/a", { fetchImpl, lookup: fakeLookup, maxRedirects: 3 }),
    ).rejects.toThrow(/redirects demais/);
  });

  it("resposta gigante é cortada pelo teto de tamanho", async () => {
    const bigBody = "x".repeat(2 * 1024 * 1024);
    const fetchImpl = createMockFetch({
      "https://loja.exemplo.com/produto/1": { status: 200, body: bigBody },
    });
    await expect(
      safeFetch("https://loja.exemplo.com/produto/1", {
        fetchImpl,
        lookup: fakeLookup,
        maxBytes: 1_048_576,
      }),
    ).rejects.toThrow(/excede o limite/);
  });

  it("página com HTML quebrado não derruba o extrator", async () => {
    const config = testConfig();
    const db = new PrecoDb(":memory:");
    const checker = new Checker({
      db,
      config,
      fetchImpl: createMockFetch({
        "https://loja.exemplo.com/robots.txt": { status: 404, body: "" },
        "https://loja.exemplo.com/produto/1": {
          status: 200,
          body: "<html><body><div><span>R$ 10,00<div>sem fechar",
        },
      }),
      lookup: fakeLookup,
    });
    const product = db.insertProduct(
      {
        name: "Quebrado",
        url: "https://loja.exemplo.com/produto/1",
        selector: null,
        targetPriceCents: null,
        dropPercent: 5,
        notifyOnChange: false,
        checkIntervalMinutes: 60,
        webhookUrl: null,
        enabled: true,
      },
      Date.now(),
    );
    const result = await checker.checkProduct(product);
    expect(result.status).toBe("ok");
    expect(result.priceCents).toBe(1000);
    db.close();
  });
});

describe("Adversário — dado sujo e injeção", () => {
  it("nome com <script> é armazenado como texto e devolvido como JSON (sem execução)", async () => {
    const { buildTestApp, AUTH } = await import("./helpers.js");
    const app = buildTestApp();
    try {
      const res = await app.app.inject({
        method: "POST",
        url: "/v1/products",
        headers: { ...AUTH, "content-type": "application/json" },
        payload: {
          name: "<script>alert(1)</script>",
          url: "https://loja.exemplo.com/produto/1",
        },
      });
      expect(res.statusCode).toBe(201);
      expect(res.json().product.name).toBe("<script>alert(1)</script>");
      // A resposta é JSON (content-type json) — o navegador não executa.
      expect(res.headers["content-type"]).toContain("application/json");
    } finally {
      app.scheduler.stop();
      await app.app.close();
      app.db.close();
    }
  });

  it("seletor malicioso não executa nada (é só texto)", async () => {
    const config = testConfig();
    const db = new PrecoDb(":memory:");
    const checker = new Checker({
      db,
      config,
      fetchImpl: createMockFetch({
        "https://loja.exemplo.com/robots.txt": { status: 404, body: "" },
        "https://loja.exemplo.com/produto/1": { status: 200, body: productPage("99,90") },
      }),
      lookup: fakeLookup,
    });
    const product = db.insertProduct(
      {
        name: "Seletor",
        url: "https://loja.exemplo.com/produto/1",
        selector: "x\"; process.exit(1); //",
        targetPriceCents: null,
        dropPercent: 5,
        notifyOnChange: false,
        checkIntervalMinutes: 60,
        webhookUrl: null,
        enabled: true,
      },
      Date.now(),
    );
    const result = await checker.checkProduct(product);
    // Seletor inválido → cai no fallback (JSON-LD tem prioridade de qualquer forma).
    expect(result.status).toBe("ok");
    expect(result.priceCents).toBe(9990);
    db.close();
  });
});

describe("Adversário — link wa.me", () => {
  it("monta link wa.me com mensagem codificada (sem quebrar a URL)", () => {
    const link = buildWaLink("5511999999999", "Preço Vigia: Fone & Cia caiu de R$ 100,00 para R$ 90,00 — https://loja.exemplo.com/?a=1&b=2");
    expect(link.startsWith("https://wa.me/5511999999999?text=")).toBe(true);
    expect(link).not.toContain(" ");
    expect(link).toContain("Fone%20%26%20Cia");
  });
});
