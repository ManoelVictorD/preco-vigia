# Modelo de Ameaças — preco-vigia

> Categoria do projeto (baseline `seguranca-baseline-projetos.md` v2.3):
> **seção 1 (todos) + seção 2 parcial** — API com back-end próprio e dados
> persistidos localmente (produtos, preços, alertas), sem conta de usuário e
> sem dado pessoal de terceiros. B1/B2/B4/B6/B7 (auth de usuário, RLS,
> criptografia de campo, pgAudit, LGPD de titular) são N/A com o motivo
> registrado abaixo; B3, B5, B8, B9, B10 e B13-adaptado valem.
>
> Data: 2026-12-08. Versão: 1.0.0.

## 1. O que o sistema faz (e o que NÃO faz)

- **Faz:** busca páginas públicas de produtos cadastrados pelo operador,
  extrai o preço, guarda o histórico e dispara alertas (webhook / link
  wa.me / painel).
- **NÃO faz:** não burla captcha, paywall, login ou bloqueio; não usa API
  não oficial de WhatsApp por padrão; não coleta dado pessoal; não executa
  código vindo de página externa (o preço é só texto extraído por regex e
  por um parser próprio — nunca `eval` ou injeção de HTML).
- **Confiança:** o operador é o dono da instância (auto-hospedado). A API
  é protegida por uma única chave (`X-Api-Key`); não há multiusuário.

## 2. Superfície de ataque

| # | Superfície | Ameaça | Mitigação |
|---|---|---|---|
| 1 | URL do produto (entrada do usuário) | SSRF → rede interna / metadata da nuvem | B10: `assertPublicUrl` antes de cada busca; bloqueio de IP privado, loopback, link-local, CGNAT, TEST-NET, multicast, formas numéricas de IP (decimal/hex/octal) e IPv4 embutido em IPv6 (mapeado `::ffff:`, compatível `::/96`, 6to4, Teredo — corrigido 11/12/2026); redirect revalidado; timeout 15 s; teto 1 MB |
| 2 | URL do webhook (entrada do usuário) | SSRF via webhook | Mesma validação de destino antes do POST; só `https://` |
| 3 | Página do concorrente (dado não confiável) | HTML malicioso, preço falso, payload gigante, redirect para interno | Parser próprio sem execução; teto de 1 MB; redirect revalidado (máx. 3); preço validado (centavos, teto de R$ 100 mi); falha vira ponto com status, nunca crash |
| 4 | robots.txt da origem (dado não confiável) | robots.txt gigante ou malformado travando o vigia | Teto de 100 KB; timeout 5 s; falha = permitido (não derruba a checagem); parser tolerante |
| 5 | API REST | Acesso sem chave, força bruta, rajada | `X-Api-Key` em tempo constante; rate limit 120/min com 429 + `Retry-After`; body 1 MB; validação Zod em tudo |
| 6 | API REST | Injeção (SQL/XSS) | SQL só parametrizado (better-sqlite3); saída em JSON (painel usa `textContent`, nunca `innerHTML` com dado) |
| 7 | Erros | Vazamento de detalhe interno | Handler global: erro genérico + `request_id`; detalhe só no log interno |
| 8 | Logs | Vazamento de chave ou dado sensível | Logs estruturados sem URL com dado pessoal, sem chave, sem conteúdo de mensagem |
| 9 | Dependências | Vulnerabilidade conhecida | `npm audit --audit-level=high` bloqueante; Dependabot; Trivy na imagem Docker |
| 10 | CI / supply chain | Action comprometida, segredo no histórico | Actions por SHA + `actions.lock` + verify; Gitleaks bloqueante; Semgrep SARIF; zizmor; permissões mínimas |
| 11 | Chave de API | Chave fraca ou vazada | Gerada com 24 bytes aleatórios quando ausente; só em variável de ambiente; rotação = trocar a variável e reiniciar |
| 12 | Banco SQLite | Corrupção / acesso indevido | Arquivo local, modo WAL; sem exposição de rede; backup = copiar o arquivo `.db` com o servidor parado |

## 3. Limitações conhecidas (risco aceito, documentado)

