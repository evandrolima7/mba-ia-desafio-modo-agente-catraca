import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.mjs';
import { currentUser } from '../src/accounts.mjs';
import { openDatabase, writeTransaction } from '../src/db.mjs';
import { seed } from '../src/seed.mjs';

const password = 'CatracaDemo2026!';
let app;
let address;
let directory;

before(async () => {
  directory = mkdtempSync(join(tmpdir(), 'catraca-f01-'));
  app = createApp({ dbPath: join(directory, 'test.sqlite'), startJobs: false });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  address = `http://127.0.0.1:${app.server.address().port}`;
});

after(async () => {
  await app?.close();
  if (directory) rmSync(directory, { recursive: true, force: true });
});

async function post(path, data = {}, cookie) {
  return fetch(address + path, {
    method: 'POST',
    redirect: 'manual',
    headers: cookie ? { cookie } : {},
    body: new URLSearchParams(data),
  });
}

function sessionFrom(response) {
  const header = response.headers.get('set-cookie');
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Lax/);
  return header.split(';')[0];
}

test('saúde pronta e seed idempotente após reabrir o banco', async () => {
  const response = await fetch(address + '/health');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });

  const reopened = openDatabase(join(directory, 'test.sqlite'));
  try {
    assert.equal(seed(reopened), 0);
    const accounts = reopened.prepare('SELECT email, role FROM users ORDER BY email').all();
    assert.deepEqual(accounts.map(row => [row.email, row.role]), [
      ['organizador.a@catraca.test', 'organizer'],
      ['organizador.b@catraca.test', 'organizer'],
      ['participante@catraca.test', 'participant'],
    ]);
  } finally {
    reopened.close();
  }
});

test('login das contas da seed atribui sessão individual e destino conforme o papel', async () => {
  const accounts = [
    ['organizador.a@catraca.test', 'organizer', '/organizador'],
    ['organizador.b@catraca.test', 'organizer', '/organizador'],
    ['participante@catraca.test', 'participant', '/'],
  ];
  const ids = new Set();
  for (const [email, role, location] of accounts) {
    const response = await post('/entrar', { email, password });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), location);
    const user = currentUser(app.db, sessionFrom(response));
    assert.equal(user.email, email);
    assert.equal(user.role, role);
    ids.add(user.id);
  }
  assert.equal(ids.size, 3);
  assert.equal((await post('/entrar', { email: accounts[0][0], password: 'errada' })).status, 401);
});

test('cadastro público é de participante e logout invalida a sessão no servidor', async () => {
  const values = { name: 'Nova & Pessoa', email: 'Nova@example.com', password: 'minha-senha', role: 'organizer' };
  const registrationForm = await fetch(address + '/cadastro');
  assert.equal(registrationForm.status, 200);
  assert.match(await registrationForm.text(), /<h1>Criar conta<\/h1>/);
  const response = await post('/cadastro', values);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/');
  const cookie = sessionFrom(response);
  assert.equal(currentUser(app.db, cookie).role, 'participant');
  assert.equal(currentUser(app.db, cookie).email, 'nova@example.com');

  const signedIn = await fetch(address, { headers: { cookie } });
  assert.match(await signedIn.text(), /Nova &amp; Pessoa/);
  const logout = await post('/sair', {}, cookie);
  assert.equal(logout.status, 303);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal(currentUser(app.db, cookie), null);
  const signedOut = await fetch(address, { headers: { cookie } });
  assert.match(await signedOut.text(), /href="\/entrar"/);

  const login = await post('/entrar', values);
  assert.equal(login.status, 303);
  assert.equal(currentUser(app.db, sessionFrom(login)).email, 'nova@example.com');
  assert.equal((await post('/cadastro', values)).status, 422);
});

test('transação síncrona desfaz alterações quando a operação falha', () => {
  const db = openDatabase(':memory:');
  try {
    assert.throws(() => writeTransaction(db, () => {
      db.prepare("INSERT INTO users VALUES ('1','Nome','mail@example.com','hash','participant')").run();
      throw new Error('falha simulada');
    }), /falha simulada/);
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM users').get().total, 0);
  } finally {
    db.close();
  }
});
