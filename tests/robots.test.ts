import { describe, expect, it } from "vitest";
import { isPathAllowed, parseRobotsTxt, RobotsChecker, USER_AGENT } from "../src/robots.js";

describe("parseRobotsTxt", () => {
  it("separa grupos por user-agent e lê Allow/Disallow", () => {
    const groups = parseRobotsTxt(
      "User-agent: *\nDisallow: /admin/\nAllow: /admin/publico\n\nUser-agent: preco-vigia\nDisallow: /produto/\n",
    );
    expect(groups).toHaveLength(2);
    expect(groups[0].agents).toEqual(["*"]);
    expect(groups[0].rules).toEqual([
      { pattern: "/admin/", allow: false },
      { pattern: "/admin/publico", allow: true },
    ]);
    expect(groups[1].agents).toEqual(["preco-vigia"]);
  });

  it("Disallow vazio = permite tudo", () => {
    const groups = parseRobotsTxt("User-agent: *\nDisallow:\n");
    expect(groups[0].rules).toEqual([]);
  });
});

describe("isPathAllowed", () => {
  // Fixture só com o grupo `*` — para testar as regras de matching.
  const robotsWildcard = `User-agent: *
Disallow: /admin/
Disallow: /produto/
Allow: /produto/publico
Disallow: /*?ordem=
Disallow: /privado/*.pdf$
`;

  // Fixture com grupo específico — para testar a precedência do grupo.
  const robotsSpecific = `User-agent: *
Disallow: /produto/

User-agent: preco-vigia
Disallow: /só-vigia/
`;

  it("permite caminho sem regra", () => {
    expect(isPathAllowed(robotsWildcard, USER_AGENT, "/ofertas/1")).toBe(true);
  });

  it("bloqueia caminho sob Disallow", () => {
    expect(isPathAllowed(robotsWildcard, USER_AGENT, "/produto/123")).toBe(false);
    expect(isPathAllowed(robotsWildcard, USER_AGENT, "/admin/painel")).toBe(false);
  });

  it("regra mais longa vence: Allow específico libera dentro de Disallow", () => {
    expect(isPathAllowed(robotsWildcard, USER_AGENT, "/produto/publico")).toBe(true);
  });

  it("suporta wildcard * e âncora $", () => {
    expect(isPathAllowed(robotsWildcard, USER_AGENT, "/lista?ordem=preco")).toBe(false);
    expect(isPathAllowed(robotsWildcard, USER_AGENT, "/lista?outro=1")).toBe(true);
    expect(isPathAllowed(robotsWildcard, USER_AGENT, "/privado/doc.pdf")).toBe(false);
    expect(isPathAllowed(robotsWildcard, USER_AGENT, "/privado/doc.pdf/extra")).toBe(true);
  });

  it("grupo do user-agent específico vale mais que o * (e só ele vale)", () => {
    // Para o preco-vigia só vale o grupo dele: /produto/ NÃO é bloqueado
    // por ele, mas /só-vigia/ é.
    expect(isPathAllowed(robotsSpecific, USER_AGENT, "/produto/123")).toBe(true);
    expect(isPathAllowed(robotsSpecific, USER_AGENT, "/só-vigia/1")).toBe(false);
    // Para outro bot só vale o `*`: o inverso.
    expect(isPathAllowed(robotsSpecific, "outro-bot", "/produto/123")).toBe(false);
    expect(isPathAllowed(robotsSpecific, "outro-bot", "/só-vigia/1")).toBe(true);
  });

  it("sem grupo correspondente = permitido", () => {
    expect(isPathAllowed("User-agent: googlebot\nDisallow: /\n", USER_AGENT, "/qualquer")).toBe(true);
  });
});

describe("RobotsChecker", () => {
  it("bloqueia quando o robots.txt proíbe e permite quando não há robots.txt", async () => {
    const fetchImpl = (async (url: string) => {
      if (url === "https://loja.exemplo.com/robots.txt") {
        return { status: 200, text: async () => "User-agent: *\nDisallow: /produto/\n" };
      }
      return { status: 404, text: async () => "" };
    }) as never;
    const checker = new RobotsChecker(fetchImpl, 60_000);
    expect(await checker.isAllowed(new URL("https://loja.exemplo.com/produto/1"))).toBe(false);
    expect(await checker.isAllowed(new URL("https://loja.exemplo.com/ofertas/1"))).toBe(true);
    // Origem sem robots.txt (404) = permitido.
    expect(await checker.isAllowed(new URL("https://outra.exemplo.com/produto/1"))).toBe(true);
  });

  it("falha de rede no robots.txt = permitido (não derruba a checagem)", async () => {
    const fetchImpl = (async () => {
      throw new Error("rede fora do ar");
    }) as never;
    const checker = new RobotsChecker(fetchImpl, 60_000);
    expect(await checker.isAllowed(new URL("https://loja.exemplo.com/produto/1"))).toBe(true);
  });

  it("passa o sinal de abort ao buscar o robots.txt (timeout funciona)", async () => {
    // Regressão 08/12: o AbortController era criado mas o sinal nunca ia
    // junto — o timeout de 5 s não interrompia nada e a origem lenta
    // travava a checagem.
    let sinalRecebido: AbortSignal | undefined;
    const fetchImpl = (async (_url: string, init?: { signal?: AbortSignal }) => {
      sinalRecebido = init?.signal;
      return { status: 404, text: async () => "" };
    }) as never;
    const checker = new RobotsChecker(fetchImpl, 60_000);
    expect(await checker.isAllowed(new URL("https://loja.exemplo.com/produto/1"))).toBe(true);
    expect(sinalRecebido).toBeInstanceOf(AbortSignal);
  });
});
