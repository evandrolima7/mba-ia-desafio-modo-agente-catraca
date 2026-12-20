# F03 · Contrato de avaliação

Pré-requisitos: executar a partir da raiz do commit avaliado, com Node.js 24 e Git. Os testes usam dados isolados. Para subir o ambiente integrado, use Docker com Compose e a seed documentada no AGENTS.md.

| Item | Critérios do PRD | Verificação |
| --- | --- | --- |
| C03.1 | A03.1 | Executar `node --test test/f03.test.mjs`. Exercitar cartões 0001 a 0004 e final genérico com relógio injetado, dados inválidos, reserva imediata, código único, liberação por recusa e liquidação após reabrir banco. |
| C03.2 | A03.2 | No teste da feature, disparar em pelo menos duas rodadas 30 compras por evento de lotação 5 usando conexões independentes. Observar exatamente 5 reservas e 25 `sold_out` por rodada, contador 5 e cinco ingressos. |
| C03.3 | X02 | No teste da feature, verificar invisibilidade de rascunho e cancelado, recusa de compra nesses estados, preços gravados antes e depois da edição e recusa da redução de lotação quando uma reserva ocupa a vaga. |
