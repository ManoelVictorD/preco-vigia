# Arquitetura — preco-vigia

## Visão geral

Um único processo Node.js (Fastify + TypeScript) com SQLite local, um
agendador embutido e um painel web estático. Sem Redis, sem SaaS pago, sem
serviço externo obrigatório.

```
                    ┌─────────────────────────────┐
                    │        preco-vigia          │
                    │                             │
  operador ──► API  │  Fastify + Zod + X-Api-Key  │
  (painel)          │  rate limit · headers ·     │
                    │  erro genérico              │
                    │                             │
                    │  ┌──────────┐  ┌──────────┐ │
                    │  │ Checker  │  │Scheduler │ │
                    │  │ (checa   │◄─│(a cada   │ │
                    │  │  preços) │  │ 15 s)    │ │
                    │  └────┬─────┘  └──────────┘ │
                    │       │                     │
                    │  ┌────▼──────────────────┐  │
                    │  │ SQLite (better-sqlite3│  │
                    │  │  WAL): products,      │  │
                    │  │  price_points, alerts │  │
                    │  │  events (append-only) │  │
                    │  └───────────────────────┘  │
                    └──────┬──────────────┬───────┘
                           │ busca HTTP   │ POST alerta
                           ▼              ▼
                    site do concorrente   webhook do
                    (robots.txt + página) operador
```

## Módulos (`src/`)

| Módulo | Papel |
|---|---|
| `server.ts` | Monta o Fastify: segurança (headers, auth, rate limit, erro global), painel estático, OpenAPI; `main()` sobe o servidor e o agendador. |
| `config.ts` | Tudo por variável de ambiente, com falha fechada (chave gerada no boot quando ausente). |
| `db.ts` | SQLite: `products`, `price_points` (log de checagens + base do gráfico), `alerts`, `events` (trilha append-only). Preços em centavos. |
| `routes/api.ts` | Rotas `/v1/*`: CRUD de produtos, checagem manual, histórico, alertas, log, estatísticas, saúde. |
| `schemas.ts` | Validação Zod de toda entrada (URL, seletor, preços, intervalos, webhook só `https://`). |
| `services/checker.ts` | O coração: valida SSRF → robots.txt → busca → extrai → grava → avalia regras → dispara alerta. |
| `services/scheduler.ts` | Varre produtos com checagem vencida e roda o checador com concorrência fixa. |
| `ssrf.ts` | `assertPublicUrl`: bloqueia IP privado/loopback/link-local/CGNAT/TEST-NET/multicast e formas numéricas de IP (decimal, hex, octal). |
| `robots.ts` | Baixa e interpreta o `robots.txt` (grupos por user-agent, `Allow`/`Disallow` com `*` e `$`, regra mais longa vence), com cache por origem. |
| `fetcher.ts` | `safeFetch`: timeout, teto de 1 MB, redirects revalidados (máx. 3), User-Agent identificável. |
| `price.ts` | Extração de preço: JSON-LD → meta → seletor CSS (parser próprio) → fallback `R$`; `parseBrlPrice` para formatos brasileiros. |
| `panel/` | Painel web (HTML/CSS/JS puros, sem dependência externa): produtos, gráfico em canvas, regras, alertas, log. |

## Fluxo de uma checagem

1. O agendador (ou `POST /v1/products/:id/check`) chama `Checker.checkProduct`.
2. `assertPublicUrl` valida o destino (SSRF). Recusado → ponto `blocked_ssrf`.
3. `RobotsChecker.isAllowed` verifica o `robots.txt` da origem. Bloqueado → ponto `blocked_robots`, sem buscar a página.
4. `throttleHost` espera o atraso mínimo por host.
5. `safeFetch` busca a página (timeout 15 s, 1 MB, redirects revalidados).
6. `extractPriceFromHtml` extrai o preço (fonte registrada em `source`).
7. O ponto de preço é gravado; o preço anterior é comparado com as regras
   (`below_target`, `price_drop`, `price_change`).
8. Cada alerta disparado é enviado (webhook → `sent`/`failed`; sem webhook,
   link `wa.me` → `link_ready`; sem nada, só painel → `panel_only`) e
   registrado em `alerts` + `events`.

## Máquina de estados da checagem

```
produto habilitado + next_check_at vencido
        │
        ▼
  SSRF? ── não ──► robots.txt? ── liberado ──► busca ──► extrai preço
    │                  │                            │           │
    │ bloqueado        │ bloqueado                  │ erro      │ ok
    ▼                  ▼                            ▼           ▼
  blocked_ssrf    blocked_robots              fetch_error   ponto ok
                                                              + alertas?
```

## Decisões

- **SQLite, não Postgres:** auto-hospedado, um binário só, sem serviço
  externo; o volume de dados (um preço por checagem) cabe folgado.
- **Sem biblioteca de scraping:** o extrator é próprio (JSON-LD, meta,
  seletor, fallback) para não ampliar a superfície de dependências e
  manter o `npm audit` limpo.
- **Sem API não oficial de WhatsApp por padrão:** o alerta é webhook ou
  link `wa.me` — o risco de banimento do número fica fora do projeto.
- **Falha fechada:** qualquer erro de validação, SSRF ou robots resulta em
  negação (nunca em liberação) — OWASP Top 10:2025 A10.
- **Teste local com `PRECO_ALLOW_PRIVATE_HOSTS`:** escape hatch explícito,
  só por variável de ambiente, com aviso no boot — nunca em produção.
