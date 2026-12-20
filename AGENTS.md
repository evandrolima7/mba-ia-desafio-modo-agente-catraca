# Catraca

O PRD é [`docs/PRD.md`](docs/PRD.md). Cada diretório em [`docs/features/`](docs/features/) contém a spec, o plano, o contrato e as avaliações da feature correspondente. [`docs/handoff.md`](docs/handoff.md) define as interfaces compartilhadas. [`docs/state.json`](docs/state.json) registra o progresso e os relatórios vigentes.

## Comandos

- `docker compose up --build -d --wait` inicia o ambiente, executa as migrações e carrega a seed.
- `docker compose down` encerra os serviços e conserva os dados no volume.
- `node scripts/gates.mjs` executa as verificações e testes com bancos isolados.
- `docker compose exec app node src/seed.mjs` reaplica a seed.

Use WSL no Windows. O runtime de referência é Node.js 24. Use SQL parametrizado, valores monetários em centavos inteiros e datas persistidas em UTC. Escape os valores dinâmicos nas respostas HTML. Os cartões simulados são tratados em memória e jamais persistidos. O ambiente local usa somente credenciais de demonstração.

O implementador segue a spec e o contrato e entrega o SHA testável. Um agente novo e de contexto separado avalia o SHA, executa o contrato e escreve um relatório com data, ferramenta, modelo, veredito e evidência por item. O coordenador integra o relatório em commit próprio e atualiza o estado. Correções geram uma nova rodada e um novo arquivo de avaliação. Preserve os relatórios anteriores.

A wave paralela parte do mesmo SHA de `main`, com branch e worktree por feature. Cada agente cria um primeiro commit funcional e avisa o coordenador. A segunda etapa de cada agente começa após os dois primeiros commits. Abra e integre os PRs preservando seu histórico no GitHub. Rode os gates e o fluxo completo após a integração.
