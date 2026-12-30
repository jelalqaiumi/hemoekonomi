import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { requestDeleteCode, requestEmailChange } from '../src/server/account.js';
import { requestCode, requestPasswordReset } from '../src/server/auth.js';
import { DATABASE_MESSAGES, DatabaseError, MEMORY_PATH, MIGRATION_STEPS, SCHEMA_VERSION, openDatabase, readRows, write } from '../src/server/db.js';
import { saveMailSettings } from '../src/server/mail-settings.js';
import { MAILINGS_PER_DAY, MAILINGS_PER_MONTH, MAILING_PAUSE_MS, runDailyMailings } from '../src/server/mailings.js';
import { MAILINGS_STEP } from '../src/server/migration-mailings.js';
import { TEST_PASSWORD, sessionFor, signIn } from './helpers/account.js';
import { QUIET, allRows, columnsByTable, fillEveryTable, insert, newTarget, schema, stepsUpTo, user, version, withDatabase } from './helpers/migration.js';
import { insertAccount } from './helpers/sql.js';

// ARKITEKTUR.md, "Etapp 5.7", (UT1)-(UT8), (UT13) och (UT14). Inget test skickar ett
// mejl: sändaren är alltid utbytt, och i (UT14) är fetch det.

const BASE = 'https://exempel.test';
const TODAY = '2026-12-20';
const NOW = '2026-12-20T06:00:00.000Z';
const NEW_TABLES = Object.freeze(['mail_sends', 'mail_settings', 'mailings']);
const UP_TO_11 = stepsUpTo(11);

// ---------------------------------------------------------------------------
// (UT1) steg 11
// ---------------------------------------------------------------------------

test('(UT1) en tom databas och databaser i version 2 till 10 får samma schema i den senaste versionen, också efter en öppning till', async (t) => {
  const target = await newTarget(t);
  const expected = await withDatabase(target, UP_TO_11, schema);
  assert.deepEqual(expected.version, [{ version: 11 }]);
  assert.deepEqual(await withDatabase(target, UP_TO_11, schema), expected);
  const columns = (table) => expected.columns.filter((column) => column.table_name === table).map(({ column_name: name }) => name);
  assert.deepEqual(NEW_TABLES.map(columns), [
    ['created_at', 'id'],
    ['last_mailed_at', 'monthly_report', 'reminders', 'unsubscribe_key', 'user_id'],
    ['created_at', 'item_key', 'user_id']
  ]);
  for (const from of [2, 10]) {
    const older = await newTarget(t);
    await withDatabase(older, stepsUpTo(from), async () => {});
    assert.deepEqual(await withDatabase(older, UP_TO_11, schema), expected, `från version ${from}`);
  }
});

test('(UT1) data i varje tabell i version 10 är oförändrad i den senaste versionen, och de nya tabellerna är tomma', async (t) => {
  const target = await newTarget(t);
  const before = await withDatabase(target, stepsUpTo(10), fillEveryTable);
  assert.equal(Object.values(before).every((rows) => rows.length === 1), true);
  await withDatabase(target, UP_TO_11, async (db) => {
    assert.deepEqual(await version(db), [{ version: 11 }]);
    assert.deepEqual(await allRows(db, Object.keys(before)), before);
    assert.deepEqual(await allRows(db, NEW_TABLES), { mail_sends: [], mail_settings: [], mailings: [] });
  });
});

test('(UT1) villkoren avvisar fel värden, och raderna följer med kontot bort utom räkningen av mejl', async () => {
  await withDatabase(MEMORY_PATH, MIGRATION_STEPS, async (db) => {
    await insert(db, 'users', user('anna'));
    await insert(db, 'users', user('berit'));
    const settings = (changes) => insert(db, 'mail_settings', { user_id: 'anna', reminders: 1, monthly_report: 0, unsubscribe_key: 'a', last_mailed_at: null, ...changes });
    const mailing = (changes) => insert(db, 'mailings', { user_id: 'anna', item_key: 'report:2026-11', created_at: NOW, ...changes });
    await settings({});
    await mailing({});
    await mailing({ user_id: 'berit' });
    await insert(db, 'mail_sends', { id: 's', created_at: NOW });
    for (const [name, code, attempt] of [
      ['reminders 2', '23514', () => settings({ user_id: 'berit', unsubscribe_key: 'b', reminders: 2 })],
      ['monthly_report -1', '23514', () => settings({ user_id: 'berit', unsubscribe_key: 'b', monthly_report: -1 })],
      ['samma konto igen', '23505', () => settings({ unsubscribe_key: 'b' })],
      ['samma nyckel', '23505', () => settings({ user_id: 'berit' })],
      ['nyckel saknas', '23502', () => settings({ user_id: 'berit', unsubscribe_key: null })],
      ['okänt konto', '23503', () => settings({ user_id: 'cecilia', unsubscribe_key: 'c' })],
      ['samma post igen', '23505', () => mailing({})],
      ['post för okänt konto', '23503', () => mailing({ user_id: 'cecilia' })]
    ]) {
      await assert.rejects(attempt, (error) => error.cause.code === code, name);
    }
    await write(db, "DELETE FROM users WHERE id = 'anna'");
    assert.deepEqual(await readRows(db, 'SELECT user_id FROM mail_settings'), []);
    assert.deepEqual(await readRows(db, 'SELECT user_id FROM mailings'), [{ user_id: 'berit' }]);
    assert.deepEqual(await readRows(db, 'SELECT id FROM mail_sends'), [{ id: 's' }]);
  });
});