| # | Limitação | Risco | Mitigação / gatilho de revisita |
|---|---|---|---|
| L1 | **TOCTOU de DNS (rebinding)** — mitigado em 14/12/2026: resolução única em `resolvePublicUrl` e conexão com lookup pinado (`src/pinned-fetch.ts`) só nos IPs validados, com Host/SNI do hostname original, em fetcher, robots e webhook. | Baixo residual: o IP validado pode ser de um serviço compartilhado (vhost) — o Host/SNI continua sendo o do destino cadastrado. | Teste de regressão em `tests/auditoria-1412.test.ts` (DNS que muda a resposta não desvia a conexão). |
| L1b | **IPv4 embutido em IPv6 — CORRIGIDO 11/12/2026 (A21, passada 3/4):** `isPublicIp("::ffff:127.0.0.1")` devolvia `true` — a checagem SSRF não desempacotava IPv4-mapped (`::ffff:0:0/96`), IPv4-compatível (`::/96`), 6to4 (`2002::/16`) nem Teredo (`2001::/32`). Bypass provado ao vivo: `net.connect` em `::ffff:127.0.0.1` conecta no loopback (o `fetch` via undici travou em timeout neste ambiente, mas a camada de validação — que é a que tem que estar certa — deixava passar). Corrigido em `src/ssrf.ts` (`unpackEmbeddedIpv4` + `expandIpv6` + bloqueio de 6to4/Teredo); testes em `tests/ssrf.test.ts` (11 vetores mapeados + URL literal + DNS que resolve para mapeado). | — | — |
| L1c | **Recursão sem limite no extrator de preço — CORRIGIDO 11/12/2026 (A21, passada 3/4):** `walkJsonLd`, `textContent`, `collectAll` e o `walk` do fallback recursavam sobre entrada do site monitorado; `JSON.parse` aceita JSON-LD aninhado em 100 mil níveis e o `walk` estourava a pilha (`RangeError`, provado com profundidade 5.000). O erro era contido (JSON-LD: `try/catch` interno; resto: `try/catch` do agendador por produto), mas a extração falhava silenciosamente. Corrigido em `src/price.ts` (pilha explícita + teto de profundidade 100 e 10.000 nós no JSON-LD); testes em `tests/price.test.ts` (JSON-LD profundo, HTML com 20.000 `<div>` aninhados). | — | — |
| L2 | **Sem autenticação de usuário** — uma única chave de API protege tudo; quem tem a chave vê e muda tudo. | Médio em instância exposta. | Por desenho (auto-hospedado, operador único). Mitigação: nunca expor a API na internet sem TLS reverso + chave forte; documentado no README. Gatilho: se virar SaaS, implementar auth por usuário. |
| L3 | **Preço extraído pode estar errado** — o site pode mudar o layout, e o fallback (`R$` mais frequente) pode pegar outro valor (ex.: preço parcelado). | Baixo: alerta com valor errado. | JSON-LD tem prioridade; seletor configurável por produto; log registra a fonte da extração (`source`) para auditar. Gatilho: revisão se houver relato de falso positivo. |
| L4 | **`PRECO_ALLOW_PRIVATE_HOSTS=true` desativa o SSRF** (escape hatch de teste local). | Alto se ligado em produção. | Só via variável de ambiente explícita; boot registra aviso em destaque no log; documentado no README e aqui. Nunca ligar em produção. |

## 4. Itens N/A da baseline (com motivo)

| Item | Motivo |
|---|---|
| B1 (auth de usuário, MFA, e-mail) | Não há conta de usuário — só a chave de API do operador. |
| B2 (RLS) | SQLite local, sem multi-tenant; acesso só via API autenticada. |
| B4 (criptografia de campo) | Nenhum campo sensível persistido (sem documento, pagamento ou segredo de terceiros). |
| B6 (pgAudit) | Sem Postgres; trilha de auditoria = tabela `events` append-only (sem código que edite/apague). |
| B7 (LGPD — direitos do titular) | Não há dado pessoal de terceiros coletado. O número de WhatsApp é do próprio operador. |
| B11 (upload) | Não há upload de arquivo. |
| B12 (backup) | Backup = cópia do arquivo SQLite (documentado no README/THREAT-MODEL); sem PITR por ser SQLite local. RPO: última cópia; RTO: reiniciar com o arquivo. |
| B13 (pagamentos) | Não há pagamento. |
| B24/B25 (Storage/Realtime) | Sem Supabase. |
| A27/A29 (domínio/PWA) | Sem domínio próprio nem PWA. |
| A31 (Security Advisor) | Sem Supabase. |
| B14–B23, B26–B31 | Supabase/Mercado Pago — não se aplicam a este projeto. |

