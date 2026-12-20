import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.mjs';
import { createEvent, ownedEvent, publishEvent } from '../src/events.mjs';
import { settlePayments } from '../src/payments.mjs';
import { purchase } from '../src/sales.mjs';

const apiKey = process.env.PARTNER_API_KEY ?? 'catraca-partner-local';
const sample = { buyerEmail: 'ana@example.com', cardNumber: '4000000000000001' };

async function serve(t) {
  const app = createApp({ dbPath: ':memory:', startJobs: false });
  t.after(() => app.close());
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  return {
    db: app.db,
    request(path, options) {
      return fetch(`${origin}/api/partner${path}`, options);
    },
  };
}

function eventFixture(db, { name = 'Jazz no Porão', status = 'published', capacity = '2' } = {}) {
  const organizer = db.prepare("SELECT id, role FROM users WHERE email = 'organizador.a@catraca.test'").get();
  const { id } = createEvent(db, organizer, {
    name,
    location: 'Auditório',
    startsAt: new Date(Date.now() + 86_400_000).toISOString().slice(0, 16),
    capacity,
    price: '100.00',
  });
  assert.ok(id);
  if (status === 'published') publishEvent(db, organizer, id);
  if (status === 'cancelled') db.prepare("UPDATE events SET status = 'cancelled' WHERE id = ?").run(id);
  return ownedEvent(db, organizer, id);
}

function get(request, path) {
  return request(path, { headers: { 'X-Api-Key': apiKey } });
}

