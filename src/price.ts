/**
 * Extração de preço de HTML de página de produto.
 *
 * Estratégias, nesta ordem:
 *   1. JSON-LD (`application/ld+json` com Product/Offer — o mais confiável
 *      em e-commerce, porque é dado estruturado do próprio site);
 *   2. meta tags (`product:price:amount`, `og:price:amount`, `itemprop=price`);
 *   3. seletor CSS informado pelo usuário (subconjunto: tag, #id, .classe,
 *      [atributo], [atributo="valor"] e descendente `a b`);
 *   4. fallback: varredura de valores `R$ ...` no texto visível (o valor
 *      mais frequente; em empate, o primeiro).
 *
 * Tudo em centavos (inteiro), moeda BRL. Nenhuma dependência externa de
 * parsing — o parser é próprio e pequeno, para não ampliar a superfície
 * de dependências.
 */

export interface ExtractedPrice {
  priceCents: number;
  currency: string;
  source: "json-ld" | "meta" | "selector" | "fallback";
}

const MAX_PRICE_CENTS = 100_000_000_00; // R$ 100.000.000,00 — teto de sanidade

/**
 * Converte um valor numérico em centavos com as regras do contrato:
 * finito, > 0 antes E depois do arredondamento (valor minúsculo como
 * 5e-324 arredonda para 0 centavos — inválido), inteiro seguro e dentro
 * do teto MAX_PRICE_CENTS. Retorna null quando inválido.
 */
function toCents(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const cents = Math.round(value * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_PRICE_CENTS) return null;
  return cents;
}

/**
 * Converte um texto de preço brasileiro em centavos.
 * Aceita: "R$ 1.234,56", "1234,56", "1.234,56", "99.90", "R$ 99".
 * Retorna null quando não há número válido.
 */
export function parseBrlPrice(raw: string): number | null {
  if (typeof raw !== "string") return null;
  // Sinal negativo antes do número = preço inválido (nunca negativo).
  if (/-\s*\d/.test(raw)) return null;
  const cleaned = raw.replace(/\u00a0/g, " ").replace(/[^\d.,]/g, "");
  if (cleaned === "") return null;
  const hasComma = cleaned.includes(",");
  const hasDot = cleaned.includes(".");
  let normalized: string;
  if (hasComma && hasDot) {
    // "1.234,56": ponto é milhar, vírgula é decimal.
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (hasComma) {
    normalized = cleaned.replace(",", ".");
  } else if (hasDot) {
    const parts = cleaned.split(".");
    if (parts.length === 2 && parts[1].length <= 2) {
      normalized = cleaned; // "99.90" — ponto decimal
    } else {
      normalized = cleaned.replace(/\./g, ""); // "1.234" — ponto de milhar
    }
  } else {
    normalized = cleaned;
  }
  const value = Number(normalized);
  return toCents(value);
}

export function formatBrl(cents: number): string {
  const value = cents / 100;
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/* ------------------------------------------------------------------ */
/* JSON-LD                                                             */
/* ------------------------------------------------------------------ */

/**
 * Caminha o JSON-LD procurando preços. Iterativo (pilha explícita) com
 * teto de profundidade e de nós: JSON.parse aceita aninhamento de 100 mil
 * níveis e o `walk` recursivo estourava a pilha (RangeError, A21 11/12/2026
 * — página maliciosa com JSON-LD profundo). Acima do teto, os nós mais
 * fundos são ignorados; a extração segue com o que foi encontrado.
 */
const MAX_JSONLD_DEPTH = 100;
const MAX_JSONLD_NODES = 10_000;

function walkJsonLd(root: unknown, found: number[]): void {
  const stack: { node: unknown; depth: number }[] = [{ node: root, depth: 0 }];
  let seen = 0;
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!;
    if (node === null || typeof node !== "object") continue;
    if (++seen > MAX_JSONLD_NODES) return;
    if (depth > MAX_JSONLD_DEPTH) continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        stack.push({ node: node[i], depth: depth + 1 });
      }
      continue;
    }
    const obj = node as Record<string, unknown>;
    const priceRaw = obj.price;
    if (priceRaw !== undefined) {
      const cents =
        typeof priceRaw === "number"
          ? toCents(priceRaw)
          : typeof priceRaw === "string"
            ? parseBrlPrice(priceRaw)
            : null;
      if (cents !== null) found.push(cents);
    }
    // AggregateOffer: lowPrice é o preço a partir do qual o produto sai.
    if (typeof obj.lowPrice === "number") {
      const cents = toCents(obj.lowPrice);
      if (cents !== null) found.push(cents);
    }
    if (typeof obj.lowPrice === "string") {
      const cents = parseBrlPrice(obj.lowPrice);
      if (cents !== null) found.push(cents);
    }
    const values = Object.values(obj);
    for (let i = values.length - 1; i >= 0; i--) {
      stack.push({ node: values[i], depth: depth + 1 });
    }
  }
}