test('(UT1) kastar steget står version 10 kvar utan tabellerna', async (t) => {
  const target = await newTarget(t);
  const interruption = new Error('steg 11 avbröts');
  const broken = Object.freeze({
    version: 11,
    up: async (query, context) => {
      await MAILINGS_STEP.up(query, context);
      throw interruption;
    }
  });
  await assert.rejects(
    () => openDatabase(target, { ...QUIET, steps: [...stepsUpTo(10), broken] }),
    (error) => error instanceof DatabaseError && error.message === DATABASE_MESSAGES.openFailed && error.cause === interruption
  );
  await withDatabase(target, stepsUpTo(10), async (db) => {
    assert.deepEqual(await version(db), [{ version: 10 }]);
    const tables = await columnsByTable(db);
    assert.deepEqual(NEW_TABLES.filter((table) => tables.has(table)), []);
  });
});

// ---------------------------------------------------------------------------
// Utskicket
// ---------------------------------------------------------------------------

function setEnv(t, values) {
  for (const [name, value] of Object.entries(values)) {
    const previous = process.env[name];
    const set = (next) => {
      if (next === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = next;
      }
    };
    t.after(() => set(previous));
    set(value);
  }
}

async function open(t) {
  setEnv(t, { APP_URL: BASE, NODE_ENV: undefined, RESEND_API_KEY: undefined, RESEND_FROM: undefined });
  const db = await openDatabase(MEMORY_PATH, { log: () => undefined });
  t.after(() => db.close());
  return db;
}

// Ett konto med valen satta och nyckeln key-<id>. last är när det senast fick ett mejl.
async function account(db, id, { reminders = true, monthlyReport = true, last = null } = {}) {
  await insertAccount(db, id, `${id}@example.se`, NOW);
  await saveMailSettings(id, { reminders, monthlyReport }, { db, makeKey: () => `key-${id}` });
  await write(db, 'UPDATE mail_settings SET last_mailed_at = ? WHERE user_id = ?', [last, id]);
}

async function bill(db, userId, id, { name = id, amountOre = 85000, dueOn = '2026-12-22', remindDays = 3 } = {}) {
  await insert(db, 'month_items', {
    id, user_id: userId, month: dueOn.slice(0, 7), kind: 'expense', name, amount_ore: amountOre, category: 'electricity',
    created_at: NOW, occurred_on: dueOn, is_bill: 1, remind_days: remindDays
  });
}

async function item(db, userId, id, { month = '2026-11', kind = 'income', amountOre = 320000 } = {}) {
  const category = { income: 'salary', expense: 'groceries', saving: 'buffer' }[kind];
  await insert(db, 'month_items', { id, user_id: userId, month, kind, name: id, amount_ore: amountOre, category, created_at: NOW });
}

async function contract(db, userId, id, bindingUntil, name = id) {
  await insert(db, 'templates', {
    id, user_id: userId, series_id: `s-${id}`, kind: 'expense', name, amount_ore: 39900, category: 'mobile', interval: 'monthly',
    start_date: '2026-01-01', from_month: '2026-01', created_at: NOW, binding_until: bindingUntil
  });
}

// En körning. outcomes är utfallet per mejl i ordning, en funktion eller ett ord för alla.
async function run(db, { today = TODAY, now = NOW, clock = () => now, outcomes = 'sent' } = {}) {
  const mails = [];
  const events = [];
  const send = (kind) => async (email, content) => {
    mails.push({ kind, to: email, ...content });
    events.push(`mejl ${email}`);
    const outcome = typeof outcomes === 'string' ? outcomes : Array.isArray(outcomes) ? outcomes[mails.length - 1] : await outcomes(email);
    return outcome;
  };
  const result = await runDailyMailings(db, {
    today, now, clock, sendReminder: send('påminnelse'), sendReport: send('rapport'), pause: async (ms) => { events.push(ms); }
  });
  return { result, mails, events, to: mails.map(({ to }) => to.split('@')[0]) };
}

const rows = (mail) => mail.text.split('\n').filter((line) => /, förfaller |bindningstiden går ut /.test(line)).map((line) => line.split(':')[0]);
const itemKeys = async (db) => (await readRows(db, 'SELECT user_id, item_key FROM mailings ORDER BY user_id, item_key')).map((row) => `${row.user_id} ${row.item_key}`);
const sendCount = async (db) => (await readRows(db, 'SELECT COUNT(*) AS antal FROM mail_sends'))[0].antal;
const lastMailed = async (db, id) => (await readRows(db, 'SELECT last_mailed_at FROM mail_settings WHERE user_id = ?', [id]))[0].last_mailed_at;

test('(UT2) två körningar ger ett mejl, och en ny räkning ger dagen efter ett mejl med bara den', async (t) => {
  const db = await open(t);
  await account(db, 'anna');
  await bill(db, 'anna', 'El');
  await contract(db, 'anna', 'Mobil', '2027-01-10');
  const first = await run(db);
  assert.deepEqual(first.result, { sent: 1, unknown: 0, failed: 0, skipped: 0, stopped: false });
  assert.deepEqual(first.mails, [{
    kind: 'påminnelse',
    to: 'anna@example.se',
    text: `Det här närmar sig:\n\nEl: 850,00\u00a0kr, förfaller 2026-12-22\nMobil: bindningstiden går ut 2027-01-10\n\nÖppna appen: ${BASE}/app\n\nDu får mejlet eftersom du har slagit på påminnelser. Stäng av alla sådana mejl: ${BASE}/app#avregistrera=key-anna`,
    unsubscribeUrl: `${BASE}/api/avregistrera/key-anna`
  }]);
  assert.deepEqual(await itemKeys(db), ['anna bill:item:El:2026-12-22', 'anna binding:s-Mobil:2027-01-10']);

  const again = await run(db);
  assert.deepEqual([again.result, again.mails], [{ sent: 0, unknown: 0, failed: 0, skipped: 1, stopped: false }, []]);
  assert.equal(await sendCount(db), 1);

  await bill(db, 'anna', 'Vatten');
  const nextDay = await run(db, { today: '2026-12-21', now: '2026-12-21T06:00:00.000Z' });
  assert.deepEqual(nextDay.mails.map(rows), [['Vatten']]);
  assert.equal(await sendCount(db), 2);
  assert.equal(await lastMailed(db, 'anna'), '2026-12-21T06:00:00.000Z');
});

