// visual-qa-check.mjs — QA visual real (fechamento total 17/12/2026):
// screenshot desktop 1440x900 + tablet 768x1024 + mobile 390x844 contra
// baseline versionada em tests/visual-baselines/ (diff de pixels no canvas,
// teto de 6% — fonte/antialiasing do runner difere do local; quebra de
// layout/cor reprova), overflow horizontal reprova, console/pageerror/
// requestfailed reprovam qualquer mensagem, axe-core reprova violação
// critical/serious (quando AXE=true) e os estados carregando/vazio/erro
// são exercitados de verdade (ver exercitarEstados). Relógio fixo para a
// baseline não depender do dia da execução.
// Uso: node scripts/visual-qa-check.mjs [--serve DIR] [--entry ARQ]
//      [--base /prefixo/] [--url URL] [--tools-dir DIR] [--update-baselines]
// Atualizar baseline só com revisão visual dos screenshots gerados.
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const AXE = true;
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (nome, padrao) => (args.includes(nome) ? args[args.indexOf(nome) + 1] : padrao);
const atualizar = args.includes("--update-baselines");
const toolsDir = join(RAIZ, opt("--tools-dir", "."));
const requireTools = createRequire(join(toolsDir, "package.json"));
const { chromium } = requireTools("playwright-core");
const axePath = AXE ? requireTools.resolve("axe-core/axe.min.js") : null;
const BASELINES = join(RAIZ, "tests", "visual-baselines");
const MAX_DIFF_RATIO = 0.06;
const VIEWPORTS = [
  { nome: "desktop", width: 1440, height: 900 },
  { nome: "tablet", width: 768, height: 1024 },
  { nome: "mobile", width: 390, height: 844 },
];

