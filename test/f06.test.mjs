import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.mjs';
import { settlePayments } from '../src/payments.mjs';

const password = 'CatracaDemo2026!';
const organizerA = 'organizador.a@catraca.test';
const organizerB = 'organizador.b@catraca.test';
const participant = 'participante@catraca.test';
const approval = '4000000000000001';
const refusal = '4000000000000002';
const slowApproval = '4000000000000003';
const apiHeaders = { 'X-Api-Key': process.env.PARTNER_API_KEY ?? 'catraca-partner-local' };

async function serve(t) {
  const app = createApp({ dbPath: ':memory:', startJobs: false });
  t.after(() => app.close());
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const address = `http://127.0.0.1:${app.server.address().port}`;

  async function request(path, { cookie, form } = {}) {
    const response = await fetch(address + path, {
      method: form ? 'POST' : 'GET',
      headers: cookie ? { cookie } : {},
      body: form ? new URLSearchParams(form) : undefined,
      redirect: 'manual',
    });
    return { status: response.status, headers: response.headers, html: await response.text() };
  }

  async function api(path, purchase) {
    const response = await fetch(`${address}/api/partner${path}`, {
      method: purchase ? 'POST' : 'GET',
      headers: purchase ? { ...apiHeaders, 'Content-Type': 'application/json' } : apiHeaders,
      body: purchase ? JSON.stringify(purchase) : undefined,
    });
    return { status: response.status, data: await response.json() };
  }

  return { db: app.db, request, api };
}

async function login(request, email) {
  const result = await request('/entrar', { form: { email, password } });
  assert.equal(result.status, 303);
  return result.headers.get('set-cookie').split(';')[0];
}

async function createEvent(request, cookie, { name, capacity = '5', price = '100.00', publish = true }) {
  const form = {
    name, capacity, price, location: 'Auditório',
    startsAt: new Date(Date.now() + 86_400_000).toISOString().slice(0, 16),
  };
  const response = await request('/organizador/eventos/novo', { cookie, form });
  assert.equal(response.status, 303);
  const path = response.headers.get('location');
  if (publish) assert.equal((await request(`${path}/publicar`, { cookie, form: {} })).status, 303);
  return { path, id: path.split('/').at(-1), form };
}

async function buyViaPartner(api, eventId, cardNumber = approval) {
  const response = await api(`/events/${eventId}/purchases`, { buyerEmail: 'parceiro@example.com', cardNumber });
  assert.equal(response.status, 202);
  assert.equal(response.data.status, 'pending');
  return response.data;
}

function dueAt(db, ticketId) {
  return db.prepare('SELECT gateway_due_at FROM tickets WHERE id = ?').get(ticketId).gateway_due_at;
}

function expectFeedback(response, message) {
  assert.equal(response.status, 200);
  assert.ok(response.html.includes(`<p role="alert">${message}</p>`), message);
}

function expectPanel(response, expected) {
  assert.equal(response.status, 200);
  const panel = response.html.match(/<section aria-labelledby="panel-heading">([\s\S]*?)<\/section>/)?.[1];
  assert.ok(panel, 'Painel encontrado na página de gestão');
  const metrics = [...panel.matchAll(/<dt>([^<]+)<\/dt><dd>([^<]+)<\/dd>/g)]
    .map(([, key, value]) => [key, value.replace(/\s/g, ' ')]);
  assert.deepEqual(Object.fromEntries(metrics), {
    Confirmados: String(expected.confirmed),
    Pendentes: String(expected.pending),
    'Check-ins': String(expected.checkIns),
    'Vagas disponíveis': String(expected.available),
    Receita: expected.revenue,
    Estornados: String(expected.refunded),
  });
}

test('C06.1 · Precedência das mensagens e check-in único sob repetição simultânea', async t => {
  const { db, request, api } = await serve(t);
  const cookie = await login(request, organizerA);
  const event = await createEvent(request, cookie, { name: 'Evento do check-in' });
  const other = await createEvent(request, cookie, { name: 'Outro evento' });
  const confirmed = await buyViaPartner(api, event.id);
  const pending = await buyViaPartner(api, event.id, slowApproval);
  const declined = await buyViaPartner(api, event.id, refusal);
  const foreign = await buyViaPartner(api, other.id, slowApproval);
  assert.equal(settlePayments(db, Math.max(dueAt(db, confirmed.ticketId), dueAt(db, declined.ticketId))), 2);

  const check = code => request(`${event.path}/check-in`, { cookie, form: { code } });
  expectFeedback(await check('CÓDIGO AUSENTE'), 'Ingresso inválido para este evento');
  expectFeedback(await check(foreign.code), 'Ingresso inválido para este evento');
  expectFeedback(await check(pending.code), 'Ingresso não confirmado');
  expectFeedback(await check(declined.code), 'Ingresso não confirmado');
  assert.equal((await api(`/tickets/${pending.ticketId}`)).data.checkedIn, false);

  const repeated = await Promise.all([check(confirmed.code), check(confirmed.code)]);
  const admitted = repeated.find(response => response.html.includes('Entrada liberada'));
  const duplicate = repeated.find(response => response.html.includes('Ingresso já utilizado'));
  assert.ok(admitted && duplicate);
  expectFeedback(admitted, 'Entrada liberada');
  expectFeedback(duplicate, 'Ingresso já utilizado');
  const checked = await api(`/tickets/${confirmed.ticketId}`);
  assert.equal(checked.data.status, 'confirmed');
  assert.equal(checked.data.checkedIn, true);

  assert.equal((await request(`${event.path}/cancelar`, { cookie, form: {} })).status, 303);
  expectFeedback(await check('CÓDIGO AUSENTE'), 'Ingresso inválido para este evento');
  expectFeedback(await check(foreign.code), 'Ingresso inválido para este evento');
  expectFeedback(await check(pending.code), 'Evento cancelado');
  expectFeedback(await check(confirmed.code), 'Evento cancelado');
  t.diagnostic('Check-ins paralelos do mesmo ingresso liberaram uma única entrada. Cancelado precedeu recusas por status e por uso.');
});