function buy(request, eventId, body = sample) {
  return request(`/events/${eventId}/purchases`, {
    method: 'POST',
    headers: { 'X-Api-Key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function json(response, status) {
  assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/);
  const data = await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return data;
}

async function expectError(response, status, error) {
  assert.deepEqual(await json(response, status), { error });
}

function expectPurchase(data) {
  assert.equal(typeof data.ticketId, 'string');
  assert.ok(data.ticketId.length > 0);
  assert.equal(typeof data.code, 'string');
  assert.ok(data.code.length > 0);
  assert.deepEqual(data, { ticketId: data.ticketId, code: data.code, status: 'pending' });
}

test('C05.1 · As três rotas exigem a chave antes de tratar o corpo ou o ID', async t => {
  const { db, request } = await serve(t);
  const event = eventFixture(db);
  const routes = [
    ['/events', { method: 'GET' }],
    [`/events/${event.id}/purchases`, { method: 'POST', body: JSON.stringify(sample) }],
    ['/tickets/inexistente', { method: 'GET' }],
  ];

  for (const [path, options] of routes) {
    for (const headers of [{}, { 'X-Api-Key': `${apiKey}x` }]) {
      await expectError(await request(path, {
        ...options, headers: { ...headers, 'Content-Type': 'application/json' },
      }), 401, 'unauthorized');
    }
  }
  await expectError(await request(`/events/${event.id}/purchases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{',
  }), 401, 'unauthorized');
  assert.equal(db.prepare('SELECT count(*) AS count FROM tickets').get().count, 0);
  t.diagnostic('GET events, POST purchases e GET tickets: 401 com chave ausente e com chave inválida.');
});

test('C05.1 · Compra valida corpo, evento e vagas nessa ordem', async t => {
  const { db, request } = await serve(t);
  const draft = eventFixture(db, { status: 'draft' });
  const cancelled = eventFixture(db, { status: 'cancelled' });
  const sale = eventFixture(db, { capacity: '1' });

  const invalidBodies = [
    null,
    {},
    { buyerEmail: sample.buyerEmail },
    { cardNumber: sample.cardNumber },
    { ...sample, buyerEmail: 'invalido' },
    { ...sample, cardNumber: '123' },
    { ...sample, cardNumber: 4000000000000001 },
  ];
  for (const body of invalidBodies) {
    await expectError(await buy(request, 'inexistente', body), 422, 'invalid_request');
  }
  const malformed = await request('/events/inexistente/purchases', {
    method: 'POST',
    headers: { 'X-Api-Key': apiKey, 'Content-Type': 'application/json' },
    body: '{"buyerEmail":',
  });
  await expectError(malformed, 422, 'invalid_request');

  for (const eventId of ['inexistente', draft.id, cancelled.id]) {
    await expectError(await buy(request, eventId), 404, 'event_not_available');
  }
  assert.equal(db.prepare('SELECT count(*) AS count FROM tickets').get().count, 0);

  expectPurchase(await json(await buy(request, sale.id), 202));
  await expectError(await buy(request, sale.id, { ...sample, cardNumber: '123' }), 422, 'invalid_request');
  await expectError(await buy(request, sale.id), 409, 'sold_out');
  await expectError(await get(request, '/tickets/inexistente'), 404, 'ticket_not_found');
  t.diagnostic('422 precede 404 em evento indisponível e 409 em evento esgotado. Rascunho e cancelado respondem 404.');
});

test('C05.2 · Catálogo, reserva e consulta refletem os dois canais', async t => {
  const { db, request } = await serve(t);
  eventFixture(db, { status: 'draft' });
  eventFixture(db, { status: 'cancelled' });
  const event = eventFixture(db);
  const participant = db.prepare("SELECT id, email FROM users WHERE role = 'participant'").get();
  const projection = {
    id: event.id, name: event.name, startsAt: event.starts_at, priceCents: 10000, availableSeats: 2,
  };
  assert.deepEqual(await json(await get(request, '/events'), 200), [projection]);

  const direct = purchase(db, {
    eventId: event.id,
    participantId: participant.id,
    buyerEmail: participant.email,
    cardNumber: sample.cardNumber,
  });
  expectPurchase(direct);
  assert.deepEqual(await json(await get(request, '/events'), 200), [{ ...projection, availableSeats: 1 }]);

  const partner = await json(await buy(request, event.id, { ...sample, buyerEmail: participant.email }), 202);
  expectPurchase(partner);
  assert.notEqual(direct.code, partner.code);
  const owner = db.prepare('SELECT participant_id FROM tickets WHERE id = ?');
  assert.equal(owner.get(direct.ticketId).participant_id, participant.id);
  assert.equal(owner.get(partner.ticketId).participant_id, null);
  assert.deepEqual(await json(await get(request, '/events'), 200), [{ ...projection, availableSeats: 0 }]);

  for (const created of [direct, partner]) {
    assert.deepEqual(await json(await get(request, `/tickets/${created.ticketId}`), 200), {
      ...created, eventId: event.id, checkedIn: false,
    });
  }
  assert.equal(settlePayments(db, Date.now() + 40_000), 2);
  db.prepare('UPDATE tickets SET checked_in = 1 WHERE id = ?').run(direct.ticketId);
  assert.deepEqual(await json(await get(request, `/tickets/${direct.ticketId}`), 200), {
    ...direct, eventId: event.id, status: 'confirmed', checkedIn: true,
  });
  assert.deepEqual(await json(await get(request, `/tickets/${partner.ticketId}`), 200), {
    ...partner, eventId: event.id, status: 'confirmed', checkedIn: false,
  });
  t.diagnostic('Catálogo com 2 → 1 → 0 vagas. Os dois canais aparecem na consulta, e a compra de parceiro tem vínculo nulo.');
});

test('C05.2 · Duas rajadas HTTP de 30 compras preservam lotação 5', { timeout: 20_000 }, async t => {
  const { db, request } = await serve(t);
  for (const round of [1, 2]) {
    const event = eventFixture(db, { name: `Carga ${round}`, capacity: '5' });
    const results = await Promise.all(Array.from({ length: 30 }, async (_, index) => {
      const response = await buy(request, event.id, { ...sample, buyerEmail: `carga${index}@example.com` });
      return { status: response.status, data: await response.json() };
    }));
    const accepted = results.filter(result => result.status === 202);
    const soldOut = results.filter(result => result.status === 409);
    assert.equal(accepted.length, 5);
    assert.equal(soldOut.length, 25);
    accepted.forEach(({ data }) => expectPurchase(data));
    soldOut.forEach(({ data }) => assert.deepEqual(data, { error: 'sold_out' }));
    assert.equal(new Set(accepted.map(({ data }) => data.code)).size, 5);
    const catalog = await json(await get(request, '/events'), 200);
    assert.equal(catalog.find(item => item.id === event.id).availableSeats, 0);
    t.diagnostic(`Rodada ${round}: ${accepted.length} respostas HTTP 202, ${soldOut.length} respostas HTTP 409 e zero vagas disponíveis.`);
  }
});
