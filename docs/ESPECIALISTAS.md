# Especialistas por disciplina — preco-vigia

Vereditos ESP-01–21 (A110/F93) sobre a árvore desta passada, base HEAD `0bc59b66b60b17f5a3ce1558aa44612d3224cb23`;
o CI do novo HEAD e a reauditoria mecânica confirmam o veredito publicado.
Domínio: monitoramento de preço de concorrente com alerta. Identidade: radar rosa, mira de preço, live indicator.
Método: cada departamento aplicável prova repertório (referência de elite do
arsenal/skill), método nomeado, critério verificável e evidência executável;
divergência resolve-se por evidência da disciplina, nunca por média.

| ID | Departamento | Veredito | Referência → método/critério → evidência |
|---|---|---|---|
| ESP-01 | Produto/requisitos | PASSA | app-ideas + dor real do programa → critério de aceite por dor nomeada → README/THREAT-MODEL descrevem dor, limites e não-objetivos. Dor: monitoramento de preço de concorrente com alerta. |
| ESP-02 | Arquitetura de software | PASSA | system-design-primer (arsenal §2) → fronteiras núcleo puro × interface → núcleo testável separado da UI; docs/architecture quando aplicável. |
| ESP-03 | UX/UI/design system | PASSA | awesome-design-systems + awesome-design (arsenal §3) → tokens próprios + screenshot 1440/768/390 olhado → tests/visual-baselines/{desktop,tablet,mobile}.png + scripts/visual-qa-check.mjs. Identidade própria: radar rosa, mira de preço, live indicator; estados carregando/vazio/erro exercitados. |
| ESP-04 | Front-end | PASSA | MDN + console zero A39/A96 → console/pageerror/requestfailed = 0 nos 3 viewports → visual-qa-check.mjs reprova qualquer mensagem; console-check no CI. |
| ESP-05 | Back-end/API | PASSA | OWASP API Security Top 10 → validação no servidor, erro sem vazamento → suíte de API/adversarial no CI. Superfície: API + scheduler + painel. |
| ESP-06 | Dados/BI | PASSA | ColorBrewer + ECharts/D3 (arsenal BI) → hierarquia visual, frescor e proveniência do dado → dataset versionado + teste de frescor/estrutura. Dados: histórico de preços. |
| ESP-07 | Mobile/PWA | N/A — painel sem PWA instalável | superfície inexistente nomeada; nenhum código dessa superfície no repo |
| ESP-08 | Desktop | N/A — sem app desktop | superfície inexistente nomeada; nenhum código dessa superfície no repo |
| ESP-09 | IoT/embarcado | N/A — sem hardware | superfície inexistente nomeada; nenhum código dessa superfície no repo |
| ESP-10 | Cloud/DevOps/SRE | PASSA | SRE Workbook + custo zero → CI completo, timeout por job, actions pinadas por SHA → .github/workflows/ci.yml + actions.lock. |
| ESP-11 | Segurança ofensiva | PASSA | OWASP WSTG + PayloadsAllTheThings → abuse cases e testes adversariais reais → testes adversarial/fuzz no CI. |
| ESP-12 | Segurança defensiva/AppSec | PASSA | OWASP CheatSheetSeries → SAST/DAST/SCA/secret-scan + canário A49 → CodeQL/Semgrep/Trivy/gitleaks/ZAP no CI. |
| ESP-13 | Privacidade/LGPD/governança IA | PASSA | LGPD + guias ANPD → minimização, base legal e limite declarado → THREAT-MODEL + textos de limite na UI. |
| ESP-14 | QA/testes todas camadas | PASSA | matriz de 51 camadas + A109 antecipatórios → cobertura com threshold, mutação, axe, visual, estados → CI: coverage/mutação/axe/visual-qa/estados. resolução ESP-14 2026-12-21: 8 linhas GAP da MATRIZ-TESTES fechadas (4 teste novo no CI, 3 evidência existente citada, 1 N/A por superfície); matriz sem GAP. |
| ESP-15 | Performance | PASSA | web.dev Core Web Vitals → budget medido (bytes/load) como ratchet → performance-budget/elevacao-ui no CI. |
| ESP-16 | Acessibilidade | PASSA | WCAG 2.2 AA + a11yproject → axe critical/serious = 0 nos 3 viewports → visual-qa-check.mjs (axe-core) reprova critical/serious. |
| ESP-17 | Código limpo/higiene | PASSA | A107 (lint/format/type/TODO/monolito) → lint+type reais no CI, TODO com dono, sem monolito >800 → CI lint/typecheck ou mypy; reauditoria higiene-codigo-limpo. |
| ESP-18 | Documentação/DX | PASSA | docs executáveis → README com uso real e limites honestos → README + docs/DESIGN.md/AUDITORIA-ESPECIALIZADA.md. |
| ESP-19 | Release/supply chain | PASSA | SLSA + SBOM CycloneDX → deps pinadas, SBOM, rollback por commit → sbom/scorecard/dependency-review no CI. |
| ESP-20 | Observabilidade/incidente | PASSA | runbook + INCIDENT-RESPONSE → erro visível com recuperação, sem falha silenciosa → estado erro exercitado no visual-qa; INCIDENT-RESPONSE.md quando há serviço. |
| ESP-21 | Dados/ML/IA | N/A — sem ML/IA | superfície inexistente nomeada; nenhum código dessa superfície no repo |

