import { authenticate, endSession, registerParticipant, startSession } from '../accounts.mjs';
import { escapeHtml } from '../http.mjs';

function showAuthForm(ctx, mode, { status = 200, feedback = '', values } = {}) {
  const register = mode === 'register';
  const title = register ? 'Criar conta' : 'Entrar';
  const path = register ? '/cadastro' : '/entrar';
  return ctx.html(status, title, `
    <h1>${title}</h1>
    ${feedback ? `<p role="alert">${escapeHtml(feedback)}</p>` : ''}
    <form action="${path}" method="post">
      ${register ? `
        <label for="name">Nome</label>
        <input id="name" name="name" autocomplete="name" maxlength="200" value="${escapeHtml(values?.name)}" required>
      ` : ''}
      <label for="email">E-mail</label>
      <input id="email" type="email" name="email" autocomplete="email" maxlength="254" value="${escapeHtml(values?.email)}" required>
      <label for="password">Senha</label>
      <input id="password" type="password" name="password" autocomplete="${register ? 'new-password' : 'current-password'}" maxlength="1024" required>
      <p><button type="submit">${title}</button></p>
    </form>
  `);
}

function logIn(ctx, user) {
  const cookie = startSession(ctx.db, user.id, ctx.req.headers.cookie);
  return ctx.redirect(user.role === 'organizer' ? '/organizador' : '/', { 'Set-Cookie': cookie });
}

export async function handle(ctx) {
  if (ctx.url.pathname === '/sair' && ctx.method === 'POST') {
    const cookie = endSession(ctx.db, ctx.req.headers.cookie);
    return ctx.redirect('/', { 'Set-Cookie': cookie });
  }

  if (ctx.url.pathname === '/entrar') {
    if (ctx.method === 'GET') return showAuthForm(ctx, 'login');
    if (ctx.method === 'POST') {
      const values = await ctx.form();
      const user = authenticate(ctx.db, values);
      if (user) return logIn(ctx, user);
      return showAuthForm(ctx, 'login', { status: 401, feedback: 'E-mail ou senha inválidos.', values });
    }
  }

  if (ctx.url.pathname === '/cadastro') {
    if (ctx.method === 'GET') return showAuthForm(ctx, 'register');
    if (ctx.method === 'POST') {
      const values = await ctx.form();
      const { user, error } = registerParticipant(ctx.db, values);
      if (user) return logIn(ctx, user);
      return showAuthForm(ctx, 'register', { status: 422, feedback: error, values });
    }
  }

  return false;
}
