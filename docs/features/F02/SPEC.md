# F02 · Especificação

A migração de `events` inclui dona ou dono via chave estrangeira, restrições de estado e contador de ocupação. Os formulários validam os atributos no servidor e mantêm edição, publicação e URL por evento. Uma transação de escrita carrega o estado e valida a edição contra a ocupação corrente. A tela limita consultas e alterações pelo organizador autenticado. Formatos e pontos de extensão da gestão constam no [handoff](../../handoff.md).
