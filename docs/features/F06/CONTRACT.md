# F06 · Contrato de avaliação

Pré-requisitos: executar a partir da raiz do commit avaliado, com Node.js 24 e Git. Os testes usam dados isolados. Para subir o ambiente integrado, use Docker com Compose e a seed documentada no AGENTS.md.

| Item | Critérios do PRD | Verificação |
| --- | --- | --- |
| C06.1 | A06.1 | Executar `node --test test/f06.test.mjs`. Exercitar código ausente e de outro evento, cancelado, não confirmado, já utilizado e entrada liberada. Conferir as mensagens exatas e a flag de utilização. |
| C06.2 | A06.2 | No teste da feature, conferir os seis números do painel antes e depois de check-in e cancelamento, inclusive duas compras com preços diferentes. |
| C06.3 | X06 | No teste da feature, conferir painel e ações na URL de gestão. Conferir negação das ações para outro organizador, participante e visitante e bloqueio de edição e republicação após cancelar. |
| C06.4 | X07 | No teste da feature, vender pelos dois canais, cancelar antes do gateway lento e verificar o catálogo, o HTTP 404 de compra, ingressos estornados e cancelados, vagas zero, receita ajustada e estabilidade após o horário da resposta do gateway. |
