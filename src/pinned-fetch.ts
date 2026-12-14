import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { createPinnedLookup, type ResolvedPublicUrl } from "./ssrf.js";

/**
 * Transporte HTTP(S) com DNS pinning (auditoria 14/12/2026, catálogo 6).
 *
 * O `fetch` global re-resolve o DNS na conexão — entre a validação SSRF e
 * o connect, um DNS atacante (TTL 0) poderia responder um IP privado
 * (rebinding/TOCTOU). Aqui a conexão usa `lookup` pinado: o node:net só
 * recebe os IPs já validados por `resolvePublicUrl`/`isPublicIp`, enquanto
 * Host e SNI (`servername`) continuam sendo o hostname original — o
 * certificado TLS é conferido contra o hostname, nunca contra o IP.
 * Sem dependência nova (undici não é exposto pelo Node).
 *
 * Redirect NUNCA é seguido aqui: quem chama revalida cada salto
 * (fetcher/robots/webhook) e resolve/pina de novo por salto.
 */

export interface PinnedFetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

export async function pinnedFetch(
  target: ResolvedPublicUrl,
  init: PinnedFetchInit = {},
): Promise<Response> {
  const { url, addresses } = target;
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const isHttps = url.protocol === "https:";
  const body = init.body;
  const headers: Record<string, string> = {
    accept: "*/*",
    "accept-encoding": "gzip, deflate, br",
    ...(init.headers ?? {}),
  };
  if (body !== undefined && headers["content-length"] === undefined) {
    headers["content-length"] = String(Buffer.byteLength(body, "utf8"));
  }
  return new Promise<Response>((resolve, reject) => {
    const req = (isHttps ? httpsRequest : httpRequest)(
      {
        protocol: url.protocol,
        hostname,
        port: url.port === "" ? undefined : Number(url.port),
        path: `${url.pathname}${url.search}`,
        method: init.method ?? "GET",
        headers,
        // Pinning: só IPs validados; Host/SNI = hostname original.
        lookup: createPinnedLookup(hostname, addresses) as never,
        ...(isHttps ? { servername: hostname } : {}),
      },
      (res) => {
        const status = res.statusCode ?? 502;
        const responseHeaders = new Headers();
        for (const [name, value] of Object.entries(res.headers)) {
          if (value === undefined) continue;
          if (Array.isArray(value)) for (const v of value) responseHeaders.append(name, v);
          else responseHeaders.set(name, value);
        }
        // 204/304 e HEAD não têm corpo — Response recusa body nesses casos.
        if (status === 204 || status === 304 || (init.method ?? "GET") === "HEAD") {
          res.resume();
          resolve(new Response(null, { status, headers: responseHeaders }));
          return;
        }
        let stream: Readable = res;
        const encoding = String(res.headers["content-encoding"] ?? "").toLowerCase();
        if (encoding.includes("gzip")) stream = res.pipe(createGunzip());
        else if (encoding.includes("deflate")) stream = res.pipe(createInflate());
        else if (encoding.includes("br")) stream = res.pipe(createBrotliDecompress());
        resolve(
          new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
            status,
            headers: responseHeaders,
          }),
        );
      },
    );
    const onAbort = (): void => {
      const err = new Error("A operação foi abortada");
      err.name = "AbortError";
      req.destroy(err);
    };
    if (init.signal !== undefined) {
      if (init.signal.aborted) {
        onAbort();
      } else {
        init.signal.addEventListener("abort", onAbort, { once: true });
        req.on("close", () => init.signal?.removeEventListener("abort", onAbort));
      }
    }
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}