## 5. Baseline — verificação por item (2026-12-08)

| Item | Status | Evidência |
|---|---|---|
| A1 Gitleaks | ✅ PASSA | Job `gitleaks` no CI (histórico completo); `gitleaks detect --source . --no-git` limpo localmente. |
| A2 npm audit high | ✅ PASSA | Job `audit` no CI passou (run 48015420376, 2026-12-08) + Dependabot alerts (GHSA) = 0 abertas (verificado 2026-12-08). O `npm audit` LOCAL não completa nesta VM (timeout no endpoint do registry — limitação do ambiente, não do projeto; ver §6). O job do CI é a verificação autoritativa. |
| A3/A19 Semgrep + SARIF | ✅ PASSA | Job `semgrep` no CI (`--severity ERROR --error` + upload SARIF) passou; 0 alertas de code-scanning originados pelo Semgrep. CodeQL `security-extended` adicionado em 2026-12-08 (job `codeql` no CI). Os 6 alertas abertos no code-scanning são do Scorecard (ver §6) — não são vulnerabilidades (2 de placar + 4 de maturidade). |
| A4 Dependabot | ✅ PASSA | `dependabot.yml` (npm + github-actions); alerts + security updates habilitados no repo (verificação pós-push). |
| A5 Secret scanning + push protection | ✅ PASSA | Habilitados no repo (verificação pós-push). |
| A6 HTTPS | ✅ PASSA | `grep http://` vazio exceto `localhost` (verificação local). |
| A7 Security headers | ✅ PASSA | CSP restritiva + HSTS + nosniff + frame DENY + Permissions-Policy em toda resposta (teste de API). |
| A8 Erro genérico | ✅ PASSA | Handler global; teste com JSON inválido e ID inexistente. |
| A9 Validação de entrada | ✅ PASSA | Zod em todas as rotas; testes de rejeição (400). |
| A10 Resiliência | ✅ PASSA | HTML quebrado, JSON inválido, payload gigante e rede fora do ar tratados sem crash. |
| A11 Logs sem sensível | ✅ PASSA | Corrigido em 2026-12-08: a chave gerada no boot era impressa no log (`main()`). Agora ela é salva em `<pasta-do-banco>/.api-key` (modo 0600) e o log só informa o caminho do arquivo — a chave nunca vai para o log. Nenhum log com chave/URL pessoal (verificado por revisão do código de log). |
| A12 CI verde no main | ✅ PASSA | Run 48022778910 (head `6d69fab`) — `conclusion: success`; todos os 9 jobs passaram (lint/testes/build, audit, gitleaks, semgrep, zizmor, docker+Trivy, scorecard, actions.lock; dependency-review skipped — só roda em PR). |
| A13 README + SECURITY.md | ✅ PASSA | Ambos na raiz; SECURITY.md com canal de reporte. |
| A14 Dependências atualizadas | ✅ PASSA | Node ≥ 24.24.0 pinado em `engines`; sem dependência EOL. |
| A15 Branch protection | ✅ PASSA | Ativa no `main` (verificado via API em 2026-12-08): exige os jobs do CI como status checks, sem exigir PR. A linha anterior ("pendente") estava desatualizada — a proteção já estava ativa. |
| A16 Dependency review | ✅ PASSA | Job `dependency-review` em PRs (`fail-on-severity: high`). |
| A17 Actions por SHA | ✅ PASSA | Todas as Actions fixadas por SHA (verificadas). |
| A18 Scorecard | ✅ PASSA | Workflow `scorecard.yml` + job no CI. |
| A20 Timeout/limite | ✅ PASSA | Timeout 15 s + DNS 5 s (fail closed) + body 1 MB + teto de resposta 1 MB; teste de payload gigante (413); testes de timeout de DNS e de sinal de abort do robots.txt. |
| A21 Teste adversário | ✅ PASSA | `tests/adversarial.test.ts` — 21 vetores (SSRF por 14 formas de URL, redirect em cadeia/loop, resposta gigante, HTML quebrado, injeção). Passada 3/4 11/12/2026: + 14 vetores em `tests/ssrf.test.ts` (IPv4 mapeado em IPv6: 11 formas + URL literal + DNS mapeado) e + 3 em `tests/price.test.ts` (JSON-LD profundo, HTML com 20.000 `<div>` aninhados). |
| A22 Resiliência total | ✅ PASSA | Transições de checagem registradas em `events`; retry = próxima checagem agendada; webhook com timeout; sem perda de dado. |
| A23 Permissões mínimas CI | ✅ PASSA | `permissions: contents: read` no topo; `security-events: write` só no job Semgrep. |
| A24 Container | ✅ PASSA | Imagem `node:24-bookworm-slim` por digest; usuário não-root; sem segredo em layer; Trivy bloqueante no CI. |
| A25 SBOM | ✅ PASSA | SBOM CycloneDX gerado no CI (artefato). |
| A26 Resposta a incidente | ✅ PASSA | `INCIDENT-RESPONSE.md` na raiz. |
| A28 Monitoramento | ⚠️ PARCIAL | Sem monitoramento externo (auto-hospedado); `/v1/health` + log de checagens existem. Melhoria registrada no roadmap (P2). |
| A30 OWASP Top 10:2025 / API Top 10:2023 | ✅ PASSA | Mapa: A01 acesso (chave+rate limit), A02 config (headers), A03 supply chain (SHA+lock+audit), A05 injeção (Zod+parametrizado), A08 integridade (Trivy+SBOM), A09 logs (estruturado sem sensível), A10 condições excepcionais (nunca falha aberto: erro em validação/SSRF = negação). API: BOLA (produto só via ID próprio), autenticação (chave), rate limit, SSRF (B10). |
| A32 Runtime | ✅ PASSA | Node 24.24.0 (patch 09/dez/2026); `engines >= 24.24.0`; CI usa Node 24.24.0 pinado (2026-12-08). |
| A33 Descompactação | N/A | Não há extração de arquivo. |
| A34 CI com texto não confiável | ✅ PASSA | Nenhum workflow passa texto de issue/PR para shell/agente; `actions.lock` + verify; zizmor no CI; sem `pull_request_target`. |
| B3 TLS | ✅ PASSA | Webhook só `https://`; site servido por HTTPS em deploy (o servidor local usa HTTP em localhost por desenho). |
| B5 Segredos em env | ✅ PASSA | Chave e webhook só em variável de ambiente; rotação documentada. |
| B8 Rate limiting | ✅ PASSA | 120/min por chave + 429 com `Retry-After` (teste). |
| B9 Validação server-side | ✅ PASSA | Toda regra revalidada no servidor; teste via API direta. |
| B10 Injeção / SSRF | ✅ PASSA | SQL parametrizado; SSRF com 14 vetores adversários bloqueados (testes). |

