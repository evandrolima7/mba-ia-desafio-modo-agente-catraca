import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { insertAccount } from './accounts.mjs';
import { openDatabase, writeTransaction } from './db.mjs';

const demoPassword = 'CatracaDemo2026!';
const demoAccounts = [
  { name: 'Organizador A', email: 'organizador.a@catraca.test', role: 'organizer' },
  { name: 'Organizador B', email: 'organizador.b@catraca.test', role: 'organizer' },
  { name: 'Participante', email: 'participante@catraca.test', role: 'participant' },
];

export function seed(db) {
  const exists = db.prepare('SELECT 1 FROM users WHERE email = ?');
  return writeTransaction(db, () => {
    let inserted = 0;
    for (const account of demoAccounts) {
      if (!exists.get(account.email)) {
        insertAccount(db, { ...account, password: demoPassword });
        inserted += 1;
      }
    }
    return inserted;
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const db = openDatabase();
  try {
    console.log(`Contas de demonstração incluídas: ${seed(db)}`);
  } finally {
    db.close();
  }
}
