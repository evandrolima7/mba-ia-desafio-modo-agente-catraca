import { timingSafeEqual } from 'node:crypto';
import { getTicket, listSellableEvents, purchase } from '../sales.mjs';

const eventsPath = '/api/partner/events';
const purchasePath = /^\/api\/partner\/events\/([^/]+)\/purchases$/;
const ticketPath = /^\/api\/partner\/tickets\/([^/]+)$/;
const purchaseErrorStatus = {
  invalid_request: 422,
  event_not_available: 404,
  sold_out: 409,
};

function authorized(key) {
  if (typeof key !== 'string' || !key) return false;
  const supplied = Buffer.from(key);
  const expected = Buffer.from(process.env.PARTNER_API_KEY ?? 'catraca-partner-local');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export async function handle(ctx) {
  const { db, method, url: { pathname } } = ctx;
  const listEvents = method === 'GET' && pathname === eventsPath;
  const purchaseMatch = method === 'POST' && purchasePath.exec(pathname);
  const ticketMatch = method === 'GET' && ticketPath.exec(pathname);
  if (!listEvents && !purchaseMatch && !ticketMatch) return false;

  if (!authorized(ctx.req.headers['x-api-key'])) {
    return ctx.json(401, { error: 'unauthorized' });
  }
  if (listEvents) return ctx.json(200, listSellableEvents(db));

  if (purchaseMatch) {
    const body = await ctx.jsonBody();
    const result = purchase(db, {
      eventId: purchaseMatch[1],
      buyerEmail: body?.buyerEmail,
      cardNumber: body?.cardNumber,
    });
    return ctx.json(result.error ? purchaseErrorStatus[result.error] : 202, result);
  }

  const ticket = getTicket(db, ticketMatch[1]);
  if (!ticket) return ctx.json(404, { error: 'ticket_not_found' });
  return ctx.json(200, ticket);
}