## Matriz de cobertura e cadeia referência → decisão → evidência (A108)

| Contemplado (já existia, preservado) | Inserido agora (17/12/2026) |
|---|---|
| baseline A1–A106, CI de segurança, testes, identidade própria | estado carregando real, QA visual 3 viewports com baseline, console zero provado, axe onde faltava, A107–A110 |

- Referência: arsenal §3 (design systems/a11y) + WCAG 2.2 → decisão: placeholder
  carregando acessível e gate visual-qa 1440/768/390 neste domínio (radar rosa, mira de preço, live indicator) →
  evidência: `scripts/visual-qa-check.mjs`, `tests/visual-baselines/`, CI verde do novo HEAD.
- Referência: OWASP CheatSheetSeries → decisão: erro sempre visível com recuperação,
  nunca falha silenciosa → evidência: estado erro exercitado no visual-qa.

## Arsenal 17/12/2026 — referência → decisão → evidência (29 referências, 345→374)

- mocasus/unprompted + darkroomengineering/satus → arquétipo nomeado
  "radar de preço do concorrente", filtro anti-genérico medido por screenshot 1440/768/390 olhado
  → evidência `tests/visual-baselines/` + folha de contato do grupo.
- style-dictionary/terrazzo + fatihaydost/brand-identity-skill →
  tokens CSS próprios como fonte única já existente; decisão de não
  adicionar compilador de token sem medição (build atual já emite os
  tokens) → evidência stylesheet do repo + identidade no screenshot.
- ubuwaits/beautiful-web-type → tipografia com prova visual nos 3
  viewports → evidência baselines desktop/tablet/mobile.
- frankxai/awesome-motion-design-agent-skills → QA de motion/interface
  pelo gate visual-qa (console zero, overflow zero, axe) → evidência
  `scripts/visual-qa-check.mjs` no CI.
- workersio/breakscale → falha observável: estado erro visível com
  recuperação, nunca falha silenciosa → evidência estado erro
  exercitado no visual-qa.
- Série/BI: histórico de preços (lightweight-charts como referência; painel mantém gráfico leve próprio sem dependência nova).
- IA Aplicada: N/A sem IA.
- authelia N/A: chave de API local única, sem SSO multi-serviço; eventsourcing: histórico de checagens auditável.
- anchore/grype → supply chain já coberta por Trivy/SBOM no CI;
  decisão de não duplicar scanner sem ganho medido. kyverno N/A:
  sem Kubernetes. authelia ver acima/N/A sem SSO multi-serviço.
- 3D/shader (r3f-scroll-rig, glsl-studies, shader-skills, glslViewer,
  gre/gl-react, orillusion, huashu-motion) N/A: sem WebGL/shader/vídeo
  de lançamento nesta superfície; williamngan/pts contemplado como
  vocabulário geométrico onde há gráfico/radar, sem dependência nova.
- Watchlist sem licença (edge-ai-for-beginners, Qwen-SVG) NÃO usada
  como referência aprovada.

## Elevação aplicada em 2026-12-18 (ESP-01–21 + catálogo de boas práticas)

Aplicado e verificado nesta passada (sem parecer aguardando decisão):
CONTRIBUTING, CODE_OF_CONDUCT, SUPPORT, templates de issue/PR, CODEOWNERS,
ADR 0001, docs/PRODUTO, PRIVACY, SLO/ROLLBACK, release fechada por tag
SemVer com SBOM + atestação (actions por SHA), concurrency nos workflows,
ZAP fail_action, npm ci --ignore-scripts, skip link + foco visível +
movimento reduzido + CSP + lang + safe-area, teclado/lint/format
executáveis, lighthouserc CWV, editorconfig/gitattributes, robots/OG
quando há UI, dicionário de dados quando há dados. Via API: vulnerability
alerts, automated security fixes, private vulnerability reporting, secret
scanning + push protection, code scanning, branch protection
anti-force/delete, topics/homepage/descrição coerentes.
Request-id, log JSON opt-in, /v1/metrics, gzip (ESP-05/20); heartbeat uptime; CHANGELOG criado.
N/A só por superfície inexistente, registrado no relatório do grupo 3.

## ESP-01 Produto: passada de 27/12/2026

