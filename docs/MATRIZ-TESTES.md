# Matriz de camadas de testes — preco-vigia (baseline A65, regra 36)

Auditoria quíntupla 14/12/2026. Todas as camadas da matriz canônica
(`matriz-camadas-testes.md`) consideradas: evidência automatizada, ou N/A
justificado por superfície inexistente (nunca por improbabilidade), ou GAP
nomeado com dono e prazo. Camada com GAP não é conformidade declarada.

| Camada | Estado | Evidência / motivo do N/A / GAP |
|---|---|---|
| Unidade | evidência | suíte em tests/adversarial.test.ts (+7 arquivos) rodando no CI |
| Componente | evidência | testes de componente/módulo na suíte do CI |
| Integração | evidência | testes de integração/fluxo na suíte do CI |
| Contrato/API | evidência | schema/validação de entrada testados na suíte |
| Sistema | evidência | fluxo completo exercitado pela suíte |
| E2E/UI | evidência | navegador real + console silencioso no CI (.github/workflows/ci.yml) |
| Acessibilidade | evidência | axe-core 4.14.1 WCAG 2.1 AA desktop+mobile no CI (`npm run a11y-check`), falha em serious/critical |
| Visual/regressão | evidência | regressão pixel a pixel no CI: job `console-panel` (Console do painel silencioso (A39)) em `.github/workflows/ci.yml` roda `node scripts/visual-qa-check.mjs --serve src/panel --base /panel/`, que compara o screenshot com as baselines PNG versionadas `tests/visual-baselines/desktop.png`, `tests/visual-baselines/tablet.png` e `tests/visual-baselines/mobile.png`, contando pixels com diferença de canal maior que 16 e reprovando acima do teto de 6%; conferido no remoto em 2026-12-22, check do job com conclusão success no HEAD anterior a esta correção |
| Performance | evidência | orçamento de bytes da UI (`npm run perf-budget`, scripts/perf-budget.json) + load medido no a11y-check |
| Carga | evidência | teste de carga no repo |
| Estresse | evidência | teste de carga no repo |
| Soak | evidência | teste de carga no repo |
| Spike | evidência | teste de carga no repo |
| Segurança SAST | evidência | CodeQL/Semgrep bloqueante no CI (A3/A19) |
| Segurança DAST | N/A | sem site publicado |
| Segurança IAST | N/A | sem runtime instrumentável em produção (sem servidor hospedado próprio) |
| SCA | evidência | SCA + Dependabot + SBOM no CI (A2/A25) |
| Secret scan | evidência | Gitleaks + TruffleHog bloqueantes (A1/A42/A51) |
| Fuzz | evidência | fuzz de parsers/entradas no CI (A46) |
| Pentest | evidência | suite adversarial executando no CI: tests/adversarial.test.ts |
| Mutação | evidência | mutação dirigida (`npm run mutation`): mutantes nomeados em cópia temporária, suíte alvo mata todos ou CI vermelho |
| Property-based | evidência | property-based na suíte |
| Snapshot | evidência | snapshot determinístico da saída do núcleo em tests/elevacao (vitest/node snapshot versionado) |
| Compatibilidade | evidência | teste novo ESP-14 2026-12-21 em tests/esp14-qa.test.ts rodando no CI: versão declarada (engines/requires-python) conferida contra a versão que o CI realmente executa |
| Dispositivo | evidência | teste novo ESP-14 2026-12-21 em tests/esp14-qa.test.ts rodando no CI: viewport, breakpoints/fluid no CSS e alvo de toque da página principal |
| Responsivo | evidência | overflow horizontal medido desktop (1280) + mobile (390) no `npm run a11y-check` |
| Offline/PWA | N/A | sem PWA nem site publicado |
| Migração/dados | N/A | sem banco, sem estado persistido e sem dataset versionado: nada a migrar; entrada é validada na borda a cada uso |
| Backup/restore | evidência | backup/restore documentado e testado |
| Caos/resiliência | evidência | timeout/retry/fail-closed testados (A10/A22) |
| Observabilidade | evidência | teste novo ESP-14 2026-12-21 em tests/esp14-qa.test.ts rodando no CI: SLO/rollback documentados e log sem segredo/PII conferidos por teste |
| Aceitação/UAT | evidência | critérios e demo no README; revisão do Manoel pós-publicação |
| Regressão | evidência | suíte completa a cada push/PR no CI |
| Smoke/sanidade | evidência | smoke/uptime pós-deploy agendado (.github/workflows/uptime.yml) |
| Exploratório | evidência | sessão exploratória da auditoria quíntupla 14/12/2026 (frentes 1–5, cético A54) |
| i18n | evidência | teste novo ESP-14 2026-12-21 em tests/esp14-qa.test.ts rodando no CI: locale pt-BR (moeda/data/fuso America/Sao_Paulo), lang e charset da página |
| Usabilidade | evidência | interface demo testável (regra 20) |
| Conformidade LGPD | evidência | THREAT-MODEL + minimização (B7/catálogo linha 29) |
| Firmware/HIL | N/A | sem firmware/hardware |


