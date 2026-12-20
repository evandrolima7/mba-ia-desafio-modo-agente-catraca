# F04 · Contrato de avaliação

Pré-requisitos: executar a partir da raiz do commit avaliado, com Node.js 24 e Git. Os testes usam dados isolados. Para subir o ambiente integrado, use Docker com Compose e a seed documentada no AGENTS.md.

| Item | Critérios do PRD | Verificação |
| --- | --- | --- |
| C04.1 | A04.1 | Executar `node --test test/f04.test.mjs`. Verificar preço na vitrine, rascunho ausente, cartão inválido sem compra e texto exato de esgotamento. |
| C04.2 | X03 | No teste da feature, visitante só navega. Participante cadastrado compra e vê apenas os próprios ingressos. A sessão organiza os acessos por papel. |
| C04.3 | X04 | No teste da feature, comprar na vitrine, conferir nome, pendente e código em Meus ingressos e atualizar após aprovação e recusa do gateway. |