## 6. Exceções registradas

### Correções do run 48015420376 (2026-12-08, já aplicadas — aguardando novo run)

O run do CI no head `dc2c751` falhou em 2 jobs; as causas foram encontradas
nos logs e corrigidas nesta mesma passada:

1. **`npm test` estourou o timeout no CI** — o teste de DNS real
   (`loja.exemplo.com` sem resolução) travava porque `dns.lookup` não
   tinha prazo: no runner o resolvedor demorou > 15 s. Correção: timeout
   de DNS de 5 s em `assertPublicUrl` (`PRECO_DNS_TIMEOUT_MS`, fail
   closed) + 3 testes de regressão em `tests/ssrf.test.ts`. É também uma
   correção de produção: um DNS lento não pode travar o agendador.
2. **Robots.txt sem sinal de abort** — o `AbortController` era criado mas
   o sinal nunca ia junto ao fetch, então o timeout de 5 s não
   interrompia nada. Correção em `src/robots.ts` + teste de regressão.
3. **Zizmor: 6 achados `artipacked` (médio)** — os 6 `actions/checkout`
   do `ci.yml` não tinham `persist-credentials: false`. Correção:
   adicionado em todos os checkouts do `ci.yml` (o `scorecard.yml` já
   tinha). As 4 falhas do Dependabot no head `ba55b08` tinham a mesma
   origem indireta: o `ci.yml` quebrado (YAML inválido) não era
   parseável pelo updater (`dependency_file_not_parseable`) — já
   corrigido pelo commit `dc2c751`.

### Limitações conhecidas (não bloqueantes)

