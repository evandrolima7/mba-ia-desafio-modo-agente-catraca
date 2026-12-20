import assert from 'node:assert/strict';
import { once } from 'node:events';
import { afterEach, beforeEach, test } from 'node:test';
import { createApp } from '../src/app.mjs';
import { createEvent, publishEvent } from '../src/events.mjs';
import { settlePayments } from '../src/payments.mjs';
import { purchase } from '../src/sales.mjs';

const organizerEmail = 'organizador.a@catraca.test';
const participantEmail = 'participante@catraca.test';
const password = 'CatracaDemo2026!';
const approvalCard = '4000000000000001';
const refusalCard = '4000000000000002';
let app;
let address;

beforeEach(async () => {
  app = createApp({ dbPath: ':memory:', startJobs: false });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  address = `http://127.0.0.1:${app.server.address().port}`;
});

afterEach(async () => {
  await app?.close();
});

async function request(path, { cookie, form } = {}) {
  const response = await fetch(address + path, {
    method: form ? 'POST' : 'GET',
    redirect: 'manual',
    headers: cookie ? { cookie } : {},
    body: form ? new URLSearchParams(form) : undefined,
  });
  return { status: response.status, headers: response.headers, html: await response.text() };
}

function sessionFrom(response) {
  assert.equal(response.status, 303);
  return response.headers.get('set-cookie').split(';')[0];
}

async function login(email) {
  return sessionFrom(await request('/entrar', { form: { email, password } }));
}

function eventFixture(name, { capacity = '1', price = '100.00', publish = true } = {}) {
  const organizer = app.db.prepare('SELECT id, role FROM users WHERE email = ?').get(organizerEmail);
  const { id } = createEvent(app.db, organizer, {
    name,
    location: 'Auditório',
    capacity,
    price,
    startsAt: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 16),
  });
  assert.ok(id);
  if (publish) publishEvent(app.db, organizer, id);
  return { id, path: `/eventos/${id}/comprar`, name };
}

function codes(html) {
  return [...html.matchAll(/<code>([^<]+)<\/code>/g)].map(([, code]) => code);
}

function ticketFor(event, buyerEmail) {
  return app.db.prepare('SELECT code, status, participant_id FROM tickets WHERE event_id = ? AND buyer_email = ?')
    .get(event.id, buyerEmail);
}

function ticketMarkup(html, code) {
  const article = [...html.matchAll(/<article>([\s\S]*?)<\/article>/g)]
    .find(([, markup]) => markup.includes(`<code>${code}</code>`));
  assert.ok(article, `Ficha do ingresso ${code} encontrada`);
  return article[1];
}

test('C04.1 · Vitrine pública, cartão inválido e esgotamento', async () => {
  const event = eventFixture('Jazz & Café');
  eventFixture('Evento com preço preciso', { price: '90071992547409.91' });
  const draft = eventFixture('Evento privado em rascunho', { publish: false });
  const cancelled = eventFixture('Evento cancelado em teste');
  app.db.prepare("UPDATE events SET status = 'cancelled' WHERE id = ?").run(cancelled.id);

  const storefront = await request('/');
  assert.equal(storefront.status, 200);
  assert.match(storefront.html, /Jazz &amp; Café/);
  assert.match(storefront.html, /R\$\s100,00/);
  assert.match(storefront.html, /R\$\s90\.071\.992\.547\.409,91/);
  assert.match(storefront.html, /Vagas disponíveis: 1/);
  assert.match(storefront.html, /Entrar para comprar/);
  assert.ok(!storefront.html.includes(draft.name));
  assert.ok(!storefront.html.includes(cancelled.name));
  assert.ok(!storefront.html.includes('name="cardNumber"'));

  const cookie = await login(participantEmail);
  const invalid = await request(event.path, { cookie, form: { cardNumber: '1234' } });
  assert.equal(invalid.status, 422);
  assert.match(invalid.html, /Informe um cartão com 16 dígitos/);
  assert.equal(ticketFor(event, participantEmail), undefined);

  for (const unavailable of [draft, cancelled]) {
    const response = await request(unavailable.path, { cookie, form: { cardNumber: approvalCard } });
    assert.equal(response.status, 404);
    assert.equal(ticketFor(unavailable, participantEmail), undefined);
  }

  const bought = await request(event.path, { cookie, form: { cardNumber: approvalCard } });
  assert.equal(bought.status, 303);
  assert.equal(bought.headers.get('location'), '/meus-ingressos');
  const full = await request('/', { cookie });
  assert.match(full.html, /Ingressos esgotados/);
  assert.match(full.html, /Vagas disponíveis: 0/);
  assert.ok(!full.html.includes(`action="${event.path}"`));

  const repeated = await request(event.path, { cookie, form: { cardNumber: approvalCard } });
  assert.equal(repeated.status, 409);
  assert.match(repeated.html, /Ingressos esgotados/);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS total FROM tickets').get().total, 1);
});

