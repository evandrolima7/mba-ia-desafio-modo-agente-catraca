const htmlCharacters = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const maxBodyBytes = 16 * 1024;
const styles = `
  :root { color-scheme: light; font-family: system-ui, sans-serif; color: #172226; background: #f6f8f7; }
  * { box-sizing: border-box; }
  body { max-width: 65rem; margin: 0 auto; padding: 0 1.25rem 3rem; }
  header { border-bottom: 1px solid #d9e2dd; }
  header nav { display: flex; gap: 1rem; align-items: center; flex-wrap: wrap; padding: 1rem 0; }
  header form { margin: 0; }
  main { padding-top: 1.25rem; }
  a { color: #075c48; }
  h1, h2, h3 { line-height: 1.2; }
  form { margin: 1rem 0; }
  label { display: block; margin: .75rem 0 .25rem; }
  input, button { font: inherit; }
  input { max-width: 100%; background: white; border: 1px solid #71857a; border-radius: .3rem; padding: .45rem .6rem; }
  button { background: #145745; color: white; border: 1px solid transparent; border-radius: .3rem; padding: .45rem .8rem; cursor: pointer; }
  button:focus-visible, a:focus-visible, input:focus-visible { outline: 3px solid #428d7a; outline-offset: 2px; }
  [role="alert"] { color: #92331b; font-weight: 600; }
`;

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => htmlCharacters[character]);
}

function layout(title, markup, user) {
  const roleLink = user?.role === 'organizer'
    ? '<a href="/organizador">Meus eventos</a>'
    : '<a href="/meus-ingressos">Meus ingressos</a>';
  const links = user ? `
    ${roleLink}
    <span>${escapeHtml(user.name)}</span>
    <form method="post" action="/sair"><button>Sair</button></form>
  ` : '<a href="/entrar">Entrar</a><a href="/cadastro">Criar conta</a>';

  return `<!doctype html>
  <html lang="pt-BR">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>${escapeHtml(title)} · Catraca</title>
      <style>${styles}</style>
    </head>
    <body>
      <header><nav aria-label="Principal"><a href="/" aria-label="Catraca, vitrine"><strong>Catraca</strong></a>${links}</nav></header>
      <main>${markup}</main>
    </body>
  </html>`;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size <= maxBodyBytes) chunks.push(chunk);
    }
  } catch {
    return null;
  }
  return size <= maxBodyBytes ? Buffer.concat(chunks).toString('utf8') : null;
}

export function makeContext(req, res, { url, db, user }) {
  let body;
  const raw = () => body ??= readBody(req);
  const contentType = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase();

  function respond(status, payload, headers = {}) {
    res.writeHead(status, {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    });
    res.end(payload);
    return true;
  }

  return {
    req, res, url, db, user,
    method: req.method,
    async form() {
      if (contentType !== 'application/x-www-form-urlencoded') return null;
      const data = await raw();
      return data === null ? null : Object.fromEntries(new URLSearchParams(data));
    },
    async jsonBody() {
      if (contentType !== 'application/json') return null;
      try {
        return JSON.parse(await raw());
      } catch {
        return null;
      }
    },
    html(status, title, markup, headers) {
      return respond(status, layout(title, markup, user), {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
        ...headers,
      });
    },
    json(status, data, headers) {
      return respond(status, JSON.stringify(data), {
        'Content-Type': 'application/json; charset=utf-8',
        ...headers,
      });
    },
    redirect(path, headers) {
      return respond(303, '', { Location: path, ...headers });
    },
  };
}
