// perf-budget.mjs — elevação onda 2 (16/12/2026): orçamento de bytes da
// UI/ativos versionados (scripts/perf-budget.json). Estouro = exit 1.
// Budget = medido na elevação + margem registrada no JSON; régua só sobe
// com revisão registrada na matriz.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const cfg = JSON.parse(readFileSync(join(raiz, "scripts", "perf-budget.json"), "utf8"));
function bytes(p) {
  const st = statSync(p);
  if (st.isFile()) return st.size;
  return readdirSync(p).reduce((s, n) => s + bytes(join(p, n)), 0);
}
let total = 0;
for (const rel of cfg.paths) { const b = bytes(join(raiz, rel)); console.log(`${rel}: ${b} bytes`); total += b; }
console.log(`total ${total} bytes; budget ${cfg.maxBytes} bytes (${cfg.nota})`);
if (total > cfg.maxBytes) { console.error("PERF BUDGET ESTOURADO"); process.exit(1); }
console.log("OK: dentro do orçamento de performance.");
