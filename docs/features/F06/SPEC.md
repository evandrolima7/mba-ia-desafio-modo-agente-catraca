# F06 · Especificação

A gestão do evento inclui painel, formulário de check-in e cancelamento de evento publicado. O check-in resolve código, evento cancelado, situação do ingresso e uso prévio nessa ordem. O cancelamento e a liquidação do gateway usam a mesma fronteira de escrita. O cancelamento muda estado e ocupação do evento e os ingressos em uma transação. O painel soma os centavos gravados nos confirmados e inclui check-ins apenas de confirmados. Ver [handoff](../../handoff.md).