function extractJsonLd(html: string): number | null {
  const scriptRe =
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const found: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = scriptRe.exec(html)) !== null) {
    try {
      const parsed: unknown = JSON.parse(match[1]);
      walkJsonLd(parsed, found);
    } catch {
      // JSON-LD malformado: ignora e tenta o próximo bloco.
    }
  }
  if (found.length === 0) return null;
  // O menor preço encontrado costuma ser o preço à vista / oferta.
  return Math.min(...found);
}

/* ------------------------------------------------------------------ */
/* Meta tags                                                           */
/* ------------------------------------------------------------------ */

function extractMeta(html: string): number | null {
  const metaRe = /<meta\s+[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaRe.exec(html)) !== null) {
    const tag = match[0];
    const isPriceMeta =
      /(?:property|name|itemprop)\s*=\s*["'](?:product:price:amount|og:price:amount|price)["']/i.test(
        tag,
      );
    if (!isPriceMeta) continue;
    const content = /content\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (content !== null) {
      const cents = parseBrlPrice(content[1]);
      if (cents !== null) return cents;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Mini-DOM para seletores CSS                                         */
/* ------------------------------------------------------------------ */

interface DomNode {
  tag: string;
  attrs: Record<string, string>;
  children: DomNode[];
  text: string;
  parent: DomNode | null;
}

const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

function parseAttrs(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrText)) !== null) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
  }
  return attrs;
}

/** Parser mínimo de HTML em árvore (suficiente para seletores de preço). */
const MAX_HTML_CHARS = 262_144;
const MAX_DOM_NODES = 20_000;

function parseDom(html: string): DomNode {
  if (html.length > MAX_HTML_CHARS) html = html.slice(0, MAX_HTML_CHARS);
  const root: DomNode = { tag: "#root", attrs: {}, children: [], text: "", parent: null };
  const stack: DomNode[] = [root];
  const tagRe = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^<>]*?)?)\/?>/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let nodeCount = 0;
  while ((match = tagRe.exec(html)) !== null) {
    if (++nodeCount > MAX_DOM_NODES) break;
    const textBetween = html.slice(lastIndex, match.index);
    if (textBetween !== "") {
      const current = stack[stack.length - 1];
      current.text += textBetween;
    }
    lastIndex = tagRe.lastIndex;
    const full = match[0];
    if (full.startsWith("<!--") || full.startsWith("<![CDATA[")) continue;
    const isClose = full.startsWith("</");
    const tagName = (match[1] ?? "").toLowerCase();
    if (tagName === "") continue;
    if (isClose) {
      // Fecha o elemento correspondente (ou o mais próximo aberto).
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === tagName) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const node: DomNode = {
      tag: tagName,
      attrs: parseAttrs(match[2] ?? ""),
      children: [],
      text: "",
      parent: stack[stack.length - 1],
    };
    stack[stack.length - 1].children.push(node);
    const selfClosing = full.endsWith("/>") || VOID_TAGS.has(tagName);
    if (!selfClosing) {
      if (tagName === "script" || tagName === "style") {
        // Conteúdo bruto até o fechamento — não parsear tags internas.
        const closeRe = new RegExp(`</${tagName}\\s*>`, "i");
        const rest = html.slice(tagRe.lastIndex);
        const closeMatch = closeRe.exec(rest);
        if (closeMatch !== null) {
          node.text = rest.slice(0, closeMatch.index);
          tagRe.lastIndex += closeMatch.index + closeMatch[0].length;
          lastIndex = tagRe.lastIndex;
        }
        continue;
      }
      stack.push(node);
    }
  }
  const tail = html.slice(lastIndex);
  if (tail !== "") stack[stack.length - 1].text += tail;
  return root;
}

