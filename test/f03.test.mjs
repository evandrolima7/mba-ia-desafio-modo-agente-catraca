import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { createApp } from '../src/app.mjs';
import { openDatabase } from '../src/db.mjs';
import { createEvent, ownedEvent, publishEvent, updateEvent } from '../src/events.mjs';
import { settlePayments } from '../src/payments.mjs';
import {
  getTicket, listParticipantTickets, listSellableEvents, purchase, validPurchaseInput,
} from '../src/sales.mjs';
import { seed } from '../src/seed.mjs';

function tempDbPath(t) {
  const folder = mkdtempSync(join(tmpdir(), 'catraca-f03-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return join(folder, 'tickets.sqlite');
}

function account(db, email) {
  return db.prepare('SELECT id, role FROM users WHERE email = ?').get(email);
}

function eventFixture(db, overrides = {}) {
  const organizer = account(db, 'organizador.a@catraca.test');
  const input = {
    name: 'Encontro Catraca',
    location: 'Auditório',
    capacity: '5',
    price: '30.00',
    startsAt: new Date(Date.now() + 86_400_000).toISOString().slice(0, 16),
    ...overrides,
  };
  const { id } = createEvent(db, organizer, input);
  assert.ok(id);
  return { id, organizer, input };
}

function buy(db, eventId, ending, overrides = {}) {
  return purchase(db, {
    eventId,
    buyerEmail: 'compra@example.test',
    cardNumber: `400000000000${ending}`,
    ...overrides,
  });
}

test('reserva imediata e finais do simulador com o relógio controlado', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  seed(db);

  const priorScale = process.env.PAYMENT_DELAY_SCALE;
  delete process.env.PAYMENT_DELAY_SCALE;
  t.after(() => {
    if (priorScale !== undefined) process.env.PAYMENT_DELAY_SCALE = priorScale;
  });
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);

  const participant = account(db, 'participante@catraca.test');
  const { id, organizer, input } = eventFixture(db);
  publishEvent(db, organizer, id);
  assert.equal(validPurchaseInput('p@example.test', 4000000000000001), false);
  assert.deepEqual(buy(db, id, '0001', { cardNumber: '123' }), { error: 'invalid_request' });
  assert.deepEqual(buy(db, id, '0001', { buyerEmail: 'inválido' }), { error: 'invalid_request' });
  assert.equal(listSellableEvents(db)[0].availableSeats, 5);

  const cases = [
    ['0001', 2500, 'confirmed'],
    ['0002', 2500, 'declined'],
    ['0003', 35_000, 'confirmed'],
    ['0004', 35_000, 'declined'],
    ['3378', 2500, 'declined'],
  ];
  const results = cases.map(([ending, wait, expected]) => {
    const result = buy(db, id, ending, { participantId: ending === '0001' ? participant.id : null });
    assert.equal(result.status, 'pending');
    const pending = getTicket(db, result.ticketId);
    assert.deepEqual(pending, { ...result, eventId: id, checkedIn: false });
    const job = db.prepare('SELECT created_at, gateway_due_at FROM tickets WHERE id = ?').get(result.ticketId);
    assert.equal(job.created_at, now);
    assert.equal(job.gateway_due_at, now + wait);
    return { ...result, expected };
  });
  assert.equal(new Set(results.map(({ code }) => code)).size, cases.length);
  assert.equal(listSellableEvents(db)[0].availableSeats, 0);
  assert.deepEqual(buy(db, id, '0001'), { error: 'sold_out' });
  assert.deepEqual(listParticipantTickets(db, participant.id), [
    { ...getTicket(db, results[0].ticketId), eventName: input.name },
  ]);

  assert.equal(settlePayments(db, now + 2499), 0);
  assert.equal(settlePayments(db, now + 2500), 3);
  assert.equal(listSellableEvents(db)[0].availableSeats, 2);
  assert.equal(settlePayments(db, now + 34_999), 0);
  assert.equal(settlePayments(db, now + 35_000), 2);
  assert.equal(settlePayments(db, now + 36_000), 0);
  for (const { ticketId, expected } of results) {
    assert.equal(getTicket(db, ticketId).status, expected);
  }
  assert.equal(listSellableEvents(db)[0].availableSeats, 3);
  t.diagnostic('0001 e 0003 confirmados. 0002, 0004 e 3378 recusados. Prazos exatos de 2500 ms e 35000 ms.');
});

