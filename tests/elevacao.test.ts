// elevacao.test.ts — onda 2 (16/12/2026): painel sem innerHTML,
// snapshot de preço, performance do parser. Frescor N/A: sem dataset
// versionado — preços são coletados ao vivo por produto do usuário.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatBrl, parseBrlPrice } from "../src/price.js";

describe("elevação onda 2", () => {
  it("painel sem innerHTML", () => {
    expect(readFileSync("src/panel/app.js", "utf8")).not.toContain("innerHTML");
  });
  it("regressão 17/12: check-line não cria coluna implícita no mobile (form cortado)", () => {
    const css = readFileSync("src/panel/styles.css", "utf8");
    const media = css.slice(css.indexOf("@media (max-width: 900px)"));
    expect(media).toContain(".check-line { grid-column: span 1; }");
    expect(css).toContain(".field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }");
  });
  it("snapshot determinístico de preço", () => {
    expect({ centavos: parseBrlPrice("R$ 1.234,56"), texto: formatBrl(123456),
      negativo: parseBrlPrice("-10,00") }).toMatchSnapshot();
  });
  it("regressão AUD-09 17/12: contraste AA do painel (axe serious color-contrast)", () => {
    const css = readFileSync("src/panel/styles.css", "utf8");
    // branco sobre --rosa e --texto-suave sobre --cinza precisam de >= 4,5:1
    expect(css).toContain("--rosa: #e11d48");
    expect(css).toContain("--texto-suave: #5f5f68");
    expect(css).not.toContain("#f43f5e");
    expect(css).not.toContain("#71717a");
  });
  it("performance: 10000 parses bem abaixo de 2s", () => {
    const t0 = performance.now();
    for (let i = 0; i < 10000; i++) parseBrlPrice("R$ 1.234,56");
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
