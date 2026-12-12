import { describe, expect, it } from "vitest";
import { isPublicIp } from "../src/ssrf.js";
import { extractPriceFromHtml } from "../src/price.js";

describe("auditoria 12/12 — SSRF IPv6", () => {
  it("bloqueia formas traduzidas e faixas reservadas", () => {
    expect(isPublicIp("64:ff9b::7f00:1")).toBe(false);
    expect(isPublicIp("64:ff9b:1::a9fe:a9fe")).toBe(false);
    expect(isPublicIp("::ffff:0:7f00:1")).toBe(false);
    expect(isPublicIp("2001:2::1")).toBe(false);
    expect(isPublicIp("3fff::1")).toBe(false);
    expect(isPublicIp("5f00::1")).toBe(false);
    expect(isPublicIp("fec0::1")).toBe(false);
    expect(isPublicIp("2606:4700:4700::1111")).toBe(true);
  });
});

describe("auditoria 12/12 — parser de preço", () => {
  it("HTML malformado gigante não trava (sem quadrático)", () => {
    const html = "<a ".repeat(40000);
    const started = Date.now();
    extractPriceFromHtml(html);
    expect(Date.now() - started).toBeLessThan(500);
  });
});
