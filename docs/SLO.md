# SLO do preco-vigia

Serviço medido: o vigia auto-hospedado (Docker, `GET /v1/health` na
porta 3100) que checa o preço da página do concorrente no intervalo
configurado por produto (5 min a 24 h), guarda o histórico e alerta
por webhook ou link de WhatsApp.

## Alvos (SLO)

- **Disponibilidade: 99,5%** das sondas de `GET /v1/health` a cada
  minuto em janela móvel de 30 dias, na hospedagem do operador. O
  workflow `uptime.yml` vigia a página do repositório; ele não substitui
  a sonda do serviço.
- **Checagem no horário: 99,0%** das checagens agendadas rodam dentro
  do intervalo do produto mais a maior entre 10% do intervalo e 5 min.
  Site do concorrente fora do ar ou bloqueando não conta contra este
  alvo, mas fica registrado por produto no log de checagens, nunca
  vira silêncio.
- **Alerta rápido: 99,0%** dos alertas (preço abaixo do limite ou queda
  configurada) são despachados em até 5 minutos da checagem que os
  detectou.

## Error budget

Error budget de disponibilidade: 0,5% da janela, cerca de 3,6 h em
30 dias. Error budget de pontualidade e de alerta: 1,0% cada. Metade
de qualquer orçamento queimada em 7 dias congela funcionalidade nova;
estourar, ou perder alerta por defeito da versão, aciona o
procedimento de ROLLBACK de `docs/ROLLBACK.md`: reverter para a imagem
da release anterior boa, subir, conferir `/v1/health`, rodar uma
checagem manual e confirmar que o agendador retomou os vencidos sem
duplicar alerta.

## Medição e revisão

Sonda do operador sobre `/v1/health`, log de checagens e registro de
alertas enviados. Período sem sonda é SLO não comprovado, não cumprido.
Revisão a cada release maior.

## Alerta de queima em múltiplas janelas, 2026-12-30

Sobre o alvo já declarado (disponibilidade de 99,5% com orçamento de 0,5%, pontualidade e alerta de 99,0% com orçamento de 1,0% cada), a queima é calculada por
`scripts/taxa-de-queima.mjs` e só alerta com limiar cruzado na janela
longa e na curta ao mesmo tempo, janela curta perto de um doze avos da
longa: queima de 14,4 ou mais em 1 h com 5 min consome 2% do orçamento
em uma hora e chama na hora; 6 ou mais em 6 h com 30 min consome 5% em
seis horas e também chama; 1 ou mais em 3 dias com 6 h consome 10% em
três dias e vira tarefa priorizada, não chamado. Precisão: o par de
janelas corta alerta por rajada curta que já passou. Cobertura: queima
lenta sustentada entra pela janela de 3 dias. Detecção: a janela curta
de 5 min limita o atraso do chamado rápido a poucos minutos após a
sonda de um minuto. Rearme: o alerta só fecha quando a janela curta
volta abaixo do limiar, nunca por silêncio da sonda, e período sem sonda
continua declarado não comprovado.

## Quando chamar uma pessoa (ESP-20, 2026-12-31)

O vigia existe para avisar de preço, não para gerar aviso sobre si
mesmo. Chamar uma pessoa pede o agendador parado por mais de um ciclo
com produtos monitorados vencendo a checagem, ou alerta entregue com
preço que a página não mostrava, e uma ação possível na hora, como
reiniciar o serviço ou pausar o produto defeituoso. Loja fora do ar,
robots negando a visita e webhook do usuário recusando entrega são
fatos do mundo que o painel registra; acordar alguém por eles ensina a
ignorar o alerta que importa, o da queda de preço.