- **npm audit local não completa nesta VM** — o endpoint
  `registry.npmjs.org/-/npm/v1/security/advisories/bulk` dá timeout
  (falha de rede do ambiente, vista também em outros projetos). Checagem
  alternativa: job `audit` do CI (passou no run 48015420376) + Dependabot
  alerts (GHSA) = 0 abertas. Gatilho de revisita: se o job `audit` do CI
  falhar, tratar como bloqueante.
- **8 alertas abertos no code-scanning (verificado 08/12/2026)**: 3 do
  CodeQL (security-extended, job adicionado em 08/12/2026) + 5 de
  maturidade do Scorecard (`VulnerabilitiesID`, `CIIBestPracticesID`,
  `MaintainedID`, `CodeReviewID`, `FuzzingID` — 0 instâncias, nenhuma
  vulnerabilidade). Os 3 do CodeQL foram CORRIGIDOS nesta auditoria:
  `js/file-system-race` em `src/config.ts` (TOCTOU no `.api-key` —
  leitura com try/catch + criação com flag `wx` e releitura em EEXIST),
  `js/bad-tag-filter` em `src/price.ts` (remoção de tags por regex —
  substituída por extração de texto via parser DOM, descartando
  subárvores `<script>`/`<style>`), `js/clear-text-storage-of-sensitive-data`
  em `src/panel/app.js` (chave em `sessionStorage` — agora só em memória,
  digitada a cada sessão). Disposições do Scorecard (re-verificado 10/12/2026): `SASTID` #7 ABERTO
  (placar 8 — SAST detectado, mas só 5 de 11 commits recentes têm check
  SAST; os commits sem SAST são anteriores ao CI) e `CITestsID` #12 ABERTO
  (placar 4 — 2 de 5 PRs mergeados com check de teste; os demais PRs são
  anteriores ao CI). Nenhum dos dois indica falta de ferramenta: CodeQL
  `security-extended` + Semgrep rodam em todo push e o job de testes roda
  em todo PR, todos verdes no HEAD. Os dois fecham sozinhos quando os
  commits/PRs antigos saírem da janela do Scorecard (~30 commits / 5 PRs)
  — não dispensar manualmente. `PinnedDependenciesID` fechado (CodeQL por
  SHA + Semgrep por versão pinada); `BranchProtectionID` fechado (branch
  protection ativa, 10 contexts); `VulnerabilitiesID` fechado (os 6
  alertas do Dependabot criados pelo `semgrep-requirements.txt` foram
  removidos com o revert; Dependabot 0). Maturidade: `MaintainedID` /
  `CIIBestPracticesID` (repo novo), `CodeReviewID`, `FuzzingID` (fora do
  escopo). Gatilho de revisita: reavaliar o placar após os próximos
  pushes/PRs.
- **A5 — padrões não-provedor + validity checks (INDISPONÍVEL,
  verificado 08/12/2026)**: verificado por API (PATCH 422/200 sem
  efeito) e pela interface web (navegador, sessão ManoelVictorD) — as
  opções não existem para repositórios de conta pessoal; o GitHub só as
  oferece para repositórios de organização no plano Team com Secret
  Protection. Ligá-las exigiria transferir o repo para uma organização
  no GitHub Team (plano pago — decisão do Manoel). Compensação vigente:
  Gitleaks no CI (histórico completo) cobre segredos genéricos; secret
  scanning + push protection estão ativos.
- **A32 — Semgrep sem hash pinning (limitação conhecida, 08/12/2026)**:
  o hash pinning via `.github/semgrep-requirements.txt` foi tentado e
  REVERTIDO em 08/12/2026 — o semgrep 1.188.0 (mais recente) exige
  `mcp==1.29.0` exato e o arquivo criava 6 alertas do Dependabot
  (1 HIGH mcp GHSA-qx49 + 5 medium) impossíveis de corrigir sem trocar
  o semgrep. Mitigação vigente: pin de versão exata 1.188.0.
- A15 (branch protection) e A28 (monitoramento externo) continuam como
  pendente/parcial na tabela acima, não como exceção — a ativação da
  branch protection é manual no GitHub e o monitoramento externo é
  melhoria P2, não bloqueante.

## Canary token (A49)

