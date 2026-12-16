// mutation-check.mjs — elevação onda 2 (16/12/2026): mutação dirigida.
// Mutantes nomeados em cópias temporárias; a suíte alvo tem que matar
// cada um. Mutante vivo = teste fraco = exit 1. Sem tocar o repo.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const COPIAR = ["src", "tests", "package.json", "vitest.config.ts", "tsconfig.json"];
const TEST_CMD = ["./node_modules/.bin/vitest", "run", "tests/price.test.ts", "tests/robots.test.ts", "tests/elevacao.test.ts"];
const MUTANTES = [
  [
    "src/price.ts",
    "if (/-\\s*\\d/.test(raw)) return null;",
    "if (false) return null;",
    "preço negativo aceito"
  ],
  [
    "src/robots.ts",
    "if (content === null) return true;",
    "if (content === null) return false;",
    "sem robots.txt bloqueia tudo"
  ]
];
let vivos = 0;
for (const [arquivo, original, mutado, descricao] of MUTANTES) {
  const tmp = mkdtempSync(join(tmpdir(), "onda2-mut-"));
  try {
    for (const nome of COPIAR) {
      if (existsSync(join(raiz, nome))) cpSync(join(raiz, nome), join(tmp, nome), { recursive: true });
    }
    if (existsSync(join(raiz, "node_modules"))) spawnSync("ln", ["-s", join(raiz, "node_modules"), join(tmp, "node_modules")]);
    const alvo = join(tmp, arquivo);
    const fonte = readFileSync(alvo, "utf8");
    if (!fonte.includes(original)) { console.error(`ERRO: trecho do mutante não encontrado em ${arquivo}: ${original}`); process.exit(2); }
    writeFileSync(alvo, fonte.replace(original, mutado));
    const proc = spawnSync(TEST_CMD[0], TEST_CMD.slice(1), { cwd: tmp, encoding: "utf8", timeout: 300000 });
    const morto = proc.status !== 0;
    console.log(`${morto ? "MORTO" : "VIVO "} — ${descricao}`);
    if (!morto) vivos += 1;
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
if (vivos > 0) { console.error(`FALHA: ${vivos} mutante(s) vivo(s).`); process.exit(1); }
console.log(`OK: ${MUTANTES.length}/${MUTANTES.length} mutantes mortos.`);