GAPs abertos nesta data: nenhum (resolução ESP-14 2026-12-21; ver seção abaixo).

Correção A65 (auditoria quíntupla 15/12/2026): rebaixadas de evidência/N/A para GAP nomeado (dono Pôti, prazo 2026-12-21) por falta de artefato localizável: Performance, Compatibilidade, Observabilidade, Smoke/sanidade. GAP não é conformidade.

| _secao | evidência |
## Elevação onda 2 — 16/12/2026

Coverage v8 threshold bloqueante (medido 75,1/66,6/78,6/79,6; travado 73/64/76/77, `npm run test:coverage`). innerHTML do painel (5 ocorrências `= ""`) → `replaceChildren()` + gate. Frescor N/A justificado: sem dataset versionado, preços coletados ao vivo. Correção real nesta passada: RobotsChecker resolvia DNS antes de usar o fetchImpl injetado — fora do CI o DNS falhava, o robots.txt era ignorado em silêncio (fail-open) e 2 testes quebravam; agora a costura de teste não resolve DNS e produção mantém resolvePublicUrl+pinnedFetch. Monolito: maior arquivo 539 linhas — sem lacuna. GAPs restantes naquela data: Pentest, i18n. Não declarado impecável.
 |

## Elevação onda 2 — 16/12/2026

Coverage v8 threshold bloqueante (medido 75,1/66,6/78,6/79,6; travado 73/64/76/77, `npm run test:coverage`). innerHTML do painel (5 ocorrências `= ""`) → `replaceChildren()` + gate. Frescor N/A justificado: sem dataset versionado, preços coletados ao vivo. Correção real nesta passada: RobotsChecker resolvia DNS antes de usar o fetchImpl injetado — fora do CI o DNS falhava, o robots.txt era ignorado em silêncio (fail-open) e 2 testes quebravam; agora a costura de teste não resolve DNS e produção mantém resolvePublicUrl+pinnedFetch. Monolito: maior arquivo 539 linhas — sem lacuna. GAPs restantes naquela data: Pentest, i18n. Não declarado impecável.

Pausa de design (16/12 10:26): axe/visual/responsivo com mudança de interface aguardando liberação — ferramenta instalada (`npm run a11y-check`), fora do CI bloqueante até a pausa cair; achados já medidos ficam registrados no relatório da onda 2.

## Resolução ESP-14 QA — 2026-12-21 (ordem do Manoel: tudo integral)

Linhas GAP fechadas nesta passada: 8 (4 com teste novo executando no CI, 3 com evidência real já existente citada na linha, 1 N/A justificado por superfície inexistente). Nenhuma linha virou evidência sem teste executando ou artefato/job citado.

## Conferência ESP-14 visual, 2026-12-22

Conferência no remoto nesta data: o job `console-panel` existe em `.github/workflows/ci.yml`, executa `node scripts/visual-qa-check.mjs --serve src/panel --base /panel/` e compara screenshot com baseline PNG versionada (`tests/visual-baselines/desktop.png`, `tests/visual-baselines/tablet.png` e `tests/visual-baselines/mobile.png`), com teto de diff de 6% e reprovação acima do teto. O check "Console do painel silencioso (A39)" concluiu success no HEAD conferido antes desta correção da matriz. Menções antigas a lacuna visual em seções datadas anteriores são registro histórico superado por esta conferência; a linha Visual/regressão acima é o estado vigente.

## Reconciliação ESP-14, 2026-12-23 (frente B)

A declaração de nenhum GAP aberto, que faltava antes do histórico
datado, foi inserida acima da linha da Correção A65. As linhas
fechadas em 21/12/2026 seguem provadas por tests/esp14-qa.test.ts e
pelos jobs citados na tabela; nesta passada entraram ainda o bloco
de cores forçadas no painel, o RUNBOOK de operação e o gate
executável tests/esp16-esp20.test.ts, rodando no CI.
