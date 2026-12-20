# Catraca

MVP de venda de ingressos para eventos pequenos. Organizadores publicam e operam seus eventos. Participantes compram na vitrine e parceiros vendem pela API. Os dois canais disputam a mesma lotação.

## Como rodar

Use Docker com Compose v2, Git e Node.js 24 LTS. No Windows, use WSL. Execute o comando de subida na raiz do clone.

```sh
docker compose up --build -d --wait
```

A aplicação aplica as migrações e carrega a seed na subida. Os comandos abaixo executam os gates e encerram o ambiente.

```sh
node scripts/gates.mjs
docker compose down
```

O `down` preserva o banco no volume. Para reaplicar a seed, execute `docker compose exec app node src/seed.mjs`.

## Endereços

| Uso | Endereço |
| --- | --- |
| Vitrine (`WEB`) | <http://localhost:3000> |
| Gestão | <http://localhost:3000/organizador> |
| Base da API (`API`) | <http://localhost:3000> |

## Credenciais locais

| Conta | E-mail | Senha |
| --- | --- | --- |
| Organizador A | `organizador.a@catraca.test` | `CatracaDemo2026!` |
| Organizador B | `organizador.b@catraca.test` | `CatracaDemo2026!` |
| Participante | `participante@catraca.test` | `CatracaDemo2026!` |

A chave de parceiro de demonstração é `catraca-partner-local`. Envie-a em `X-Api-Key`.

```sh
curl -H 'X-Api-Key: catraca-partner-local' http://localhost:3000/api/partner/events
```

| Método e rota | Resultado |
| --- | --- |
| `GET /api/partner/events` | `200` com os eventos à venda e as vagas disponíveis |
| `POST /api/partner/events/{eventId}/purchases` | Recebe `buyerEmail` e `cardNumber`. Responde `202` com `ticketId`, `code` e `status`. |
| `GET /api/partner/tickets/{ticketId}` | `200` com `ticketId`, `code`, `eventId`, `status` e `checkedIn` |

| Final do cartão de 16 dígitos | Resultado | Atraso padrão |
| --- | --- | --- |
| `0001` | Aprovado | 2,5 s |
| `0002` | Recusado | 2,5 s |
| `0003` | Aprovado | 35 s |
| `0004` | Recusado | 35 s |
| Demais finais | Recusado | 2,5 s |

Recarregue a página para consultar o status atualizado.

## Fluxo integrado

Com o Compose ativo, execute `node scripts/fluxo-avaliador.mjs` para verificar as compras dos dois canais, a liberação de vagas, a receita, o check-in, o cancelamento e o isolamento de acesso. O script cria eventos próprios e usa os tempos padrão do simulador. O workflow do GitHub também roda esse fluxo a partir de um clone limpo, executa os gates e verifica o ciclo de subida e desligamento.

## Mapa dos artefatos

- [PRD, dependências e waves](docs/PRD.md)
- [Handoff técnico](docs/handoff.md)
- [Estado e avaliações vigentes](docs/state.json)
- [Comandos e instruções para agentes](AGENTS.md)

| Feature | Especificação, plano, contrato e avaliações |
| --- | --- |
| F01 · Base, contas e ambiente | [docs/features/F01](docs/features/F01/) |
| F02 · Ciclo editorial e gestão | [docs/features/F02](docs/features/F02/) |
| F03 · Reserva e gateway | [docs/features/F03](docs/features/F03/) |
| F04 · Vitrine e Meus ingressos | [docs/features/F04](docs/features/F04/) |
| F05 · API de parceiros | [docs/features/F05](docs/features/F05/) |
| F06 · Operação do evento | [docs/features/F06](docs/features/F06/) |

## Wave paralela

F04 e F05 partiram do commit `6de6b91` em branches e worktrees separados. Os dois PRs foram integrados à `main`. Os horários dos commits, em São Paulo em 20/12/2026, mostram a sobreposição das implementações.

| Feature | Primeiro commit | Último commit | Histórico no GitHub |
| --- | --- | --- | --- |
| F04 · Vitrine | `7959f72` às 15:10:37 | `34d8856` às 15:13:00 | [Commits do PR #4](https://github.com/evandrolima7/mba-ia-desafio-modo-agente-catraca/pull/4/commits) |
| F05 · API de parceiros | `94594da` às 15:10:17 | `a30b812` às 15:13:02 | [Commits do PR #5](https://github.com/evandrolima7/mba-ia-desafio-modo-agente-catraca/pull/5/commits) |

## Decisões

- Node.js 24 atende ao runtime local e fornece HTTP, testes e acesso ao SQLite sem dependências externas. O servidor entrega HTML e JSON na mesma porta.
- A reserva usa `BEGIN IMMEDIATE` no SQLite. A disponibilidade, o preço e a gravação do ingresso são avaliados dentro da mesma transação do contador de ocupação. As conexões disputam um único bloqueio de escrita, então a compra seguinte lê a ocupação já atualizada. A restrição da tabela protege o limite de lotação. [Documentação do SQLite](https://www.sqlite.org/lang_transaction.html)
- O simulador grava o prazo e o resultado planejado. Um worker liquida os ingressos pendentes vencidos e retoma esse trabalho após reinício. Cancelamento e liquidação usam transações de escrita, com a transição tardia condicionada ao evento publicado e ao ingresso pendente.
- A implementação e a avaliação usam agentes com sessões separadas. O avaliador recebe o contrato e o SHA, gera evidências novas e registra o resultado por item. O arquivo de estado referencia o relatório mais recente de cada feature.