/**
 * Texto de um nó e de todos os descendentes, em pré-ordem. Iterativo
 * (pilha explícita): a versão recursiva estourava a pilha numa página
 * com milhares de elementos aninhados (RangeError, A21 11/12/2026).
 */
function textContent(node: DomNode): string {
  const parts: string[] = [];
  const stack: DomNode[] = [node];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.text !== "") parts.push(current.text);
    for (let i = current.children.length - 1; i >= 0; i--) {
      stack.push(current.children[i]);
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

interface CompoundSelector {
  tag?: string;
  id?: string;
  classes: string[];
  attrName?: string;
  attrValue?: string;
  attrPresent?: boolean;
}

function parseCompound(raw: string): CompoundSelector | null {
  const sel: CompoundSelector = { classes: [] };
  let rest = raw.trim();
  if (rest === "" || rest === "*") return sel;
  const tagMatch = /^([a-zA-Z][\w-]*)/.exec(rest);
  if (tagMatch !== null) {
    sel.tag = tagMatch[1].toLowerCase();
    rest = rest.slice(tagMatch[1].length);
  }
  while (rest !== "") {
    if (rest.startsWith("#")) {
      const m = /^#([\w-]+)/.exec(rest);
      if (m === null) return null;
      sel.id = m[1];
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith(".")) {
      const m = /^\.([\w-]+)/.exec(rest);
      if (m === null) return null;
      sel.classes.push(m[1]);
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith("[")) {
      const m = /^\[([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+)))?\]/.exec(rest);
      if (m === null) return null;
      sel.attrName = m[1].toLowerCase();
      sel.attrPresent = true;
      sel.attrValue = m[2] ?? m[3] ?? m[4];
      rest = rest.slice(m[0].length);
    } else {
      return null;
    }
  }
  return sel;
}

function matchesCompound(node: DomNode, sel: CompoundSelector): boolean {
  if (sel.tag !== undefined && node.tag !== sel.tag) return false;
  if (sel.id !== undefined && node.attrs.id !== sel.id) return false;
  if (sel.classes.length > 0) {
    const classAttr = node.attrs.class ?? "";
    const classes = new Set(classAttr.split(/\s+/).filter(Boolean));
    for (const c of sel.classes) if (!classes.has(c)) return false;
  }
  if (sel.attrPresent === true && sel.attrName !== undefined) {
    if (!(sel.attrName in node.attrs)) return false;
    if (sel.attrValue !== undefined && node.attrs[sel.attrName] !== sel.attrValue) return false;
  }
  return true;
}

/** Coleta todos os descendentes em pré-ordem. Iterativo (pilha explícita): a versão recursiva estourava a pilha numa página com milhares de elementos aninhados (RangeError, A21 11/12/2026). */
function collectAll(node: DomNode, out: DomNode[]): void {
  const stack: DomNode[] = [...node.children].reverse();
  while (stack.length > 0) {
    const current = stack.pop()!;
    out.push(current);
    for (let i = current.children.length - 1; i >= 0; i--) {
      stack.push(current.children[i]);
    }
  }
}

