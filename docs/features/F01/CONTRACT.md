# F01 · Contrato de avaliação

Pré-requisitos: executar a partir da raiz do commit avaliado, com Node.js 24 e Git. Os testes usam dados isolados. Para subir o ambiente integrado, use Docker com Compose e a seed documentada no AGENTS.md.

| Item | Critérios do PRD | Verificação |
| --- | --- | --- |
| C01.1 | A01.1 | Em diretório limpo e com Docker, executar `docker compose up --build -d --wait`, consultar `/health`, reaplicar a seed, executar `node scripts/gates.mjs` e fazer down/up/down. Confirmar saúde em ambas as subidas e ausência de porta e container após cada down. |
| C01.2 | A01.2 | Rodar o teste de contas em `test/f01.test.mjs` e verificar cadastro, login das três contas, invalidação da sessão no logout e papel atribuído ao cadastro público. |