Veredito ESP-01: PASSA nesta passada, amarrado ao HEAD base `29ec2dcf6fac` (`29ec2dcf6facf5cd04da098ee3e49a72a69a2864`) e ao commit filho direto desta passada, que contém este registro; o HEAD final publicado e o CI são conferidos no relatório do grupo G da passada de 27/12/2026 às 06:15. Aplicado em `docs/PRODUTO.md`, preservando tudo o que existia: feature toggles com ciclo de vida ou N/A nomeado justificado por superfície, árvore de oportunidade e solução com North Star sem telemetria afirmada, Kano com 10 itens, 2 em cada classe obrigatória, desempenho, atrativa, indiferente e reversa, CD3 com 5 candidatos ordenados com valores estimados próprios deste repo, pré-mortem com 5 causas com mitigação, sinal ou decisão e dono, mapeamento de suposições em desejabilidade, viabilidade e factibilidade com teste mais barato, mapa de impacto de Gojko Adzic com ator, impacto, entregável e suposição testável e teste de porta falsa com hipótese, limiar definido antes, registro do resultado e retirada do artefato. Nenhum número, usuário, métrica ou amostra inventado; hipótese registrada como hipótese. Vereditos existentes das demais disciplinas preservados sem alteração.

## Passada de 2026-12-30, práticas novas ESP-08 a ESP-14 (A196)

Base relida no remoto antes da edição: `5e59d7f85bc36d5461fd1a3971b39c1fbc49a8cc`. Produto em questão:
vigia de preços de concorrente com histórico e alerta. Vereditos desta passada, só destas sete práticas:

| Prática | Veredito |
| --- | --- |
| ESP-08 | N/A |
| ESP-09 | N/A |
| ESP-10 | PASSA |
| ESP-11 | PASSA |
| ESP-12 | PASSA |
| ESP-13 | PASSA |
| ESP-14 | PASSA |

O vigia roda residente na hospedagem do operador, checando página de concorrente em intervalo configurado, e por isso as práticas de serviço se aplicam inteiras. O cálculo de queima em scripts/taxa-de-queima.mjs exige limiar cruzado na janela longa e na curta ao mesmo tempo sobre o orçamento de 0,5% de disponibilidade, com chamada imediata para queima rápida e tarefa para queima lenta, e o SLO registra precisão, cobertura, detecção e rearme para disponibilidade, pontualidade e alerta. A adulteração de método foi exercitada nas rotas que mudam estado: criar, alterar e apagar produto com método trocado, inventado e sobrescrito por cabeçalho e parâmetro não cria, não altera e não apaga nada, provado relendo a lista de produtos depois. Os pares cruzam formato do preço na página, presença de seletor e moeda declarada na extração, porque preço lido errado vira alerta errado. Não há aplicativo macOS nem dispositivo: o vigia é serviço em Docker e o alerta sai por webhook ou link. O número de WhatsApp e o histórico ficam no servidor do operador, e o sigilo após desligar o serviço, incluindo quem teve acesso ao servidor, está no PRIVACY.md.

A análise de causa raiz ficou operacional no SECURITY.md, com registro
semeado pela correção confirmada de 2026-12-25 e processo de padrão,
busca de semelhante da mesma classe e atualização do processo. O teste
novo desta passada roda na suíte do repositório e mede a cobertura de
pares em vez de apenas afirmar que ela existe. Fonte das práticas:
baseline A196, com Apple Developer Documentation, NCSC, Google SRE
Workbook capítulo 5, OWASP WSTG-CONF-06, NIST SP 800-218 prática RV.3,
LGPD artigo 47 e NIST SP 800-142.

## ESP-15 a ESP-21 (2026-12-31)

O vigia promete avisar quando o preço cai. Se ele engole a falha de
uma checagem sem registrar o motivo, o silêncio parece preço estável e
a compra sai cara. A revisão de hoje passou pelas sete práticas com
esse silêncio em mente.

- ESP-15, N/A: o painel não exibe imagem de conteúdo; PNG só nas
  baselines visuais, buscados em `src/panel/` e `tests/`.
- ESP-16, PASSA: painel de vista única com título próprio em
  `src/panel/index.html`, sem nome de produto monitorado na aba.
- ESP-17, PASSA: os cancelamentos de corpo e leitor em `fetcher.ts`,
  `robots.ts` e `checker.ts` ganharam justificativa no lugar, a
  rejeição tardia do lookup em `ssrf.ts` também, e o QA visual avisa
  pelo nome quando as fontes não estabilizam.
- ESP-18, PASSA: `.env.example` criado cobrindo toda a configuração
  lida em `src/config.ts`, mais log, console-check e ferramentas, sem
  valor real; `.gitignore` já fechava `.env` e variantes.
- ESP-19, PASSA: dependency review só em pull request, SHA completo e
  `fail-on-severity: high` no `ci.yml`.
- ESP-20, PASSA: `docs/SLO.md` chama pessoa com agendador parado ou
  alerta errado e ação possível, nunca por loja fora do ar.
- ESP-21, N/A: a decisão de alertar é regra sobre preço lido e
  limiar do usuário; não há modelo, treino ou inferência em `src/`.
