import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { formatSek } from '../src/core/money.js';
import { DatabaseError, openDatabase, readRows } from '../src/server/db.js';
import { errorLabel, logError, requestLabel, routeLabel, safeName } from '../src/server/log.js';
import { addMonthItem } from '../src/server/months.js';
import { insertAccount } from './helpers/sql.js';

// ARKITEKTUR.md, "Etapp 1", "Loggning", (LO1)-(LO3).
const NOW = '2026-12-28T10:00:00.000Z';

function useRows(t) {
  const rows = [];
  t.mock.method(console, 'error', (...parts) => rows.push(parts.join(' ')));
  return rows;
}

// Gränsen räknas per process. Varje test börjar därför i ett eget dygn och tömmer
// först raden om det förra testets rader.
let day = 0;
function freshPeriod(rows) {
  day += 1;
  const start = Date.UTC(2027, 0, day);
  logError('töm', null, { now: new Date(start - 120000).toISOString() });
  logError('töm', null, { now: new Date(start - 60000).toISOString() });
  rows.length = 0;
  return (ms) => new Date(start + ms).toISOString();
}

test('(LO1) ett verkligt databasfel loggas med namn, SQLSTATE, fil och rad, och inget av värdena', async (t) => {
  const db = await openDatabase(':memory:', { log() {} });
  t.after(() => db.close());
  await insertAccount(db, 'u-anna', 'anna@example.se', NOW);
  const secrets = ['anna@example.se', '482913', 'T0ken_abcdefghijklmnopqrstuvwxyz-0123456789', 're_hemlig_nyckel', '1234567', '12345.67', formatSek(1234567)];
  const id = secrets.join('|');
  const draft = { kind: 'expense', name: id, amountOre: 1234567, category: 'housing' };
  const add = () => addMonthItem('u-anna', '2026-12', draft, { db, now: NOW, makeId: () => id });
  await add();
  const error = await add().then(() => null, (reason) => reason);
  assert.ok(error instanceof DatabaseError);
  assert.equal(error.cause.detail.includes('anna@example.se'), true, 'databasens detail saknar värdet, så provet prövar inget');
  error.message = `${error.message} ${id}`;

  const label = errorLabel(error);
  assert.match(label, /^DatabaseError, 23505, months\.js:\d+$/);
  const rows = useRows(t);
  const at = freshPeriod(rows);
  logError('POST /api/manad/*', error, { now: at(0) });
  assert.deepEqual(rows, [`Fel: POST /api/manad/* (${label}).`]);
  for (const secret of secrets) {
    assert.equal(rows[0].includes(secret), false, secret);
  }

  const direct = await readRows(db, 'SELECT finns_inte FROM users').then(() => null, (reason) => reason);
  assert.match(errorLabel(direct), /^DatabaseError, 42703, db\.js:\d+$/);
});

test('(LO1) ett fel utan cause, stack eller namn, och en message som ser ut som en stackrad', () => {
  for (const value of ['anna@example.se', null, undefined, 42, {}]) {
    assert.equal(errorLabel(value), 'okänt fel', String(value));
  }
  assert.equal(errorLabel(new Error('anna@example.se')), 'Error');
  assert.equal(errorLabel(Object.assign(new Error('x'), { code: 'EACCES' })), 'Error, EACCES');
  assert.equal(errorLabel(Object.assign(new Error('x'), { code: 'anna@example.se' })), 'Error, okänt fel');
  assert.equal(errorLabel(Object.assign(new Error('x', { cause: { code: '23505' } }), { code: 'EACCES' })), 'Error, 23505');
  assert.equal(errorLabel(Object.assign(new Error('x'), { name: 'anna@example.se' })), 'okänt fel');

  const place = '/src/server/anna-1990.js:12:5';
  assert.equal(errorLabel(new Error(`x\n    at ${place}`)), 'Error');
  // Ändras message när stacken redan är läst står den gamla texten kvar i den.
  const changed = new Error(`x ${place}`);
  assert.equal(changed.stack.includes(place), true);
  changed.message = 'y';
  assert.equal(errorLabel(changed), 'Error');

  const stack = (...lines) => Object.assign(new Error(''), { stack: ['Error', ...lines].join('\n') });
  assert.equal(errorLabel(stack('    at async run (file:///C:/app/src/server/db.js:3:1)', '    at x (C:\\app\\src\\core\\item.js:7:2)')), 'Error, item.js:7');
  assert.equal(errorLabel(stack('    at x (/app/node_modules/pg/lib/client.js:1:1)', '    at /app/src/server/db.js:3:1')), 'Error, db.js:3');
});

test('(LO1) logError kastar aldrig', (t) => {
  const rows = useRows(t);
  const at = freshPeriod(rows);
  const cursed = { get name() { throw new Error('anna@example.se'); } };
  logError('GET /', cursed, { now: at(0) });
  assert.deepEqual(rows, []);
  logError(undefined, undefined, { now: at(1) });
  assert.deepEqual(rows, ['Fel: undefined (okänt fel).']);
});

