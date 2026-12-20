# F02 · Contrato de avaliação

Pré-requisitos: executar a partir da raiz do commit avaliado, com Node.js 24 e Git. Os testes usam dados isolados. Para subir o ambiente integrado, use Docker com Compose e a seed documentada no AGENTS.md.

| Item | Critérios do PRD | Verificação |
| --- | --- | --- |
| C02.1 | A02.1 | Executar `node --test test/f02.test.mjs`. Conferir criação em rascunho e passagem a publicado na mesma URL, campos inválidos e rejeição de data passada tanto no cadastro quanto na edição. |
| C02.2 | A02.2 | No teste da feature, preparar ocupação e verificar rejeição de lotação menor, aceite de aumento e preço novo e bloqueio de edição e publicação quando cancelado. |
| C02.3 | X01 | No teste da feature, entrar como cada conta da seed. Consultar lista e gestão direta. Conferir acesso do dono e ausência de dados para B, participante e visitante, inclusive nas mutações. |
