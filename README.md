# preco-vigia

**Vigia de preços de concorrente com alerta no WhatsApp — auto-hospedado.**

Você perde venda para o concorrente sem saber o preço dele. Hoje você visita o site dele à mão, quando lembra. O preco-vigia vigia por você: cadastre a URL da página do produto, e ele checa o preço no intervalo que você definir, guarda o histórico, desenha o gráfico e dispara um alerta quando o preço cair abaixo do limite que você marcou — ou quando mudar.

> **Uso responsável.** O preco-vigia respeita o `robots.txt` do site monitorado, se identifica com User-Agent próprio, espera entre as checagens e nunca tenta burlar captcha, paywall ou qualquer proteção. Monitore apenas páginas públicas e respeite os termos do site. Leia a seção [Uso responsável](#uso-responsável) antes de usar.

## Captura de tela

![Captura de tela da interface do projeto](tests/visual-baselines/desktop.png)

## O que ele faz

- **Cadastro de produtos** — nome, URL da página do concorrente, seletor CSS do preço (opcional), preço limite, queda mínima para alertar (%), intervalo entre checagens (5 min a 24 h), webhook de alerta (opcional).
- **Checagem agendada** — o agendador busca a página no intervalo definido, com atraso mínimo entre buscas ao mesmo host (padrão 30 s) para não sobrecarregar o site.
- **Extração de preço** — JSON-LD (`Product`/`Offer`) → meta tags (`product:price:amount`) → seletor CSS → varredura de `R$` no texto. Preços em centavos, moeda BRL.
- **Histórico + gráfico** — cada checagem vira um ponto de preço; o painel desenha o gráfico de evolução e mostra preço atual, anterior e variação.
- **Regras de alerta** — abaixo do limite, queda maior ou igual ao percentual configurado, qualquer mudança de preço (opcional).
- **Alerta por webhook e/ou link wa.me** — o alerta padrão é um POST JSON para o webhook configurado, ou um link `wa.me` pronto para abrir no WhatsApp. **O projeto não usa API não oficial de WhatsApp por padrão** (ver [o aviso sobre WhatsApp](#aviso-sobre-o-whatsapp)).
- **Painel web** — produtos monitorados, gráfico de histórico, regras de alerta, log de checagens e alertas enviados, tudo numa página só.
- **API REST + OpenAPI** — `/v1/products`, `/v1/products/:id/check`, `/v1/products/:id/history`, `/v1/alerts`, `/v1/checks`, `/v1/stats`, `/openapi.json`.

## Como rodar

### Pré-requisitos

- Node.js **≥ 24.24.0** (versão com o patch de segurança de 09/dez/2026 — baseline A32).
- Docker (opcional, para rodar em container).

### Local

```bash
npm ci
npm run build
PRECO_API_KEY="sua-chave-secreta" PRECO_SEED_DEMO="true" npm start
```

Abra `http://localhost:3000/panel/` e cole a chave de API no campo do topo.

Variáveis de ambiente:

| Variável | Padrão | O que faz |
|---|---|---|
| `PRECO_API_KEY` | gerada no 1º boot e salva em `<pasta-do-banco>/.api-key` (0600) | Chave de API (`X-Api-Key`). Fixe em produção. |
| `PRECO_DB_PATH` | `./data/preco-vigia.db` | Caminho do SQLite. |
| `PORT` / `HOST` | `3000` / `127.0.0.1` | Porta e host do servidor. |
| `PRECO_WHATSAPP_NUMBER` | — | Número (só dígitos, com DDI) para o link wa.me dos alertas. |
| `PRECO_WEBHOOK_URL` | — | Webhook padrão dos alertas (quando o produto não tem um próprio). |
| `PRECO_FETCH_TIMEOUT_MS` | `15000` | Timeout da busca da página. |
| `PRECO_DNS_TIMEOUT_MS` | `5000` | Prazo da resolução DNS: sem resposta, o destino é bloqueado (fail closed) — um DNS lento não trava a checagem nem o agendador. |
| `PRECO_MAX_BODY_BYTES` | `1048576` | Teto do corpo da página (1 MB). |
| `PRECO_MIN_HOST_DELAY_MS` | `30000` | Atraso mínimo entre buscas ao mesmo host. |
| `PRECO_CHECK_CONCURRENCY` | `2` | Checagens em paralelo por passada. |
| `PRECO_SEED_DEMO` | `false` | Cria 2 produtos de demonstração (dados sintéticos, pausados). |
| `PRECO_ALLOW_PRIVATE_HOSTS` | `false` | **Só para teste local**: desativa a proteção SSRF. Nunca em produção. |

### Docker

```bash
docker compose up --build
```

O banco persiste no volume `preco-vigia-data`. Sem `PRECO_API_KEY`, a chave gerada no 1º boot é salva em `/app/data/.api-key` (modo 0600, dentro do volume) e reutilizada nos boots seguintes — leia o arquivo para copiar a chave. Mesmo assim, fixe `PRECO_API_KEY` no `docker-compose.yml` (ou num `.env`) em produção.

### Exposição / TLS

Por padrão o compose publica a porta só em `127.0.0.1:3000` (acesso local). Para expor na internet, coloque um proxy reverso com TLS na frente (ex.: Caddy ou nginx com certificado Let's Encrypt) e nunca exponha a porta 3000 diretamente — a API só fala HTTP e a chave (`X-Api-Key`) precisa de TLS para não trafegar em claro.

## Como cadastrar um produto

1. No painel, preencha **nome**, **URL da página do produto** e **preço limite (R$)**.
2. Ajuste a **queda mínima (%)** e o **intervalo entre checagens** se quiser.
3. Se o preço não for encontrado automaticamente, informe o **seletor CSS** do elemento que mostra o preço (ex.: `.preco-venda`, `#preco`, `[data-preco]`).
4. Opcional: um **webhook (https)** para receber o alerta como POST JSON.
5. Clique em **Começar a vigiar** — e em **Checar agora** na tabela para a primeira checagem imediata.

O alerta chega como:

```json
{
  "event": "price_alert",
  "kind": "below_target",
  "product": { "id": "...", "name": "Fone X200", "url": "https://loja-concorrente.com.br/..." },
  "old_price_cents": 24990,
  "new_price_cents": 18990,
  "old_price": "R$ 249,90",
  "new_price": "R$ 189,90",
  "message": "Preço Vigia: Fone X200 está R$ 189,90 (limite R$ 199,90) — ...",
  "wa_link": "https://wa.me/5511999999999?text=...",
  "checked_at": "2026-12-08T05:00:00.000Z"
}
```

Sem webhook e sem número de WhatsApp, o alerta fica visível só no painel (canal `panel`).

## Uso responsável

O preco-vigia foi feito para monitorar **páginas públicas de produtos, com respeito ao site monitorado**:

- **robots.txt é lei aqui.** Antes de buscar qualquer página, o vigia baixa o `robots.txt` da origem e verifica se o caminho está liberado para o user-agent `preco-vigia`. Caminho bloqueado = checagem registrada como `blocked_robots`, sem buscar a página.
- **User-Agent identificável.** Toda busca usa `preco-vigia/1.0 (+https://github.com/ManoelVictorD/preco-vigia)` — o dono do site sabe quem está visitando e pode bloquear pelo `robots.txt` quando quiser.
- **Sem pressa.** Atraso mínimo de 30 s entre buscas ao mesmo host, intervalo mínimo de 5 min por produto, no máximo 3 redirects, timeout de 15 s e teto de 1 MB por página.
- **Sem burla.** O projeto **não** tenta contornar captcha, paywall, bloqueio por IP, login ou qualquer medida de proteção do site. Se o site bloquear, a checagem falha e fica registrada — é o comportamento esperado.
- **Respeite os termos do site monitorado.** Monitore apenas o que é público e permitido. O uso é de responsabilidade de quem opera o vigia.

## Aviso sobre o WhatsApp

O alerta padrão do preco-vigia é **webhook** (POST JSON) e/ou **link `wa.me`** (você abre o link e envia a mensagem pelo WhatsApp normal). O projeto **não** usa API não oficial de WhatsApp (bibliotecas como Baileys/Evolution API) por padrão — e nem deve: o uso de API não oficial viola os termos do WhatsApp e **pode levar ao banimento do número**.

Se você decidir integrar uma API não oficial por conta própria no webhook:

- use um **número dedicado** (nunca o seu número pessoal);
- respeite os limites de envio (poucas mensagens por dia, sem rajada);
- nunca envie spam nem mensagem não solicitada;
- saiba que o risco de banimento existe e é seu.

A API oficial (WhatsApp Cloud API) é o caminho recomendado para envio automático em escala.

## Segurança

- **SSRF mitigado (B10):** toda URL (produto e webhook) é validada antes da busca — IP privado, loopback, link-local/metadata (`169.254.169.254`), RFC 1918, CGNAT e formas numéricas de IP (decimal, hexadecimal, octal) são bloqueados; cada redirect é revalidado.
- **Validação de entrada (A9):** tudo validado com Zod — URL, seletor, preços, intervalos, webhook (só `https://`).
- **Autenticação:** `X-Api-Key` em toda a API (exceto `/v1/health`), comparada em tempo constante; rate limiting por chave (120/min, 429 com `Retry-After`).
- **Erros genéricos (A8):** nenhuma resposta expõe stack trace, caminho interno ou detalhe de infra.
- **Logs sem dado sensível (A11):** logs estruturados, sem URL de produto com dado pessoal, sem chave e sem conteúdo de mensagem.
- **Sem segredo no código (A1):** Gitleaks bloqueante no CI + secret scanning do GitHub.
- **Dependências auditadas (A2):** `npm audit --audit-level=high` bloqueante no CI.
- **SAST (A3/A19):** Semgrep bloqueante em ERROR com envio de SARIF ao code scanning.

Detalhes, ameaças e exceções: [`THREAT-MODEL.md`](THREAT-MODEL.md). Como reportar vulnerabilidade: [`SECURITY.md`](SECURITY.md). Arquitetura: [`docs/architecture.md`](docs/architecture.md).
- **Canary token (A49):** tripwire de detecção — https://canarytokens.com/feedback/static/jdlrk7d23m8en1822kxn020l3/index.html — se alguém acessar essa URL, um alerta vai para o e-mail de monitoramento do mantenedor.
## Desenvolvimento

```bash
npm ci
npm test          # Vitest — 106 testes (preço, SSRF, robots, alertas, API, adversário)
npm run lint      # ESLint
npm run typecheck # tsc --noEmit
npm run build     # tsc
npm run dev       # tsx watch src/server.ts
```

## Roadmap

- [ ] Seletor por produto com teste interativo ("testar seletor" antes de salvar).
- [ ] Suporte a múltiplos preços por página (à vista / parcelado).
- [ ] Exportação do histórico em CSV.
- [ ] Alerta por e-mail (webhook genérico já cobre via n8n/Notifica-Hub).
- [ ] Comparação entre concorrentes (mesmo produto, vários sites, um gráfico só).
- [ ] Modo "respeitar Crawl-delay" do robots.txt (hoje o atraso mínimo por host já cobre).

## Licença

MIT — ver [`LICENSE`](LICENSE).


Matriz de camadas de testes (baseline A65): [docs/MATRIZ-TESTES.md](docs/MATRIZ-TESTES.md).