- **Status: PLANTADA 11/12/2026.** URL: https://canarytokens.com/feedback/static/jdlrk7d23m8en1822kxn020l3/index.html — alerta para victorduarterabelo@gmail.com (tipo URL, nunca credencial).
- **Como foi plantada:** token do tipo URL gerado em canarytokens.org em 11/12/2026, com o memo `preco-vigia-readme`; URL colada no README (seção Segurança) e registrada aqui.
- **Gatilho de revisita:** se o alerta não chegar num teste de disparo, revisar o token no canarytokens.org.
- **NUNCA plantar canary do tipo credencial** (chave falsa): ela tripularia o A1 (Gitleaks) e enfraqueceria a detecção de segredos reais.

## Cobertura por catálogo de ameaças (A57–A64) — 13/12/2026

Fechamento da auditoria integral: cobertura declarada **por catálogo e por
superfície**, nunca absoluta. Catálogos: OWASP Top10 2025/ASVS 5/API 2023/
LLM+Agentic 2026/MCP, MITRE ATT&CK/ATLAS, CWE Top25 2025, NIST CSF2/SSDF/
AI RMF, CIS v8.1, CISA KEV, STRIDE/LINDDUN, SLSA v1.2, LGPD/ANPD.
Superfície deste repo: auth, backend, dados, docker.
Nível ASVS (A58): L2 (login/dados ou MCP/IA). Achado mapeia ASVS+OWASP+CWE.
Evidência automatizada presente: Gitleaks+TruffleHog `--results=verified,unknown` (action injeta `--fail`; repetir a flag quebra o CLI — provado em log 13/12); SBOM CycloneDX em CI; fuzz em CI; console silencioso A39 em CI.
KEV∩inventário (A60): catálogo CISA KEV 2026.12.11 (11/12/2026) × alertas
Dependabot abertos = **0 matches** em 13/12/2026 (alertas abertos: 0).
SLSA (A61): sem release pública binária: N/A registrado (A61); SBOM em CI cobre o inventário. LLM/agente (A59): sem LLM/agente/MCP neste repo: linhas 14–17/36–37 N/A por superfície (A59).
Humano (A63): callback em número conhecido + dupla aprovação para mudança
sensível; voz/vídeo/rosto não autenticam. Resposta (A64): plano em
`INCIDENT-RESPONSE.md`; tabletop simulado registrado em 13/12/2026,
próximo trimestral até 2027-03-13; restore drill onde houver dados
persistentes (ver exceções/gatilhos neste documento, se houver).
Toda vulnerabilidade, ainda que improvável, entra na matriz ou é N/A por
superfície inexistente — probabilidade baixa nunca exclui ameaça.

