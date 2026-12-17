// a11y-check.mjs — elevação onda 2 (16/12/2026): axe-core WCAG 2.1 AA
// (falha em serious/critical), responsivo sem overflow horizontal e
// visual smoke (screenshot não-branco) desktop+mobile sobre a UI servida
// localmente. Uso: node scripts/a11y-check.mjs --dir <dir> [--base /prefixo/]
import { execSync } from "node:child_process";
import { createServer } from "node:http";
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(raiz, opt("--dir", "dist"));
const base = opt("--base", "/");
if (!existsSync(join(dir, "index.html"))) {
  console.error(`ERRO: ${dir}/index.html não existe (rode o build antes).`);
  process.exit(2);
}
const tipos = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".csv": "text/csv", ".woff2": "font/woff2", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const servidor = createServer((req, res) => {
  let caminho = decodeURIComponent((req.url || "/").split("?")[0]);
  if (base !== "/" && caminho.startsWith(base)) caminho = "/" + caminho.slice(base.length);
  if (caminho === "/") caminho = "/index.html";
  const arquivo = normalize(join(dir, caminho));
  // Sem TOCTOU (CodeQL js/file-system-race): abre uma vez e le do
  // descritor; nada de existsSync/statSync antes do readFileSync.
  let dados = null;
  if (arquivo.startsWith(dir)) {
    let fd;
    try {
      fd = openSync(arquivo, "r");
      if (fstatSync(fd).isFile()) dados = readFileSync(fd);
    } catch { dados = null; } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }
  if (dados === null) {
    // API/asset ausente: SPA cai no index; o DOM renderizado é o avaliado.
    if (extname(caminho) && extname(caminho) !== ".html") { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(readFileSync(join(dir, "index.html")));
    return;
  }
  res.writeHead(200, { "content-type": tipos[extname(arquivo)] ?? "application/octet-stream" });
  res.end(dados);
});
await new Promise((r) => servidor.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${servidor.address().port}${base}`;

function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const cache = join(homedir(), ".cache", "ms-playwright");
  try {
    for (const entry of readdirSync(cache)) {
      if (entry.startsWith("chromium_headless_shell-")) {
        const p = join(cache, entry, "chrome-headless-shell-linux64", "chrome-headless-shell");
        if (existsSync(p)) return p;
      }
      if (entry.startsWith("chromium-")) {
        const p = join(cache, entry, "chrome-linux", "chrome");
        if (existsSync(p)) return p;
      }
    }
  } catch { /* cache ausente */ }
  for (const name of ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"]) {
    try {
      const found = execSync(`command -v ${name}`, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      if (found) return found;
    } catch { /* próximo */ }
  }
  return null;
}
const executablePath = findChrome();
if (!executablePath) { console.error("ERRO: nenhum Chrome/Chromium encontrado."); servidor.close(); process.exit(2); }
const axeSource = readFileSync(join(raiz, "node_modules", "axe-core", "axe.min.js"), "utf8");
const browser = await chromium.launch({
  executablePath,
  args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
let falhas = 0;
try {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport });
    const t0 = Date.now();
    await page.goto(url, { waitUntil: "load", timeout: 30000 });
    await page.waitForFunction(() => document.body && document.body.textContent.length > 20, { timeout: 15000 });
    await page.waitForTimeout(600);
    const loadMs = Date.now() - t0;
    await page.evaluate(axeSource);
    const resultado = await page.evaluate(async () => {
      const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, exemplos: v.nodes.slice(0,3).map((n) => n.html.slice(0,160)) }));
    });
    const graves = resultado.filter((v) => v.impact === "serious" || v.impact === "critical");
    console.log(`viewport ${viewport.width}x${viewport.height}: axe violações=${resultado.length} graves=${graves.length} load=${loadMs}ms`);
    for (const v of resultado) { console.log(`  [${v.impact}] ${v.id} (${v.nodes} nós)`); for (const e of v.exemplos) console.log(`    ${e}`); }
    if (graves.length > 0) falhas += graves.length;
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 1) {
      const culpados = await page.evaluate(() => [...document.querySelectorAll("*")]
        .filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
        .slice(0, 5).map((e) => `${e.tagName.toLowerCase()}.${e.className} right=${Math.round(e.getBoundingClientRect().right)}`));
      console.log(`  overflow culpados: ${culpados.join(" | ")}`);
    }
    console.log(`  overflow horizontal: ${overflow}px`);
    if (overflow > 1) falhas += 1;
    const shot = await page.screenshot({ type: "png" });
    console.log(`  screenshot: ${shot.length} bytes`);
    if (shot.length < 5000) falhas += 1;
    await page.close();
  }
} finally { await browser.close(); servidor.close(); }
if (falhas > 0) { console.error(`A11Y/VISUAL NÃO PASSA: ${falhas} falha(s).`); process.exit(1); }
console.log("OK: axe sem violação grave, responsivo sem overflow, visual não-branco.");