test('C04.2 · Sessão de participante compra e consulta apenas os próprios ingressos', async () => {
  const event = eventFixture('Ingressos por sessão', { capacity: '4' });
  const guestBuy = await request(event.path, { form: { cardNumber: approvalCard } });
  const guestList = await request('/meus-ingressos');
  for (const response of [guestBuy, guestList]) {
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), '/entrar');
  }
  const organizerCookie = await login(organizerEmail);
  assert.equal((await request(event.path, {
    cookie: organizerCookie, form: { cardNumber: approvalCard },
  })).status, 403);
  assert.equal((await request('/meus-ingressos', { cookie: organizerCookie })).status, 403);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS total FROM tickets').get().total, 0);

  const seedCookie = await login(participantEmail);
  assert.equal((await request(event.path, { cookie: seedCookie, form: { cardNumber: approvalCard } })).status, 303);
  const another = ticketFor(event, participantEmail);

  const email = 'nova.pessoa@example.test';
  const cookie = sessionFrom(await request('/cadastro', { form: { name: 'Nova pessoa', email, password } }));
  const bought = await request(event.path, {
    cookie, form: { cardNumber: approvalCard, buyerEmail: participantEmail, participantId: another.participant_id },
  });
  assert.equal(bought.status, 303);
  const own = ticketFor(event, email);
  assert.notEqual(own.participant_id, another.participant_id);

  const partner = purchase(app.db, { eventId: event.id, buyerEmail: email, cardNumber: approvalCard });
  assert.equal(partner.status, 'pending');
  assert.deepEqual(codes((await request('/meus-ingressos', { cookie })).html), [own.code]);
  assert.deepEqual(codes((await request('/meus-ingressos', { cookie: seedCookie })).html), [another.code]);

  await request('/sair', { cookie, form: {} });
  const signedOut = await request('/meus-ingressos', { cookie });
  assert.equal(signedOut.status, 303);
  assert.equal(signedOut.headers.get('location'), '/entrar');
});

test('C04.3 · Meus ingressos mostra o evento, o código e as transições do simulador', async () => {
  const approved = eventFixture('Show de aprovação');
  const declined = eventFixture('Show de recusa');
  const cookie = await login(participantEmail);
  for (const [event, cardNumber] of [[approved, approvalCard], [declined, refusalCard]]) {
    const response = await request(event.path, { cookie, form: { cardNumber } });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), '/meus-ingressos');
  }

  const approvedTicket = ticketFor(approved, participantEmail);
  const declinedTicket = ticketFor(declined, participantEmail);
  const pendingPage = await request('/meus-ingressos', { cookie });
  for (const [event, ticket] of [[approved, approvedTicket], [declined, declinedTicket]]) {
    const markup = ticketMarkup(pendingPage.html, ticket.code);
    assert.ok(markup.includes(event.name));
    assert.match(markup, /<strong>pendente<\/strong>/);
  }
  assert.equal((await request('/', { cookie })).html.match(/Ingressos esgotados/g).length, 2);

  const { due } = app.db.prepare('SELECT MAX(gateway_due_at) AS due FROM tickets').get();
  assert.equal(settlePayments(app.db, due), 2);
  const settledPage = await request('/meus-ingressos', { cookie });
  assert.match(ticketMarkup(settledPage.html, approvedTicket.code), /<strong>confirmado<\/strong>/);
  assert.match(ticketMarkup(settledPage.html, declinedTicket.code), /<strong>recusado<\/strong>/);
  const storefront = await request('/', { cookie });
  assert.ok(storefront.html.includes(`action="${declined.path}"`));
  assert.ok(!storefront.html.includes(`action="${approved.path}"`));
});