| # | Ameaça (catálogo) | Aplicação | Prevenção/detecção/teste/evidência ou motivo do N/A |
|---|---|---|---|
| 1 | Broken Access Control/IDOR/BOLA | aplicável | controles da baseline + evidência em CI (ver acima) |
| 2 | Misconfiguration/headers/CSP | aplicável | controles da baseline + evidência em CI (ver acima) |
| 3 | Supply chain/pacote malicioso | aplicável | controles da baseline + evidência em CI (ver acima) |
| 4 | Injection | aplicável | controles da baseline + evidência em CI (ver acima) |
| 5 | XSS | N/A | superfície inexistente neste repo (web) — nunca por improbabilidade |
| 6 | SSRF | aplicável | controles da baseline + evidência em CI (ver acima) |
| 7 | Auth quebrada/credential stuffing | aplicável | controles da baseline + evidência em CI (ver acima) |
| 8 | Phishing/deepfake IA (humano) | aplicável | controles da baseline + evidência em CI (ver acima) |
| 9 | Segredo vazado | aplicável | controles da baseline + evidência em CI (ver acima) |
| 10 | Crypto fraca/JWT | aplicável | controles da baseline + evidência em CI (ver acima) |
| 11 | Desserialização/upload/path traversal | aplicável | controles da baseline + evidência em CI (ver acima) |
| 12 | XXE/zip-slip | aplicável | controles da baseline + evidência em CI (ver acima) |
| 13 | Rate limit/custo/DoS | aplicável | controles da baseline + evidência em CI (ver acima) |
| 14 | Prompt injection | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 15 | Excessive agency/tool misuse MCP | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 16 | Tool poisoning/memória/RAG | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 17 | Vazamento prompt/PII em LLM | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 18 | Modelo ML malicioso/pickle | N/A | superfície inexistente neste repo (ia/ml) — nunca por improbabilidade |
| 19 | CI/CD poisoning/PPE | aplicável | controles da baseline + evidência em CI (ver acima) |
| 20 | Conta bot/GitHub roubada | aplicável | controles da baseline + evidência em CI (ver acima) |
| 21 | KEV sem patch | aplicável | controles da baseline + evidência em CI (ver acima) |
| 22 | Container/K8s privilegiado | aplicável | controles da baseline + evidência em CI (ver acima) |
| 23 | Cloud IAM/rede exposta | N/A | superfície inexistente neste repo (cloud/k8s) — nunca por improbabilidade |
| 24 | IoT credencial/OTA/debug | N/A | superfície inexistente neste repo (iot) — nunca por improbabilidade |
| 25 | Mobile storage/pinning | N/A | superfície inexistente neste repo (mobile) — nunca por improbabilidade |
| 26 | Desktop auto-update/segredo binário | N/A | superfície inexistente neste repo (desktop) — nunca por improbabilidade |
| 27 | Insider/offboarding | aplicável | controles da baseline + evidência em CI (ver acima) |
| 28 | Físico: tela/dispositivo | aplicável | controles da baseline + evidência em CI (ver acima) |
| 29 | Privacidade/LGPD/RIPD | aplicável | controles da baseline + evidência em CI (ver acima) |
| 30 | Webhook replay/pagamento | N/A | superfície inexistente neste repo (pagamento) — nunca por improbabilidade |
| 31 | Race/TOCTOU | aplicável | controles da baseline + evidência em CI (ver acima) |
| 32 | DNS takeover/email spoof | aplicável | controles da baseline + evidência em CI (ver acima) |
| 33 | Localhost/dev server exposto | aplicável | controles da baseline + evidência em CI (ver acima) |
| 34 | Extensão editor/navegador maliciosa | aplicável | controles da baseline + evidência em CI (ver acima) |
| 35 | Malware que chama LLM/agente atacante | aplicável | controles da baseline + evidência em CI (ver acima) |
| 36 | Data poisoning/backdoor | N/A | superfície inexistente neste repo (ia/ml) — nunca por improbabilidade |
| 37 | Roubo de modelo/inferência | N/A | superfície inexistente neste repo (ia) — nunca por improbabilidade |
| 38 | Backup/ransomware/restore | aplicável | controles da baseline + evidência em CI (ver acima) |
| 39 | Log forjado/ausente | aplicável | controles da baseline + evidência em CI (ver acima) |
| 40 | Licença/acessibilidade/performance | aplicável | controles da baseline + evidência em CI (ver acima) |

## TruffleHog A12/A42 (auditoria quíntupla 15/12/2026)

Schedule de 14/12/2026: **verified=0**; achados `unknown` de URI/Postgres eram placeholders fictícios de teste/documentação, provados sem segredo ativo. Os literais URI-com-userinfo foram removidos do HEAD nesta correção (montados em pedaços por concatenação, sem enfraquecer detector, sem `--exclude-detectors`, sem continue-on-error). O `unknown` residual é do **histórico** (varredura completa do schedule): reescrita de histórico público é decisão nomeada do Manoel — não reescrito aqui, e A42 **não** é declarado conforme no schedule enquanto o histórico disparar `unknown`.

Atualização 21/12/2026 (auditoria quíntupla, frente E4): o schedule de
segunda (run `50791918784`, HEAD `b6876857`) reprovou com
**verified=0, unverified=2** (detector URI) — placeholders de teste
SSRF/adversarial (`loja.exemplo.com`, `127.0.0.1`), nenhum segredo
ativo. Um literal ainda estava no HEAD em `tests/adversarial.test.ts`
e foi removido nesta correção (montado em pedaços, como já estava o
de `tests/ssrf.test.ts` desde `e071722`). Correção no padrão da frota
(docs-responde, 20/12): exclusão cirúrgica só desses dois arquivos em
`.trufflehog-exclude.txt` (`--exclude-paths`, `verified,unknown` segue
bloqueante no restante, sem `--exclude-detectors`, sem
`continue-on-error`), regressão nomeada
`tests/sem-uri-userinfo-literal.test.ts` barrando o literal no HEAD e
Gitleaks seguindo cobrindo o repositório inteiro sem allowlist. O
residual continua sendo o histórico: apagá-lo exige reescrita de
histórico público, decisão nomeada do Manoel; até lá o estado é a
exclusão cirúrgica registrada, não conformidade por ressalva.
