import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const web = process.env.WEB ?? 'http://localhost:3000';
const api = process.env.API ?? web;
const key = process.env.KEY ?? 'catraca-partner-local';
const password = 'CatracaDemo2026!';
const runId = randomUUID().slice(0, 8);

function browser() {
  let cookie = '';
  return async (path, { form, status = 200 } = {}) => {
    const response = await fetch(new URL(path, web), {
      method: form ? 'POST' : 'GET',
      body: form ? new URLSearchParams(form) : undefined,
      headers: cookie ? { Cookie: cookie } : undefined,
      redirect: 'manual',
    });
    const setCookie = response.headers.getSetCookie()[0];
    if (setCookie) cookie = setCookie.split(';')[0];
    const html = await response.text();
    assert.ok([status].flat().includes(response.status), `${path} HTTP ${response.status}: ${html.slice(0, 300)}`);
    return { html, location: response.headers.get('location') };
  };
}

async function partner(path, { body, apiKey = key, status = 200 } = {}) {
  const headers = apiKey === null ? {} : { 'X-Api-Key': apiKey };
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(new URL(`/api/partner${path}`, api), {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  assert.ok([status].flat().includes(response.status), `${path} HTTP ${response.status}: ${JSON.stringify(data)}`);
  return { status: response.status, data };
}

function plain(html) {
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ').trim();
}

function panel(html, expected) {
  const contents = plain(html);
  for (const [label, value] of Object.entries(expected)) {
    assert.ok(contents.includes(`${label} ${value}`), `Painel esperado: ${label} ${value}. Página: ${contents}`);
  }
}

async function until(check, timeout) {
  const deadline = Date.now() + timeout;
  do {
    const value = await check();
    if (value) return value;
    await delay(100);
  } while (Date.now() < deadline);
  throw new Error(`Condição não chegou ao estado esperado em ${timeout} ms`);
}

function eventData(label, capacity, price, days = 35) {
  return {
    name: `${label} ${runId}`,
    location: 'Auditório Catraca',
    startsAt: new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 16),
    capacity,
    price,
  };
}

const visitor = browser();
const a = browser();
const b = browser();
const seedParticipant = browser();
const participant = browser();
const redirect = [302, 303];
const management = '/organizador/eventos';

async function login(client, localPart) {
  await client('/entrar', { form: { email: `${localPart}@catraca.test`, password }, status: redirect });
}

async function createEvent(client, form) {
  const { location } = await client(`${management}/novo`, { form, status: redirect });
  assert.match(location, /^\/organizador\/eventos\/[^/]+$/);
  return location;
}

function publish(client, path) {
  return client(`${path}/publicar`, { form: {}, status: redirect });
}

async function listed(name) {
  return (await partner('/events')).data.find((event) => event.name === name);
}

function buy(eventId, ending, status = 202, recipient = 'api') {
  return partner(`/events/${eventId}/purchases`, {
    body: { buyerEmail: `${recipient}@example.com`, cardNumber: `400000000000${ending}` }, status,
  });
}

async function ticket(ticketId) {
  return (await partner(`/tickets/${ticketId}`)).data;
}

function confirm(ticketId) {
  return until(async () => (await ticket(ticketId)).status === 'confirmed', 5000);
}

async function checkIn(path, code, expected, status = [200, 400, 404, 409, 422]) {
  const { html } = await a(`${path}/check-in`, { form: { code }, status });
  assert.ok(plain(html).includes(expected), `Check-in esperado: ${expected}. Página: ${plain(html)}`);
}

async function publishNew(client, label, capacity, price) {
  const data = eventData(label, capacity, price);
  const path = await createEvent(client, data);
  await publish(client, path);
  const event = await listed(data.name);
  assert.ok(event);
  return { ...event, path };
}

await visitor('/health');
await Promise.all([login(a, 'organizador.a'), login(b, 'organizador.b'), login(seedParticipant, 'participante')]);
console.log('1 · Aplicação saudável e três contas da seed autenticadas');

const data = eventData('E1', 2, '100.00');
const e1Path = await createEvent(a, data);
assert.ok(!(await visitor('/')).html.includes(data.name));
assert.equal(await listed(data.name), undefined);
await a(`${management}/novo`, { form: eventData('Ontem', 1, '100.00', -1), status: 422 });
await publish(a, e1Path);
const e1 = await listed(data.name);
assert.deepEqual(Object.keys(e1).sort(), ['availableSeats', 'id', 'name', 'priceCents', 'startsAt']);
assert.equal(e1.availableSeats, 2);
assert.equal(e1.priceCents, 10000);
assert.ok((await visitor('/')).html.includes(data.name));
console.log('2–4 · Rascunho invisível, data passada rejeitada e evento publicado com 2 vagas');

await participant('/cadastro', { form: { name: 'Avaliador', email: `fluxo-${runId}@example.com`, password }, status: redirect });
const participantEmail = `fluxo-${runId}@example.com`;
await participant('/entrar', { form: { email: participantEmail, password }, status: redirect });
await participant(`/eventos/${e1.id}/comprar`, { form: { cardNumber: '4000000000000001' }, status: redirect });
const initialTickets = (await participant('/meus-ingressos')).html;
assert.ok(plain(initialTickets).includes(data.name));
assert.match(plain(initialTickets), /\bpendente\b/i);
const c1 = initialTickets.match(/<code(?:\s[^>]*)?>([^<]+)<\/code>/i)?.[1].trim();
assert.ok(c1, 'A lista do participante deve exibir o código do ingresso');
await until(async () => /\bconfirmado\b/i.test(plain((await participant('/meus-ingressos')).html)), 5000);
console.log('5 · Compra na vitrine pendente e confirmada dentro de 5 s');

const slowDeclineAt = Date.now();
const t2 = (await buy(e1.id, '0004')).data;
assert.deepEqual(Object.keys(t2).sort(), ['code', 'status', 'ticketId']);
assert.equal(t2.status, 'pending');
assert.equal((await listed(data.name)).availableSeats, 0);
assert.deepEqual((await buy(e1.id, '0001', 409)).data, { error: 'sold_out' });
assert.ok(plain((await participant('/')).html).includes('Ingressos esgotados'));
assert.equal((await ticket(t2.ticketId)).status, 'pending');
await delay(Math.max(0, 30_000 - (Date.now() - slowDeclineAt)));
assert.equal((await ticket(t2.ticketId)).status, 'pending');
await until(async () => (await ticket(t2.ticketId)).status === 'declined', Math.max(100, 45_000 - (Date.now() - slowDeclineAt)));
assert.equal((await listed(data.name)).availableSeats, 1);
const t3 = (await buy(e1.id, '0001')).data;
await confirm(t3.ticketId);
console.log('6–8 · Pendente ocupa vaga, ambos os canais esgotam e recusa lenta devolve a vaga');

await a(e1Path, { form: { ...data, capacity: 1 }, status: 422 });
await a(e1Path, { form: { ...data, capacity: 3, price: '150.00' }, status: redirect });
const t4 = (await buy(e1.id, '0001')).data;
await confirm(t4.ticketId);
const e1Panel = { Confirmados: 3, Pendentes: 0, 'Check-ins': 0, 'Vagas disponíveis': 0, Receita: 'R$ 350,00', Estornados: 0 };
panel((await a(e1Path)).html, e1Panel);
await checkIn(e1Path, c1, 'Entrada liberada');
await checkIn(e1Path, c1, 'Ingresso já utilizado');
await checkIn(e1Path, t2.code, 'Ingresso não confirmado');
await checkIn(e1Path, 'ZZZZZZZZ', 'Ingresso inválido para este evento');
panel((await a(e1Path)).html, { ...e1Panel, 'Check-ins': 1 });
console.log('9–10 · Receita de R$ 350,00 com preço da compra e quatro resultados de check-in');

assert.ok(!(await b('/organizador')).html.includes(data.name));
for (const client of [b, seedParticipant, visitor]) {
  const { html } = await client(e1Path, { status: [302, 303, 403, 404] });
  for (const privateValue of [data.name, c1, 'R$ 350,00']) assert.ok(!plain(html).includes(privateValue));
}
const e2 = await publishNew(b, 'E2', 1, '20.00');
const other = (await buy(e2.id, '0001')).data;
await confirm(other.ticketId);
await checkIn(e1Path, other.code, 'Ingresso inválido para este evento');
await checkIn(e1Path, t3.code, 'Entrada liberada');
assert.deepEqual(await ticket(t3.ticketId), {
  ticketId: t3.ticketId, code: t3.code, eventId: e1.id, status: 'confirmed', checkedIn: true,
});
panel((await a(e1Path)).html, { ...e1Panel, 'Check-ins': 2 });
console.log('11 · Gestão isolada por dono e check-in de parceiro refletido na API e no painel');

const e3 = await publishNew(a, 'E3', 5, '50.00');
const slowApprovalAt = Date.now();
const t5 = (await buy(e3.id, '0003')).data;
const t6 = (await buy(e3.id, '0001')).data;
await confirm(t6.ticketId);
await a(`${e3.path}/cancelar`, { form: {}, status: redirect });
assert.equal(await listed(e3.name), undefined);
assert.ok(!(await visitor('/')).html.includes(e3.name));
assert.deepEqual((await buy(e3.id, '0001', 404)).data, { error: 'event_not_available' });
await until(async () => (await ticket(t6.ticketId)).status === 'refunded' && (await ticket(t5.ticketId)).status === 'cancelled', 10_000);
await a(e3.path, { form: eventData('E3', 6, '50.00'), status: [403, 409, 422] });
await a(`${e3.path}/publicar`, { form: {}, status: [403, 409, 422] });
const cancelled = (await a(e3.path)).html;
if (!plain(cancelled).includes('Evento cancelado')) await checkIn(e3.path, t6.code, 'Evento cancelado');
panel(cancelled, { Confirmados: 0, Pendentes: 0, 'Check-ins': 0, 'Vagas disponíveis': 0, Receita: 'R$ 0,00', Estornados: 1 });
console.log('12–14 · Cancelamento retira o evento dos canais, bloqueia edição, estorna e cancela ingressos');

for (const label of ['E4', 'E5']) {
  const event = await publishNew(a, label, 5, '10.00');
  const burst = await Promise.all(Array.from({ length: 30 }, (_, index) => buy(event.id, '0001', [202, 409], `carga-${index}`)));
  assert.equal(burst.filter(({ status }) => status === 202).length, 5);
  assert.equal(burst.filter(({ status }) => status === 409).length, 25);
  for (const refusal of burst.filter(({ status }) => status === 409)) assert.deepEqual(refusal.data, { error: 'sold_out' });
  await Promise.all(burst.filter(({ status }) => status === 202).map(({ data: item }) => confirm(item.ticketId)));
  panel((await a(event.path)).html, { Confirmados: 5, 'Vagas disponíveis': 0 });
  console.log(`15 · ${label}: 5 respostas 202, 25 respostas 409 e 5 confirmados no painel`);
}

for (const apiKey of [null, 'invalida']) {
  assert.deepEqual((await partner('/events', { apiKey, status: 401 })).data, { error: 'unauthorized' });
  assert.deepEqual((await partner(`/events/${e1.id}/purchases`, { apiKey, status: 401, body: {} })).data, { error: 'unauthorized' });
  assert.deepEqual((await partner(`/tickets/${t6.ticketId}`, { apiKey, status: 401 })).data, { error: 'unauthorized' });
}
assert.deepEqual((await partner('/events/inexistente/purchases', { status: 422, body: { buyerEmail: 'teste@example.com', cardNumber: '123' } })).data, { error: 'invalid_request' });
assert.deepEqual((await partner('/tickets/inexistente', { status: 404 })).data, { error: 'ticket_not_found' });
console.log('16 · Chave exigida nas três rotas e precedência dos erros confirmada');

await delay(Math.max(0, 45_000 - (Date.now() - slowApprovalAt)));
assert.equal((await ticket(t5.ticketId)).status, 'cancelled');
assert.equal((await ticket(t6.ticketId)).status, 'refunded');
await participant('/sair', { form: {}, status: redirect });
await participant('/meus-ingressos', { status: [302, 303, 403] });
console.log('14 · Após 45 s, a resposta tardia preservou cancelled e refunded');
