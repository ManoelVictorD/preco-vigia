# Auditoria especializada — preco-vigia

Data: 2026-12-17. HEAD auditado: `47941eb756665ddf4eaa776ac1ac50ec13965d6a` (main, lido ao vivo via API). Método: tarball público do HEAD, capturas desktop/tablet/mobile olhadas, suíte do repo antes/depois, correção na mesma passada com teste de regressão nomeado pelo erro real. Evidência bruta (capturas, JSON, saídas de teste) no diretório da auditoria do lote.

| Auditor | Veredito | Evidência |
|---|---|---|
| AUD-01 | PASSA | assinatura_layout/semelhanca_assinaturas (auditores.py): máxima 0,143 vs 87 projetos de padrao-por-projeto.json e 0,109 vs ruido-nr15; arquétipo painel-radar borgonha, 6 stat-cards, canvas de histórico |
| AUD-02 | PASSA | capturas desktop/tablet/mobile olhadas antes/depois; defeito real corrigido: `.check-line span 2` em grade de 1 coluna criava coluna implícita e cortava o formulário no tablet/mobile; depois overflowX=0 nos 3 viewports |
| AUD-03 | PASSA | percurso conectar→vigiar produto→tabela→detalhe presente e legível nos 3 viewports; foco visível (`:focus-visible` rosa), alvos tocáveis |
| AUD-04 | PASSA | axe-core rodado pelo cético na página viva: color-contrast serious corrigido (rosa/texto-suave escurecidos, regressão nomeada); depois 0 violações |
| AUD-05 | PASSA | console 0 erros na captura (base /panel/); innerHTML só aparece em teste-guarda, zero uso em app.js; sem [object], sem carregando preso |
| AUD-06 | PASSA | suíte 138/138 (9 arquivos) incluindo adversarial, SSRF de webhook sem downgrade https→http, auth X-Api-Key, robots.txt |
| AUD-07 | PASSA | api.test CRUD completo + health sem auth + openapi com auth; painel consome a mesma API |
| AUD-08 | PASSA | referências consultadas: docs/architecture.md (Fastify+SQLite, decisão refletida no painel), THREAT-MODEL.md (SSRF→pinned-fetch/ssrf.ts), seguranca-baseline-projetos.md (console zero/innerHTML) |
| AUD-09 | NÃO PASSA — aguardando cético independente | por desenho: executor não se autoaprova |

## Verificação cética independente (segundo agente, 2026-12-17)

Independência: este verificador não auditou nem corrigiu este repo nas
passadas anteriores. Método: tarball do HEAD remoto `665e3a6cc414fddea904da2a5240954b82d02457`
baixado e conferido na fonte viva ANTES da leitura deste documento —
capturas próprias desktop/tablet/mobile olhadas, console/overflow
medidos, suíte rodada, innerHTML e axe conferidos — e só depois cada
veredito acima foi confrontado com essa evidência. Folha de contato
desktop+mobile do lote olhada procurando gêmeo/arquétipo repetido.

Tentativas de refutação e desfecho:
- AUD-01/02/03: folha de contato (desktop+mobile) olhada — painel-radar borgonha com formulário de vigia, sem gêmeo entre os 28; capturas próprias 1440/768/390 do servidor real: overflowX=0, console 0, formulário íntegro no mobile (correção anterior se sustenta).
- AUD-04: REFUTAÇÃO PROSPEROU. O veredito dizia "sem axe no ambiente", mas o axe-core está no node_modules do repo e, rodado na página viva, apontou color-contrast serious em 4 nós (botões brancos sobre rosa 3,67:1; texto suave 4,39:1). Correção na mesma passada: `--rosa` #f43f5e→#e11d48 (4,70:1) e `--texto-suave` #71717a→#5f5f68 (5,75:1) em src/panel/styles.css + regressão nomeada em tests/elevacao.test.ts. Re-verificação: axe 0 violações, suíte 139/139, capturas refeitas sem overflow/console.
- AUD-05/06/07: innerHTML zero uso (grep próprio), suíte 138/138 antes da correção, painel consome a API real do servidor local.
- AUD-08: referências citadas conferem com os arquivos do repo.

| AUD-09 | PASSA | cético independente: refutações tentadas acima, prosperadas corrigidas e re-verificadas na mesma passada; nenhum PASSA restante sem sustentação na fonte viva |

## Onda G6 2026-12-19 — classes novas (wf-codeql-linguagens, gh-workflows-ativos)

- Causa/correcao: gh-workflows-ativos: workflow CI estava disabled_manually e foi reativado via API (PUT actions/workflows/<id>/enable) antes deste push; matriz CodeQL conferida com javascript-typescript (security-extended, build-mode none, category por linguagem). Race de caminho em scripts/format-check.mjs e scripts/lint-real.mjs corrigida com Dirent (withFileTypes) + leitura por fd com O_NOFOLLOW/fstatSync, executados localmente.
- Verificacao: diff conferido arquivo a arquivo, scripts alterados executados localmente quando aplicavel e CI no HEAD deste commit acompanhado ate concluir; alertas CodeQL nao-Scorecard abertos conferidos apos o run.
- AUD-01..09: PASSA na ultima ocorrencia registrada (auditoria de 2026-12-19), sem regressao introduzida por esta correcao.
