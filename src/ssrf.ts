import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Proteção contra SSRF (B10) — central no preco-vigia: o usuário cadastra
 * URLs de concorrentes e o servidor as busca. Antes de qualquer fetch, o
 * destino tem que provar que é público.
 *
 * Bloqueia: loopback, rede privada (RFC 1918), link-local (169.254/16 — onde
 * vive o metadata endpoint das nuvens), CGNAT (100.64/10), documentação
 * (TEST-NET), multicast, reservado e IPv6 local/ULA/link-local. Também
 * bloqueia formas numéricas de IP (decimal `2130706433`, hexadecimal
 * `0x7f000001`, octal `0177.0.0.1`) que contornariam uma checagem ingênua.
 *
 * DNS pinning (auditoria 14/12/2026, catálogo 6): a resolução acontece UMA
 * vez em `resolvePublicUrl` e a conexão usa `createPinnedLookup`, que só
 * devolve os IPs já validados por `isPublicIp` — um DNS com TTL 0 que muda
 * a resposta entre checagem e conexão (rebinding/TOCTOU) não desvia o
 * destino. Host/SNI continuam sendo o hostname original (ver pinned-fetch).
 */

export type DnsLookupFn = (
  hostname: string,
) => Promise<{ address: string; family: number }[]>;

const defaultLookup: DnsLookupFn = (hostname) => dnsLookup(hostname, { all: true });

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const part of parts) {
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
    n = n * 256 + octet;
  }
  return n >>> 0;
}

function inRange(ipInt: number, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split("/");
  const baseInt = ipv4ToInt(base);
  const bits = Number(bitsRaw);
  if (baseInt === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

const BLOCKED_IPV4_CIDRS = [
  "0.0.0.0/8", // "este host" / inválido
  "10.0.0.0/8", // RFC 1918
  "100.64.0.0/10", // CGNAT
  "127.0.0.0/8", // loopback
  "169.254.0.0/16", // link-local — metadata endpoint (169.254.169.254)
  "172.16.0.0/12", // RFC 1918
  "192.0.0.0/24", // IETF
  "192.0.2.0/24", // TEST-NET-1
  "192.31.196.0/24", // AS112
  "192.52.193.0/24", // AMT
  "192.88.99.0/24", // 6to4 relay (depreciado)
  "192.168.0.0/16", // RFC 1918
  "192.175.48.0/24", // AS112
  "198.18.0.0/15", // benchmarking
  "198.51.100.0/24", // TEST-NET-2
  "203.0.113.0/24", // TEST-NET-3
  "224.0.0.0/4", // multicast
  "240.0.0.0/4", // reservado
  "255.255.255.255/32", // broadcast
];

export function isPublicIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) {
    const n = ipv4ToInt(ip);
    if (n === null) return false;
    return !BLOCKED_IPV4_CIDRS.some((cidr) => inRange(n, cidr));
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return false;
    // IPv4 embutido em IPv6 (A21, 11/12/2026): ::ffff:127.0.0.1,
    // ::ffff:7f00:1 e 0:0:0:0:0:ffff:127.0.0.1 são o loopback — o SO
    // conecta neles como IPv4. Desempacota e aplica a regra de IPv4.
    // Sem isso, isPublicIp("::ffff:127.0.0.1") devolvia true (bypass
    // de SSRF provado ao vivo: net.connect em ::ffff:127.0.0.1 conecta).
    const embedded = unpackEmbeddedIpv4(ip);
    if (embedded !== null) return isPublicIp(embedded);
    const groups = expandIpv6(ip);
    if (groups !== null) {
      if (groups[0] === 0x2002) return false; // 6to4 (2002::/16) — IPv4 embutido, via relay
      if (groups[0] === 0x2001 && groups[1] === 0x0000) return false; // Teredo (2001::/32)
      if (groups[0] === 0x2001 && groups[1] === 0x0002) return false; // benchmarking 2001:2::/48
      if ((groups[0] & 0xfff0) === 0x3ff0) return false; // documentação 3fff::/20
      if ((groups[0] & 0xff00) === 0x5f00) return false; // SRv6 SIDs 5f00::/16
      if ((groups[0] & 0xffc0) === 0xfec0) return false; // site-local fec0::/10 (depreciado)
      if ((groups[0] & 0xffc0) === 0xfe80) return false; // link-local fe80::/10
      if ((groups[0] & 0xfe00) === 0xfc00) return false; // ULA fc00::/7
      if ((groups[0] & 0xff00) === 0xff00) return false; // multicast ff00::/8
      if (groups[0] === 0x2001 && groups[1] === 0x0db8) return false; // documentação
      if (groups.every((g) => g === 0)) return false; // ::
      if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return false; // ::1
    }
    if (
      lower.startsWith("fe8") ||
      lower.startsWith("fe9") ||
      lower.startsWith("fea") ||
      lower.startsWith("feb")
    )
      return false; // fe80::/10 link-local
    if (lower.startsWith("fc") || lower.startsWith("fd")) return false; // fc00::/7 ULA
    if (lower.startsWith("ff")) return false; // multicast
    if (lower.startsWith("2001:db8")) return false; // documentação
    return true;
  }
  return false;
}