test('(UT2) två samtidiga körningar ger ett mejl, och mejlet är bokfört innan det skickas', async (t) => {
  const db = await open(t);
  await account(db, 'anna');
  await bill(db, 'anna', 'El');
  const booked = [];
  const outcomes = async () => {
    booked.push(await itemKeys(db), await sendCount(db));
    return 'sent';
  };
  const both = await Promise.all([run(db, { outcomes }), run(db, { outcomes })]);
  assert.equal(both.flatMap(({ mails }) => mails).length, 1);
  assert.deepEqual(booked, [['anna bill:item:El:2026-12-22'], 1]);
});

// PGlite kör en transaktion i taget, så bara ordningen går att pröva här.
test('(UT2) låset är första satsen i bokföringen, taken räknas efter det, och mejlet skickas utanför transaktionen', async (t) => {
  const db = await open(t);
  await account(db, 'anna');
  await bill(db, 'anna', 'El');
  const log = [];
  const recorded = {
    run: (sql, params) => {
      log.push(sql.trim().split('\n')[0]);
      return db.run(sql, params);
    },
    transaction: async (work) => {
      log.push('BEGIN');
      const value = await db.transaction(work);
      log.push('COMMIT');
      return value;
    }
  };
  await run(recorded, { outcomes: async () => { log.push('mejl'); return 'sent'; } });
  const booking = log.slice(log.indexOf('BEGIN'));
  assert.equal(booking[1], 'SELECT pg_advisory_xact_lock(?)');
  assert.match(booking[2], /^SELECT COUNT\(\*\) AS antal FROM mail_sends/);
  assert.equal(booking.indexOf('COMMIT') < booking.indexOf('mejl'), true);
  assert.equal(booking.filter((line) => line === 'BEGIN').length, 1);
});

test('(UT3) failed ger ett nytt försök, unknown och sent inte', async (t) => {
  for (const [outcome, retried, result] of [
    ['failed', 1, { sent: 0, unknown: 0, failed: 1, skipped: 0, stopped: false }],
    ['unknown', 0, { sent: 0, unknown: 1, failed: 0, skipped: 0, stopped: false }],
    ['sent', 0, { sent: 1, unknown: 0, failed: 0, skipped: 0, stopped: false }]
  ]) {
    await t.test(outcome, async (t2) => {
      const db = await open(t2);
      await account(db, 'anna');
      await bill(db, 'anna', 'El');
      assert.deepEqual((await run(db, { outcomes: outcome })).result, result);
      // Raden i mail_sends står kvar också efter failed.
      assert.equal(await sendCount(db), 1);
      assert.equal(await lastMailed(db, 'anna'), NOW);
      assert.equal((await run(db)).mails.length, retried);
    });
  }
});

// ARKITEKTUR.md, "Paket 5.8", (SU11). Kontona a till e har var sin räkning.
async function openWithAccounts(t, ids, options) {
  const db = await open(t);
  for (const id of ids) {
    await account(db, id, options);
    await bill(db, id, `${id}-räkning`);
  }
  return db;
}

test('(SU11) tre okända utfall i rad stoppar körningen, och nästa körning tar de som inte prövats', async (t) => {
  const db = await openWithAccounts(t, ['a', 'b', 'c', 'd', 'e']);
  const first = await run(db, { outcomes: 'unknown' });
  assert.deepEqual([first.to, first.result], [['a', 'b', 'c'], { sent: 0, unknown: 3, failed: 0, skipped: 0, stopped: true }]);
  assert.deepEqual(await itemKeys(db), ['a', 'b', 'c'].map((id) => `${id} bill:item:${id}-räkning:2026-12-22`));
  assert.equal(await lastMailed(db, 'd'), null);
  const second = await run(db);
  assert.deepEqual([second.to, second.result], [['d', 'e'], { sent: 2, unknown: 0, failed: 0, skipped: 3, stopped: false }]);
});

test('(SU11) två i rad räcker inte, och ett säkert svar emellan börjar om räkningen', async (t) => {
  for (const [outcomes, to, counts] of [
    [['unknown', 'unknown'], 2, { sent: 0, unknown: 2, failed: 0, stopped: false }],
    [['unknown', 'unknown', 'sent', 'unknown', 'unknown'], 5, { sent: 1, unknown: 4, failed: 0, stopped: false }],
    [['unknown', 'unknown', 'failed', 'unknown', 'unknown'], 5, { sent: 0, unknown: 4, failed: 1, stopped: false }],
    [['sent', 'unknown', 'unknown', 'unknown', 'sent'], 4, { sent: 1, unknown: 3, failed: 0, stopped: true }]
  ]) {
    await t.test(outcomes.join(' '), async (t2) => {
      const db = await openWithAccounts(t2, ['a', 'b', 'c', 'd', 'e'].slice(0, outcomes.length));
      const { mails, result } = await run(db, { outcomes });
      assert.deepEqual([mails.length, result], [to, { ...counts, skipped: 0 }]);
    });
  }
});

test('(SU11) ett överhoppat konto och bytet från påminnelser till rapporter bryter inte raden', async (t) => {
  const db = await open(t);
  // b har inget att påminnas om, och bara c får en rapport.
  for (const id of ['a', 'b', 'c', 'd']) {
    await account(db, id, { monthlyReport: id > 'b' });
    await item(db, id, `${id}-lön`);
  }
  for (const id of ['a', 'c']) {
    await bill(db, id, `${id}-räkning`, { dueOn: '2026-12-06' });
  }
  const { mails, result } = await run(db, { today: '2026-12-05', now: '2026-12-05T06:00:00.000Z', outcomes: 'unknown' });
  assert.deepEqual(mails.map(({ kind, to }) => `${kind} ${to[0]}`), ['påminnelse a', 'påminnelse c', 'rapport d']);
  assert.deepEqual(result, { sent: 0, unknown: 3, failed: 0, skipped: 2, stopped: true });
});

