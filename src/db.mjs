import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const migrations = new URL('./migrations/', import.meta.url);

export function writeTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    if (typeof result?.then === 'function') {
      throw new TypeError('A transação SQLite deve ser síncrona');
    }
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY
    ) STRICT
  `);
  const files = readdirSync(migrations).filter(name => /^\d{3}-.+\.sql$/.test(name)).sort();
  const find = db.prepare('SELECT 1 FROM schema_migrations WHERE name = ?');
  const mark = db.prepare('INSERT INTO schema_migrations (name) VALUES (?)');
  const pending = files.filter(name => !find.get(name));
  if (pending.length === 0) return;

  writeTransaction(db, () => {
    for (const name of pending) {
      if (find.get(name)) continue;
      db.exec(readFileSync(new URL(name, migrations), 'utf8'));
      mark.run(name);
    }
  });
}

export function openDatabase(path = process.env.DB_PATH || '.catraca/catraca.sqlite') {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path, { timeout: 5000, enableForeignKeyConstraints: true });
  try {
    db.exec('PRAGMA journal_mode = WAL');
    migrate(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
