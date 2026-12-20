import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.mjs';

const base = '/organizador/eventos';
const organizer = 'organizador.a@catraca.test';
const otherOrganizer = 'organizador.b@catraca.test';
const participant = 'participante@catraca.test';
const future = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString().slice(0, 16);
const past = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString().slice(0, 16);
const defaults = { startsAt: future, location: 'Sala reservada', capacity: '2', price: '100.00' };
let app;
let address;
let ownerCookie;
let otherCookie;
let participantCookie;

async function request(path, { cookie, form } = {}) {
  return fetch(address + path, {
    method: form ? 'POST' : 'GET',
    redirect: 'manual',
    headers: cookie ? { cookie } : {},
    body: form ? new URLSearchParams(form) : undefined,
  });
}

async function login(email) {
  const response = await request('/entrar', { form: { email, password: 'CatracaDemo2026!' } });
  assert.equal(response.status, 303);
  return response.headers.get('set-cookie').split(';')[0];
}

async function create(name, cookie = ownerCookie) {
  const response = await request(`${base}/novo`, { cookie, form: { ...defaults, name } });
  assert.equal(response.status, 303);
  const path = response.headers.get('location');
  assert.match(path, /^\/organizador\/eventos\/[a-f\d-]+$/);
  return { path, id: path.split('/').at(-1) };
}

function eventById(id) {
  return app.db.prepare('SELECT * FROM events WHERE id = ?').get(id);
}

before(async () => {
  app = createApp({ dbPath: ':memory:', startJobs: false });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  address = `http://127.0.0.1:${app.server.address().port}`;
  [ownerCookie, otherCookie, participantCookie] = await Promise.all(
    [organizer, otherOrganizer, participant].map(login),
  );
});

after(async () => {
  await app?.close();
});

test('C02.1 · Valida campos na criação e na edição e publica pela URL de gestão', async () => {
  const cookie = ownerCookie;
  const editor = await request(`${base}/novo`, { cookie });
  assert.equal(editor.status, 200);
  assert.match(await editor.text(), /Criar rascunho/);

  const name = 'Música < & > Workshop';
  const valid = { ...defaults, name };
  const invalidFields = [
    { name: '' }, { location: '  ' }, { startsAt: past }, { startsAt: '2035-02-30T19:30' },
    { capacity: '0' }, { capacity: '1.5' }, { price: '0' }, { price: '-2' },
  ];
  for (const invalid of invalidFields) {
    const response = await request(`${base}/novo`, { cookie, form: { ...valid, ...invalid } });
    assert.equal(response.status, 422, `criação: ${JSON.stringify(invalid)}`);
  }
  assert.equal(app.db.prepare('SELECT COUNT(*) AS total FROM events').get().total, 0);

  const { path, id } = await create(name);
  const draft = eventById(id);
  assert.equal(draft.status, 'draft');
  assert.equal(draft.starts_at, new Date(`${future}:00-03:00`).toISOString());
  const management = await request(path, { cookie });
  assert.equal(management.status, 200);
  const html = await management.text();
  assert.match(html, /Música &lt; &amp; &gt; Workshop/);
  assert.match(html, /Rascunho/);
  assert.ok(html.includes(`action="${path}/publicar"`));

  for (const invalid of invalidFields) {
    const response = await request(path, { cookie, form: { ...valid, ...invalid } });
    assert.equal(response.status, 422, `edição: ${JSON.stringify(invalid)}`);
  }
  assert.deepEqual(eventById(id), draft);
  const publication = await request(`${path}/publicar`, { cookie, form: {} });
  assert.equal(publication.status, 303);
  assert.equal(publication.headers.get('location'), path);
  assert.equal(eventById(id).status, 'published');
  assert.match(await (await request(path, { cookie })).text(), /Publicado/);
});

