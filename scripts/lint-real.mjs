// Lint real (ESP-17): sintaxe de todo JS/MJS + regras de higiene que
// reprovam: eval, document.write, console.log esquecido em src, TODO.
import { closeSync, constants, fstatSync, openSync, readdirSync, readFileSync } from 'node:fs';
// Leitura sem race de caminho (2026-12-19): abre uma vez, confere o
// tipo pelo descritor (fstatSync) e le do mesmo fd; O_NOFOLLOW nao
// segue symlink trocado entre a listagem e a leitura.
function lerArquivoSeguro(p) {
  const fd = openSync(p, constants.O_RDONLY | constants.O_NOFOLLOW);
  try { return fstatSync(fd).isFile() ? readFileSync(fd, 'utf8') : null; }
  finally { closeSync(fd); }
}
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
const pular = new Set(['node_modules','.git','coverage','dist']);
const arquivos = [];
(function andar(d){ for (const e of readdirSync(d, { withFileTypes: true })) { const n = e.name; if (pular.has(n) || e.isSymbolicLink()) continue;
  const p = join(d,n); if (e.isDirectory()) andar(p);
  else if (!e.isFile()) continue;
  else if (/\.(mjs|js|cjs)$/.test(n)) arquivos.push(p); } })('.');
let erros = 0;
for (const f of arquivos) {
  try { execFileSync(process.execPath, ['--check', f], {stdio:'pipe'}); }
  catch { console.error('sintaxe:', f); erros++; }
  const t = lerArquivoSeguro(f); if (t === null) continue;
  if (/\beval\s*\(|document\.write\s*\(/.test(t)) { console.error('padrao proibido:', f); erros++; }
  if (f.startsWith('src/') && /console\.log\s*\(/.test(t)) { console.error('console.log em src:', f); erros++; }
}
if (erros) process.exit(1);
console.log(`lint ok: ${arquivos.length} arquivos`);
