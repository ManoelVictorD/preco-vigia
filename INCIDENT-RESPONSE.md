# Resposta a Incidente — preco-vigia

> Plano curto (baseline A26): o que fazer quando uma vulnerabilidade ou
> incidente for encontrado. Sem improviso — improviso vaza mais dado.

## 1. Quem age

- **Responsável:** Manoel Victor Duarte (dono da instância e do repositório).
- **Canal de reporte:** victorduarterabelo@gmail.com (assunto
  `[preco-vigia] Vulnerabilidade de segurança`) — ver `SECURITY.md`.
- **Prazo de primeiro retorno:** até 5 dias úteis; falha crítica: correção
  em até 24 h após a confirmação.

## 2. Conter (ordem de prioridade)

1. **Segredo vazado (chave de API, webhook):** trocar a variável de
   ambiente (`PRECO_API_KEY` / webhook) e reiniciar a instância. A chave
   antiga morre no restart — nada mais a revogar.
2. **SSRF explorado:** parar o container/servidor (`docker compose down`
   ou matar o processo), verificar o log de checagens (`/v1/checks`) para
   ver quais destinos foram buscados, e corrigir a validação antes de subir.
3. **Instância comprometida:** parar o serviço, preservar o banco SQLite
   (`data/preco-vigia.db`) e os logs para investigação, subir uma instância
   limpa a partir da imagem oficial com chave nova.
4. **Alerta disparado por engano (falso positivo):** pausar o produto no
   painel e corrigir o seletor ou a regra de alerta.

## 3. Prazo

| Severidade | Prazo de correção |
|---|---|
| Crítica (SSRF, vazamento de segredo, RCE) | até 24 h |
| Alta (bypass de autenticação, vazamento de dado) | até 72 h |
| Média / Baixa | próximo ciclo (até 7 dias) |

## 4. Comunicar

- Se o incidente afetar alguém além do operador (ex.: webhook de terceiro
  recebeu dado errado), avisar o afetado por e-mail com: o que aconteceu,
  o que foi exposto, o que foi feito e o que ele deve fazer.
- Registrar o incidente no `THREAT-MODEL.md` (seção de exceções/limitações)
  com data, causa e correção.

## 5. Registrar (post-mortem)

Após conter e corrigir, escrever um registro curto com:

1. O que aconteceu (linha do tempo);
2. Causa raiz;
3. O que foi corrigido (commit/PR);
4. O que muda para não repetir (teste, check de CI, regra na baseline).

O registro fica no repositório (issue ou `docs/`) — nunca só na memória.
