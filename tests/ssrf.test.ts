import { describe, expect, it } from "vitest";
import {
  assertPublicUrl,
  isPublicIp,
  normalizeNumericIp,
  SsrfBlockedError,
} from "../src/ssrf.js";

describe("isPublicIp", () => {
  it.each([
    "8.8.8.8",
    "93.184.216.34",
    "2001:4860:4860::8888",
  ])("aceita IP público %s", (ip) => {
    expect(isPublicIp(ip)).toBe(true);
  });

  it.each([
    "127.0.0.1",
    "10.0.0.5",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "192.0.2.1",
    "198.51.100.1",
    "203.0.113.1",
    "::1",
    "fe80::1",
    "fc00::1",
    "fd00::1",
    "ff02::1",
    "2001:db8::1",
  ])("bloqueia IP não público %s", (ip) => {
    expect(isPublicIp(ip)).toBe(false);
  });

  // A21 11/12/2026 — IPv4 embutido em IPv6 (bypass provado ao vivo:
  // isPublicIp devolvia true e net.connect em ::ffff:127.0.0.1 conecta).
  it.each([
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:7f00:0001",
    "0:0:0:0:0:ffff:127.0.0.1",
    "0:0:0:0:0:ffff:7f00:1",
    "::ffff:a9fe:a9fe", // 169.254.169.254 (metadata)
    "::ffff:0a00:0001", // 10.0.0.1
    "::ffff:c0a8:0101", // 192.168.1.1
    "::127.0.0.1", // forma compatível ::/96 (depreciada)
    "2002:7f00:1::", // 6to4 com 127.0.0.1 embutido
    "2001:0000::1", // Teredo
  ])("bloqueia IPv4 embutido em IPv6 %s", (ip) => {
    expect(isPublicIp(ip)).toBe(false);
  });

  it("aceita IPv4 público embutido em IPv6 (::ffff:808:808 = 8.8.8.8)", () => {
    expect(isPublicIp("::ffff:808:808")).toBe(true);
    expect(isPublicIp("::ffff:5db8:d822")).toBe(true); // 93.184.216.34
  });
});

describe("normalizeNumericIp — formas numéricas de IP", () => {
  it("decimal 2130706433 = 127.0.0.1", () => {
    expect(normalizeNumericIp("2130706433")).toBe("127.0.0.1");
  });
  it("hexadecimal 0x7f000001 = 127.0.0.1", () => {
    expect(normalizeNumericIp("0x7f000001")).toBe("127.0.0.1");
  });
  it("octal 0177.0.0.1 = 127.0.0.1", () => {
    expect(normalizeNumericIp("0177.0.0.1")).toBe("127.0.0.1");
  });
  it("hostname normal não é IP numérico", () => {
    expect(normalizeNumericIp("loja.exemplo.com")).toBeNull();
    expect(normalizeNumericIp("exemplo123.com")).toBeNull();
  });
});