test('C06.2 e C06.4 · Os dois canais alimentam painel, check-in, estorno e cancelamento', async t => {
  const { db, request, api } = await serve(t);
  const cookie = await login(request, organizerA);
  const participantCookie = await login(request, participant);
  const event = await createEvent(request, cookie, { name: 'Evento com dois canais' });

  const bought = await request(`/eventos/${event.id}/comprar`, {
    cookie: participantCookie, form: { cardNumber: approval },
  });
  assert.equal(bought.status, 303);
  assert.equal(bought.headers.get('location'), '/meus-ingressos');
  const myTickets = await request('/meus-ingressos', { cookie: participantCookie });
  const code = myTickets.html.match(/<code>([^<]+)<\/code>/)?.[1];
  assert.ok(code);
  const direct = db.prepare('SELECT id, price_cents FROM tickets WHERE code = ?').get(code);
  assert.equal(direct.price_cents, 10000);
  assert.equal(settlePayments(db, dueAt(db, direct.id)), 1);

  const edited = await request(event.path, { cookie, form: { ...event.form, price: '150.00' } });
  assert.equal(edited.status, 303);
  const partner = await buyViaPartner(api, event.id);
  const slow = await buyViaPartner(api, event.id, slowApproval);
  const declined = await buyViaPartner(api, event.id, refusal);
  const lateDue = dueAt(db, slow.ticketId);
  assert.equal(settlePayments(db, Math.max(dueAt(db, partner.ticketId), dueAt(db, declined.ticketId))), 2);
  assert.equal((await api(`/tickets/${slow.ticketId}`)).data.status, 'pending');
  assert.equal((await api('/events')).data.find(item => item.id === event.id).availableSeats, 2);

  const expected = { confirmed: 2, pending: 1, checkIns: 0, available: 2, revenue: 'R$ 250,00', refunded: 0 };
  expectPanel(await request(event.path, { cookie }), expected);
  for (const ticketCode of [code, partner.code]) {
    expectFeedback(await request(`${event.path}/check-in`, { cookie, form: { code: ticketCode } }), 'Entrada liberada');
  }
  expectPanel(await request(event.path, { cookie }), { ...expected, checkIns: 2 });

  const cancelled = await request(`${event.path}/cancelar`, { cookie, form: {} });
  assert.equal(cancelled.status, 303);
  assert.equal(cancelled.headers.get('location'), event.path);
  assert.equal(db.prepare('SELECT occupied_seats FROM events WHERE id = ?').get(event.id).occupied_seats, 0);
  assert.equal((await api(`/tickets/${direct.id}`)).data.status, 'refunded');
  assert.equal((await api(`/tickets/${partner.ticketId}`)).data.status, 'refunded');
  assert.equal((await api(`/tickets/${slow.ticketId}`)).data.status, 'cancelled');
  assert.equal((await api(`/tickets/${declined.ticketId}`)).data.status, 'declined');
  assert.equal(settlePayments(db, lateDue + 1), 0);
  assert.equal((await api(`/tickets/${slow.ticketId}`)).data.status, 'cancelled');
  assert.equal((await api(`/tickets/${partner.ticketId}`)).data.checkedIn, true);
  assert.match((await request('/meus-ingressos', { cookie: participantCookie })).html, /<strong>estornado<\/strong>/);

  const management = await request(event.path, { cookie });
  expectPanel(management, { confirmed: 0, pending: 0, checkIns: 0, available: 0, revenue: 'R$ 0,00', refunded: 2 });
  assert.match(management.html, /Evento cancelado/);
  assert.ok(!management.html.includes('name="code"'));
  assert.ok(!(await request('/')).html.includes(event.form.name));
  assert.deepEqual(await api('/events'), { status: 200, data: [] });
  assert.deepEqual(await api(`/events/${event.id}/purchases`, { buyerEmail: participant, cardNumber: approval }), {
    status: 404, data: { error: 'event_not_available' },
  });
  assert.equal((await request(`/eventos/${event.id}/comprar`, {
    cookie: participantCookie, form: { cardNumber: approval },
  })).status, 404);
  t.diagnostic('Receita de R$ 250,00 com dois preços históricos. Cancelamento deixou zero vagas, receita zero e dois estornos.');
});