function findBySelector(root: DomNode, selector: string): DomNode | null {
  const parts = selector
    .split(/\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const compounds: CompoundSelector[] = [];
  for (const part of parts) {
    const parsed = parseCompound(part);
    if (parsed === null) return null;
    compounds.push(parsed);
  }
  const all: DomNode[] = [];
  collectAll(root, all);
  for (const node of all) {
    if (!matchesCompound(node, compounds[compounds.length - 1])) continue;
    // Verifica os ancestrais para os compostos anteriores (descendente).
    let ancestor = node.parent;
    let ok = true;
    for (let i = compounds.length - 2; i >= 0; i--) {
      let found = false;
      while (ancestor !== null && ancestor.tag !== "#root") {
        if (matchesCompound(ancestor, compounds[i])) {
          found = true;
          ancestor = ancestor.parent;
          break;
        }
        ancestor = ancestor.parent;
      }
      if (!found) {
        ok = false;
        break;
      }
    }
    if (ok) return node;
  }
  return null;
}

function extractBySelector(html: string, selector: string): number | null {
  const root = parseDom(html);
  const node = findBySelector(root, selector);
  if (node === null) return null;
  // Preço pode estar no texto ou num atributo data-* do elemento.
  const fromText = parseBrlPrice(textContent(node));
  if (fromText !== null) return fromText;
  for (const value of Object.values(node.attrs)) {
    const cents = parseBrlPrice(value);
    if (cents !== null) return cents;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Fallback: varredura de R$ no texto visível                          */
/* ------------------------------------------------------------------ */

function extractFallback(html: string): number | null {
  // Texto visível via parser DOM — nunca regex para remover tags HTML
  // (regex não distingue tag real de texto e é burlável: CodeQL
  // js/bad-tag-filter). Subárvores <script> e <style> são descartadas
  // por inteiro; valores de atributo não entram (não são texto visível).
  const root = parseDom(html);
  const parts: string[] = [];
  // Coleta iterativa (pilha explícita): a versão recursiva estourava a
  // pilha numa página com milhares de elementos aninhados (RangeError,
  // A21 11/12/2026). Subárvores <script>/<style> são puladas por inteiro.
  const stack: DomNode[] = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.tag === "script" || node.tag === "style") continue;
    if (node.text !== "") parts.push(node.text);
    for (let i = node.children.length - 1; i >= 0; i--) {
      stack.push(node.children[i]);
    }
  }
  const text = parts.join(" ").replace(/\u00a0/g, " ");
  const re = /R\$\s*([\d.,]+)/g;
  const counts = new Map<number, number>();
  const order: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const cents = parseBrlPrice(m[1]);
    if (cents === null) continue;
    if (!counts.has(cents)) order.push(cents);
    counts.set(cents, (counts.get(cents) ?? 0) + 1);
  }
  if (order.length === 0) return null;
  // Valor mais frequente; em empate, o primeiro a aparecer.
  let best = order[0];
  for (const cents of order) {
    if ((counts.get(cents) ?? 0) > (counts.get(best) ?? 0)) best = cents;
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Entrada principal                                                   */
/* ------------------------------------------------------------------ */

export function extractPriceFromHtml(html: string, selector?: string): ExtractedPrice | null {
  if (typeof html !== "string" || html === "") return null;
  const jsonLd = extractJsonLd(html);
  if (jsonLd !== null) return { priceCents: jsonLd, currency: "BRL", source: "json-ld" };
  const meta = extractMeta(html);
  if (meta !== null) return { priceCents: meta, currency: "BRL", source: "meta" };
  if (selector !== undefined && selector !== "") {
    const bySelector = extractBySelector(html, selector);
    if (bySelector !== null)
      return { priceCents: bySelector, currency: "BRL", source: "selector" };
  }
  const fallback = extractFallback(html);
  if (fallback !== null) return { priceCents: fallback, currency: "BRL", source: "fallback" };
  return null;
}
