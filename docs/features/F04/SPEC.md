# F04 · Especificação

As rotas de vitrine e compra renderizam HTML no servidor e usam o catálogo e a reserva compartilhados. A página `Meus ingressos` consulta pelo ID de sessão, exibe o código e os rótulos `pendente`, `confirmado`, `recusado`, `cancelado` e `estornado`. A compra de sucesso redireciona aos ingressos. A vitrine usa `Ingressos esgotados` quando a consulta ou a reserva devolve lotação esgotada. Ver [handoff](../../handoff.md).