test('(UT3) ett mejl som misslyckas släpper bara sina egna nycklar', async (t) => {
  const db = await open(t);
  await account(db, 'anna');
  await bill(db, 'anna', 'El');
  await run(db);
  await bill(db, 'anna', 'Vatten');
  assert.equal((await run(db, { outcomes: 'failed' })).result.failed, 1);
  assert.deepEqual(await itemKeys(db), ['anna bill:item:El:2026-12-22']);
  assert.deepEqual((await run(db)).mails.map(rows), [['Vatten']]);
});

test('(UT3) ett konto som kastar räknas, loggas utan uppgifter och stoppar inte nästa', async (t) => {
  const db = await open(t);
  for (const id of ['anna', 'berit', 'cecilia']) {
    await account(db, id);
    await bill(db, id, `${id}s räkning`);
  }
  // Annas mall går inte att läsa: startdatumet finns inte i kalendern.
  await insert(db, 'templates', {
    id: 'trasig', user_id: 'anna', series_id: 'trasig', kind: 'expense', name: 'Annas hemlighet', amount_ore: 12300, category: 'mobile',
    interval: 'monthly', start_date: '2026-02-30', from_month: '2026-01', created_at: NOW, is_bill: 1, remind_days: 3
  });
  const log = [];
  t.mock.method(console, 'error', (line) => log.push(line));
  const { result, to } = await run(db, {
    outcomes: async (email) => {
      if (email.startsWith('berit')) {
        throw new Error(`${email} Berits räkning 850,00 kr key-berit`);
      }
      return 'sent';
    }
  });
  assert.deepEqual(to, ['berit', 'cecilia']);
  assert.deepEqual(result, { sent: 1, unknown: 0, failed: 2, skipped: 0, stopped: false });
  assert.equal(log.length, 2);
  assert.match(log[0], /^Fel: utskick \(RangeError, [a-z]+\.js:\d+\)\.$/);
  assert.match(log[1], /^Fel: utskick \(Error, mailings\.js:\d+\)\.$/);
  // Berits mejl kan ha gått iväg innan det kastade, så det skickas inte igen.
  assert.deepEqual((await run(db)).to, []);
});

test('(UT14) 429 från Resend stoppar körningen, och nästa körning skickar allt', async (t) => {
  const db = await open(t);
  for (const id of ['anna', 'berit']) {
    await account(db, id);
    await bill(db, id, `${id}s räkning`);
  }
  await item(db, 'anna', 'Lön');
  const first = await run(db, { today: '2026-12-05', now: '2026-12-05T06:00:00.000Z', outcomes: 'limited' });
  assert.deepEqual([first.to, first.result], [['anna'], { sent: 0, unknown: 0, failed: 1, skipped: 2, stopped: true }]);
  assert.deepEqual(await itemKeys(db), []);
  assert.equal(await sendCount(db), 1);
  assert.equal(await lastMailed(db, 'anna'), null);
  const second = await run(db, { today: '2026-12-05', now: '2026-12-05T07:00:00.000Z' });
  assert.deepEqual([second.to, second.result.stopped], [['anna'], false]);
});

test('(UT14) kastar släppet efter 429 slutar körningen ändå', async (t) => {
  const db = await open(t);
  for (const id of ['anna', 'berit']) {
    await account(db, id);
    await bill(db, id, `${id}s räkning`);
  }
  const log = [];
  t.mock.method(console, 'error', (line) => log.push(line));
  const broken = {
    run: (sql, params) => {
      if (sql.startsWith('DELETE FROM mailings WHERE user_id')) {
        throw new Error('annas hemlighet');
      }
      return db.run(sql, params);
    },
    transaction: (work) => db.transaction(work)
  };
  const { to, result } = await run(broken, { outcomes: 'limited' });
  assert.deepEqual([to, result], [['anna'], { sent: 0, unknown: 0, failed: 1, skipped: 0, stopped: true }]);
  assert.equal(log.length, 1);
  assert.match(log[0], /^Fel: utskick \(DatabaseError, [a-z]+\.js:\d+\)\.$/);
});

test('(UT14) kontots koder: 429 ger 502 och ingen kod kvar, och ingen länk för Glömt lösenord', async (t) => {
  const db = await open(t);
  await signIn(db, { email: 'anna@example.se', now: NOW });
  const [{ id: userId }] = await readRows(db, 'SELECT id FROM users');
  const sessionToken = await sessionFor(db, userId, NOW);
  await write(db, 'DELETE FROM login_codes');
  setEnv(t, { RESEND_API_KEY: 're_prov', RESEND_FROM: 'prov@example.se' });
  t.mock.method(console, 'error', () => {});
  for (const name of ['daily_quota_exceeded', 'monthly_quota_exceeded', 'rate_limit_exceeded']) {
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ name }), { status: 429 }));
    const options = { ip: '10.9.9.9', now: NOW, appUrl: BASE };
    assert.equal((await requestCode(db, { ...options, email: 'ny@example.se', password: TEST_PASSWORD })).status, 502, name);
    assert.equal((await requestDeleteCode(db, { ...options, userId, sessionToken, password: TEST_PASSWORD })).status, 502, name);
    assert.equal((await requestEmailChange(db, { ...options, userId, sessionToken, email: 'ny@example.se' })).status, 502, name);
    const reset = await requestPasswordReset(db, { ...options, email: 'anna@example.se' });
    assert.equal(reset.status, 202, name);
    await reset.finish();
    assert.equal(fetch.mock.callCount(), 5, name);
    for (const table of ['login_codes', 'account_codes', 'password_resets']) {
      assert.deepEqual(await readRows(db, `SELECT * FROM ${table}`), [], `${name}: ${table}`);
    }
    fetch.mock.restore();
    // Begärandena räknas mot kodernas egna tak, som inte prövas här.
    await write(db, 'DELETE FROM mail_requests');
  }
});

