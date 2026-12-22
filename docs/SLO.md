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
