# Produto — preco-vigia

Vigia de preços de concorrente com alerta no WhatsApp — auto-hospedado. Cadastre URLs de produtos, acompanhe o histórico de preços e receba alerta quando o preço cair abaixo do limite ou mudar.

## Persona
Quem sente a dor que este projeto resolve, no contexto de uso real
descrito no README. Sem persona inventada além do uso documentado.

## Métrica de sucesso
A tarefa principal conclui sem erro e sem vazamento: suíte verde,
console limpo, demonstração abrindo e fluxo principal executável de
ponta a ponta por um usuário novo seguindo o "Como usar".

## Critérios de aceite
- Fluxo principal funciona como documentado, com estados de erro claros.
- Nenhum dado sai do dispositivo/serviço sem necessidade declarada
  (ver PRIVACY.md quando aplicável).
- Acessível por teclado, com foco visível e movimento reduzido.
- Regressão coberta por teste automatizado no CI.

## ESP-01 Produto: práticas vigentes (passada de 27/12/2026)

Registro de produto sem número inventado: hipótese aparece como hipótese, sem amostra, usuário ou métrica afirmada. Medição é local quando existir, sem telemetria de terceiros.

### Feature toggles com ciclo de vida

Fonte: Hodgson e Fowler, Feature Toggles. Todo toggle admitido tem tipo, dono, prazo ou condição de remoção e teste nos dois estados; experimento só liga com hipótese e métrica de guarda registradas antes.

| Toggle | Tipo | Dono | Remoção | Teste nos dois estados |
|---|---|---|---|---|
| PRECO_SEED_DEMO populando produtos de demonstração | experimento | mantenedor | remover quando a demonstração tiver caminho próprio sem dado semeado | ligado só em demonstração e desligado em uso real, teste nos dois estados |
| PRECO_ALLOW_PRIVATE_HOSTS liberando host privado na checagem | ops | mantenedor | sem remoção, é trava de destino do dono da instância revisada a cada rota nova | host privado recusado por padrão e liberado só com a trava aberta, testados |

### Árvore de oportunidade e solução (OST)

North Star (definição registrada, sem telemetria afirmada): preços de concorrente vigiados no intervalo definido, com histórico, gráfico e alerta quando cair abaixo do limite ou mudar, respeitando robots.txt e sem burlar proteção nenhuma. Definição registrada sem telemetria coletada hoje; medição local quando existir, como hipótese de instrumentação futura, sem inventar dado.

Oportunidades a partir da dor real:
- venda perdida para o concorrente sem saber o preço dele
- visita manual ao site do concorrente só quando lembra, e tarde
- preço extraído errado vira alerta falso e decisão errada
- checagem agressiva sobrecarrega o site monitorado e quebra a confiança

Soluções comparadas:

| Solução | Decisão | Motivo |
|---|---|---|
| vigia auto-hospedado com extração em camadas e alerta por webhook ou WhatsApp | adotada | histórico e alerta sem depender de serviço pago de monitoramento |
| serviço externo pago de monitoramento de preço | descartada | custo recorrente é a barreira que o auto-hospedado remove |
| burlar captcha e paywall para ler o preço | descartada | uso responsável declarado, proteção nunca é contornada |
| API não oficial de WhatsApp como padrão de alerta | descartada | webhook e link pronto, sem risco para o número do dono |

Hipótese e teste de suposição com limiar antes de construir: alerta de queda abaixo do limite faz o lojista reagir no mesmo dia em vez de descobrir na venda perdida. Teste: produto fictício com preço caindo abaixo do limite; limiar hipotético de alerta gerado e histórico nomeado sem abrir o site do concorrente. Sem amostra coletada.

### Kano (hipótese, sem amostra)

Classificação hipotética nas classes obrigatória, desempenho, atrativa, indiferente e reversa, sem questionário aplicado e sem coeficiente inventado. Regra de decisão: obrigatória incompleta reprova lançamento; indiferente e reversa só permanecem ou são recusadas com a justificativa registrada.

| Funcionalidade | Classe Kano | Justificativa |
|---|---|---|
| respeito a robots.txt, User-Agent próprio e espera entre checagens | obrigatória | uso responsável é a condição de existir do vigia |
| preço em centavos com moeda declarada em todo o histórico | obrigatória | ponto flutuante em preço vira alerta errado |
| extração em camadas de JSON-LD, meta, seletor e texto | desempenho | quanto mais página lida certo, menos vigia cego |
| regras de alerta por limite, queda percentual e mudança | desempenho | alerta certo na hora certa, sem ruído |
| gráfico de evolução com preço atual, anterior e variação | atrativa | tendência visível sem a pessoa pedir |
| log de checagens e alertas enviados na mesma página | atrativa | prova do que foi vigiado e avisado |
| tema visual do painel | indiferente | não muda preço nem alerta; justificativa registrada |
| exportar o histórico em imagem | indiferente | histórico na tela e API resolvem; mantida só se custo baixo |
| burlar captcha, paywall ou proteção do site monitorado | reversa | quebra o uso responsável declarado; recusada |
| alertar por API não oficial de WhatsApp por padrão | reversa | risco para o número do dono; recusada |

### CD3: custo de atraso dividido pela duração

Custo de atraso por semana em ordem de grandeza declarada como estimativa de produto deste repo, unidade relativa própria, sem dado financeiro medido e sem padrão numérico reaproveitado de outro repo. Duração até resultado utilizável em semanas, também estimada. Fila ordenada da maior para a menor razão; dependência obrigatória e item de data fixa não são substituídos pela razão.

