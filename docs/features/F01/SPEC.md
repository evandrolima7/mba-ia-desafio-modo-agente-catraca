# F01 · Especificação

O Compose de projeto `catraca` sobe `app` com um volume SQLite, endereço padrão `http://localhost:3000` e verificação de saúde. O aplicativo aplica migrações ordenadas e a seed no boot. A seed usa inserções idempotentes de contas. A sessão usa um cookie `HttpOnly`, `SameSite=Lax` e token aleatório, guardado no banco em forma de hash com expiração. Senhas usam scrypt com sal. Consulte o [handoff](../../handoff.md) para formatos e rotas. Gates executam sintaxe, testes Node e verificações de artefatos cabíveis na fase. Bancos de teste ficam em diretórios temporários.
