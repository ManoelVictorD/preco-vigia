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
