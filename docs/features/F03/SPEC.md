# F03 · Especificação

Use uma transação SQLite `BEGIN IMMEDIATE` para verificar estado e disponibilidade, congelar preço, gravar o ingresso e atualizar o contador de ocupação. A mesma fronteira protege o decremento na recusa. Persistir resultado e prazo do simulador no ingresso permite retomar a liquidação após reinício. A reserva responde antes de o worker executar. Validar 16 dígitos e classificar o final: 0001 e 0003 aprovam, 0003 e 0004 usam 35000 ms, os demais usam 2500 ms. O armazenamento guarda somente dados derivados do cartão. Ver [handoff](../../handoff.md).
