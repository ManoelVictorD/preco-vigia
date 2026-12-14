// console-check.mjs — A39: console do painel totalmente silencioso.
// Abre o painel servido pelo próprio preco-vigia no Chrome/Chromium
// headless via CDP (sem dependências: WebSocket nativo do Node 24, mesmo
// padrão dos pares), captura TODAS as mensagens do console (console API,
// exceções não tratadas e entradas do Log do navegador), interage de
// verdade (conecta com a chave de teste, lista os produtos e cadastra um
// produto sintético) e FALHA (exit 1) se houver qualquer mensagem ou se
// a interação não completar. Exit 0 só com 0 mensagens e fluxo completo.
// Uso: PRECO_CONSOLE_API_KEY=<chave-de-teste> node scripts/console-check.mjs [url-do-painel]
// Binário: CHROME_PATH ou google-chrome/chromium do ambiente.
import { spawn, execSync } from "node:child_process";
import { get as httpGet } from "node:http";

const url = process.argv[2] || "http://127.0.0.1:3100/panel/";
const apiKey = process.env.PRECO_CONSOLE_API_KEY || "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Log injection (CodeQL js/log-injection): nada vindo de argv/página vai
// ao log com quebra de linha ou caractere de controle — sem isso, uma URL
// ou mensagem de console forjada poderia falsificar linhas do log do CI.
const cleanForLog = (v) =>
  String(v ?? "").replace(/[\r\n]/g, "").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");

if (!apiKey) {
  console.error("FALHOU: defina PRECO_CONSOLE_API_KEY com a chave de teste do servidor local.");
  process.exit(2);
}

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    try {
      const p = execSync(`command -v ${name}`, { encoding: "utf8" }).trim();
      if (p) return p;
    } catch { /* próximo */ }
  }
  throw new Error("nenhum Chrome/Chromium encontrado (defina CHROME_PATH)");
}

const port = 9333;
const proc = spawn(findChrome(), [
  "--headless=new", "--no-sandbox", "--disable-gpu",
  `--remote-debugging-port=${port}`, "about:blank",
], { stdio: "ignore" });

try {
  let wsUrl = null;
  for (let i = 0; i < 150 && !wsUrl; i += 1) {
    try {
      // Endpoint CDP do Chrome local lançado por este script: loopback
      // fixo 127.0.0.1, porta fixa, sem dado sensível; http é o único
      // transporte do /json/list local (não é request de app).
      const j = await new Promise((resolve, reject) => {
        const req = httpGet(`http://127.0.0.1:${port}/json/list`, (res) => {
          let data = "";
          res.on("data", (c) => { data += c; });
          res.on("end", () => {
            try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
          });
        });
        req.on("error", reject);
        req.setTimeout(2000, () => req.destroy(new Error("CDP timeout")));
      });
      wsUrl = j[0]?.webSocketDebuggerUrl || null;
    } catch { /* aguardando o navegador subir */ }
    if (!wsUrl) await sleep(200);
  }
  if (!wsUrl) throw new Error("CDP não respondeu");

  const msgs = [];
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) =>
    new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === "Runtime.consoleAPICalled") {
      msgs.push(`console.${m.params.type}: ${(m.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ")}`);
    }
    if (m.method === "Runtime.exceptionThrown") {
      msgs.push(`exception: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || ""}`);
    }
    if (m.method === "Log.entryAdded") {
      msgs.push(`log.${m.params.entry.level}: ${m.params.entry.text}`);
    }
    if (m.method === "Page.javascriptDialogOpening") {
      msgs.push(`dialog: ${m.params.message || m.params.type}`);
      void send("Page.handleJavaScriptDialog", { accept: true });
    }
  };

  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) {
      throw new Error(r.result.exceptionDetails.exception?.description || "evaluate falhou");
    }
    return r.result?.result?.value;
  };
  const waitFor = async (expression, label) => {
    for (let i = 0; i < 75; i += 1) {
      if (await evaluate(expression)) return;
      await sleep(200);
    }
    throw new Error(`tempo esgotado aguardando: ${label}`);
  };

  await send("Runtime.enable");
  await send("Log.enable");
  await send("Page.enable");
  await send("Page.navigate", { url });
  await waitFor("document.readyState === 'complete' && !!document.getElementById('api-key')", "painel montar");

  // Conecta com a chave de teste e lista (stats + produtos demo).
  await evaluate(`document.getElementById('api-key').value = ${JSON.stringify(apiKey)}; document.getElementById('key-save').click(); true`);
  await waitFor("document.getElementById('live-text')?.textContent === 'conectado'", "conectar com a chave");
  await waitFor("document.getElementById('products-body')?.textContent.includes('(DEMO)')", "listar produtos");

  // Cadastra um produto sintético pelo formulário (sem checagem imediata:
  // o agendador do CI fica com tick longo e nada busca URL externa aqui).
  await evaluate(`document.getElementById('f-name').value = 'Produto Console-Check (sintético)';
    document.getElementById('f-url').value = 'https://exemplo.com/produto/console-check';
    document.getElementById('add-form').requestSubmit(); true`);
  await waitFor(
    "document.getElementById('products-body')?.textContent.includes('Produto Console-Check')",
    "produto cadastrado aparecer na lista",
  );
  await sleep(1000);

  const state = await evaluate(
    "location.href + ' | ' + document.readyState + ' | ' + document.title",
  );
  console.log(`console-check: ${cleanForLog(state)}`);
  console.log(`console-check: ${msgs.length} mensagem(ns) no console`);
  for (const m of msgs) console.log(`  ${cleanForLog(m.slice(0, 300))}`);
  ws.close();
  if (!String(state).startsWith(url) || msgs.length > 0) process.exit(1);
  console.log("OK: console totalmente silencioso — 0 mensagens (login, listagem e cadastro exercitados).");
} finally {
  proc.kill();
}