/**
 * Expande um IPv6 textual para os 8 grupos de 16 bits. Aceita `::`,
 * grupos hex e cauda pontilhada (ex.: `::ffff:127.0.0.1`). Devolve null
 * quando o texto não é um IPv6 válido.
 */
export function expandIpv6(ip: string): number[] | null {
  let s = ip.toLowerCase();
  let tail: number[] = [];
  if (s.includes(".")) {
    // A cauda pontilhada ocupa os 2 últimos grupos (ex.: ::ffff:127.0.0.1).
    // Cortar pelo fim do texto, não pelo último ":" — em "::127.0.0.1"
    // o ":" pertence ao "::" e o corte por ":" o quebra.
    const dotted = s.match(/(?:\d{1,3}\.){3}\d{1,3}$/)?.[0];
    if (dotted === undefined) return null;
    const parts = dotted.split(".");
    const nums = parts.map(Number);
    if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    tail = [(nums[0] << 8) | nums[1], (nums[2] << 8) | nums[3]];
    s = s.slice(0, s.length - dotted.length);
    // Sobra um ":" separador — exceto quando o resto é o próprio "::".
    if (s.endsWith(":") && !s.endsWith("::")) s = s.slice(0, -1);
  }
  const parseSide = (side: string): number[] | null => {
    if (side === "") return [];
    const out: number[] = [];
    for (const p of side.split(":")) {
      if (!/^[0-9a-f]{1,4}$/.test(p)) return null;
      out.push(Number.parseInt(p, 16));
    }
    return out;
  };
  const halves = s.split("::");
  if (halves.length > 2) return null;
  if (halves.length === 2) {
    const left = parseSide(halves[0]);
    const right = parseSide(halves[1]);
    if (left === null || right === null) return null;
    const missing = 8 - tail.length - left.length - right.length;
    if (missing < 0) return null;
    return [...left, ...new Array<number>(missing).fill(0), ...right, ...tail];
  }
  const all = parseSide(s);
  if (all === null) return null;
  if (all.length + tail.length !== 8) return null;
  return [...all, ...tail];
}

/**
 * Desempacota o IPv4 embutido num IPv6: forma mapeada `::ffff:0:0/96`
 * (ex.: `::ffff:127.0.0.1`, `::ffff:7f00:1`) e forma compatível `::/96`
 * (depreciada, ex.: `::127.0.0.1`). Devolve o IPv4 pontuado ou null
 * quando não há IPv4 embutido.
 */
