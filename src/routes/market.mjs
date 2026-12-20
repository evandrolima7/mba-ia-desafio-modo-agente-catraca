import { escapeHtml } from '../http.mjs';
import { listParticipantTickets, listSellableEvents, purchase } from '../sales.mjs';

const priceFormat = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});
const statusLabels = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
};
const purchaseErrors = {
  invalid_request: { status: 422, message: 'Informe um cartão com 16 dígitos.' },
  event_not_available: { status: 404, message: 'Evento indisponível.' },
  sold_out: { status: 409, message: 'Ingressos esgotados' },
};

function formatPrice(cents) {
  const digits = String(cents).padStart(3, '0');
  return priceFormat.format(`${digits.slice(0, -2)}.${digits.slice(-2)}`);
}

function buyingOption(event, user) {
  if (event.availableSeats === 0) return '<p><strong>Ingressos esgotados</strong></p>';
  if (!user) return '<p><a href="/entrar">Entrar para comprar</a></p>';
  if (user.role !== 'participant') return '';

  const eventId = encodeURIComponent(event.id);
  return `<form method="post" action="/eventos/${eventId}/comprar">
    <label for="card-${eventId}">Número do cartão</label>
    <input id="card-${eventId}" name="cardNumber" type="text" inputmode="numeric"
      pattern="[0-9]{16}" maxlength="16" autocomplete="off" required>
    <button type="submit">Comprar ingresso</button>
  </form>`;
}

function showMarket(ctx, { status = 200, message = '' } = {}) {
  const events = listSellableEvents(ctx.db);
  const list = events.map(event => `<li><article>
    <h2>${escapeHtml(event.name)}</h2>
    <p><time datetime="${escapeHtml(event.startsAt)}">${dateFormat.format(new Date(event.startsAt))}</time></p>
    <p>Preço: ${formatPrice(event.priceCents)} · Vagas disponíveis: ${event.availableSeats}</p>
    ${buyingOption(event, ctx.user)}
  </article></li>`).join('');

  return ctx.html(status, 'Vitrine', `<h1>Eventos</h1>
    ${message ? `<p role="alert">${escapeHtml(message)}</p>` : ''}
    ${list ? `<ul>${list}</ul>` : '<p>Nenhum evento à venda.</p>'}`);
}

function showTickets(ctx) {
  const tickets = listParticipantTickets(ctx.db, ctx.user.id);
  const list = tickets.map(ticket => `<li><article>
    <h2>${escapeHtml(ticket.eventName)}</h2>
    <p>Status: <strong>${statusLabels[ticket.status]}</strong></p>
    <p>Código: <code>${escapeHtml(ticket.code)}</code></p>
  </article></li>`).join('');

  return ctx.html(200, 'Meus ingressos', `<h1>Meus ingressos</h1>
    ${list ? `<ul>${list}</ul>` : '<p>Você ainda não tem ingressos.</p>'}`);
}

async function buy(ctx, eventId) {
  const form = await ctx.form();
  const result = purchase(ctx.db, {
    eventId,
    buyerEmail: ctx.user.email,
    cardNumber: form?.cardNumber,
    participantId: ctx.user.id,
  });
  if (result.error) return showMarket(ctx, purchaseErrors[result.error]);
  return ctx.redirect('/meus-ingressos');
}

export async function handle(ctx) {
  const { method, url: { pathname }, user } = ctx;
  if (method === 'GET' && pathname === '/') return showMarket(ctx);

  const purchaseRoute = method === 'POST' && /^\/eventos\/([^/]+)\/comprar$/.exec(pathname);
  const ticketsRoute = method === 'GET' && pathname === '/meus-ingressos';
  if (!purchaseRoute && !ticketsRoute) return false;
  if (!user) return ctx.redirect('/entrar');
  if (user.role !== 'participant') {
    return ctx.html(403, 'Acesso restrito', '<h1>Acesso restrito a participantes</h1>');
  }
  if (ticketsRoute) return showTickets(ctx);
  return buy(ctx, purchaseRoute[1]);
}
