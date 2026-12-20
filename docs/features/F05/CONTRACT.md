# F05 · Contrato de avaliação

Pré-requisitos: executar a partir da raiz do commit avaliado, com Node.js 24 e Git. Os testes usam dados isolados. Para subir o ambiente integrado, use Docker com Compose e a seed documentada no AGENTS.md.

| Item | Critérios do PRD | Verificação |
| --- | --- | --- |
| C05.1 | A05.1 | Executar `node --test test/f05.test.mjs`. Para cada rota, conferir chave ausente e errada, códigos exatos de erro, validação antes do evento, evento antes de lotação e ingresso inexistente. |
| C05.2 | X05 | No teste da feature, conferir projeções exatas, consulta de ingresso da vitrine e de parceiro e vínculo nulo na compra de parceiro. Executar duas rajadas de 30, cada uma com resultado 5×202 e 25×409. |
