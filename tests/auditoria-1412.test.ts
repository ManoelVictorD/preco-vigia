import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { PrecoDb } from "../src/db.js";
import { Checker } from "../src/services/checker.js";
import { createPinnedLookup, resolvePublicUrl } from "../src/ssrf.js";
import { AUTH, buildTestApp, fakeLookup, productPage, testConfig } from "./helpers.js";

/**
 * Regressões da auditoria quíntupla 14/12/2026 (bloco D, A69):
 * DNS pinning anti-rebinding, webhook sem downgrade https->http,
 * bind padrão loopback e /openapi.json atrás da chave.
 */

describe("DNS pinning (catálogo 6)", () => {
  it("resolve uma vez e o lookup pinado só devolve o IP validado, mesmo se o DNS mudar", async () => {
    let calls = 0;
    const rebindingLookup = async () => {
      calls += 1;
      // 1ª resposta pública (checagem); se houvesse 2ª resolução, seria privada.
      return calls === 1
        ? [{ address: "93.184.216.34", family: 4 }]
        : [{ address: "169.254.169.254", family: 4 }];
    };
    const resolved = await resolvePublicUrl(
      "https://loja.exemplo.com/produto/1",
      rebindingLookup,
    );
    expect(calls).toBe(1);
    expect(resolved.addresses).toEqual([{ address: "93.184.216.34", family: 4 }]);

    const pinned = createPinnedLookup("loja.exemplo.com", resolved.addresses);
    const all = await new Promise<unknown>((resolve, reject) => {
      pinned("loja.exemplo.com", { all: true }, ((err: Error | null, addrs: unknown) =>
        err ? reject(err) : resolve(addrs)) as never);
    });
    expect(all).toEqual([{ address: "93.184.216.34", family: 4 }]);
    // A conexão nunca re-resolve: o DNS atacante não é consultado de novo.
    expect(calls).toBe(1);
  });

  it("lookup pinado recusa hostname não validado e endereço privado", async () => {
    const pinned = createPinnedLookup("loja.exemplo.com", [
      { address: "10.0.0.5", family: 4 },
    ]);
    const erroOutroHost = await new Promise<Error | null>((resolve) => {
      pinned("outro.exemplo.com", { all: true }, ((err: Error | null) =>
        resolve(err)) as never);
    });
    expect(erroOutroHost).toBeInstanceOf(Error);
    const erroPrivado = await new Promise<Error | null>((resolve) => {
      pinned("loja.exemplo.com", { all: true }, ((err: Error | null) =>
        resolve(err)) as never);
    });
    expect(erroPrivado).toBeInstanceOf(Error);
  });
});

describe("webhook sem downgrade https->http (catálogo 6/30)", () => {
  it("redirect para http nunca recebe o POST e o alerta fica failed", async () => {
    const chamadas: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      chamadas.push(url);
      if (url === "https://webhook.exemplo.com/alertas") {
        return new Response("", {
          status: 302,
          headers: { location: "http://webhook.exemplo.com/alertas" },
        });
      }
      if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
      return new Response(productPage("179,90"), { status: 200 });
    }) as typeof fetch;
    const config = testConfig();
    const db = new PrecoDb(":memory:");
    const checker = new Checker({ db, config, fetchImpl, lookup: fakeLookup });
    const product = db.insertProduct(
      {
        name: "Fone X200",
        url: "https://loja.exemplo.com/produto/fone-x200",
        selector: null,
        targetPriceCents: 19900,
        dropPercent: 5,
        notifyOnChange: false,
        checkIntervalMinutes: 60,
        webhookUrl: "https://webhook.exemplo.com/alertas",
        enabled: true,
      },
      Date.now(),
    );
    db.insertPricePoint({
      productId: product.id,
      priceCents: 24990,
      status: "ok",
      source: "json-ld",
      detail: null,
      checkedAt: Date.now() - 1000,
    });
    const result = await checker.checkProduct(product);
    expect(chamadas).not.toContain("http://webhook.exemplo.com/alertas");
    expect(result.alerts.length).toBeGreaterThan(0);
    expect(result.alerts.every((a) => a.delivery_status === "failed")).toBe(true);
  });
});

describe("bind padrão e openapi (A55/A8)", () => {
  it("HOST padrão é 127.0.0.1 (expor exige HOST explícito)", () => {
    const config = loadConfig({
      PRECO_API_KEY: "chave-de-teste-1234567890",
      PRECO_DB_PATH: ":memory:",
    });
    expect(config.host).toBe("127.0.0.1");
  });

  it("/openapi.json exige X-Api-Key", async () => {
    const built = buildTestApp();
    try {
      const semChave = await built.app.inject({ method: "GET", url: "/openapi.json" });
      expect(semChave.statusCode).toBe(401);
      const comChave = await built.app.inject({
        method: "GET",
        url: "/openapi.json",
        headers: AUTH,
      });
      expect(comChave.statusCode).toBe(200);
    } finally {
      built.scheduler.stop();
      await built.app.close();
      built.db.close();
    }
  });
});