test('(UT14) pausen ligger mellan två mejl, också efter ett som inte gick att skicka', async (t) => {
  const db = await open(t);
  for (const id of ['anna', 'berit', 'cecilia', 'disa']) {
    await account(db, id);
  }
  for (const id of ['anna', 'cecilia', 'disa']) {
    await bill(db, id, `${id}s räkning`);
  }
  const { events } = await run(db, { outcomes: ['failed', 'sent', 'sent'] });
  assert.deepEqual(events, ['mejl anna@example.se', MAILING_PAUSE_MS, 'mejl cecilia@example.se', MAILING_PAUSE_MS, 'mejl disa@example.se']);
  assert.equal(MAILING_PAUSE_MS, 250);
});

// ---------------------------------------------------------------------------
// (UT4) taken
// ---------------------------------------------------------------------------

const JUST_INSIDE_DAY = '2026-12-19T06:00:00.001Z';
const DAY_AGO = '2026-12-19T06:00:00.000Z';
const JUST_INSIDE_MONTH = '2026-11-19T06:00:00.001Z';
const MONTH_AGO = '2026-11-19T06:00:00.000Z';

let fillCounter = 0;
async function fill(db, table, count, createdAt, purpose) {
  for (let i = 0; i < count; i += 1) {
    fillCounter += 1;
    const id = `fyll-${fillCounter}`;
    const row = { id, created_at: createdAt };
    if (table === 'login_codes') {
      Object.assign(row, { token_hash: id, email: 'x', request_ip: 'x', code_hash: 'x', password_hash: '', password_salt: '', expires_at: createdAt });
    } else if (table === 'mail_requests') {
      Object.assign(row, { purpose, email: 'x', request_ip: 'x' });
    }
    await insert(db, table, row);
  }
}

test('(UT4) varje tak på båda sidor om gränsen, med varje källa för sig', async (t) => {
  assert.deepEqual([MAILINGS_PER_DAY, MAILINGS_PER_MONTH], [40, 1200]);
  const db = await open(t);
  await account(db, 'anna');
  await bill(db, 'anna', 'El');
  for (const [name, sources, isStopped] of [
    ['39 mejl i dag', [['mail_sends', 39, NOW]], false],
    ['40 mejl i dag', [['mail_sends', 40, JUST_INSIDE_DAY]], true],
    ['40 mejl för ett dygn sedan', [['mail_sends', 40, DAY_AGO]], false],
    ['55 koder för nya konton', [['login_codes', 55, NOW]], false],
    ['56 koder för nya konton', [['login_codes', 56, JUST_INSIDE_DAY]], true],
    ['60 koder för ett dygn sedan', [['login_codes', 60, DAY_AGO], ['mail_requests', 60, DAY_AGO, 'reset']], false],
    ['55 nya lösenord', [['mail_requests', 55, NOW, 'reset']], false],
    ['56 nya lösenord', [['mail_requests', 56, JUST_INSIDE_DAY, 'reset']], true],
    ['55 borttagningar', [['mail_requests', 55, NOW, 'delete']], false],
    ['27 adressbyten', [['mail_requests', 27, NOW, 'email']], false],
    ['28 adressbyten', [['mail_requests', 28, NOW, 'email']], true],
    ['55 från alla källor', [['mail_sends', 16, NOW], ['login_codes', 20, NOW], ['mail_requests', 1, NOW, 'reset'], ['mail_requests', 9, NOW, 'email']], false],
    ['56 från alla källor', [['mail_sends', 16, NOW], ['login_codes', 20, NOW], ['mail_requests', 2, NOW, 'reset'], ['mail_requests', 9, NOW, 'email']], true],
    ['1199 mejl på en månad', [['mail_sends', 1199, JUST_INSIDE_MONTH]], false],
    ['1200 mejl på en månad', [['mail_sends', 1200, JUST_INSIDE_MONTH]], true],
    ['1200 mejl för en månad sedan', [['mail_sends', 1200, MONTH_AGO]], false]
  ]) {
    for (const table of ['mail_sends', 'login_codes', 'mail_requests', 'mailings']) {
      await write(db, `DELETE FROM ${table}`);
    }
    for (const source of sources) {
      await fill(db, ...source);
    }
    const { result, mails } = await run(db);
    assert.deepEqual([result.stopped, mails.length], [isStopped, isStopped ? 0 : 1], name);
    assert.equal((await itemKeys(db)).length, isStopped ? 0 : 1, name);
  }
});

test('(UT4) varje mejl bokförs med tiden det skickas, också över midnatt', async (t) => {
  const db = await open(t);
  const times = ['2026-12-20T23:59:59.000Z', '2026-12-20T23:59:59.500Z', '2026-12-21T00:00:01.000Z', '2026-12-21T00:00:01.500Z'];
  for (const id of ['anna', 'berit']) {
    await account(db, id);
    await bill(db, id, `${id}s räkning`);
  }
  // Räknas från körningens start, men har fallit ur dygnet när Berits mejl ska skickas.
  await fill(db, 'mail_sends', 39, '2026-12-20T00:00:00.500Z');
  const left = [...times];
  const { to } = await run(db, { now: '2026-12-20T23:59:58.000Z', clock: () => left.shift() });
  assert.deepEqual([to, left], [['anna', 'berit'], []]);
  assert.deepEqual(await readRows(db, "SELECT created_at FROM mail_sends WHERE id NOT LIKE 'fyll-%' ORDER BY created_at"), [{ created_at: times[0] }, { created_at: times[2] }]);
  assert.deepEqual(await readRows(db, 'SELECT created_at FROM mailings ORDER BY created_at'), [{ created_at: times[0] }, { created_at: times[2] }]);
  assert.deepEqual([await lastMailed(db, 'anna'), await lastMailed(db, 'berit')], [times[1], times[3]]);
});

