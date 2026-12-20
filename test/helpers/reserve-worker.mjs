import { parentPort, workerData } from 'node:worker_threads';
import { openDatabase } from '../../src/db.mjs';
import { purchase } from '../../src/sales.mjs';

const { path, eventId, workerIndex, start } = workerData;
const db = openDatabase(path);
let results;

try {
  parentPort.postMessage('ready');
  Atomics.wait(start, 0, 0);
  results = Array.from({ length: 5 }, (_, index) => purchase(db, {
    eventId,
    buyerEmail: `compra-${workerIndex}-${index}@example.test`,
    cardNumber: '4000000000000001',
  }));
} finally {
  db.close();
}

parentPort.postMessage(results);