test('C06.2 · Receita preserva centavos quando o total supera o inteiro seguro de Number', async t => {
  const { db, request, api } = await serve(t);
  const cookie = await login(request, organizerA);
  const event = await createEvent(request, cookie, { name: 'Preços exatos', capacity: '2', price: '90071992547409.91' });
  const first = await buyViaPartner(api, event.id);
  const second = await buyViaPartner(api, event.id);
  assert.equal(settlePayments(db, Math.max(dueAt(db, first.ticketId), dueAt(db, second.ticketId))), 2);
  expectPanel(await request(event.path, { cookie }), {
    confirmed: 2, pending: 0, checkIns: 0, available: 0, revenue: 'R$ 180.143.985.094.819,82', refunded: 0,
  });
});

test('C06.3 · Operações são privadas e o cancelamento é irreversível', async t => {
  const { db, request, api } = await serve(t);
  const owner = await login(request, organizerA);
  const other = await login(request, organizerB);
  const guest = await login(request, participant);
  const event = await createEvent(request, owner, { name: 'Informação privada da gestão' });
  const draft = await createEvent(request, owner, { name: 'Em preparação', publish: false });
  const ticket = await buyViaPartner(api, event.id);
  assert.equal(settlePayments(db, dueAt(db, ticket.ticketId)), 1);

  const page = await request(event.path, { cookie: owner });
  assert.equal(page.status, 200);
  assert.ok(page.html.includes('Painel do evento'));
  assert.ok(page.html.includes(`action="${event.path}/check-in"`));
  assert.ok(page.html.includes(`action="${event.path}/cancelar"`));
  assert.equal((await request(`${draft.path}/cancelar`, { cookie: owner, form: {} })).status, 409);
  assert.equal(db.prepare('SELECT status FROM events WHERE id = ?').get(draft.id).status, 'draft');

  for (const [cookie, status] of [[other, 404], [guest, 403], [undefined, 403]]) {
    for (const [path, form] of [[event.path], [`${event.path}/cancelar`, {}], [`${event.path}/check-in`, { code: ticket.code }]]) {
      const denied = await request(path, { cookie, form });
      assert.equal(denied.status, status);
      assert.ok(!denied.html.includes(event.form.name));
      assert.ok(!denied.html.includes('Painel do evento'));
    }
  }
  assert.equal((await api(`/tickets/${ticket.ticketId}`)).data.checkedIn, false);
  assert.equal((await api('/events')).data[0].id, event.id);

  assert.equal((await request(`${event.path}/cancelar`, { cookie: owner, form: {} })).status, 303);
  assert.equal((await request(`${event.path}/cancelar`, { cookie: owner, form: {} })).status, 409);
  assert.equal((await request(event.path, { cookie: owner, form: { ...event.form, price: '200.00' } })).status, 409);
  assert.equal((await request(`${event.path}/publicar`, { cookie: owner, form: {} })).status, 409);
  const cancelled = await request(event.path, { cookie: owner });
  assert.ok(!cancelled.html.includes(`action="${event.path}"`));
  assert.ok(!cancelled.html.includes(`action="${event.path}/publicar"`));
  assert.ok(!cancelled.html.includes(`action="${event.path}/cancelar"`));
  assert.equal((await api(`/tickets/${ticket.ticketId}`)).data.status, 'refunded');
});

test('C06.4 · Compra simultânea ao cancelamento jamais permanece ativa', async t => {
  const { db, request, api } = await serve(t);
  const cookie = await login(request, organizerA);
  const event = await createEvent(request, cookie, { name: 'Cancelamento simultâneo' });
  const purchase = { buyerEmail: 'paralelo@example.com', cardNumber: slowApproval };

  const [attempt, cancellation] = await Promise.all([
    api(`/events/${event.id}/purchases`, purchase),
    request(`${event.path}/cancelar`, { cookie, form: {} }),
  ]);
  assert.equal(cancellation.status, 303);
  if (attempt.status === 202) {
    assert.equal((await api(`/tickets/${attempt.data.ticketId}`)).data.status, 'cancelled');
  } else {
    assert.deepEqual(attempt, { status: 404, data: { error: 'event_not_available' } });
  }
  const stored = db.prepare('SELECT status, occupied_seats FROM events WHERE id = ?').get(event.id);
  assert.deepEqual({ ...stored }, { status: 'cancelled', occupied_seats: 0 });
  assert.equal(db.prepare("SELECT COUNT(*) AS total FROM tickets WHERE status IN ('pending', 'confirmed')").get().total, 0);
});