test('(UT4) koderna för konton stoppas aldrig av taken', async (t) => {
  const db = await open(t);
  await signIn(db, { email: 'anna@example.se', now: NOW });
  const [{ id: userId }] = await readRows(db, 'SELECT id FROM users');
  const sessionToken = await sessionFor(db, userId, NOW);
  await fill(db, 'mail_sends', 1200, NOW);
  const options = { ip: '10.9.9.9', now: NOW, appUrl: BASE };
  const send = async () => 'sent';
  assert.equal((await requestCode(db, { ...options, email: 'ny@example.se', password: TEST_PASSWORD, send })).status, 202);
  assert.equal((await requestDeleteCode(db, { ...options, userId, sessionToken, password: TEST_PASSWORD, send })).status, 202);
  assert.equal((await requestEmailChange(db, { ...options, userId, sessionToken, email: 'ny@example.se', sendOld: send, sendNew: send })).status, 202);
  assert.equal((await requestPasswordReset(db, { ...options, email: 'anna@example.se', send })).status, 202);
});

test('(UT4) räkningen står kvar när kontot raderas, och gamla rader rensas', async (t) => {
  const db = await open(t);
  await account(db, 'anna');
  await bill(db, 'anna', 'El');
  await run(db);
  await write(db, "DELETE FROM users WHERE id = 'anna'");
  assert.deepEqual([await sendCount(db), await itemKeys(db)], [1, []]);

  await account(db, 'berit');
  await write(db, 'DELETE FROM mail_sends');
  await insert(db, 'mail_sends', { id: 'kvar', created_at: MONTH_AGO });
  await insert(db, 'mail_sends', { id: 'bort', created_at: '2026-11-19T05:59:59.999Z' });
  await insert(db, 'mailings', { user_id: 'berit', item_key: 'kvar', created_at: '2025-11-15T06:00:00.000Z' });
  await insert(db, 'mailings', { user_id: 'berit', item_key: 'bort', created_at: '2025-11-15T05:59:59.999Z' });
  await run(db);
  assert.deepEqual(await readRows(db, 'SELECT id FROM mail_sends'), [{ id: 'kvar' }]);
  assert.deepEqual(await itemKeys(db), ['berit kvar']);
});

// ---------------------------------------------------------------------------
// (UT5)-(UT8) vem som får vad
// ---------------------------------------------------------------------------

test('(UT5) bara den som har slagit på ett slag får det', async (t) => {
  const db = await open(t);
  const choices = { anna: null, berit: [true, false], cecilia: [false, true], disa: [true, true], eva: [false, false] };
  for (const [id, choice] of Object.entries(choices)) {
    if (choice === null) {
      await insertAccount(db, id, `${id}@example.se`, NOW);
    } else {
      await account(db, id, { reminders: choice[0], monthlyReport: choice[1] });
    }
    await bill(db, id, `${id}s räkning`, { dueOn: '2026-12-07' });
    await item(db, id, `${id}s lön`);
  }
  const { mails, result } = await run(db, { today: '2026-12-05' });
  assert.deepEqual(mails.map(({ kind, to }) => [kind, to]), [
    ['påminnelse', 'berit@example.se'], ['påminnelse', 'disa@example.se'], ['rapport', 'cecilia@example.se'], ['rapport', 'disa@example.se']
  ]);
  assert.deepEqual(result, { sent: 4, unknown: 0, failed: 0, skipped: 0, stopped: false });
});