export function unpackEmbeddedIpv4(ip: string): string | null {
  const groups = expandIpv6(ip);
  if (groups === null) return null;
  const mapped =
    groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  const compat = groups.slice(0, 6).every((g) => g === 0);
  // Traduzido ::ffff:0:0/96 e NAT64 64:ff9b::/96 / 64:ff9b:1::/48.
  const translated =
    groups.slice(0, 4).every((g) => g === 0) && groups[4] === 0xffff && groups[5] === 0;
  const nat64 =
    (groups[0] === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0)) ||
    (groups[0] === 0x64 && groups[1] === 0xff9b && groups[2] === 1);
  if (!mapped && !compat && !translated && !nat64) return null;
  const hi = groups[6];
  const lo = groups[7];
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

/**
 * Normaliza formas numéricas de IPv4 que o `URL`/`isIP` não reconhecem como
 * IP, mas que o resolvedor do SO aceitaria: decimal (`2130706433`),
 * hexadecimal (`0x7f000001`) e octal (`0177.0.0.1`, `0x7f.0.0.1`).
 * Retorna o quadriculado pontuado ou null quando não é uma dessas formas.
 */
export function normalizeNumericIp(hostname: string): string | null {
  const lower = hostname.toLowerCase();
  const parsePart = (part: string): number | null => {
    if (part === "") return null;
    if (/^0x[0-9a-f]+$/.test(part)) {
      const v = Number.parseInt(part.slice(2), 16);
      return Number.isSafeInteger(v) && v >= 0 ? v : null;
    }
    if (/^0[0-7]+$/.test(part) && part.length > 1) {
      const v = Number.parseInt(part, 8);
      return Number.isSafeInteger(v) && v >= 0 ? v : null;
    }
    if (/^\d+$/.test(part)) {
      const v = Number(part);
      return Number.isSafeInteger(v) && v >= 0 ? v : null;
    }
    return null;
  };
  const parts = lower.split(".");
  if (parts.length === 1) {
    const v = parsePart(parts[0]);
    if (v === null || v > 0xffffffff) return null;
    // Um único número é interpretado como IPv4 de 32 bits.
    return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join(".");
  }
  if (parts.length > 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    const v = parsePart(part);
    if (v === null) return null;
    nums.push(v);
  }
  // Formas curtas (a.b.c / a.b): o último octeto absorve os bytes restantes.
  if (parts.length === 4) {
    if (nums.some((n) => n > 255)) return null;
    return nums.join(".");
  }
  const last = nums[nums.length - 1];
  const remainingBytes = 4 - (nums.length - 1);
  if (last >= 256 ** remainingBytes) return null;
  const head = nums.slice(0, -1);
  if (head.some((n) => n > 255)) return null;
  const tail: number[] = [];
  for (let i = remainingBytes - 1; i >= 0; i--) {
    tail.push((last >> (8 * i)) & 255);
  }
  return [...head, ...tail].join(".");
}

export class SsrfBlockedError extends Error {
  constructor(reason: string) {
    super(`Destino bloqueado pela proteção SSRF: ${reason}`);
    this.name = "SsrfBlockedError";
  }
}

/**
 * Resolução DNS com prazo: se o resolvedor não responder em `timeoutMs`,
 * rejeita com SsrfBlockedError. A rejeição tardia do lookup perdedor da
 * corrida é engolida para não virar `unhandledRejection`.
 */
async function lookupWithTimeout(
  promise: Promise<{ address: string; family: number }[]>,
  timeoutMs: number,
): Promise<{ address: string; family: number }[]> {
  promise.catch(() => undefined); // ESP-17: rejeicao tardia apos o timeout nao vira unhandledRejection; quem decide e a corrida com o relogio
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new SsrfBlockedError("tempo de resolução DNS esgotado")),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export interface ResolvedPublicUrl {
  url: URL;
  /** IPs validados por isPublicIp — são os ÚNICOS que a conexão pode usar. */
  addresses: { address: string; family: number }[];
}

/**
 * Callback de lookup no formato do node:dns/net que SÓ devolve os endereços
 * já validados (pinning). Se o hostname pedido não for o validado, ou se
 * algum endereço deixou de ser público, falha fechado — nunca re-resolve.
 */