test('worker retoma uma aprovação pendente após a reabertura do banco', async t => {
  const path = tempDbPath(t);
  const db = openDatabase(path);
  let ticketId;
  try {
    seed(db);
    const { id, organizer } = eventFixture(db);
    publishEvent(db, organizer, id);
    ({ ticketId } = buy(db, id, '0003'));
    assert.equal(getTicket(db, ticketId).status, 'pending');
    // Simula o vencimento durante a indisponibilidade do processo.
    db.prepare('UPDATE tickets SET gateway_due_at = ? WHERE id = ?').run(Date.now() - 1, ticketId);
  } finally {
    db.close();
  }

  const app = createApp({ dbPath: path });
  try {
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline && getTicket(app.db, ticketId).status === 'pending') {
      await delay(20);
    }
    assert.equal(getTicket(app.db, ticketId).status, 'confirmed');
    assert.equal(listSellableEvents(app.db)[0].availableSeats, 4);
  } finally {
    await app.close();
  }
});

async function rush(path, eventId) {
  const start = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
  const workers = Array.from({ length: 6 }, (_, workerIndex) =>
    new Worker(new URL('./helpers/reserve-worker.mjs', import.meta.url), {
      workerData: { path, eventId, workerIndex, start },
    }));

  try {
    const signals = await Promise.all(workers.map(worker => once(worker, 'message')));
    assert.ok(signals.every(([message]) => message === 'ready'));
    const done = workers.map(worker => once(worker, 'message'));
    Atomics.store(start, 0, 1);
    Atomics.notify(start, 0);
    return (await Promise.all(done)).flatMap(([results]) => results);
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()));
  }
}

test('duas rajadas de 30 reservas por conexões independentes preservam a lotação 5', { timeout: 30_000 }, async t => {
  const path = tempDbPath(t);
  const db = openDatabase(path);
  try {
    seed(db);
    for (const round of [1, 2]) {
      const { id, organizer } = eventFixture(db, { name: `Carga ${round}` });
      publishEvent(db, organizer, id);

      const results = await rush(path, id);
      const reserved = results.filter(result => result.status === 'pending').length;
      const soldOut = results.filter(result => result.error === 'sold_out').length;
      const { count } = db.prepare('SELECT count(*) AS count FROM tickets WHERE event_id = ?').get(id);
      const { occupied_seats: occupied } = ownedEvent(db, organizer, id);
      assert.equal(results.length, 30);
      assert.equal(reserved, 5);
      assert.equal(soldOut, 25);
      assert.equal(count, 5);
      assert.equal(occupied, 5);
      t.diagnostic(`Rodada ${round}: ${reserved} reservas, ${soldOut} sold_out, ${count} ingressos e ${occupied} vagas ocupadas`);
    }
  } finally {
    db.close();
  }
});

test('publicação governa as vendas e a edição mantém preço de compra e lotação', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  seed(db);

  const { id, organizer, input } = eventFixture(db);
  const cancelled = eventFixture(db);
  db.prepare("UPDATE events SET status = 'cancelled' WHERE id = ?").run(cancelled.id);
  assert.deepEqual(listSellableEvents(db), []);
  assert.deepEqual(buy(db, id, '0001'), { error: 'event_not_available' });
  assert.deepEqual(buy(db, cancelled.id, '0001'), { error: 'event_not_available' });
  assert.deepEqual(buy(db, 'ausente', '0001'), { error: 'event_not_available' });

  publishEvent(db, organizer, id);
  assert.deepEqual(listSellableEvents(db), [{
    id,
    name: input.name,
    startsAt: ownedEvent(db, organizer, id).starts_at,
    priceCents: 3000,
    availableSeats: 5,
  }]);

  const first = buy(db, id, '0001');
  const second = buy(db, id, '0001');
  assert.equal(updateEvent(db, organizer, id, { ...input, capacity: '1' }).status, 422);
  assert.deepEqual(updateEvent(db, organizer, id, { ...input, capacity: '6', price: '35.00' }), { id });
  const third = buy(db, id, '0001');
  const price = db.prepare('SELECT price_cents FROM tickets WHERE id = ?');
  assert.deepEqual([first, second, third].map(item => price.get(item.ticketId).price_cents), [3000, 3000, 3500]);
  assert.equal(listSellableEvents(db)[0].availableSeats, 3);
});
