// Teclado em uso (ESP-16): ordem de tabulacao e foco visivel no HTML
// servido, sem dependencia nova. Falha (exit 1) se regredir.
import { readFileSync, existsSync } from 'node:fs';
const alvo = ['dist/index.html', 'index.html', 'public/index.html', 'src/panel/index.html'].find(existsSync);
if (!alvo) { console.error('sem index.html'); process.exit(1); }
let html = readFileSync(alvo, 'utf8');
for (const css of ['elevacao-a11y.css', 'dist/elevacao-a11y.css', 'docs/elevacao-a11y.css', 'demo/elevacao-a11y.css', 'web/elevacao-a11y.css', 'panel/elevacao-a11y.css', 'src/panel/elevacao-a11y.css', 'public/elevacao-a11y.css', 'src/public/elevacao-a11y.css']) if (existsSync(css)) html += readFileSync(css, 'utf8');
const erros = [];
// Skip link de verdade (A129/ESP-16): ancora no HTML servido apontando
// para alvo existente. A classe no CSS sozinha nao conta: sem a ancora,
// quem navega por teclado nao tem como pular a navegacao.
const candidatosHtml = ['index.html', 'public/index.html', 'public/playground.html', 'docs/index.html', 'src/public/index.html', 'src/panel/index.html', 'web/index.html', 'panel/index.html'].filter(existsSync);
const fontesAlvo = [...candidatosHtml, 'src/App.tsx', 'web/src/App.tsx', 'panel/src/App.tsx'].filter(existsSync).map((f) => readFileSync(f, 'utf8')).join('\n');
for (const f of candidatosHtml) {
  const doc = readFileSync(f, 'utf8');
  const m = doc.match(/<a\b[^>]*class="[^"]*skip-link[^"]*"[^>]*href="#([\w-]+)"/) || doc.match(/<a\b[^>]*href="#([\w-]+)"[^>]*class="[^"]*skip-link[^"]*"/);
  if (!m) { erros.push(`sem ancora skip link em ${f}`); continue; }
  if (!new RegExp(`id=["']${m[1]}["']`).test(fontesAlvo)) erros.push(`alvo do skip link #${m[1]} inexistente (${f})`);
}
if (!html.includes(':focus-visible')) erros.push('sem foco visivel');
if (!html.includes('prefers-reduced-motion')) erros.push('sem movimento reduzido');
const focaveis = [...html.matchAll(/<(a|button|input|select|textarea)\b[^>]*>/gi)]
  .filter(m => !/tabindex\s*=\s*"-1"/.test(m[0]) && !/\bdisabled\b/.test(m[0]));
const positivos = focaveis.filter(m => /tabindex\s*=\s*"[1-9]/.test(m[0]));
if (positivos.length) erros.push('tabindex positivo quebra a ordem natural');
if (erros.length) { console.error('teclado:', erros.join('; ')); process.exit(1); }
console.log(`teclado ok: ${focaveis.length} focaveis em ordem natural, skip link e foco presentes`);