test('(LO2) routeLabel: varje fast ord i api.js och server.js står kvar', async () => {
  const read = async (name) => (await fs.readFile(new URL(`../src/server/${name}`, import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  const api = await read('api.js');
  const paths = [...api.matchAll(/'(\/api\/[^']*)'/g)].map((match) => match[1]);
  const words = [...api.matchAll(/_SEGMENT = '([^']+)'/g)].map((match) => match[1]);
  const pages = [...(await read('server.js')).matchAll(/^ {2}'(\/[^']*)': \{ file:/gm)].map((match) => match[1]);
  assert.equal(paths.length >= 25 && words.length >= 5 && pages.length >= 17, true, `${paths.length} ${words.length} ${pages.length}`);
  for (const path of [...paths, ...words.map((word) => `/api/${word}`), ...pages, '/artiklar', '/rakna', '/badda-in', '/ordlista', '/checklistor']) {
    assert.equal(routeLabel('GET', path), `GET ${path}`);
  }
});

test('(LO2) id:n, adresser, månader, okända ord och frågan blir * eller utelämnas', () => {
  assert.equal(routeLabel('POST', '/api/mallar/0b1e-22/2026-12'), 'POST /api/mallar/*/*');
  assert.equal(routeLabel('PUT', '/api/poster/x/manad/2026-12'), 'PUT /api/poster/*/manad/*');
  assert.equal(routeLabel('GET', '/anna@example.se/API/constructor'), 'GET /*/*/*');
  assert.equal(routeLabel('GET', '/typsnitt/OFL.txt'), 'GET /typsnitt/OFL.txt');
  assert.equal(routeLabel('GET', '/typsnitt/plus-jakarta-sans.woff2'), 'GET /typsnitt/plus-jakarta-sans.woff2');
  assert.equal(routeLabel('GET /anna', '/app'), 'okänt fel /app');
  assert.equal(routeLabel('GET', '/a'.repeat(5000)), `GET ${'/*'.repeat(8)}`);
  assert.equal(requestLabel({ method: 'GET', url: '/api/mallar/x?adress=anna@example.se/app' }), 'GET /api/mallar/*');
  assert.equal(requestLabel({ method: 'GET', url: 'http://anna:hemligt@ond.example/app' }), 'GET *//*/app');
  assert.equal(requestLabel({ method: 'OPTIONS', url: '*' }), 'OPTIONS *');
  assert.equal(requestLabel(undefined), 'okänt fel *');
});

test('safeName godtar 1 till 50 ofarliga tecken', () => {
  assert.equal(safeName('A_9'), 'A_9');
  assert.equal(safeName('a'.repeat(50)), 'a'.repeat(50));
  for (const value of ['', 'a'.repeat(51), 'a b', 'å', 'a\n', 23505, null]) {
    assert.equal(safeName(value), 'okänt fel');
  }
});

test('(LO3) högst 20 rader per 60 sekunder, och nästa period börjar med antalet som hölls inne', (t) => {
  const rows = useRows(t);
  const at = freshPeriod(rows);
  for (let n = 1; n <= 20; n += 1) {
    logError(`rad ${n}`, null, { now: at(n) });
  }
  assert.equal(rows.length, 20);
  assert.equal(rows[19], 'Fel: rad 20 (okänt fel).');
  logError('rad 21', null, { now: at(21) });
  logError('rad 22', null, { now: at(60000) });
  assert.equal(rows.length, 20, 'perioden slutade för tidigt');

  // Perioden börjar vid det första felet, 1 ms in.
  rows.length = 0;
  logError('rad 22', null, { now: at(60001) });
  assert.deepEqual(rows, ['Fel: 2 rader till skrevs inte ut.', 'Fel: rad 22 (okänt fel).']);
  for (let n = 1; n <= 25; n += 1) {
    logError(`ny ${n}`, null, { now: at(60002) });
  }
  assert.equal(rows.length, 20, 'raden om antalet räknas in i gränsen');

  rows.length = 0;
  logError('sist', null, { now: at(120000) });
  assert.deepEqual(rows, [], 'den andra perioden räknades från den första');
  logError('sist', null, { now: at(120001) });
  assert.deepEqual(rows, ['Fel: 8 rader till skrevs inte ut.', 'Fel: sist (okänt fel).']);
});

test('(LO3) samma rad skrivs en gång per period, och en klocka som gått bakåt börjar en ny', (t) => {
  const rows = useRows(t);
  const at = freshPeriod(rows);
  logError('samma', null, { now: at(0) });
  logError('samma', null, { now: at(1) });
  assert.deepEqual(rows, ['Fel: samma (okänt fel).']);

  rows.length = 0;
  logError('samma', null, { now: at(-1) });
  assert.deepEqual(rows, ['Fel: 1 rader till skrevs inte ut.', 'Fel: samma (okänt fel).']);
  rows.length = 0;
  logError('samma', null, { now: at(59999) });
  assert.deepEqual(rows, ['Fel: samma (okänt fel).'], 'inget hölls inne i den förra perioden');
});
