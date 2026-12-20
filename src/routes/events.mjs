import {
  createEvent, eventListMarkup, listOwnedEvents, managementMarkup, newEventMarkup,
  ownedEvent, publishEvent, updateEvent,
} from '../events.mjs';
import { cancelEvent, checkIn, operationsMarkup } from '../operations.mjs';

const collection = '/organizador/eventos';
const eventPattern = /^\/organizador\/eventos\/([^/]+)(?:\/(publicar|cancelar|check-in))?$/;
const eventActions = { publicar: publishEvent, cancelar: cancelEvent, 'check-in': checkIn };

function missing(ctx) {
  return ctx.html(404, 'Evento não encontrado', '<h1>Evento não encontrado</h1>');
}

function management(ctx, event, status = 200, options = {}) {
  return ctx.html(status, event.name, managementMarkup(event, {
    ...options,
    operationsMarkup: operationsMarkup(ctx.db, event, options.feedback),
  }));
}

export async function handle(ctx) {
  const { db, method, url: { pathname }, user } = ctx;
  const listing = method === 'GET' && pathname === '/organizador';
  const creation = (method === 'GET' || method === 'POST') && pathname === `${collection}/novo`;
  const match = eventPattern.exec(pathname);
  const eventRoute = match && (method === 'POST' || (method === 'GET' && !match[2]));
  if (!listing && !creation && !eventRoute) return false;

  if (user?.role !== 'organizer') {
    return ctx.html(403, 'Acesso restrito', '<h1>Acesso restrito à organização de eventos</h1>');
  }
  if (listing) return ctx.html(200, 'Meus eventos', eventListMarkup(listOwnedEvents(db, user)));

  if (creation) {
    if (method === 'GET') return ctx.html(200, 'Criar evento', newEventMarkup());
    const input = await ctx.form();
    const result = createEvent(db, user, input);
    if (result.id) return ctx.redirect(`${collection}/${result.id}`);
    return ctx.html(result.status, 'Criar evento', newEventMarkup(input ?? {}, result.feedback));
  }

  const [, id, action] = match;
  if (method === 'GET') {
    const event = ownedEvent(db, user, id);
    return event ? management(ctx, event) : missing(ctx);
  }

  const input = action === 'publicar' || action === 'cancelar' ? undefined : await ctx.form();
  const mutate = action ? eventActions[action] : updateEvent;
  const result = mutate(db, user, id, input);
  if (result.id) return ctx.redirect(`${collection}/${result.id}`);
  if (!result.event) return missing(ctx);
  return management(ctx, result.event, result.status, { feedback: result.feedback, input: action ? undefined : input });
}
