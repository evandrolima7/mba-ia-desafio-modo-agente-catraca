import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { writeTransaction } from './db.mjs';

const sessionCookie = 'catraca_session';
const sessionSeconds = 7 * 24 * 60 * 60;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function validPassword(password) {
  return typeof password === 'string' && password.length > 0 && password.length <= 1024;
}

function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function insertAccount(db, { name, email, password, role }) {
  const id = randomUUID();
  const result = db.prepare(`
    INSERT INTO users (id, name, email, password_hash, role)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(email) DO NOTHING
  `).run(id, name, email, hashPassword(password), role);
  return result.changes === 1 ? { id, name, email, role } : null;
}

export function registerParticipant(db, input) {
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const email = normalizeEmail(input?.email);
  if (!name || name.length > 200 || email.length > 254 ||
      !emailPattern.test(email) || !validPassword(input?.password)) {
    return { error: 'Informe seu nome, um e-mail válido e uma senha.' };
  }

  const user = insertAccount(db, { name, email, password: input.password, role: 'participant' });
  return user ? { user } : { error: 'Este e-mail já está cadastrado.' };
}

export function authenticate(db, input) {
  if (!validPassword(input?.password)) return null;
  const email = normalizeEmail(input?.email);
  const user = db.prepare('SELECT id, name, email, role, password_hash FROM users WHERE email = ?')
    .get(email);
  if (!user) return null;

  const { password_hash: stored, ...publicUser } = user;
  const [salt, hash] = stored.split(':');
  const candidate = scryptSync(input.password, salt, 64);
  return timingSafeEqual(candidate, Buffer.from(hash, 'hex')) ? publicUser : null;
}

function tokenFromCookie(cookie) {
  if (!cookie) return null;
  const prefix = `${sessionCookie}=`;
  const token = cookie.split(';').map(value => value.trim())
    .find(value => value.startsWith(prefix))?.slice(prefix.length);
  return /^[A-Za-z0-9_-]{43}$/.test(token ?? '') ? token : null;
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function cookieHeader(token, maxAge) {
  return `${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

export function currentUser(db, cookie) {
  const token = tokenFromCookie(cookie);
  if (!token) return null;
  return db.prepare(`
    SELECT users.id, users.name, users.email, users.role
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `).get(hashToken(token), Date.now()) ?? null;
}

export function startSession(db, userId, previousCookie) {
  const token = randomBytes(32).toString('base64url');
  const previousToken = tokenFromCookie(previousCookie);
  const now = Date.now();
  writeTransaction(db, () => {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    if (previousToken) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(previousToken));
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .run(hashToken(token), userId, now + sessionSeconds * 1000);
  });
  return cookieHeader(token, sessionSeconds);
}

export function endSession(db, cookie) {
  const token = tokenFromCookie(cookie);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  return cookieHeader('', 0);
}
