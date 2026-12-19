// Regressao 2026-12-19: o lint do CI reprovou com "__ENV is not defined"
// em tests/carga.k6.js, porque o ESLint nao conhecia a global do runtime
// k6. A correcao declara a global somente para arquivos .k6.js.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("regressao lint k6 2026-12-19", () => {
  it("eslint declara __ENV como global readonly apenas para .k6.js", () => {
    const config = readFileSync(new URL("../eslint.config.js", import.meta.url), "utf8");
    expect(config).toContain('files: ["tests/**/*.k6.js"]');
    expect(config).toContain('__ENV: "readonly"');
  });
});