export function createPinnedLookup(
  expectedHostname: string,
  addresses: { address: string; family: number }[],
): (
  hostname: string,
  options: { all?: boolean; family?: number } | ((...args: never[]) => void),
  callback?: (...args: never[]) => void,
) => void {
  const valid = addresses.filter((a) => isPublicIp(a.address) && isIP(a.address) === a.family);
  return (hostname, options, callback) => {
    const cb = (typeof options === "function" ? options : callback) as
      | ((err: NodeJS.ErrnoException | null, address?: unknown, family?: number) => void)
      | undefined;
    const opts = typeof options === "function" ? {} : options;
    if (cb === undefined) return;
    const fail = (msg: string): void => {
      const err = new Error(msg) as NodeJS.ErrnoException;
      err.code = "ENOTFOUND";
      cb(err);
    };
    if (hostname.replace(/^\[|\]$/g, "").toLowerCase() !== expectedHostname.toLowerCase()) {
      fail(`lookup pinado recusou hostname não validado: ${hostname}`);
      return;
    }
    const wanted = opts.family !== undefined && opts.family !== 0
      ? valid.filter((a) => a.family === opts.family)
      : valid;
    if (wanted.length === 0) {
      fail(`sem endereço público validado para ${hostname}`);
      return;
    }
    if (opts.all) cb(null, wanted.map((a) => ({ ...a })));
    else cb(null, wanted[0].address, wanted[0].family);
  };
}

/**
 * Valida a URL e resolve o DNS uma única vez, devolvendo os IPs validados
 * para a conexão pinada. Lança SsrfBlockedError se o destino não for público.
 */
export async function resolvePublicUrl(
  rawUrl: string,
  lookup: DnsLookupFn = defaultLookup,
  dnsTimeoutMs = 5000,
): Promise<ResolvedPublicUrl> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SsrfBlockedError("URL inválida");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SsrfBlockedError("só HTTP e HTTPS são permitidos");
  }
  if (url.username !== "" || url.password !== "") {
    throw new SsrfBlockedError("credencial embutida na URL não é permitida");
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, ""); // IPv6 vem com colchetes
  if (hostname === "" || hostname === "localhost") {
    throw new SsrfBlockedError("hostname local não é permitido");
  }
  const numericIp = normalizeNumericIp(hostname);
  if (numericIp !== null) {
    if (!isPublicIp(numericIp)) {
      throw new SsrfBlockedError(`IP ${hostname} não é público`);
    }
    return { url, addresses: [{ address: numericIp, family: 4 }] };
  }
  if (isIP(hostname) !== 0) {
    if (!isPublicIp(hostname)) {
      throw new SsrfBlockedError(`IP ${hostname} não é público`);
    }
    return { url, addresses: [{ address: hostname, family: isIP(hostname) }] };
  }
  let addresses: { address: string; family: number }[];
  try {
    // Timeout na resolução: um DNS lento/travado não pode travar a
    // checagem nem o agendador — destino sem resposta vira bloqueio
    // (fail closed). Sem isso, o `dns.lookup` sem prazo travava o teste
    // de DNS real no CI (runner com DNS lento > 15 s) e travaria o
    // agendador em produção no mesmo cenário.
    addresses = await lookupWithTimeout(lookup(hostname), dnsTimeoutMs);
  } catch (error) {
    if (error instanceof SsrfBlockedError) throw error;
    throw new SsrfBlockedError(`não foi possível resolver ${hostname}`);
  }
  if (addresses.length === 0) {
    throw new SsrfBlockedError(`hostname sem endereço resolvido: ${hostname}`);
  }
  for (const { address } of addresses) {
    if (!isPublicIp(address)) {
      throw new SsrfBlockedError(`hostname resolve para IP não público (${address})`);
    }
  }
  return { url, addresses };
}

/** Compat: valida e devolve só a URL (a conexão deve usar resolvePublicUrl). */
export async function assertPublicUrl(
  rawUrl: string,
  lookup: DnsLookupFn = defaultLookup,
  dnsTimeoutMs = 5000,
): Promise<URL> {
  return (await resolvePublicUrl(rawUrl, lookup, dnsTimeoutMs)).url;
}
