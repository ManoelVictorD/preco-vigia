# Segurança — preco-vigia

## Como reportar uma vulnerabilidade

Encontrou uma falha de segurança? **Não abra uma issue pública.**

Envie um e-mail para **victorduarterabelo@gmail.com** com o assunto
`[preco-vigia] Vulnerabilidade de segurança` e inclua:

1. Descrição da falha e o que ela permite fazer;
2. Passos para reproduzir (comandos, payload, URLs);
3. Impacto estimado (o que um atacante ganharia);
4. Se quiser, uma sugestão de correção.

**Prazo de resposta:** até 5 dias úteis para o primeiro retorno; correção de
falha crítica em até 24 h após a confirmação. Você será avisado quando a
correção estiver publicada.

## O que o projeto faz com os seus dados

- **Tudo fica no seu servidor.** O preco-vigia é auto-hospedado: produtos,
  preços, alertas e logs vivem no SQLite local (`PRECO_DB_PATH`). Nada é
  enviado para nenhum serviço de terceiros, exceto:
  - as **páginas dos produtos** que você cadastrou (buscadas pelo vigia);
  - o **webhook** que você configurou (só quando um alerta dispara);
  - o **robots.txt** da origem monitorada.
- **Nenhum dado pessoal é coletado** pelo projeto. O número de WhatsApp
  (`PRECO_WHATSAPP_NUMBER`) é só usado para montar o link `wa.me` — ele
  nunca sai do seu servidor, exceto dentro do link que você abre.
- **Sem conta, sem rastreamento, sem telemetria.**

## Postura de segurança

- SSRF mitigado (validação de destino + revalidação de redirect — ver
  `THREAT-MODEL.md`, item B10).
- `robots.txt` respeitado antes de cada busca.
- Autenticação por chave de API + rate limiting em toda a API.
- Validação de entrada com Zod em tudo; erros genéricos; logs sem dado sensível.
- CI com Gitleaks, `npm audit`, Semgrep (SARIF), dependency review,
  Scorecard e Actions fixadas por SHA.
- Dependabot alerts + security updates e secret scanning habilitados no
  repositório.

## Escopo

Este documento cobre o repositório `preco-vigia` (API + painel + agendador).
O site monitorado (do concorrente) **não** faz parte do escopo: o vigia só
lê páginas públicas e respeita o `robots.txt` delas.

## Análise de causa raiz de vulnerabilidade (SSDF RV.3), 2026-12-30

Registro vivo deste repositório. Toda vulnerabilidade confirmada entra
aqui com sintoma, causa raiz além do sintoma, correção, busca de
semelhante da mesma classe no restante do código e mudança de processo
quando a causa puder voltar. As causas são relidas em conjunto a cada
rotação de especialistas em busca de padrão, e padrão encontrado vira
trava mecânica ou item de checklist, nunca só recomendação.

Primeiro registro, confirmado em 2026-12-25 no commit
`d68019e`: verificadores do repositório abriam URL sem restringir
o esquema, alerta dynamic-urllib. Causa raiz: o código de verificação
confiava na URL de entrada e não tinha lista de esquemas permitidos,
porque nasceu como ferramenta interna e a fronteira de confiança não foi
nomeada. Correção: abridor restrito a HTTP e HTTPS. Busca de semelhante
nesta passada: varredura de abridores de URL e chamadas de rede em
scripts e src, sem outro abridor irrestrito encontrado. Processo
atualizado: verificador novo que busca rede declara esquemas permitidos
antes da primeira requisição.
