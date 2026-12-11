import { describe, expect, it } from "vitest";
import { extractPriceFromHtml, formatBrl, parseBrlPrice } from "../src/price.js";

describe("parseBrlPrice — formatos brasileiros", () => {
  it.each([
    ["R$ 1.234,56", 123456],
    ["1.234,56", 123456],
    ["1234,56", 123456],
    ["R$ 99,90", 9990],
    ["99.90", 9990],
    ["R$ 199", 19900],
    ["R$ 1.234.567,89", 123456789],
    ["  R$ 49,90  ", 4990],
    ["R$\u00a01.299,00", 129900],
  ])("%s → %i centavos", (input, expected) => {
    expect(parseBrlPrice(input)).toBe(expected);
  });

  it("rejeita texto sem número, zero e negativo", () => {
    expect(parseBrlPrice("sem preço")).toBeNull();
    expect(parseBrlPrice("")).toBeNull();
    expect(parseBrlPrice("R$ 0,00")).toBeNull();
    expect(parseBrlPrice("R$ -10,00")).toBeNull();
  });
});

describe("formatBrl", () => {
  it("formata centavos em R$ pt-BR", () => {
    expect(formatBrl(19990)).toContain("199,90");
    expect(formatBrl(100)).toContain("1,00");
  });
});

describe("extractPriceFromHtml", () => {
  it("extrai do JSON-LD (oferta)", () => {
    const html = `<!doctype html><html><head>
      <script type="application/ld+json">{"@type":"Product","offers":{"@type":"Offer","price":"249.90","priceCurrency":"BRL"}}</script>
      </head><body><p>R$ 299,90</p></body></html>`;
    // JSON-LD tem prioridade sobre o texto da página.
    expect(extractPriceFromHtml(html)).toEqual(
      expect.objectContaining({ priceCents: 24990, source: "json-ld" }),
    );
  });

  it("extrai lowPrice de AggregateOffer", () => {
    const html = `<script type="application/ld+json">{"@type":"Product","offers":{"@type":"AggregateOffer","lowPrice":"179.9","highPrice":"219.9"}}</script>`;
    expect(extractPriceFromHtml(html)?.priceCents).toBe(17990);
  });

  it("ignora JSON-LD malformado e usa o próximo bloco", () => {
    const html = `<script type="application/ld+json">{não é json</script>
      <script type="application/ld+json">{"@type":"Product","offers":{"price":89.9}}</script>`;
    expect(extractPriceFromHtml(html)?.priceCents).toBe(8990);
  });

  it("extrai da meta product:price:amount", () => {
    const html = `<html><head>
      <meta property="product:price:amount" content="349.90">
      <meta property="product:price:currency" content="BRL">
      </head><body><p>sem preço visível</p></body></html>`;
    expect(extractPriceFromHtml(html)).toEqual(
      expect.objectContaining({ priceCents: 34990, source: "meta" }),
    );
  });

  it("extrai pelo seletor CSS (#id, .classe, [atributo])", () => {
    const html = `<html><body>
      <div class="outro">R$ 999,99</div>
      <span id="preco">R$ 159,90</span>
      <div class="caixa"><div class="preco-venda">R$ 139,90</div></div>
      <span data-preco="129,90">ver preço</span>
      </body></html>`;
    expect(extractPriceFromHtml(html, "#preco")?.priceCents).toBe(15990);
    expect(extractPriceFromHtml(html, ".preco-venda")?.priceCents).toBe(13990);
    expect(extractPriceFromHtml(html, "[data-preco]")?.priceCents).toBe(12990);
    expect(extractPriceFromHtml(html, "div .preco-venda")?.priceCents).toBe(13990);
  });

  it("fallback: pega o valor R$ mais frequente no texto", () => {
    const html = `<html><body>
      <p>De R$ 299,90 por R$ 199,90</p>
      <p>Parcele em 3x de R$ 66,63 — total R$ 199,90</p>
      </body></html>`;
    expect(extractPriceFromHtml(html)).toEqual(
      expect.objectContaining({ priceCents: 19990, source: "fallback" }),
    );
  });

  it("retorna null quando não há preço nenhum", () => {
    expect(extractPriceFromHtml("<html><body><p>produto esgotado</p></body></html>")).toBeNull();
    expect(extractPriceFromHtml("")).toBeNull();
  });

  // A21 11/12/2026 — entrada hostil não pode estourar a pilha: JSON.parse
  // aceita JSON-LD aninhado em 100 mil níveis e HTML com milhares de
  // elementos aninhados; a extração tem que degradar sem lançar RangeError.
  it("não estoura a pilha com JSON-LD profundamente aninhado", () => {
    let nested = '{"price": 79.9}';
    for (let i = 0; i < 5000; i++) nested = `{"a":${nested}}`;
    const html = `<script type="application/ld+json">${nested}</script>`;
    expect(() => extractPriceFromHtml(html)).not.toThrow();
    // Acima do teto de profundidade, o preço profundo não é alcançado.
    expect(extractPriceFromHtml(html)).toBeNull();
  });

  it("extrai o preço de JSON-LD aninhado dentro do teto", () => {
    let nested = '{"price": 79.9}';
    for (let i = 0; i < 10; i++) nested = `{"a":${nested}}`;
    const html = `<script type="application/ld+json">${nested}</script>`;
    expect(extractPriceFromHtml(html)?.priceCents).toBe(7990);
  });

  it("não estoura a pilha com HTML profundamente aninhado", () => {
    const open = "<div>".repeat(20000);
    const close = "</div>".repeat(20000);
    const html = `<html><body>${open}<p>R$ 123,45</p>${close}</body></html>`;
    expect(() => extractPriceFromHtml(html)).not.toThrow();
    expect(extractPriceFromHtml(html)?.priceCents).toBe(12345);
    expect(extractPriceFromHtml(html, "p")?.priceCents).toBe(12345);
  });
});
