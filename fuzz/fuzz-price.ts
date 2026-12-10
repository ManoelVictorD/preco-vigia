// A46 — fuzzing (fast-check) do extrator de preço de HTML (baseline v2.9).
//
// Alvo real: src/price.ts — extractPriceFromHtml/parseBrlPrice processam
// HTML de páginas de concorrente (dado não confiável, buscado na rede)
// com parser próprio (JSON-LD, meta tags, seletor CSS, fallback R$).
// O property falha em exceção inesperada; o contrato documentado é:
// nunca lançar, devolver null ou ExtractedPrice { priceCents: número
// finito positivo, currency "BRL", source em {json-ld, meta, selector,
// fallback} }; parseBrlPrice devolve null ou centavos inteiros dentro
// do teto de sanidade do próprio parser.
//
// Roda só no job `fuzz` (fuzz/vitest.fuzz.config.ts); o `npm test`
// padrão não pega este arquivo (sem sufixo .test).
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { extractPriceFromHtml, parseBrlPrice } from "../src/price.js";

const NUM_RUNS = Number(process.env.FUZZ_RUNS ?? "1000");
const MAX_PRICE_CENTS = 100_000_000_00;
const SOURCES = new Set(["json-ld", "meta", "selector", "fallback"]);

describe("fuzz: extrator de preço (extractPriceFromHtml/parseBrlPrice)", () => {
  it("parseBrlPrice: nunca lança; null ou centavos dentro do teto", () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        const cents = parseBrlPrice(raw);
        expect(cents === null || (Number.isSafeInteger(cents) && cents > 0 && cents <= MAX_PRICE_CENTS)).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("extractPriceFromHtml: nunca lança; null ou ExtractedPrice válido", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (html, selector) => {
        const result = extractPriceFromHtml(html, selector);
        if (result === null) return;
        expect(Number.isFinite(result.priceCents)).toBe(true);
        expect(result.priceCents).toBeGreaterThan(0);
        expect(result.currency).toBe("BRL");
        expect(SOURCES.has(result.source)).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("extractPriceFromHtml: JSON-LD/meta com preço numérico ou texto", () => {
    const jsonLdArb = fc.record({
      price: fc.oneof(fc.double({ noNaN: true, noDefaultInfinity: true }), fc.string()),
      lowPrice: fc.oneof(fc.double({ noNaN: true, noDefaultInfinity: true }), fc.string()),
    });
    fc.assert(
      fc.property(jsonLdArb, fc.string({ minLength: 0, maxLength: 40 }), (ld, extra) => {
        const html =
          `<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script>` +
          `<meta property="product:price:amount" content="${extra.replaceAll('"', "")}"></head>` +
          `<body><span class="preco">R$ 1.234,56</span></body></html>`;
        const result = extractPriceFromHtml(html, ".preco");
        if (result === null) return;
        expect(Number.isFinite(result.priceCents)).toBe(true);
        expect(result.priceCents).toBeGreaterThan(0);
        expect(result.currency).toBe("BRL");
        expect(SOURCES.has(result.source)).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("extractPriceFromHtml: HTML aninhado raso com seletor", () => {
    const tagArb = fc.constantFrom("div", "span", "p", "strong");
    fc.assert(
      fc.property(
        fc.array(tagArb, { minLength: 1, maxLength: 6 }),
        fc.string({ minLength: 0, maxLength: 20 }),
        (tags, text) => {
          let html = "";
          for (const tag of tags) html += `<${tag} class="item">`;
          html += `R$ 99,90 ${text.replaceAll("<", "").replaceAll(">", "")}`;
          for (const tag of [...tags].reverse()) html += `</${tag}>`;
          const result = extractPriceFromHtml(html, ".item");
          if (result === null) return;
          expect(Number.isFinite(result.priceCents)).toBe(true);
          expect(result.priceCents).toBeGreaterThan(0);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
