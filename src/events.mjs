import { randomUUID } from 'node:crypto';
import { writeTransaction } from './db.mjs';
import { escapeHtml } from './http.mjs';

const localOffset = 3 * 60 * 60 * 1000;
const basePath = '/organizador/eventos';
const statusLabels = { draft: 'Rascunho', published: 'Publicado', cancelled: 'Cancelado' };

function inputDate(value) {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(value ?? '');
  if (!match) return null;

  const [, minutes, seconds = '00', fractions = ''] = match;
  const iso = `${minutes}:${seconds}.${fractions.padEnd(3, '0')}Z`;
  const local = new Date(iso);
  if (!Number.isFinite(local.getTime()) || local.toISOString() !== iso) return null;
  return new Date(local.getTime() + localOffset);
}

function inputCents(value) {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value?.trim() ?? '');
  if (!match) return NaN;
  const [, reais, decimals = ''] = match;
  return Number(reais + decimals.padEnd(2, '0'));
}

function fields(input) {
  const name = input?.name?.trim();
  const location = input?.location?.trim();
  const startsAt = inputDate(input?.startsAt);
  const capacity = /^\d+$/.test(input?.capacity ?? '') ? Number(input.capacity) : NaN;
  const price = inputCents(input?.price);

  if (!name || !location) return { error: 'Informe o nome e o local do evento.' };
  if (!startsAt || startsAt.getTime() <= Date.now()) return { error: 'Informe uma data de início no futuro.' };
  if (!Number.isSafeInteger(capacity) || capacity < 1) return { error: 'A lotação deve ser um inteiro maior que zero.' };
  if (!Number.isSafeInteger(price) || price < 1) return { error: 'O preço em reais deve ser maior que zero, com até duas casas decimais.' };
  return { name, location, startsAt: startsAt.toISOString(), capacity, price };
}

export function ownedEvent(db, user, eventId) {
  if (user?.role !== 'organizer') return null;
  return db.prepare('SELECT * FROM events WHERE id = ? AND organizer_id = ?')
    .get(eventId, user.id) ?? null;
}

export function listOwnedEvents(db, user) {
  if (user?.role !== 'organizer') return [];
  return db.prepare('SELECT id, name, status FROM events WHERE organizer_id = ? ORDER BY starts_at, id')
    .all(user.id);
}

export function createEvent(db, user, input) {
  const values = fields(input);
  if (values.error) return { status: 422, feedback: values.error };

  const id = randomUUID();
  db.prepare(`
    INSERT INTO events (id, organizer_id, name, starts_at, location, capacity, price_cents)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, user.id, values.name, values.startsAt, values.location, values.capacity, values.price);
  return { id };
}

export function updateEvent(db, user, eventId, input) {
  return writeTransaction(db, () => {
    const event = ownedEvent(db, user, eventId);
    if (!event) return { status: 404 };
    if (event.status === 'cancelled') return { status: 409, feedback: 'Evento cancelado. A edição está bloqueada.', event };

    const values = fields(input);
    if (values.error) return { status: 422, feedback: values.error, event };
    if (values.capacity < event.occupied_seats) {
      return { status: 422, feedback: 'A lotação não pode ser menor que as vagas ocupadas.', event };
    }

    db.prepare(`
      UPDATE events SET name = ?, starts_at = ?, location = ?, capacity = ?, price_cents = ?
      WHERE id = ?
    `).run(values.name, values.startsAt, values.location, values.capacity, values.price, eventId);
    return { id: eventId };
  });
}

export function publishEvent(db, user, eventId) {
  return writeTransaction(db, () => {
    const event = ownedEvent(db, user, eventId);
    if (!event) return { status: 404 };
    if (event.status === 'cancelled') return { status: 409, feedback: 'Evento cancelado. A publicação está bloqueada.', event };
    if (event.status === 'draft') {
      db.prepare('UPDATE events SET status = ? WHERE id = ?').run('published', eventId);
    }
    return { id: eventId };
  });
}

function localDate(value) {
  const iso = new Date(Date.parse(value) - localOffset).toISOString();
  return iso.slice(17, 23) === '00.000' ? iso.slice(0, 16) : iso.slice(0, 23);
}

function formValues(event) {
  const cents = String(event.price_cents).padStart(3, '0');
  return {
    name: event.name,
    startsAt: localDate(event.starts_at),
    location: event.location,
    capacity: event.capacity,
    price: `${cents.slice(0, -2)}.${cents.slice(-2)}`,
  };
}

function feedbackMarkup(feedback) {
  return feedback ? `<p role="alert">${escapeHtml(feedback)}</p>` : '';
}

function eventForm(path, values, button) {
  return `<form method="post" action="${escapeHtml(path)}">
    <label for="event-name">Nome</label>
    <input id="event-name" name="name" value="${escapeHtml(values.name)}" required>
    <label for="event-starts-at">Data e hora de início (São Paulo)</label>
    <input id="event-starts-at" name="startsAt" type="datetime-local" step="any" value="${escapeHtml(values.startsAt)}" required>
    <label for="event-location">Local</label>
    <input id="event-location" name="location" value="${escapeHtml(values.location)}" required>
    <label for="event-capacity">Lotação</label>
    <input id="event-capacity" name="capacity" type="number" min="1" step="1" value="${escapeHtml(values.capacity)}" required>
    <label for="event-price">Preço (R$)</label>
    <input id="event-price" name="price" inputmode="decimal" value="${escapeHtml(values.price)}" required>
    <p><button>${button}</button></p>
  </form>`;
}

export function newEventMarkup(input = {}, feedback = '') {
  return `<h1>Criar evento</h1>
    ${feedbackMarkup(feedback)}
    ${eventForm(`${basePath}/novo`, input, 'Criar rascunho')}`;
}

export function eventListMarkup(events) {
  const list = events.map(event =>
    `<li><a href="${basePath}/${escapeHtml(event.id)}">${escapeHtml(event.name)}</a>
      · ${statusLabels[event.status]}</li>`).join('');
  return `<h1>Meus eventos</h1>
    <p><a href="${basePath}/novo">Criar evento</a></p>
    ${list ? `<ul>${list}</ul>` : '<p>Nenhum evento cadastrado.</p>'}`;
}

export function managementMarkup(event, { feedback = '', operationsMarkup = '', input } = {}) {
  const path = `${basePath}/${event.id}`;
  const values = formValues(event);
  const details = event.status === 'cancelled'
    ? `<dl><dt>Data e hora de início</dt><dd>${escapeHtml(values.startsAt.replace('T', ' '))}</dd>
       <dt>Local</dt><dd>${escapeHtml(event.location)}</dd>
       <dt>Lotação</dt><dd>${event.capacity}</dd>
       <dt>Preço</dt><dd>R$ ${values.price.replace('.', ',')}</dd></dl>`
    : eventForm(path, input ?? values, 'Salvar alterações');
  const publication = event.status === 'draft'
    ? `<form method="post" action="${escapeHtml(path)}/publicar"><button>Publicar evento</button></form>`
    : '';

  return `<h1>${escapeHtml(event.name)}</h1>
    <p>Status: <strong>${statusLabels[event.status]}</strong></p>
    ${feedbackMarkup(feedback)}
    ${details}
    ${publication}
    ${operationsMarkup}`;
}