| Item candidato | Custo de atraso por semana (estimativa) | Duração até utilizável (semanas, estimativa) | CD3 |
|---|---:|---:|---:|
| aviso local quando a extração falha três checagens seguidas | 10,5 | 1 | 10,50 |
| guia de seletor CSS com exemplo conferido por tipo de loja | 6 | 1 | 6,00 |
| comparação de preço entre concorrentes do mesmo produto | 9 | 2 | 4,50 |
| resumo diário de quedas agrupado por produto | 5,5 | 1,5 | 3,67 |
| histórico exportável para planilha do lojista | 4 | 1,5 | 2,67 |

### Pré-mortem

Premissa: daqui a um ano o produto fracassou de forma espetacular e pública. Causas plausíveis específicas, cada uma convertida em mitigação, sinal de alerta precoce ou decisão registrada, com dono:

- Causa: site monitorado muda o leiaute e a extração passa a ler preço errado. Resposta: sinal precoce: log de checagem com camada que extraiu; decisão: camada nova entra com caso conferido; dono: mantenedor.
- Causa: alerta falso treina o lojista a ignorar o vigia. Resposta: mitigação: queda mínima percentual e limite declarados por produto; dono: mantenedor.
- Causa: checagem frequente sobrecarrega o host monitorado. Resposta: mitigação: atraso mínimo entre buscas ao mesmo host declarado; dono: mantenedor.
- Causa: URL cadastrada aponta para host interno e vira SSRF. Resposta: mitigação: host privado recusado por padrão e trava do dono para liberar; dono: mantenedor.
- Causa: webhook de alerta cai e ninguém percebe a queda. Resposta: decisão: log de alertas enviados conferido na rotina do operador; dono: mantenedor.

### Mapeamento de suposições

Cada crença classificada em desejabilidade, viabilidade ou factibilidade e posicionada por importância e evidência observável. O quadrante importante e sem evidência é testado primeiro pelo teste mais barato nomeado; opinião sem observação conta como ausência de evidência.

| Suposição | Tipo | Importância | Evidência | Teste mais barato do quadrante importante sem evidência | Decisão registrada |
|---|---|---|---|---|---|
| lojista quer alerta de queda, não só histórico para olhar depois | desejabilidade | alta | baixa | produto fictício caindo abaixo do limite e observação da reação | perseverar se o alerta mover a decisão; pivotar a regra se virar ruído |
| extração em camadas lê a página pública típica do concorrente | viabilidade | alta | média | páginas fictícias variadas contra as camadas de extração | camada nova só onde a leitura falhar |
| operação auto-hospedada cabe sem cuidado diário | factibilidade | média | média | subir com Docker e vigiar produto de exemplo | simplificar o começo rápido onde travar |
| limite e queda percentual são entendidos sem jargão | desejabilidade | média | baixa | configurar o alerta e repetir quando ele dispara | reescrever a explicação que travar |
| intervalo de 5 minutos a 24 horas cobre o ritmo do lojista | viabilidade | média | baixa | vigiar produto fictício em dois intervalos e comparar o log | nomear o limite onde o intervalo travar |
| webhook e link de WhatsApp bastam sem API oficial | factibilidade | alta | baixa | receber o alerta de exemplo nos dois canais | perseverar se os dois chegarem sem credencial arriscada |

### Mapa de impacto

Objetivo mensurável no centro, atores que podem ajudar ou bloquear, impacto como mudança de comportamento observável, entregável ligado a impacto nomeado e suposição testável, sem entrega órfã. Fonte: Gojko Adzic, Impact Mapping. Replanejamento registrado quando o impacto for atingido ou a entrega não mover o comportamento.

Objetivo: preços de concorrente vigiados no intervalo definido, com histórico, gráfico e alerta quando cair abaixo do limite ou mudar, respeitando robots.txt e sem burlar proteção nenhuma.

| Ator | Impacto (comportamento observável) | Entregável | Suposição testável |
|---|---|---|---|
| lojista | reage à queda do concorrente no mesmo dia do alerta | alerta por limite e queda percentual | o alerta do exemplo chega com preço e variação nomeados |
| quem cadastra produto | aponta URL e seletor sem quebrar o uso responsável | cadastro com robots e espera declarados | o cadastro do exemplo respeita a espera entre checagens |
| operador da instância | confere log de checagens e alertas sem caçar falha | log na mesma página do painel | a falha de extração aparece no log do exemplo |
| mantenedor | recusa atalho que contorne proteção do site monitorado | uso responsável publicado | o limite dito evita abuso do vigia |

### Teste de porta falsa

Fonte: Testing Business Ideas, seção Fake Door. Protocolo registrado antes de qualquer exposição, sem resultado inventado: a porta ainda não foi exposta, nenhum clique, pedido ou amostra é afirmado aqui.

- Funcionalidade candidata: vigia de preço em marketplace com página dinâmica, ainda não construído.
- Ponto de entrada e aviso honesto: ponto de entrada honesto no cadastro de produto dizendo que marketplace dinâmico está em estudo, com pedido de aviso opcional e sem prometer contornar proteção nenhuma. O clique leva a aviso de que ainda não existe, sem cobrar por algo inexistente.
- Hipótese registrada antes: hipótese: lojista quer vigiar o concorrente onde ele realmente vende, inclusive marketplace.
- Limiar de decisão definido antes da exposição: limiar definido antes da exposição: construir só se pelo menos 1 em cada 5 instâncias expostas pedir aviso na janela registrada, hipótese declarada sem tráfego medido hoje.
- Registro do resultado: campo a preencher ao fim da janela com expostos, cliques e pedidos de aviso contados localmente, decisão de construir ou não construir e data da decisão; enquanto a janela não rodar, o resultado é declarado como não executado.
- Retirada do artefato: a porta é retirada ao fim da janela registrada, qualquer que seja o resultado, e só volta como funcionalidade construída se o limiar prévio for atingido; dono da retirada: mantenedor.