function findChrome() {
  for (const env of ["CHROME_PATH", "CHROMIUM_EXECUTABLE"]) {
    if (process.env[env] && existsSync(process.env[env])) return process.env[env];
  }
  const cache = join(homedir(), ".cache", "ms-playwright");
  if (existsSync(cache)) {
    for (const entry of readdirSync(cache).sort().reverse()) {
      for (const rel of ["chrome-headless-shell-linux64/chrome-headless-shell", "chrome-linux/chrome", "chrome-linux64/chrome"]) {
        const candidate = join(cache, entry, rel);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  for (const name of ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"]) {
    for (const dir of (process.env.PATH || "").split(":")) {
      const candidate = join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  throw new Error("Chromium não encontrado (CHROME_PATH, cache do Playwright ou PATH).");
}

const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".csv": "text/csv", ".txt": "text/plain" };
let servidor = null;
let url = opt("--url", null);
if (!url) {
  const dir = join(RAIZ, opt("--serve", "dist"));
  const entry = opt("--entry", "index.html");
  const basePrefix = opt("--base", "/");
  servidor = createServer((req, res) => {
    let caminho = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    if (basePrefix !== "/" && caminho.startsWith(basePrefix)) caminho = "/" + caminho.slice(basePrefix.length);
    if (caminho === "/") caminho = "/" + entry;
    let rel = normalize(caminho.slice(1));
    let arquivo = join(dir, rel);
    // Build com base absoluta: tenta também sem o primeiro segmento.
    if (!existsSync(arquivo) && rel.includes("/")) {
      const semBase = join(dir, rel.split("/").slice(1).join("/"));
      if (existsSync(semBase)) arquivo = semBase;
    }
    if (!arquivo.startsWith(dir) || !existsSync(arquivo)) {
      // SPA: rota sem extensão cai no entry; asset ausente é 404 real.
      if (!extname(caminho)) {
        res.writeHead(200, { "content-type": "text/html" });
        res.end(readFileSync(join(dir, entry)));
      } else { res.writeHead(404).end(); }
      return;
    }
    res.writeHead(200, { "content-type": MIME[extname(arquivo)] || "application/octet-stream" });
    res.end(readFileSync(arquivo));
  });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${servidor.address().port}${basePrefix === "/" ? "/" : basePrefix}`;
}

const falhas = [];
function conferir(condicao, mensagem) {
  if (!condicao) falhas.push(mensagem);
  console.log(`${condicao ? "ok" : "FALHA"}: ${mensagem}`);
}

// Estados reais da UI: carregando (placeholder inicial), vazio e erro são
// exercitados no navegador — implementação específica deste repositório.
async function exercitarEstados(page, context) {
  const texto = () => page.evaluate(() => document.body.innerText);
  conferir((await texto()).includes("Nenhum alerta ainda"), "estado vazio: nenhum alerta ainda");
  await page.fill("#f-name", "Produto QA");
  await page.fill("#f-url", "https://example.com/produto");
  await page.fill("#f-target", "abc");
  await page.locator("#add-form button[type=submit]").click();
  await page.waitForTimeout(300);
  conferir((await texto()).includes("Preço limite inválido"), "estado erro: preço limite inválido recusado com formato esperado");
}

async function diffPixels(page, atual, esperado) {
  return page.evaluate(async ([a, b]) => {
    const carregar = (src) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
    const [imgA, imgB] = await Promise.all([carregar(a), carregar(b)]);
    if (imgA.width !== imgB.width || imgA.height !== imgB.height) return 1;
    const canvas = document.createElement("canvas");
    canvas.width = imgA.width; canvas.height = imgA.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(imgA, 0, 0);
    const dadosA = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(imgB, 0, 0);
    const dadosB = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let diff = 0;
    for (let i = 0; i < dadosA.length; i += 4) {
      if (Math.abs(dadosA[i] - dadosB[i]) > 16 || Math.abs(dadosA[i + 1] - dadosB[i + 1]) > 16 || Math.abs(dadosA[i + 2] - dadosB[i + 2]) > 16) diff++;
    }
    return diff / (canvas.width * canvas.height);
  }, [`data:image/png;base64,${atual.toString("base64")}`, `data:image/png;base64,${esperado.toString("base64")}`]);
}

let browser;
try {
  // Estado carregando: o HTML inicial (antes de qualquer JS) já mostra o
  // placeholder acessível; ele some quando a interface monta.
  const htmlInicial = await (await fetch(url)).text();
  conferir(htmlInicial.includes('id="carregando-inicial"') && htmlInicial.includes('role="status"'),
    "estado carregando presente no HTML inicial (role=status)");

  browser = await chromium.launch({ executablePath: findChrome(), args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"] });
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce", bypassCSP: true });
    const page = await context.newPage();
    const mensagens = [];
    page.on("console", (msg) => mensagens.push(`console.${msg.type()}: ${msg.text()}`));
    page.on("pageerror", (err) => mensagens.push(`pageerror: ${err.message}`));
    page.on("requestfailed", (req) => mensagens.push(`requestfailed: ${req.url()}`));
    await page.clock.setFixedTime(new Date("2026-12-17T12:00:00-03:00"));
    await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
    await page.waitForTimeout(700);
    await page.evaluate(() => document.fonts && document.fonts.ready).catch((e) => { console.warn(`visual-qa: fontes nao estabilizaram (${e.message.split('\n')[0]}); a captura segue apos a espera fixa`); });

    const montado = await page.evaluate(() => !document.getElementById("carregando-inicial"));
    conferir(montado, `${viewport.nome}: carregando some após a interface montar`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    conferir(overflow <= 1, `${viewport.nome}: sem overflow horizontal (${overflow}px)`);

    if (AXE) {
      await page.addScriptTag({ path: axePath });
      const violacoes = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
        return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, exemplo: v.nodes[0]?.html?.slice(0, 160) }));
      });
      const graves = violacoes.filter((v) => ["critical", "serious"].includes(v.impact));
      for (const v of violacoes) console.log(`  axe [${v.impact}] ${v.id} (${v.nodes} nós) ${v.exemplo || ""}`);
      conferir(graves.length === 0, `${viewport.nome}: axe sem violação critical/serious (${graves.length})`);
    }

    const shot = await page.screenshot({ animations: "disabled" });
    const baseline = join(BASELINES, `${viewport.nome}.png`);
    if (atualizar) {
      mkdirSync(BASELINES, { recursive: true });
      writeFileSync(baseline, shot);
      console.log(`baseline atualizada: tests/visual-baselines/${viewport.nome}.png (${shot.length} bytes) — revisão visual obrigatória`);
    } else if (!existsSync(baseline)) {
      conferir(false, `${viewport.nome}: baseline ausente (rode com --update-baselines e revise)`);
    } else {
      const ratio = await diffPixels(page, shot, readFileSync(baseline));
      console.log(`${viewport.nome}: screenshot diff ${(ratio * 100).toFixed(3)}% (teto ${(MAX_DIFF_RATIO * 100).toFixed(0)}%)`);
      if (ratio > MAX_DIFF_RATIO) {
        mkdirSync(join(RAIZ, "visual-actual"), { recursive: true });
        writeFileSync(join(RAIZ, "visual-actual", `${viewport.nome}.png`), shot);
      }
      conferir(ratio <= MAX_DIFF_RATIO, `${viewport.nome}: regressão visual dentro do teto`);
    }

    if (viewport.nome === "desktop") await exercitarEstados(page, context);
    conferir(mensagens.length === 0, `${viewport.nome}: console/pageerror silenciosos (${mensagens.length}) ${mensagens.slice(0, 5).join(" | ")}`);
    await context.close();
  }
} finally {
  if (browser) await browser.close();
  if (servidor) servidor.close();
}
if (falhas.length) {
  console.error(`VISUAL-QA NÃO PASSA: ${falhas.length} falha(s)`);
  process.exit(1);
}
console.log("VISUAL-QA PASSA: desktop/tablet/mobile, console zero, estados exercitados.");
