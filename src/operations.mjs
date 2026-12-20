import { writeTransaction } from './db.mjs';
import { ownedEvent } from './events.mjs';
import { escapeHtml } from './http.mjs';

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function checkIn(db, user, eventId, input) {
  return writeTransaction(db, () => {
    const event = ownedEvent(db, user, eventId);
    if (!event) return { status: 404 };

    const ticket = db.prepare(`
      SELECT id, status, checked_in FROM tickets WHERE event_id = ? AND code = ?
    `).get(eventId, input?.code?.trim() ?? '');
    let feedback;
    if (!ticket) feedback = 'Ingresso inválido para este evento';
    else if (event.status === 'cancelled') feedback = 'Evento cancelado';
    else if (ticket.status !== 'confirmed') feedback = 'Ingresso não confirmado';
    else if (ticket.checked_in) feedback = 'Ingresso já utilizado';
    else {
      db.prepare('UPDATE tickets SET checked_in = 1 WHERE id = ?').run(ticket.id);
      feedback = 'Entrada liberada';
    }
    return { event, status: 200, feedback };
  });
}

export function cancelEvent(db, user, eventId) {
  return writeTransaction(db, () => {
    const event = ownedEvent(db, user, eventId);
    if (!event) return { status: 404 };
    if (event.status !== 'published') {
      return { event, status: 409, feedback: 'Somente eventos publicados podem ser cancelados.' };
    }

    db.prepare(`
      UPDATE events SET status = 'cancelled', occupied_seats = 0 WHERE id = ?
    `).run(eventId);
    db.prepare(`
      UPDATE tickets
      SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END,
          gateway_due_at = NULL, gateway_approved = NULL
      WHERE event_id = ? AND status IN ('confirmed', 'pending')
    `).run(eventId);
    return { id: eventId };
  });
}

function panelMarkup(db, event) {
  const statement = db.prepare(`
    SELECT status, checked_in, price_cents FROM tickets
    WHERE event_id = ? AND status IN ('confirmed', 'pending', 'refunded')
  `);
  statement.setReadBigInts(true);

  const counts = { confirmed: 0, pending: 0, refunded: 0 };
  let checkIns = 0;
  let revenue = 0n;
  for (const ticket of statement.iterate(event.id)) {
    counts[ticket.status] += 1;
    if (ticket.status === 'confirmed') {
      if (ticket.checked_in) checkIns += 1;
      revenue += ticket.price_cents;
    }
  }

  const availableSeats = event.status === 'cancelled' ? 0 : event.capacity - counts.confirmed - counts.pending;
  const cents = String(revenue).padStart(3, '0');
  const amount = currency.format(`${cents.slice(0, -2)}.${cents.slice(-2)}`);
  return `<section aria-labelledby="panel-heading">
    <h2 id="panel-heading">Painel do evento</h2>
    <dl>
      <dt>Confirmados</dt><dd>${counts.confirmed}</dd>
      <dt>Pendentes</dt><dd>${counts.pending}</dd>
      <dt>Check-ins</dt><dd>${checkIns}</dd>
      <dt>Vagas disponíveis</dt><dd>${availableSeats}</dd>
      <dt>Receita</dt><dd>${amount}</dd>
      <dt>Estornados</dt><dd>${counts.refunded}</dd>
    </dl>
  </section>`;
}

export function operationsMarkup(db, event, feedback) {
  const panel = panelMarkup(db, event);
  if (event.status === 'cancelled') {
    return `${panel}${feedback ? '' : '<p>Evento cancelado</p>'}`;
  }
  if (event.status !== 'published') return panel;

  const path = `/organizador/eventos/${escapeHtml(event.id)}`;
  return `${panel}
    <section aria-labelledby="check-in-heading">
      <h2 id="check-in-heading">Check-in</h2>
      <form method="post" action="${path}/check-in">
        <label for="ticket-code">Código do ingresso</label>
        <input id="ticket-code" name="code" required>
        <p><button>Validar ingresso</button></p>
      </form>
    </section>
    <form method="post" action="${path}/cancelar"><button>Cancelar evento</button></form>`;
}
