import { createApp } from './app.mjs';

const app = createApp();
const port = Number(process.env.PORT ?? 3000);
app.server.listen(port, '0.0.0.0', () => console.log(`Catraca no ar na porta ${port}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    app.close().catch(error => {
      console.error(error);
      process.exitCode = 1;
    });
  });
}
