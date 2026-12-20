import { readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { currentUser } from './accounts.mjs';
import { openDatabase } from './db.mjs';
import { makeContext } from './http.mjs';
import { startPaymentWorker } from './payments.mjs';
import { seed } from './seed.mjs';

const routesDir = new URL('./routes/', import.meta.url);
const routes = await Promise.all(readdirSync(routesDir)
  .filter(name => name.endsWith('.mjs'))
  .sort()
  .map(name => import(new URL(name, routesDir))));

function allowedOrigin(req, url) {
  const origin = req.headers.origin;
  return req.method !== 'POST' || url.pathname.startsWith('/api/partner/')
    || !origin || origin === url.origin;
}

export function createApp({ dbPath, startJobs = true } = {}) {
  const db = openDatabase(dbPath);
  try {
    seed(db);
  } catch (error) {
    db.close();
    throw error;
  }

  const server = createServer(async (req, res) => {
    let ctx;
    try {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      const user = currentUser(db, req.headers.cookie);
      ctx = makeContext(req, res, { url, db, user });
      if (!allowedOrigin(req, url)) {
        return ctx.html(403, 'Acesso negado', '<h1>Acesso negado</h1>');
      }
      if (ctx.method === 'GET' && url.pathname === '/health') return ctx.json(200, { status: 'ok' });
      for (const route of routes) {
        if (await route.handle(ctx)) return;
      }
      if (ctx.method === 'GET' && url.pathname === '/') return ctx.html(200, 'Vitrine', '<h1>Eventos</h1>');
      return ctx.html(404, 'Página não encontrada', '<h1>Página não encontrada</h1>');
    } catch (error) {
      console.error(error);
      if (res.headersSent) return res.destroy();
      if (ctx) return ctx.html(500, 'Erro interno', '<h1>Erro interno</h1>');
      res.writeHead(400);
      res.end('Requisição inválida');
    }
  });

  const stopPaymentWorker = startJobs ? startPaymentWorker(db) : undefined;
  let closing;
  return {
    server,
    db,
    close() {
      closing ??= new Promise((resolve, reject) => {
        stopPaymentWorker?.();
        server.close(error => {
          db.close();
          if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') reject(error);
          else resolve();
        });
      });
      return closing;
    },
  };
}
