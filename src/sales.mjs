import { randomBytes, randomUUID } from 'node:crypto';
import { writeTransaction } from './db.mjs';
import { schedulePayment } from './payments.mjs';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const cardPattern = /^[0-9]{16}$/;

export function validPurchaseInput(buyerEmail, cardNumber) {
  return typeof buyerEmail === 'string' && emailPattern.test(buyerEmail)
    && typeof cardNumber === 'string' && cardPattern.test(cardNumber);
}

export function listSellableEvents(db) {
  return db.prepare(`
    SELECT id, name, starts_at AS startsAt, price_cents AS priceCents,
      capacity - occupied_seats AS availableSeats
    FROM events
    WHERE status = 'published'
    ORDER BY starts_at, id
  `).all().map(row => ({ ...row }));
}

export function purchase(db, { eventId, buyerEmail, cardNumber, participantId = null }) {
  if (!validPurchaseInput(buyerEmail, cardNumber)) return { error: 'invalid_request' };

  return writeTransaction(db, () => {
    const event = db.prepare(`
      SELECT capacity, occupied_seats, price_cents
      FROM events WHERE id = ? AND status = 'published'
    `).get(eventId);
    if (!event) return { error: 'event_not_available' };
    if (event.occupied_seats >= event.capacity) return { error: 'sold_out' };

    const ticketId = randomUUID();
    const now = Date.now();
    const { dueAt, approved } = schedulePayment(cardNumber, now);
    const insert = db.prepare(`
      INSERT INTO tickets (
        id, event_id, participant_id, buyer_email, code, price_cents,
        created_at, gateway_due_at, gateway_approved
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(code) DO NOTHING
    `);

    let code;
    let inserted;
    do {
      code = randomBytes(6).toString('hex').toUpperCase();
      inserted = insert.run(ticketId, eventId, participantId, buyerEmail, code, event.price_cents, now, dueAt, approved);
    } while (inserted.changes === 0);

    db.prepare('UPDATE events SET occupied_seats = occupied_seats + 1 WHERE id = ?').run(eventId);
    return { ticketId, code, status: 'pending' };
  });
}

function ticketView(row) {
  return { ...row, checkedIn: row.checkedIn === 1 };
}

export function getTicket(db, ticketId) {
  const row = db.prepare(`
    SELECT id AS ticketId, code, event_id AS eventId, status, checked_in AS checkedIn
    FROM tickets WHERE id = ?
  `).get(ticketId);
  return row ? ticketView(row) : null;
}

export function listParticipantTickets(db, participantId) {
  return db.prepare(`
    SELECT tickets.id AS ticketId, tickets.code, tickets.event_id AS eventId,
      tickets.status, tickets.checked_in AS checkedIn, events.name AS eventName
    FROM tickets JOIN events ON events.id = tickets.event_id
    WHERE tickets.participant_id = ?
    ORDER BY tickets.created_at DESC, tickets.id DESC
  `).all(participantId).map(ticketView);
}