test('C02.2 · Edição respeita vagas ocupadas e bloqueia mutações de cancelado', async () => {
  const cookie = ownerCookie;
  const name = 'Edição de lotação';
  const { id, path } = await create(name);
  const edit = { ...defaults, name, price: '150,75' };
  const publish = await request(`${path}/publicar`, { cookie, form: {} });
  assert.equal(publish.status, 303);

  const occupancy = app.db.prepare('UPDATE events SET occupied_seats = ? WHERE id = ?');
  assert.throws(() => occupancy.run(3, id), /CHECK constraint failed/);
  occupancy.run(2, id);
  const blocked = await request(path, { cookie, form: { ...edit, capacity: '1' } });
  assert.equal(blocked.status, 422);
  assert.match(await blocked.text(), /lotação não pode ser menor que as vagas ocupadas/);
  assert.equal(eventById(id).capacity, 2);
  assert.equal(eventById(id).price_cents, 10000);

  const updated = await request(path, { cookie, form: { ...edit, capacity: '3' } });
  assert.equal(updated.status, 303);
  assert.equal(updated.headers.get('location'), path);
  const published = eventById(id);
  assert.deepEqual([published.capacity, published.price_cents, published.occupied_seats], [3, 15075, 2]);

  app.db.prepare("UPDATE events SET status = 'cancelled', occupied_seats = 0 WHERE id = ?").run(id);
  const cancelled = eventById(id);
  const manage = await request(path, { cookie });
  assert.equal(manage.status, 200);
  assert.match(await manage.text(), /Cancelado/);
  const editCancelled = await request(path, { cookie, form: edit });
  assert.equal(editCancelled.status, 409);
  assert.doesNotMatch(await editCancelled.text(), /Salvar alterações|Publicar evento/);
  const republish = await request(`${path}/publicar`, { cookie, form: {} });
  assert.equal(republish.status, 409);
  assert.deepEqual(eventById(id), cancelled);
});

test('C02.3 · Lista e URLs diretas isolam dados e operações pelo titular da sessão', async () => {
  const privateName = 'Aula privada A';
  const otherName = 'Workshop de B';
  const { id, path } = await create(privateName);
  const other = await create(otherName, otherCookie);
  const before = eventById(id);

  const ownerList = await request('/organizador', { cookie: ownerCookie });
  assert.equal(ownerList.status, 200);
  const ownerListHtml = await ownerList.text();
  assert.ok(ownerListHtml.includes(privateName));
  assert.ok(!ownerListHtml.includes(otherName));
  assert.equal((await request(path, { cookie: ownerCookie })).status, 200);

  const otherList = await request('/organizador', { cookie: otherCookie });
  assert.equal(otherList.status, 200);
  const otherListHtml = await otherList.text();
  assert.ok(otherListHtml.includes(otherName));
  assert.ok(otherListHtml.includes(other.path));
  assert.ok(!otherListHtml.includes(privateName));
  assert.ok(!otherListHtml.includes(path));

  for (const [cookie, expected] of [[otherCookie, 404], [participantCookie, 403], [undefined, 403]]) {
    const get = await request(path, { cookie });
    const update = await request(path, { cookie, form: { ...defaults, name: 'Alteração alheia' } });
    const publish = await request(`${path}/publicar`, { cookie, form: {} });
    for (const response of [get, update, publish]) {
      assert.equal(response.status, expected);
      const html = await response.text();
      assert.ok(!html.includes(privateName));
      assert.ok(!html.includes(defaults.location));
      assert.ok(!html.includes('Salvar alterações'));
    }
  }
  for (const cookie of [participantCookie, undefined]) {
    for (const response of await Promise.all([
      request('/organizador', { cookie }),
      request(`${base}/novo`, { cookie }),
      request(`${base}/novo`, { cookie, form: { ...defaults, name: 'Rascunho alheio' } }),
    ])) {
      assert.equal(response.status, 403);
      assert.ok(!(await response.text()).includes(privateName));
    }
  }
  assert.deepEqual(eventById(id), before);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS total FROM events WHERE name = 'Rascunho alheio'").get().total, 0);
});