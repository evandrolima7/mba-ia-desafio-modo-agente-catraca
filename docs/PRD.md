# PRD · Catraca

Catraca vende ingressos individuais para eventos pequenos. Visitantes consultam a vitrine. Participantes criam uma conta, entram, saem, compram e consultam seus ingressos. Organizadores da seed operam os próprios eventos. Sistemas parceiros consultam e vendem via API autenticada.

## F01 · Base, contas e ambiente

Provê banco, migrações, seed, servidor, sessão e comandos de ambiente. Consome apenas as ferramentas do ambiente local.

- A01.1. Um clone sobe com seed, serve a aplicação em Docker, roda gates e para com os comandos documentados. A seed pode ser reaplicada e a subida repetida.
- A01.2. O participante pode cadastrar nome, e-mail e senha, entrar e sair. A seed provê dois organizadores distintos e um participante. A sessão identifica o usuário e seu papel em cada requisição.

## F02 · Ciclo editorial e gestão de eventos

Provê eventos com dono, rascunho, publicação, edição, URL de gestão e contrato de lotação. Consome sessão e banco de F01.

- A02.1. Criação e edição validam nome, início futuro, local, lotação inteira positiva e preço positivo. A criação gera rascunho, que o dono pode publicar na página de gestão. (R01, R02, R04)
- A02.2. A edição aceita aumentar lotação e mudar preço e rejeita reduzir lotação abaixo da ocupação. Evento cancelado é bloqueado para edição e publicação. (R03, R11)
- X01. A identidade da sessão de F01 controla a lista de F02 e todas as operações pelo ID de evento. Outro organizador, participante e visitante ficam sem dados de gestão. (F01 → F02, R13)

## F03 · Reserva e gateway simulado

Provê reserva, consultas de ingresso, lista de eventos vendáveis e liquidação assíncrona persistida. Consome eventos de F02.

- A03.1. Cada compra válida devolve um ingresso pendente com código único e reserva uma vaga. Exige cartão de 16 dígitos e libera vaga em caso de recusa. O simulador segue todos os resultados e janelas do brief. (R05, R06, R08, R09)
- A03.2. Em cada evento novo de lotação 5, uma rajada de 30 reservas tem 5 sucessos e 25 esgotamentos, inclusive com conexões concorrentes ao banco. (R07)
- X02. Só eventos publicados e não cancelados são vendáveis. A reserva usa o preço atual de F02, preserva o preço anterior do ingresso e afeta imediatamente o mínimo de lotação editável. (F02 → F03, R02, R03, R05)

## F04 · Vitrine e Meus ingressos

Provê a interface de compra e consulta do participante. Consome sessão de F01 e catálogo e ingressos de F03.

- A04.1. A vitrine é pública e mostra preço e disponibilidade. Quando esgotada, exibe `Ingressos esgotados`. A compra inválida recebe mensagem e não gera ingresso. (R02, R06, R07)
- X03. Uma sessão de participante de F01 habilita a compra e restringe `Meus ingressos` às próprias compras. Visitantes podem navegar e são encaminhados para entrar ao comprar. (F01 → F04, R06, R09)
- X04. O clique de compra gera pendente em F03. `Meus ingressos` mostra nome do evento, rótulo de status e código, e reflete aprovação ou recusa ao recarregar. (F03 → F04, R05, R06, R08, R09)

## F05 · API de parceiros

Provê os três endpoints fixos, com autenticação por chave, códigos HTTP e JSON do brief. Consome catálogo, reserva e consulta de F03.

- A05.1. As três rotas respondem `401 unauthorized` para chave ausente ou inválida. A compra verifica `422 invalid_request`, `404 event_not_available` e `409 sold_out` nessa ordem. A consulta responde `404 ticket_not_found` para um ID ausente.
- X05. A lista retorna IDs, nomes, início, preço em centavos e vagas de F03. A compra retorna `202` com `ticketId`, `code` e `status`. A consulta inclui `eventId` e `checkedIn` e aceita ingressos de ambos os canais. Compras do parceiro são desvinculadas de conta de participante. Duas rajadas HTTP em eventos distintos dão 5 respostas 202 e 25 respostas 409 cada. (F03 → F05, R02, R05, R06, R07, R08, R09, R10, R11)

## F06 · Operação do evento publicado

Provê check-in, cancelamento e painel na página de gestão. Consome a tela e a autorização de F02 e os ingressos de F03.

- A06.1. O check-in aplica as cinco verificações em ordem, com as mensagens exatas de R10, e registra a utilização em campo separado. (R10)
- A06.2. O painel mostra Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados segundo as definições do brief. (R05, R12)
- X06. A extensão de F06 aparece na página de gestão de F02. O cancelamento de evento publicado é irreversível, bloqueia edição e republicação e respeita autorização também nas ações diretas. (F02 → F06, R04, R11, R13)
- X07. O cancelamento tira o evento dos canais de F03, zera as vagas disponíveis, estorna os confirmados e cancela os pendentes em até 10 s. Resposta tardia do gateway não muda os estados. Check-in e painel incluem compras de ambos os canais, e a receita soma o preço gravado de cada confirmado. (F03 → F06, R03, R05, R10, R11, R12)

## Dependências e waves

```mermaid
graph LR
  F01 -->|X01| F02
  F02 -->|X02| F03
  F01 -->|X03| F04
  F03 -->|X04| F04
  F03 -->|X05| F05
  F02 -->|X06| F06
  F03 -->|X07| F06
```

| Wave | Features | Ponto de integração |
| --- | --- | --- |
| 1 | F01 | Ambiente local e sessão |
| 2 | F02 | Ciclo do evento e autorização |
| 3 | F03 | Reserva, estoque e simulador |
| 4 | F04 e F05 em paralelo | Canais de venda independentes sobre a mesma reserva |
| 5 | F06 | Operação e regressão integrada em `main` |

## Fora de escopo

Deploy, ambientes remotos, gateway real, e-mail, notificações, app mobile, cadastro de organizador, carrinho, assentos marcados, transferência ou cancelamento pelo participante, atualização em tempo real e ajuste de fuso por usuário. O MVP usa um fuso de referência para entrada e exibição das datas.
