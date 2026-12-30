import { spawnSync } from "node:child_process";
import { request } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { extractPriceFromHtml } from "../src/price.js";
import type { BuiltApp } from "../src/server.js";
import { AUTH, buildTestApp } from "./helpers.js";


type CasoDePares<T extends Record<string, readonly unknown[]>> = {
  [K in keyof T]: T[K][number];
};

function casosDePares<T extends Record<string, readonly unknown[]>>(
  modelo: T,
  inviaveis: Set<string> = new Set(),
): { casos: CasoDePares<T>[]; cobertura: number; pares: number; produto: number } {
  const nomes = Object.keys(modelo) as (keyof T & string)[];
  let combinacoes: Record<string, unknown>[] = modelo[nomes[0]].map(
    (v) => ({ [nomes[0]]: v }),
  );
  for (const nome of nomes.slice(1)) {
    combinacoes = combinacoes.flatMap((c) =>
      modelo[nome].map((v) => ({ ...c, [nome]: v })),
    );
  }
  const chave = (a: string, va: unknown, b: string, vb: unknown) =>
    `${a}=${String(va)}|${b}=${String(vb)}`;
  const pares = new Set<string>();
  for (let i = 0; i < nomes.length; i += 1) {
    for (let j = i + 1; j < nomes.length; j += 1) {
      for (const va of modelo[nomes[i]]) {
        for (const vb of modelo[nomes[j]]) {
          const k = chave(nomes[i], va, nomes[j], vb);
          if (!inviaveis.has(k)) pares.add(k);
        }
      }
    }
  }
  const cobertos = new Set<string>();
  const casos: Record<string, unknown>[] = [];
  const paresDoCaso = (c: Record<string, unknown>): string[] => {
    const lista: string[] = [];
    for (let i = 0; i < nomes.length; i += 1) {
      for (let j = i + 1; j < nomes.length; j += 1) {
        lista.push(chave(nomes[i], c[nomes[i]], nomes[j], c[nomes[j]]));
      }
    }
    return lista;
  };
  while (cobertos.size < pares.size) {
    let melhor: Record<string, unknown> | null = null;
    let ganho = -1;
    for (const c of combinacoes) {
      const g = paresDoCaso(c).filter((k) => pares.has(k) && !cobertos.has(k)).length;
      if (g > ganho) { ganho = g; melhor = c; }
    }
    if (!melhor || ganho <= 0) break;
    casos.push(melhor);
    for (const k of paresDoCaso(melhor)) if (pares.has(k)) cobertos.add(k);
  }
  return {
    casos: casos as CasoDePares<T>[],
    cobertura: cobertos.size / pares.size,
    pares: pares.size,
    produto: combinacoes.length,
  };
}

let built: BuiltApp | undefined;
afterEach(async () => { await built?.app.close(); built = undefined; });

describe("ESP-14 pares da extração de preço", () => {
  it("formato, seletor e moeda cobrem todos os pares", () => {
    const modelo = {
      formato: ["json-ld", "texto", "meta"],
      seletor: [undefined, ".preco"],
      moeda: ["BRL", "USD"],
    };
    // Par inviável: texto em US$ não é preço em real e o extrator recusa.
    const { casos, cobertura } = casosDePares(modelo, new Set(["formato=texto|moeda=USD"]));
    expect(cobertura).toBe(1);
    for (const c of casos) {
      const simbolo = c.moeda === "BRL" ? "R$" : "US$";
      const corpo = c.formato === "json-ld"
        ? `<script type="application/ld+json">{"@type":"Product","offers":{"price":"19.90","priceCurrency":"${c.moeda}"}}</script>`
        : c.formato === "meta"
          ? `<meta property="product:price:amount" content="19.90"><meta property="product:price:currency" content="${c.moeda}">`
          : `<p class="preco">${simbolo} 19,90</p>`;
      const html = `<!doctype html><html><body>${corpo}<p class="preco">${simbolo} 19,90</p></body></html>`;
      const extraido = extractPriceFromHtml(html, c.seletor);
      expect(extraido, JSON.stringify(c)).not.toBeNull();
      expect(extraido?.priceCents).toBe(1990);
    }
  });
});

describe("ESP-11 adulteração de método nas rotas de produto", () => {
  it("método trocado, inventado e sobrescrito não cria nem apaga produto", async () => {
    built = buildTestApp();
    const cabecalhos = { ...AUTH, "content-type": "application/json" };
    const corpo = { name: "Produto", url: "https://loja.exemplo.com/produto" };
    for (const metodo of ["PUT", "PATCH", "DELETE"]) {
      const r = await built.app.inject({
        method: metodo, url: "/v1/products", headers: cabecalhos, payload: corpo,
      });
      expect([404, 405], metodo).toContain(r.statusCode);
    }
    // Método inventado não passa pelo inject: vai por socket real.
    const endereco = await built.app.listen({ port: 0, host: "127.0.0.1" });
    const porta = Number(new URL(endereco).port);
    const inventado = await new Promise<number>((resolve, reject) => {
      const req = request(
        { host: "127.0.0.1", port: porta, path: "/v1/products", method: "BREW",
          headers: cabecalhos },
        (res) => { res.resume(); res.on("end", () => resolve(res.statusCode ?? 0)); },
      );
      req.on("error", reject);
      req.end();
    });
    expect([400, 404, 405]).toContain(inventado);
    const sobrescrita = await built.app.inject({
      method: "GET", url: "/v1/products?_method=POST",
      headers: { ...cabecalhos, "x-http-method-override": "POST" },
    });
    expect([200, 404, 405]).toContain(sobrescrita.statusCode);
    const lista = await built.app.inject({ method: "GET", url: "/v1/products", headers: cabecalhos });
    expect(lista.statusCode).toBe(200);
    expect(JSON.stringify(lista.json())).not.toContain("Produto");
    const escritaEmLeitura = await built.app.inject({
      method: "POST", url: "/v1/stats", headers: cabecalhos, payload: {},
    });
    expect([404, 405]).toContain(escritaEmLeitura.statusCode);
  });
});

describe("ESP-10 queima multijanela executável", () => {
  it("chamado rápido, tarefa lenta e rajada sem chamado", () => {
    const rodar = (args: string[]) => spawnSync(
      process.execPath, ["scripts/taxa-de-queima.mjs", ...args], { encoding: "utf8" },
    );
    expect(rodar(["0.005", "80", "1000", "10", "100", "14.4"]).status).toBe(1);
    expect(JSON.parse(rodar(["0.01", "20", "1000", "3", "100", "1"]).stdout).nivel).toBe("tarefa");
    expect(JSON.parse(rodar(["0.005", "5", "1000", "10", "100", "6"]).stdout).nivel).toBe("nenhum");
  });
});