describe("assertPublicUrl", () => {
  const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];
  const privateLookup = async () => [{ address: "10.0.0.9", family: 4 }];

  it("aceita URL pública com DNS público", async () => {
    const url = await assertPublicUrl("https://loja.exemplo.com.br/produto/1", publicLookup);
    expect(url.hostname).toBe("loja.exemplo.com.br");
  });

  it("bloqueia IP literal privado e metadata", async () => {
    await expect(assertPublicUrl("http://169.254.169.254/latest/meta-data/", publicLookup)).rejects.toBeInstanceOf(
      SsrfBlockedError,
    );
    await expect(assertPublicUrl("http://127.0.0.1/admin", publicLookup)).rejects.toBeInstanceOf(
      SsrfBlockedError,
    );
    await expect(assertPublicUrl("http://10.1.2.3:8080/", publicLookup)).rejects.toBeInstanceOf(
      SsrfBlockedError,
    );
    await expect(assertPublicUrl("http://192.168.0.1/", publicLookup)).rejects.toBeInstanceOf(
      SsrfBlockedError,
    );
  });

  it("bloqueia hostname que resolve para IP privado", async () => {
    await expect(
      assertPublicUrl("https://interno.exemplo.com/", privateLookup),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("bloqueia localhost, credencial embutida e protocolo não-http", async () => {
    await expect(assertPublicUrl("http://localhost:3000/", publicLookup)).rejects.toBeInstanceOf(
      SsrfBlockedError,
    );
    await expect(
      assertPublicUrl("https://" + "user:senha" + "@loja.exemplo.com/", publicLookup),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
    await expect(assertPublicUrl("file:///etc/passwd", publicLookup)).rejects.toBeInstanceOf(
      SsrfBlockedError,
    );
    await expect(assertPublicUrl("gopher://loja.exemplo.com/", publicLookup)).rejects.toBeInstanceOf(
      SsrfBlockedError,
    );
  });

  it("bloqueia IP em forma decimal e hexadecimal", async () => {
    await expect(assertPublicUrl("http://2130706433/", publicLookup)).rejects.toBeInstanceOf(
      SsrfBlockedError,
    );
    await expect(assertPublicUrl("http://0x7f000001/", publicLookup)).rejects.toBeInstanceOf(
      SsrfBlockedError,
    );
    await expect(assertPublicUrl("http://0177.0.0.1/", publicLookup)).rejects.toBeInstanceOf(
      SsrfBlockedError,
    );
  });

  // A21 11/12/2026 — URL literal com IPv4 mapeado em IPv6.
  it("bloqueia URL com IPv4 mapeado em IPv6 (::ffff:127.0.0.1 e metadata)", async () => {
    await expect(
      assertPublicUrl("http://[::ffff:127.0.0.1]/", publicLookup),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
    await expect(
      assertPublicUrl("http://[::ffff:7f00:1]/", publicLookup),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
    await expect(
      assertPublicUrl("http://[::ffff:a9fe:a9fe]/latest/meta-data/", publicLookup),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("bloqueia hostname que resolve para IPv4 mapeado em IPv6", async () => {
    const mappedLookup = async () => [{ address: "::ffff:127.0.0.1", family: 6 }];
    await expect(
      assertPublicUrl("https://alvo.exemplo.com/", mappedLookup),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("bloqueia URL inválida e hostname sem resolução", async () => {
    await expect(assertPublicUrl("não é url", publicLookup)).rejects.toBeInstanceOf(SsrfBlockedError);
    await expect(
      assertPublicUrl("https://inexistente.exemplo/", async () => {
        throw new Error("ENOTFOUND");
      }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("bloqueia quando o DNS não responde dentro do prazo (sem travar)", async () => {
    // Regressão do CI 08/12: o dns.lookup sem prazo travava a checagem
    // (runner com DNS lento) e o teste estourava o timeout de 15 s.
    const lookupLento = () =>
      new Promise<{ address: string; family: number }[]>(() => undefined);
    const inicio = Date.now();
    await expect(
      assertPublicUrl("https://loja.exemplo.com/produto/1", lookupLento, 50),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
    expect(Date.now() - inicio).toBeLessThan(5_000);
  });

  it("aceita quando o DNS responde antes do prazo", async () => {
    const lookupDevagar = async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return [{ address: "93.184.216.34", family: 4 }];
    };
    const url = await assertPublicUrl(
      "https://loja.exemplo.com/produto/1",
      lookupDevagar,
      5_000,
    );
    expect(url.hostname).toBe("loja.exemplo.com");
  });

  it("não deixa rejeição não tratada quando o DNS lento falha depois do prazo", async () => {
    const lookupQueFalhaTarde = async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      throw new Error("ENOTFOUND tardio");
    };
    await expect(
      assertPublicUrl("https://loja.exemplo.com/produto/1", lookupQueFalhaTarde, 20),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
    // Aguarda a rejeição tardia acontecer: não pode virar unhandledRejection.
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
});