// Kör work en gång mellan att kontots uppgifter har lästs och att mejlet bokförs.
function betweenReadAndBooking(db, work) {
  let isDone = false;
  return new Proxy(db, {
    get(target, name) {
      if (name !== 'transaction') {
        const value = target[name];
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return async (job) => {
        if (!isDone) {
          isDone = true;
          await work();
        }
        return target.transaction(job);
      };
    }
  });
}

test('(UT5) den som stänger av mellan läsningen och bokföringen får inget mejl, och en bytt adress gäller direkt', async (t) => {
  const db = await open(t);
  for (const [id, sql, expected] of [
    ['anna', "UPDATE mail_settings SET reminders = 0, monthly_report = 0 WHERE unsubscribe_key = 'key-anna'", []],
    ['berit', "UPDATE users SET email = 'ny@example.se' WHERE id = 'berit'", ['ny@example.se']],
    ['cecilia', "DELETE FROM users WHERE id = 'cecilia'", []]
  ]) {
    await account(db, id);
    await bill(db, id, `${id}s räkning`);
    const { mails, result } = await run(betweenReadAndBooking(db, () => write(db, sql)));
    assert.deepEqual(mails.map(({ to }) => to), expected, id);
    assert.equal(result.failed, 0, id);
    assert.equal((await itemKeys(db)).filter((key) => key.startsWith(id)).length, expected.length, id);
  }
  assert.equal(await sendCount(db), 1);
});

test('(UT5) den som stänger av ett slag mellan läsningen och bokföringen får bara det andra', async (t) => {
  for (const [column, expected] of [['reminders', ['rapport']], ['monthly_report', ['påminnelse']]]) {
    await t.test(column, async (t2) => {
      const db = await open(t2);
      await account(db, 'anna');
      await bill(db, 'anna', 'El', { dueOn: '2026-12-07' });
      await item(db, 'anna', 'Lön');
      let bookings = 0;
      // Rapporten bokförs i den andra transaktionen, när påminnelsen redan är skickad.
      const interrupted = {
        run: (sql, params) => db.run(sql, params),
        transaction: async (work) => {
          bookings += 1;
          if (bookings === (column === 'reminders' ? 1 : 2)) {
            await write(db, `UPDATE mail_settings SET ${column} = 0`);
          }
          return db.transaction(work);
        }
      };
      const { mails } = await run(interrupted, { today: '2026-12-05' });
      assert.equal(bookings, 2);
      assert.deepEqual(mails.map(({ kind }) => kind), expected);
    });
  }
});

test('(UT6) bara räkningar med påminnelse och bindningstider från i dag till och med om 30 dagar', async (t) => {
  const db = await open(t);
  await account(db, 'anna');
  await bill(db, 'anna', 'Förfallen', { dueOn: '2026-12-19' });
  await bill(db, 'anna', 'I dag', { dueOn: TODAY });
  await bill(db, 'anna', 'Om tre dagar', { dueOn: '2026-12-23' });
  await bill(db, 'anna', 'Om fyra dagar', { dueOn: '2026-12-24' });
  for (const [name, date] of [['Bunden i går', '2026-12-19'], ['Bunden om 30', '2027-01-19'], ['Bunden i dag', TODAY], ['Bunden om 31', '2027-01-20'], ['Obunden', null]]) {
    await contract(db, 'anna', name, date);
  }
  const { mails } = await run(db);
  assert.deepEqual(mails.map(rows), [['I dag', 'Om tre dagar', 'Bunden i dag', 'Bunden om 30']]);
});

test('(UT6) ett flyttat förfallodatum ger ett nytt mejl, och samma datum inget', async (t) => {
  const db = await open(t);
  await account(db, 'anna');
  await bill(db, 'anna', 'Tand');
  await insert(db, 'templates', {
    id: 'hyra', user_id: 'anna', series_id: 's-hyra', kind: 'expense', name: 'Hyra', amount_ore: 900000, category: 'housing', interval: 'monthly',
    start_date: '2026-12-21', from_month: '2026-12', created_at: NOW, is_bill: 1, remind_days: 3
  });
  assert.deepEqual((await run(db)).mails.map((mail) => rows(mail).sort()), [['Hyra', 'Tand']]);
  assert.deepEqual((await run(db)).mails, []);
  await write(db, "UPDATE month_items SET occurred_on = '2026-12-23' WHERE id = 'Tand'");
  assert.deepEqual((await run(db)).mails.map(rows), [['Tand']]);
  await write(db, "UPDATE templates SET start_date = '2026-12-22' WHERE id = 'hyra'");
  assert.deepEqual((await run(db)).mails.map(rows), [['Hyra']]);
  assert.deepEqual((await run(db)).mails, []);
});

test('(UT6) en ny bindningstid för samma avtal ger ett nytt mejl', async (t) => {
  const db = await open(t);
  await account(db, 'anna');
  await contract(db, 'anna', 'Mobil', '2026-12-31');
  assert.equal((await run(db)).mails.length, 1);
  await write(db, "UPDATE templates SET binding_until = '2027-01-05'");
  assert.deepEqual((await run(db)).mails.map(rows), [['Mobil']]);
});

test('(UT6) rapporten skickas dag 1 till 7 för förra månaden, också i januari, men inte för en tom månad', async (t) => {
  for (const [today, months] of [
    ['2026-12-01', ['2026-11']], ['2026-12-07', ['2026-11']], ['2026-12-08', []], ['2026-12-31', []], ['2027-01-01', ['2026-12']], ['2027-02-01', []]
  ]) {
    await t.test(today, async (t2) => {
      const db = await open(t2);
      await account(db, 'anna');
      await item(db, 'anna', 'november');
      await item(db, 'anna', 'december', { month: '2026-12' });
      const { mails } = await run(db, { today });
      assert.deepEqual(mails.map(({ kind, month }) => [kind, month]), months.map((month) => ['rapport', month]));
      assert.deepEqual(await itemKeys(db), months.map((month) => `anna report:${month}`));
    });
  }
  for (const kind of ['income', 'expense', 'saving']) {
    await t.test(`bara ${kind}`, async (t2) => {
      const db = await open(t2);
      await account(db, 'anna');
      await item(db, 'anna', 'enda', { kind });
      assert.equal((await run(db, { today: '2026-12-01' })).mails.length, 1);
    });
  }
});

test('(UT6) rapporten bygger på förra månadens summor och månaden före', async (t) => {
  const db = await open(t);
  await account(db, 'anna');
  await item(db, 'anna', 'lön', { amountOre: 900000 });
  await item(db, 'anna', 'mat', { kind: 'expense', amountOre: 500000 });
  await item(db, 'anna', 'buffert', { kind: 'saving', amountOre: 80000 });
  await item(db, 'anna', 'oktober', { month: '2026-10', amountOre: 240000 });
  const { mails } = await run(db, { today: '2026-12-01' });
  assert.deepEqual(mails, [{
    kind: 'rapport',
    to: 'anna@example.se',
    month: '2026-11',
    text: `I november hade du 3\u00a0200,00\u00a0kr över. I oktober hade du 2\u00a0400,00\u00a0kr över.\n\nInkomster: 9\u00a0000,00\u00a0kr\nUtgifter: 5\u00a0000,00\u00a0kr\nSparande: 800,00\u00a0kr\n\nÖppna appen: ${BASE}/app\n\nDu får mejlet eftersom du har slagit på månadsrapporten. Stäng av alla sådana mejl: ${BASE}/app#avregistrera=key-anna`,
    unsubscribeUrl: `${BASE}/api/avregistrera/key-anna`
  }]);
});

test('(UT7) den som väntat längst får mejl först, och den som inte fick plats får sitt nästa dag', async (t) => {
  const db = await open(t);
  await account(db, 'anna', { last: '2026-12-18T06:00:00.000Z' });
  await account(db, 'berit', { last: '2026-12-10T06:00:00.000Z' });
  await account(db, 'cecilia');
  for (const id of ['anna', 'berit', 'cecilia']) {
    await bill(db, id, `${id}s räkning`);
  }
  await fill(db, 'mail_sends', 38, NOW);
  const first = await run(db);
  assert.deepEqual([first.to, first.result], [['cecilia', 'berit'], { sent: 2, unknown: 0, failed: 0, skipped: 0, stopped: true }]);

  // Dagen efter har alla en ny räkning, men bara ett mejl får plats.
  for (const id of ['anna', 'berit', 'cecilia']) {
    await bill(db, id, `${id}s nya`);
  }
  await write(db, 'DELETE FROM mail_sends');
  const now = '2026-12-21T06:00:01.000Z';
  await fill(db, 'mail_sends', 39, now);
  const second = await run(db, { today: '2026-12-21', now });
  assert.deepEqual([second.to, second.result.stopped], [['anna'], true]);
});

test('(UT7) ett konto vars mejl alltid nekas flyttas sist, så att nästa får sitt', async (t) => {
  const db = await open(t);
  for (const id of ['anna', 'berit']) {
    await account(db, id);
    await bill(db, id, `${id}s räkning`);
  }
  const outcomes = async (email) => (email.startsWith('anna') ? 'failed' : 'sent');
  const days = [];
  for (const now of [NOW, '2026-12-21T06:00:00.000Z']) {
    await write(db, 'DELETE FROM mail_sends');
    await fill(db, 'mail_sends', 39, now);
    days.push((await run(db, { today: now.slice(0, 10), now, outcomes })).to);
  }
  assert.deepEqual(days, [['anna'], ['berit']]);
});

test('(UT7) alla påminnelser går före rapporterna', async (t) => {
  const db = await open(t);
  for (const id of ['anna', 'berit']) {
    await account(db, id);
    await bill(db, id, `${id}s räkning`, { dueOn: '2026-12-03' });
    await item(db, id, `${id}s lön`);
  }
  await fill(db, 'mail_sends', 38, NOW);
  const { mails, result } = await run(db, { today: '2026-12-02' });
  assert.deepEqual(mails.map(({ kind, to }) => [kind, to]), [['påminnelse', 'anna@example.se'], ['påminnelse', 'berit@example.se']]);
  assert.equal(result.stopped, true);
});

test('(UT8) två konton: vart och ett får bara sina uppgifter, och ett misslyckat mejl rör bara sitt konto', async (t) => {
  const db = await open(t);
  // Samma id på avtalets serie och samma rapportnyckel i båda kontona.
  for (const [id, amountOre] of [['anna', 700100], ['berit', 40200]]) {
    await account(db, id);
    await bill(db, id, `${id}s räkning`, { dueOn: '2026-12-03', amountOre });
    await item(db, id, `${id}s lön`, { amountOre });
    await insert(db, 'templates', {
      id: `t-${id}`, user_id: id, series_id: 'delad', kind: 'expense', name: `${id}s avtal`, amount_ore: 100, category: 'mobile', interval: 'monthly',
      start_date: '2026-12-01', from_month: '2026-12', created_at: NOW, binding_until: '2026-12-20'
    });
  }
  const { mails } = await run(db, { today: '2026-12-02', outcomes: async (email) => (email.startsWith('anna') ? 'failed' : 'sent') });
  assert.equal(mails.length, 4);
  for (const { to, text, unsubscribeUrl } of mails) {
    const [own, other, ownAmount, otherAmount] = to.startsWith('anna')
      ? ['anna', 'berit', '7\u00a0001,00', '402,00']
      : ['berit', 'anna', '402,00', '7\u00a0001,00'];
    assert.equal(text.includes(ownAmount) && text.includes(`key-${own}`), true, text);
    assert.equal(text.includes(other) || text.includes(otherAmount) || unsubscribeUrl.includes(other), false, text);
  }
  assert.deepEqual([await lastMailed(db, 'anna'), await lastMailed(db, 'berit')], [NOW, NOW]);
  const berits = ['berit bill:item:berits räkning:2026-12-03', 'berit binding:delad:2026-12-20', 'berit report:2026-11'];
  assert.deepEqual(await itemKeys(db), berits);
  // Annas nycklar släpps, och Berits lika nycklar står kvar.
  assert.deepEqual((await run(db, { today: '2026-12-02', outcomes: 'failed' })).to, ['anna', 'anna']);
  assert.deepEqual(await itemKeys(db), berits);
  assert.deepEqual((await run(db, { today: '2026-12-02' })).to, ['anna', 'anna']);
});

test('utan appens adress skickas och skrivs inget', async (t) => {
  const db = await open(t);
  await account(db, 'anna');
  await bill(db, 'anna', 'El');
  setEnv(t, { NODE_ENV: 'production', APP_URL: undefined });
  const closed = { run: () => assert.fail('databasen lästes'), transaction: () => assert.fail('databasen lästes') };
  await assert.rejects(() => run(closed), (error) => (
    error instanceof DatabaseError && error.message === 'Servern saknar sin adress. Kontakta den som driftar appen.'
  ));
});

test('(UT13) runDailyMailings importeras bara av mailing-job.js, och jobbet startas bara av sin väg', async () => {
  const root = new URL('../src/', import.meta.url);
  const found = [];
  const starts = [];
  for (const name of await fs.readdir(root, { recursive: true })) {
    if (name.endsWith('.js')) {
      const source = await fs.readFile(new URL(name.replaceAll('\\', '/'), root), 'utf8');
      for (const line of source.split(/\r?\n/).filter((row) => !row.trimStart().startsWith('//'))) {
        if (/runDailyMailings|mailings\.js/.test(line)) {
          found.push(`${name.replaceAll('\\', '/')}: ${line}`);
        }
        if (/runMailingJob|createMailingJob/.test(line)) {
          starts.push(`${name.replaceAll('\\', '/')}: ${line.trim()}`);
        }
      }
    }
  }
  assert.deepEqual(found.sort(), [
    "server/db.js: import { MAILINGS_STEP } from './migration-mailings.js';",
    'server/mailing-job.js: export function createMailingJob({ run = runDailyMailings } = {}) {',
    "server/mailing-job.js: import { runDailyMailings } from './mailings.js';",
    'server/mailings.js: export async function runDailyMailings(db, {'
  ]);
  assert.deepEqual(starts.sort(), [
    "server/api.js: import { areMailingsDelayed, isMailingOn, matchesJobKey, runMailingJob } from './mailing-job.js';",
    'server/api.js: status = await runMailingJob(getDatabase(), { now });',
    'server/mailing-job.js: export const runMailingJob = createMailingJob();',
    'server/mailing-job.js: export function createMailingJob({ run = runDailyMailings } = {}) {'
  ]);
});
