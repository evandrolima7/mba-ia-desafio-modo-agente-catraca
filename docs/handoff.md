# Interfaces compartilhadas

## Base HTTP e banco (F01)

- Node 24 ESM e SQLite. Arquivos `src/migrations/NNN-*.sql` são aplicados em ordem, uma vez por banco. F01 reserva `001`, F02 `002`, F03 `003`. Abra conexões com busy timeout e chaves estrangeiras ativos. O banco padrão vem de `DB_PATH`.
- `src/db.mjs` exporta `openDatabase(path)`, que devolve uma conexão migrada, e `writeTransaction(db, fn)`, que roda uma função síncrona dentro de `BEGIN IMMEDIATE`, com rollback se falhar.
- `src/app.mjs` exporta `createApp({ dbPath, startJobs = true } = {})`, que devolve `{server, db, close}`. `close()` é assíncrono. O ponto de entrada real escuta `PORT` (3000 por padrão). `GET /health` responde 200 quando a aplicação está pronta.
- Cada `src/routes/*.mjs` exporta `async function handle(ctx)` e retorna um valor verdadeiro quando respondeu. `ctx` inclui `req`, `res`, `method`, `url` (objeto `URL`), `db`, `user` (ou `null`), `form()`, `jsonBody()`, `html(status,title,markup,headers?)`, `json(status,data,headers?)`, `redirect(path,headers?)`, com retorno verdadeiro para as três últimas funções. Um corpo ilegível rende `null`. `src/http.mjs` exporta `escapeHtml(value)`.
- Um usuário autenticado tem `id`, `name`, `email` e `role` (`participant` ou `organizer`). `GET/POST /entrar` usa `email`, `password`; `GET/POST /cadastro` usa `name`, `email`, `password`; `POST /sair` encerra a sessão. Um organizador entra em `/organizador`; um participante retorna à vitrine. Use login por formulário em testes HTTP.
- Seed local: `organizador.a@catraca.test`, `organizador.b@catraca.test` e `participante@catraca.test`. Senha `CatracaDemo2026!` para as três contas. Chave de parceiros de demonstração `catraca-partner-local`.

## Eventos (F02)

- Tabela `events`: `id`, `organizer_id`, `name`, `starts_at` (ISO em UTC), `location`, `capacity`, `price_cents`, `status` (`draft`, `published`, `cancelled`), `occupied_seats` (inicial zero). Restrinja `occupied_seats` de zero à lotação no banco. Datas de formulário `datetime-local` usam `America/Sao_Paulo` (UTC−03:00 para este MVP).
- Rotas `GET /organizador`, `GET/POST /organizador/eventos/novo`, `GET/POST /organizador/eventos/:id`, `POST /organizador/eventos/:id/publicar`. Formulário de evento usa `name`, `startsAt`, `location`, `capacity`, `price` (reais em decimal). Sucesso de mutação redireciona para a gestão. Resposta inválida 422 e editor bloqueado 409. Sem sessão de organizador 403. ID alheio 404 sem dados do evento.
- `src/events.mjs` exporta `ownedEvent(db,user,eventId)` e retorna linha SQLite (nomes de coluna acima) ou `null`. `managementMarkup(event, { feedback = '', operationsMarkup = '' } = {})` renderiza o conteúdo da gestão, inclusive `operationsMarkup` ao final. F06 conecta o renderizador de operações à rota F02 e reaproveita `managementMarkup` nas respostas de check-in.

## Vendas (F03)

- `src/sales.mjs` exporta `validPurchaseInput(buyerEmail,cardNumber)`, `listSellableEvents(db)`, `purchase(db,{eventId,buyerEmail,cardNumber,participantId = null})`, `getTicket(db,ticketId)` e `listParticipantTickets(db,participantId)`. `purchase` valida os dados de novo, devolve `{ticketId,code,status}` ou `{error}` (`invalid_request`, `event_not_available`, `sold_out`). Lista de eventos devolve `{id,name,startsAt,priceCents,availableSeats}`. Consulta devolve `{ticketId,code,eventId,status,checkedIn}` ou `null`. A lista privada acrescenta `eventName` a esse formato.
- `tickets` tem `id`, `event_id`, `participant_id` (nullable), `buyer_email`, `code` único, `price_cents`, `status` (`pending`, `confirmed`, `declined`, `cancelled`, `refunded`), `checked_in` (0/1), `created_at` em ms, `gateway_due_at` em ms (nullable) e `gateway_approved` (0/1 ou null). `occupied_seats` materializa a soma dos pendentes e confirmados e muda na mesma transação que os ingressos correspondentes. Nunca passe callbacks assíncronos às transações.
- `src/payments.mjs` exporta `settlePayments(db, now = Date.now())` para processar os vencidos e `startPaymentWorker(db)` que retorna função para parar o worker. F03 conecta o worker ao ciclo de vida de `src/app.mjs`. Os prazos padrão são 2500 ms e 35000 ms. `PAYMENT_DELAY_SCALE` permite testes acelerados. A liquidação só muda linhas pendentes em eventos publicados, com bloqueio de escrita compartilhado com cancelamento.

## Canais e operação

- F04 usa `GET /`, `POST /eventos/:id/comprar` (campo `cardNumber`) e `GET /meus-ingressos`. F05 usa exclusivamente `/api/partner/` e lê `PARTNER_API_KEY`, com a chave da seed como padrão local. F04 e F05 têm módulos e testes próprios.
- F06 oferece `POST /organizador/eventos/:id/cancelar` e `POST /organizador/eventos/:id/check-in` (campo `code`). Cancelamento grava evento, ingressos e ocupação em `writeTransaction`. Check-in usa a mesma garantia para leitura e baixa. Consultas e formulários de gestão verificam a sessão e o dono antes de operar.
