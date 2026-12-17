# Auditoria especializada — preco-vigia

Data: 2026-12-17. HEAD auditado: `47941eb756665ddf4eaa776ac1ac50ec13965d6a` (main, lido ao vivo via API). Método: tarball público do HEAD, capturas desktop/tablet/mobile olhadas, suíte do repo antes/depois, correção na mesma passada com teste de regressão nomeado pelo erro real. Evidência bruta (capturas, JSON, saídas de teste) no diretório da auditoria do lote.

| Auditor | Veredito | Evidência |
|---|---|---|
| AUD-01 | PASSA | assinatura_layout/semelhanca_assinaturas (auditores.py): máxima 0,143 vs 87 projetos de padrao-por-projeto.json e 0,109 vs ruido-nr15; arquétipo painel-radar borgonha, 6 stat-cards, canvas de histórico |
| AUD-02 | PASSA | capturas desktop/tablet/mobile olhadas antes/depois; defeito real corrigido: `.check-line span 2` em grade de 1 coluna criava coluna implícita e cortava o formulário no tablet/mobile; depois overflowX=0 nos 3 viewports |
| AUD-03 | PASSA | percurso conectar→vigiar produto→tabela→detalhe presente e legível nos 3 viewports; foco visível (`:focus-visible` rosa), alvos tocáveis |
| AUD-04 | PASSA | sem axe no ambiente; semântica medida: 19 ocorrências aria/role/label, labels associados, painel 33.784 bytes |
| AUD-05 | PASSA | console 0 erros na captura (base /panel/); innerHTML só aparece em teste-guarda, zero uso em app.js; sem [object], sem carregando preso |
| AUD-06 | PASSA | suíte 138/138 (9 arquivos) incluindo adversarial, SSRF de webhook sem downgrade https→http, auth X-Api-Key, robots.txt |
| AUD-07 | PASSA | api.test CRUD completo + health sem auth + openapi com auth; painel consome a mesma API |
| AUD-08 | PASSA | referências consultadas: docs/architecture.md (Fastify+SQLite, decisão refletida no painel), THREAT-MODEL.md (SSRF→pinned-fetch/ssrf.ts), seguranca-baseline-projetos.md (console zero/innerHTML) |
| AUD-09 | NÃO PASSA — aguardando cético independente | por desenho: executor não se autoaprova |
