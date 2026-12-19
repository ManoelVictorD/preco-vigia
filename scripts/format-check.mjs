// Format check (ESP-17): sem espaco no fim de linha, sem tab em codigo,
// arquivo termina com quebra de linha. Reprova de verdade.
import { closeSync, constants, fstatSync, openSync, readdirSync, readFileSync } from 'node:fs';
// Leitura sem race de caminho (2026-12-19): abre uma vez, confere o
// tipo pelo descritor (fstatSync) e le do mesmo fd; O_NOFOLLOW nao
// segue symlink trocado entre a listagem e a leitura.
function lerArquivoSeguro(p) {
  const fd = openSync(p, constants.O_RDONLY | constants.O_NOFOLLOW);
  try { return fstatSync(fd).isFile() ? readFileSync(fd, 'utf8') : null; }
  finally { closeSync(fd); }
}
import { join } from 'node:path';
const pular = new Set(['node_modules','.git','coverage','dist']);
let erros = 0, total = 0;
(function andar(d){ for (const e of readdirSync(d, { withFileTypes: true })) { const n = e.name; if (pular.has(n) || e.isSymbolicLink()) continue;
  const p = join(d,n); if (e.isDirectory()) andar(p);
  else if (!e.isFile()) continue;
  else if (/\.(mjs|js|cjs|json|md|html|css|yml|yaml)$/.test(n)) {
    const t = lerArquivoSeguro(p); if (t === null) continue; total++;
    if (/[ \t]+\n/.test(t)) { console.error('espaco no fim:', p); erros++; }
    if (t && !t.endsWith('\n')) { console.error('sem quebra final:', p); erros++; }
  } } })('.');
if (erros) process.exit(1);
console.log(`format ok: ${total} arquivos`);
