import { writeTransaction } from './db.mjs';

export function schedulePayment(cardNumber, now) {
  const ending = cardNumber.slice(-4);
  const slow = ending === '0003' || ending === '0004';
  const approved = ending === '0001' || ending === '0003';
  const standardDelay = slow ? 35_000 : 2500;
  const scale = Number(process.env.PAYMENT_DELAY_SCALE ?? 1);
  const scaledDueAt = now + Math.round(standardDelay * scale);
  const dueAt = scale > 0 && Number.isSafeInteger(scaledDueAt)
    ? scaledDueAt
    : now + standardDelay;
  return { dueAt, approved: Number(approved) };
}

export function settlePayments(db, now = Date.now()) {
  return writeTransaction(db, () => {
    const settled = db.prepare(`
      UPDATE tickets
      SET status = CASE gateway_approved WHEN 1 THEN 'confirmed' ELSE 'declined' END,
        gateway_due_at = NULL,
        gateway_approved = NULL
      WHERE status = 'pending' AND gateway_due_at <= ? AND gateway_approved IS NOT NULL
        AND event_id IN (SELECT id FROM events WHERE status = 'published')
      RETURNING event_id, status
    `).all(now);

    const release = db.prepare('UPDATE events SET occupied_seats = occupied_seats - 1 WHERE id = ?');
    for (const ticket of settled) {
      if (ticket.status === 'declined') release.run(ticket.event_id);
    }
    return settled.length;
  });
}

export function startPaymentWorker(db) {
  const interval = setInterval(() => {
    try {
      settlePayments(db);
    } catch (error) {
      console.error('Falha ao liquidar pagamentos simulados', error);
    }
  }, 100);
  interval.unref();
  return () => clearInterval(interval);
}
