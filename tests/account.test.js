import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';

import {
  ACCOUNT_CODE_LIMITS,
  confirmEmailChange,
  deleteAccount,
  logOutEverywhere,
  requestDeleteCode,
  requestEmailChange
} from '../src/server/account.js';
import { authenticate, logIn, requestCode, requestPasswordReset, resetPassword } from '../src/server/auth.js';
import { DatabaseError, MEMORY_PATH, openDatabase, readRows, write } from '../src/server/db.js';
import { TEST_PASSWORD, signIn } from './helpers/account.js';

// ARKITEKTUR.md, "Etapp 1", "Kontots koder". (KO1)-(KO5).

const NOW = '2026-12-28T10:00:00.000Z';
const TODAY = '2026-12-28';
const IP = '198.51.100.7';
const ANNA = 'anna@example.se';
const BERIT = 'berit@example.se';
const NEW = 'ny@example.se';
const CODE = '123456';
const NEW_CODE = '654321';
const WRONG = '000000';
const FORGOTTEN = 'borttagen';
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const GONE = { status: 410, message: 'Koden gäller inte längre. Börja om.' };
const EXPIRED = { status: 400, message: 'Tiden har gått ut. Klicka på Börja om.' };
const EXHAUSTED = { status: 400, message: 'För många felaktiga försök. Klicka på Börja om.' };
const TOO_MANY = { status: 429, message: 'För många koder har skickats. Vänta en stund och försök igen.' };
const MAIL_FAILED = {
  status: 502,
  message: 'Det gick inte att skicka mejlet. Försök igen om en stund. Har du fått en kod gäller den inte.'
};
const NOT_LOGGED_IN = { status: 401, message: 'Du är inte inloggad.' };
const FORMAT_TEXT = 'Koden består av sex siffror.';
const WRONG_TEXT = 'Fel kod. Kontrollera koden i mejlet och försök igen.';

function at(ms) {
  return new Date(Date.parse(NOW) + ms).toISOString();
}

function onFields(message, ...fields) {
  return { status: 400, message, errors: fields.map((field) => ({ field, message })) };
}

async function openAccounts(t, ...emails) {
  const db = await openDatabase(MEMORY_PATH);
  t.after(() => db.close());
  const accounts = [];
  for (const email of emails) {
    accounts.push(await createAccount(db, email));
  }
  return [db, ...accounts];
}

// Varje kontos första session, som hjälparna nedan använder.
const SESSIONS = new Map();

async function createAccount(db, email, now = NOW) {
  const { token } = await signIn(db, { email, now, today: TODAY });
  const { userId } = await authenticate(db, { token, now });
  SESSIONS.set(userId, token);
  return { session: token, id: userId };
}

const sent = async () => 'sent';

function askDelete(db, userId, options = {}) {
  return requestDeleteCode(db, { userId, sessionToken: SESSIONS.get(userId), password: TEST_PASSWORD, ip: IP, now: NOW, makeCode: () => CODE, send: sent, ...options });
}

function askChange(db, userId, options = {}) {
  const codes = [CODE, NEW_CODE];
  return requestEmailChange(db, {
    userId, sessionToken: SESSIONS.get(userId), email: NEW, ip: IP, now: NOW, makeCode: () => codes.shift(), sendOld: sent, sendNew: sent, sendTaken: sent, ...options
  });
}

async function tokenOf(answer) {
  const { status, token } = await answer;
  assert.equal(status, 202);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  return token;
}

function remove(db, userId, token, options = {}) {
  return deleteAccount(db, { userId, sessionToken: SESSIONS.get(userId), token, code: CODE, now: NOW, ...options });
}

function change(db, userId, token, options = {}) {
  return confirmEmailChange(db, { userId, sessionToken: SESSIONS.get(userId), token, oldCode: CODE, newCode: NEW_CODE, now: NOW, ...options });
}

async function rows(db, table) {
  return readRows(db, `SELECT * FROM ${table}`);
}

async function tableNames(db) {
  const found = await readRows(db, 'SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY table_name');
  return found.map((row) => row.table_name);
}

async function snapshot(db) {
  const data = {};
  for (const table of await tableNames(db)) {
    data[table] = (await rows(db, table)).map((row) => JSON.stringify(row)).sort();
  }
  return data;
}

// Skickar varje sats vidare till databasen och sparar den. before körs före satsen.
function recorded(db, before = async () => undefined) {
  const statements = [];
  return {
    statements,
    db: {
      run: async (sql, params) => {
        const text = sql.replace(/\s+/g, ' ').trim();
        await before(text);
        statements.push(text);
        return db.run(sql, params);
      },
      transaction: async (work) => {
        statements.push('BEGIN');
        const value = await db.transaction(work);
        statements.push('COMMIT');
        return value;
      }
    }
  };
}

function inOrder(statements, patterns) {
  let from = 0;
  for (const pattern of patterns) {
    const index = statements.findIndex((text, i) => i >= from && pattern.test(text));
    assert.notEqual(index, -1, `${pattern} saknas efter sats ${from}:\n${statements.join('\n')}`);
    from = index + 1;
  }
}

const LOCK = /^SELECT pg_advisory_xact_lock/;
const LOCK_USER = /^SELECT .* FROM users WHERE id = \? FOR UPDATE$/;

// ---------------------------------------------------------------------------
// (KO1) bindningen till konto, ändamål och token
// ---------------------------------------------------------------------------

test('(KO1) de sparade hasharna är sha256 av ändamål, konto, token och kod', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA);
  const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
  const forDelete = await tokenOf(askDelete(db, anna.id));
  const forChange = await tokenOf(askChange(db, anna.id));
  const saved = await readRows(db, 'SELECT * FROM account_codes ORDER BY purpose');
  assert.deepEqual(saved.map(({ id, ...row }) => row), [
    {
      user_id: anna.id, purpose: 'delete', token_hash: sha(forDelete), code_hash: sha(`delete:${anna.id}:${forDelete}:${CODE}`),
      new_email: null, new_code_hash: null, attempts: 0, created_at: NOW, expires_at: at(15 * MINUTE), used_at: null
    },
    {
      user_id: anna.id, purpose: 'email', token_hash: sha(forChange), code_hash: sha(`email:${anna.id}:${forChange}:${CODE}`),
      new_email: NEW, new_code_hash: sha(`email-new:${anna.id}:${forChange}:${NEW_CODE}`), attempts: 0,
      created_at: NOW, expires_at: at(15 * MINUTE), used_at: null
    }
  ]);
  const requests = await readRows(db, 'SELECT purpose, account_ref, email, request_ip, created_at FROM mail_requests ORDER BY purpose');
  assert.deepEqual(requests, [
    { purpose: 'delete', account_ref: anna.id, email: ANNA, request_ip: IP, created_at: NOW },
    { purpose: 'email', account_ref: anna.id, email: NEW, request_ip: IP, created_at: NOW }
  ]);
});

test('(KO1) en kod gäller bara för sitt konto och sitt ändamål, och ett nekat anrop ändrar inget', async (t) => {
  const [db, anna, berit] = await openAccounts(t, ANNA, BERIT);
  const same = { makeCode: () => CODE };
  const annaDelete = await tokenOf(askDelete(db, anna.id));
  const annaChange = await tokenOf(askChange(db, anna.id, same));
  const beritDelete = await tokenOf(askDelete(db, berit.id));
  const beritChange = await tokenOf(askChange(db, berit.id, { ...same, email: 'berits-nya@example.se' }));
  const register = await tokenOf(requestCode(db, { email: NEW, password: TEST_PASSWORD, ip: IP, now: NOW, makeCode: () => CODE, send: sent }));
  const before = await snapshot(db);
  const both = { newCode: CODE };
  for (const [name, answer] of [
    ['bytets token raderar', () => remove(db, anna.id, annaChange)],
    ['raderingens token byter', () => change(db, anna.id, annaDelete, both)],
    ['Annas token i Berits session raderar', () => remove(db, berit.id, annaDelete)],
    ['Annas token i Berits session byter', () => change(db, berit.id, annaChange, both)],
    ['Berits token i Annas session raderar', () => remove(db, anna.id, beritDelete)],
    ['Berits token i Annas session byter', () => change(db, anna.id, beritChange, both)],
    ['en registreringskod raderar', () => remove(db, anna.id, register)],
    ['en registreringskod byter', () => change(db, anna.id, register, both)],
    ['ett okänt token', () => remove(db, anna.id, 'okänt')],
    ['inget token', () => remove(db, anna.id, undefined)],
    ['ett för långt token', () => change(db, anna.id, 'x'.repeat(201), both)]
  ]) {
    assert.deepEqual(await answer(), GONE, name);
    assert.deepEqual(await snapshot(db), before, name);
  }
});

test('(KO1) de två koderna för ett byte går inte att skriva i varandras fält', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA);
  const token = await tokenOf(askChange(db, anna.id));
  assert.deepEqual(await change(db, anna.id, token, { oldCode: NEW_CODE, newCode: CODE }), onFields(WRONG_TEXT, 'oldCode', 'newCode'));
  assert.equal((await rows(db, 'users'))[0].email, ANNA);
});

// ---------------------------------------------------------------------------
// (KO2) radera kontot
// ---------------------------------------------------------------------------

test('(KO2) begäran kräver lösenordet: fel räknas och ger 429 efter tio, också med rätt lösenord', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA);
  const wrong = onFields('Lösenordet stämmer inte.', 'password');
  const mails = [];
  const send = async (...args) => {
    mails.push(args);
    return 'sent';
  };
  for (const password of [undefined, '', 42, 'x'.repeat(401)]) {
    assert.deepEqual(await askDelete(db, anna.id, { password, send }), wrong, String(password).slice(0, 10));
  }
  assert.equal((await rows(db, 'login_attempts')).length, 0, 'inget lösenord prövades');
  for (let i = 0; i < 10; i += 1) {
    assert.deepEqual(await askDelete(db, anna.id, { password: 'fel lösenord här', send }), wrong);
  }
  const attempts = await readRows(db, 'SELECT email, request_ip, created_at, succeeded FROM login_attempts');
  assert.equal(attempts.length, 10);
  assert.deepEqual(attempts[0], { email: ANNA, request_ip: IP, created_at: NOW, succeeded: 0 });
  const locked = { status: 429, message: 'För många felaktiga lösenord. Vänta en kvart och försök igen.' };
  assert.deepEqual(await askDelete(db, anna.id, { send }), locked);
  assert.deepEqual(await askDelete(db, anna.id, { send, ip: '10.0.0.1' }), locked, 'per adress');
  assert.deepEqual(await askDelete(db, anna.id, { send, now: at(15 * MINUTE) }), locked, 'precis en kvart');
  assert.deepEqual(mails, []);
  assert.equal((await askDelete(db, anna.id, { send, now: at(15 * MINUTE + 1) })).status, 202);
  assert.deepEqual(mails, [[ANNA, CODE]]);
  assert.equal((await rows(db, 'login_attempts')).length, 10, 'ett rätt lösenord räknas inte');
});

test('(FF1) trettio fel samtidigt: tio prövas och tjugo nekas', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA);
  const answers = await Promise.all(Array.from({ length: 30 }, () => askDelete(db, anna.id, { password: 'fel lösenord här' })));
  assert.deepEqual(answers.map(({ status }) => status).sort(), [...Array(10).fill(400), ...Array(20).fill(429)]);
  assert.equal((await rows(db, 'login_attempts')).length, 10);
});

test('(FF1) försöket räknas i en egen transaktion före prövningen, och ett rätt lösenord lämnar ingen rad', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA);
  const spy = recorded(db);
  assert.equal((await askDelete(spy.db, anna.id)).status, 202);
  assert.deepEqual(await rows(db, 'login_attempts'), []);
  const begin = spy.statements.indexOf('BEGIN');
  assert.match(spy.statements[begin + 1], LOCK);
  const end = spy.statements.indexOf('COMMIT');
  assert.match(spy.statements[end - 1], /^INSERT INTO login_attempts/);
  const removed = spy.statements.indexOf('DELETE FROM login_attempts WHERE id = ?');
  assert.equal(removed > end && removed < spy.statements.lastIndexOf('BEGIN'), true);
});

test('(KO2) femtio fel från samma IP-adress spärrar också ett annat konto', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA);
  for (let i = 0; i < 50; i += 1) {
    if (i === 49) {
      assert.equal((await askDelete(db, anna.id)).status, 202);
    }
    await write(db, 'INSERT INTO login_attempts (id, email, request_ip, created_at, succeeded) VALUES (?, ?, ?, ?, 0)', [`f${i}`, `x${i}@example.se`, IP, NOW]);
  }
  assert.equal((await askDelete(db, anna.id)).status, 429);
  assert.equal((await askDelete(db, anna.id, { ip: '10.0.0.1' })).status, 202);
});

// Samma prövning av försök och tid för de två bekräftelserna.
const CONFIRMATIONS = [
  { name: 'raderingen', ask: askDelete, confirm: remove, good: {}, bad: { code: WRONG }, badFields: ['code'], ok: 204 },
  { name: 'bytet', ask: askChange, confirm: change, good: {}, bad: { oldCode: WRONG, newCode: WRONG }, badFields: ['oldCode', 'newCode'], ok: 200 }
];

for (const { name, ask, confirm, good, bad, badFields, ok } of CONFIRMATIONS) {
  test(`(KO2) ${name}: fel form räknas inte, fyra fel ger fältets text, det femte slut, och rätt på femte godtas`, async (t) => {
    const [db, anna] = await openAccounts(t, ANNA);
    let token = await tokenOf(ask(db, anna.id));
    for (const value of [undefined, '', '12345', '1234567', 'abcdef', 123456, `${CODE}${' '.repeat(50)}`]) {
      const given = Object.fromEntries(badFields.map((field) => [field, value]));
      assert.deepEqual(await confirm(db, anna.id, token, given), onFields(FORMAT_TEXT, ...badFields), String(value));
    }
    assert.equal((await rows(db, 'account_codes'))[0].attempts, 0);
    for (let i = 0; i < 4; i += 1) {
      assert.deepEqual(await confirm(db, anna.id, token, bad), onFields(WRONG_TEXT, ...badFields));
    }
    assert.deepEqual(await confirm(db, anna.id, token, bad), EXHAUSTED);
    assert.deepEqual(await confirm(db, anna.id, token, good), EXHAUSTED);
    assert.equal((await rows(db, 'users')).length, 1);

    token = await tokenOf(ask(db, anna.id));
    for (let i = 0; i < 4; i += 1) {
      await confirm(db, anna.id, token, bad);
    }
    assert.equal((await confirm(db, anna.id, token, good)).status, ok);
  });

  test(`(KO2) ${name}: koden gäller en millisekund före en kvart, och går ut på kvarten`, async (t) => {
    const [db, anna] = await openAccounts(t, ANNA);
    const token = await tokenOf(ask(db, anna.id));
    assert.deepEqual(await confirm(db, anna.id, token, { ...good, now: at(15 * MINUTE) }), EXPIRED);
    assert.equal((await confirm(db, anna.id, token, { ...good, now: at(15 * MINUTE - 1) })).status, ok);
  });

  test(`(KO2) ${name}: tio parallella felaktiga anrop räknas som fem försök`, async (t) => {
    const [db, anna] = await openAccounts(t, ANNA);
    const token = await tokenOf(ask(db, anna.id));
    const answers = await Promise.all(Array.from({ length: 10 }, () => confirm(db, anna.id, token, bad)));
    assert.equal(answers.filter(({ errors }) => errors !== undefined).length, 4);
    assert.equal((await rows(db, 'account_codes'))[0].attempts, 5);
  });

  test(`(KO2) ${name}: en använd kod ger 410, också när ett annat anrop använder den före transaktionen`, async (t) => {
    const [db, anna] = await openAccounts(t, ANNA);
    const token = await tokenOf(ask(db, anna.id));
    const between = recorded(db, async (text) => {
      if (LOCK.test(text)) {
        await db.run('UPDATE account_codes SET used_at = ?', [NOW]);
      }
    });
    assert.deepEqual(await confirm(between.db, anna.id, token, good), GONE);
    assert.deepEqual((await rows(db, 'users')).map((row) => row.email), [ANNA]);
    assert.notEqual(await authenticate(db, { token: anna.session, now: NOW }), null);
    assert.deepEqual(await confirm(db, anna.id, token, good), GONE);
    assert.deepEqual(await confirm(db, anna.id, token, bad), GONE);
  });

  test(`(KO2) ${name}: ett nytt lösenord gör koden ogiltig`, async (t) => {
    const [db, anna] = await openAccounts(t, ANNA);
    const token = await tokenOf(ask(db, anna.id));
    const { token: sessionToken } = await resetWithLink(db, await linkTo(db, ANNA));
    assert.deepEqual(await confirm(db, anna.id, token, good), NOT_LOGGED_IN);
    assert.deepEqual(await confirm(db, anna.id, token, { ...good, sessionToken }), GONE);
  });

  for (const [what, sql] of [['lösenordet', "UPDATE users SET password_hash = 'ny'"], ['adressen', "UPDATE users SET email = 'annan@example.se'"]]) {
    test(`(KO2) begäran om kod för ${name}: byts ${what} före transaktionen nekas den utan mejl`, async (t) => {
      const [db, anna] = await openAccounts(t, ANNA);
      const between = recorded(db, async (text) => {
        if (LOCK.test(text)) {
          await db.run(sql, []);
        }
      });
      const mail = async () => assert.fail('ett mejl skickades');
      assert.deepEqual(await ask(between.db, anna.id, { send: mail, sendOld: mail, sendNew: mail, sendTaken: mail }), GONE);
      assert.deepEqual([(await rows(db, 'account_codes')).length, (await rows(db, 'mail_requests')).length], [0, 0]);
    });
  }

  test(`(KO2) begäran om kod för ${name}: tas kontot bort före transaktionen, eller finns det inte, blir det 401`, async (t) => {
    const [db, anna] = await openAccounts(t, ANNA);
    assert.deepEqual(await ask(db, 'finns-inte'), NOT_LOGGED_IN);
    const between = recorded(db, async (text) => {
      if (LOCK.test(text)) {
        await db.run('DELETE FROM users', []);
      }
    });
    assert.deepEqual(await ask(between.db, anna.id), NOT_LOGGED_IN);
  });

  test(`(KO5) ${name}: låset är transaktionens första sats, kontot låses före övriga rader, och mejlen skickas efter den`, async (t) => {
    const [db, anna] = await openAccounts(t, ANNA);
    const spy = recorded(db);
    const mail = async () => {
      spy.statements.push('MEJL');
      return 'sent';
    };
    const token = await tokenOf(ask(spy.db, anna.id, { send: mail, sendOld: mail, sendNew: mail }));
    // Före den här transaktionen räknar en egen lösenordsförsöket, när ett krävs.
    const begin = spy.statements.lastIndexOf('BEGIN');
    assert.match(spy.statements[begin + 1], LOCK);
    assert.match(spy.statements[begin + 2], LOCK_USER);
    assert.equal(spy.statements.indexOf('MEJL') > spy.statements.lastIndexOf('COMMIT'), true);

    spy.statements.length = 0;
    assert.equal((await confirm(spy.db, anna.id, token, good)).status, ok);
    const start = spy.statements.indexOf('BEGIN');
    assert.match(spy.statements[start + 1], LOCK);
    assert.match(spy.statements[start + 2], LOCK_USER);
    assert.match(spy.statements[start + 3], /^SELECT id FROM sessions .* FOR SHARE$/);
    assert.match(spy.statements[start + 4], /^UPDATE account_codes SET used_at = \? WHERE id = \?/);
    inOrder(spy.statements.slice(start), [/^DELETE FROM login_attempts/, /^UPDATE login_codes/, /^UPDATE mail_requests SET email/, /^(UPDATE|DELETE FROM) users/]);
  });
}

async function linkTo(db, email, now = NOW) {
  let link;
  const { finish } = await requestPasswordReset(db, {
    email,
    ip: '10.9.9.9',
    now,
    appUrl: 'https://exempel.test',
    send: async (_, sentLink) => {
      link = sentLink;
      return 'sent';
    }
  });
  await finish();
  return new URL(link).searchParams.get('aterstall');
}

async function resetWithLink(db, token, now = NOW) {
  const answer = await resetPassword(db, { token, password: 'ett helt nytt lösenord', now });
  assert.equal(answer.status, 204, JSON.stringify(answer));
  return answer;
}

// Rader i varje tabell som bär en adress eller ett konto, för både Anna och Berit.
async function useEverything(db, account, email) {
  await logIn(db, { email, password: 'fel lösenord här', ip: IP, now: NOW });
  await logIn(db, { email, password: TEST_PASSWORD, ip: IP, now: NOW });
  await requestCode(db, { email, password: TEST_PASSWORD, ip: `10.1.0.${email.length}`, now: NOW, appUrl: 'x', send: sent, sendExists: sent });
  await linkTo(db, email);
  await write(db, 'INSERT INTO goals (id, user_id, name, target_ore, created_at) VALUES (?, ?, ?, 100, ?)', [`goal-${email}`, account.id, 'Resa', NOW]);
}

test('(KO2) en radering tar bort kontot och varje spår av det, och rör inte ett annat konto', async (t) => {
  const [db, anna, berit] = await openAccounts(t, ANNA, BERIT);
  await useEverything(db, anna, ANNA);
  await useEverything(db, berit, BERIT);
  await tokenOf(askChange(db, anna.id, { email: 'annas-nya@example.se' }));
  await tokenOf(askChange(db, berit.id, { email: ANNA }));
  await tokenOf(askDelete(db, berit.id));
  const token = await tokenOf(askDelete(db, anna.id));
  const before = await snapshot(db);

  assert.deepEqual(await remove(db, anna.id, token), { status: 204 });
  const after = await snapshot(db);
  const found = [];
  for (const table of await tableNames(db)) {
    for (const row of await rows(db, table)) {
      for (const [column, value] of Object.entries(row)) {
        if (value === anna.id || value === ANNA || value === 'annas-nya@example.se') {
          found.push([table, row.purpose, column, value]);
        }
      }
    }
  }
  assert.deepEqual(found.sort(), [
    ['account_codes', 'email', 'new_email', ANNA],
    ['mail_requests', 'email', 'email', ANNA],
    ['mail_requests', 'email', 'email', 'annas-nya@example.se']
  ]);
  for (const table of Object.keys(before)) {
    const others = before[table].filter((row) => !row.includes(anna.id) && !(row.includes(ANNA) && !row.includes(berit.id)));
    for (const row of others) {
      assert.equal(after[table].includes(row), true, `${table}: ${row}`);
    }
    if (table !== 'mail_requests' && table !== 'login_codes') {
      assert.equal(after[table].length, others.length, table);
    }
  }

  // Raderna som taken räknar står kvar, men utan adress, konto och lösenord.
  const count = async (table) => (await rows(db, table)).length;
  assert.deepEqual([await count('mail_requests'), await count('login_codes')], [before.mail_requests.length, before.login_codes.length]);
  const forgotten = await readRows(db, 'SELECT password_hash, password_salt, used_at IS NULL AS unused FROM login_codes WHERE email = ?', [FORGOTTEN]);
  assert.equal(forgotten.length, 2);
  for (const row of forgotten) {
    assert.deepEqual(row, { password_hash: '', password_salt: '', unused: false });
  }
  const purposes = await readRows(db, 'SELECT purpose, account_ref FROM mail_requests WHERE email = ? ORDER BY purpose', [FORGOTTEN]);
  assert.deepEqual(purposes, [{ purpose: 'delete', account_ref: null }, { purpose: 'reset', account_ref: null }]);
  assert.equal(await authenticate(db, { token: anna.session, now: NOW }), null);
  assert.notEqual(await authenticate(db, { token: berit.session, now: NOW }), null);
});

// ---------------------------------------------------------------------------
// (KO3) och (KO4) byta adress
// ---------------------------------------------------------------------------

test('(KO3) båda koderna krävs, och felet står vid sitt fält', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA);
  const token = await tokenOf(askChange(db, anna.id));
  const before = await rows(db, 'users');
  assert.deepEqual(await change(db, anna.id, token, { newCode: '' }), onFields(FORMAT_TEXT, 'newCode'));
  assert.deepEqual(await change(db, anna.id, token, { oldCode: '' }), onFields(FORMAT_TEXT, 'oldCode'));
  assert.deepEqual(await change(db, anna.id, token, { newCode: WRONG }), onFields(WRONG_TEXT, 'newCode'));
  assert.deepEqual(await change(db, anna.id, token, { oldCode: WRONG }), onFields(WRONG_TEXT, 'oldCode'));
  assert.deepEqual(await rows(db, 'users'), before);
});

test('(KO3) ogiltig och egen adress nekas vid fältet utan mejl', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA);
  const mail = async () => assert.fail('ett mejl skickades');
  const silent = { sendOld: mail, sendNew: mail, sendTaken: mail };
  for (const email of [undefined, '', 'x', 42]) {
    assert.deepEqual(await askChange(db, anna.id, { email, ...silent }), onFields('Ange en giltig e-postadress.', 'email'), String(email));
  }
  assert.deepEqual(await askChange(db, anna.id, { email: ' ANNA@example.se ', ...silent }), onFields('Det är redan din adress.', 'email'));
  assert.equal((await rows(db, 'mail_requests')).length, 0);
});

test('(KO3) ett byte flyttar inloggningen, stänger allt gammalt och rör inte ett annat konto', async (t) => {
  const [db, anna, berit] = await openAccounts(t, ANNA, BERIT);
  await useEverything(db, anna, ANNA);
  await useEverything(db, berit, BERIT);
  const annasLink = await linkTo(db, ANNA);
  const beritsLink = await linkTo(db, BERIT);
  const beritsCode = await tokenOf(askDelete(db, berit.id));
  const waitingDelete = await tokenOf(askDelete(db, anna.id));
  const waitingChange = await tokenOf(askChange(db, anna.id, { email: 'tredje@example.se' }));
  const token = await tokenOf(askChange(db, anna.id, { email: ' Ny@Example.se ' }));

  const answer = await change(db, anna.id, token);
  assert.deepEqual({ ...answer, token: null }, { status: 200, email: NEW, previousEmail: ANNA, token: null });
  assert.deepEqual(await authenticate(db, { token: answer.token, now: NOW }), { userId: anna.id, email: NEW });
  assert.equal(await authenticate(db, { token: anna.session, now: NOW }), null, 'den gamla sessionen');
  assert.equal((await logIn(db, { email: NEW, password: TEST_PASSWORD, ip: IP, now: NOW })).status, 204);
  assert.equal((await logIn(db, { email: ANNA, password: TEST_PASSWORD, ip: IP, now: NOW })).status, 401);
  assert.equal((await resetPassword(db, { token: annasLink, password: 'ett helt nytt lösenord', now: NOW })).status, 400, 'länken i den gamla inkorgen');
  assert.deepEqual(await remove(db, anna.id, waitingDelete), NOT_LOGGED_IN);
  assert.deepEqual(await remove(db, anna.id, waitingDelete, { sessionToken: answer.token }), GONE);
  assert.deepEqual(await change(db, anna.id, waitingChange, { sessionToken: answer.token }), GONE);

  // Försöket i raden före är det enda med den gamla adressen.
  const old = await readRows(db, 'SELECT succeeded FROM login_attempts WHERE email = ?', [ANNA]);
  assert.deepEqual(old, [{ succeeded: 0 }]);
  for (const table of ['login_codes', 'mail_requests']) {
    assert.deepEqual(await readRows(db, `SELECT id FROM ${table} WHERE email = ?`, [ANNA]), [], table);
  }
  // Kontots tak gäller också efter bytet.
  assert.equal((await readRows(db, 'SELECT id FROM mail_requests WHERE account_ref = ?', [anna.id])).length, 3);

  assert.notEqual(await authenticate(db, { token: berit.session, now: NOW }), null);
  assert.equal((await readRows(db, 'SELECT id FROM login_attempts WHERE email = ?', [BERIT])).length, 2);
  assert.equal((await remove(db, berit.id, beritsCode, { code: WRONG })).message, WRONG_TEXT, 'Berits kod gäller');
  await resetWithLink(db, beritsLink);
});

test('(KO3) satserna i bytet: adressen glöms före ändringen av kontot, och resten kommer efter', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA);
  const token = await tokenOf(askChange(db, anna.id));
  const spy = recorded(db);
  assert.equal((await change(spy.db, anna.id, token)).status, 200);
  assert.deepEqual(spy.statements.slice(2).map((text) => text.split(' ').slice(0, 3).join(' ')), [
    'BEGIN', 'SELECT pg_advisory_xact_lock(?)', 'SELECT email FROM', 'SELECT id FROM', 'UPDATE account_codes SET', 'DELETE FROM login_attempts',
    'UPDATE login_codes SET', 'UPDATE mail_requests SET', 'UPDATE users SET', 'UPDATE account_codes SET', 'UPDATE password_resets SET',
    'UPDATE sessions SET', 'INSERT INTO sessions', 'COMMIT'
  ]);
});

test('(KO4) en upptagen adress ger samma svar och lika många mejl för varje utfall, och bara dess ägare får veta det', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA, BERIT);
  let hour = 0;
  for (const outcome of ['sent', 'unknown', 'failed']) {
    const answers = [];
    for (const email of [NEW, BERIT]) {
      const mails = [];
      const post = (kind) => async (...args) => {
        mails.push([kind, ...args]);
        return kind === 'old' ? 'sent' : outcome;
      };
      hour += 1;
      const { token, ...answer } = await askChange(db, anna.id, {
        email, now: at(hour * HOUR), sendOld: post('old'), sendNew: post('new'), sendTaken: post('taken')
      });
      answers.push({ answer, hasToken: typeof token, count: mails.length });
      assert.deepEqual(mails, [['old', ANNA, CODE], email === BERIT ? ['taken', BERIT] : ['new', NEW, NEW_CODE]]);
    }
    assert.deepEqual(answers[1], answers[0], outcome);
    assert.deepEqual(answers[0].answer, {
      sent: { status: 202 }, unknown: { status: 202, uncertain: true }, failed: MAIL_FAILED
    }[outcome]);
  }
  assert.equal((await rows(db, 'account_codes')).length, 4, 'raden tas bort när ett mejl misslyckas');
  assert.equal((await rows(db, 'mail_requests')).length, 6, 'men begäran räknas');
});

test('(KO4) misslyckas bara mejlet till den gamla adressen gäller inte heller den nya koden', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA);
  assert.deepEqual(await askChange(db, anna.id, { sendOld: async () => 'failed' }), MAIL_FAILED);
  assert.deepEqual(await askDelete(db, anna.id, { send: async () => 'failed' }), MAIL_FAILED);
  assert.deepEqual(await rows(db, 'account_codes'), []);
});

test('(KO4) får adressen ett konto före bekräftelsen ger den 410 och allt är orört', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA);
  const token = await tokenOf(askChange(db, anna.id));
  await createAccount(db, NEW);
  const before = await snapshot(db);
  assert.deepEqual(await change(db, anna.id, token), GONE);
  const after = await snapshot(db);
  // Bara försöket är räknat.
  assert.equal((await rows(db, 'account_codes'))[0].attempts, 1);
  assert.deepEqual({ ...after, account_codes: null }, { ...before, account_codes: null });
  assert.notEqual(await authenticate(db, { token: anna.session, now: NOW }), null);
});

test('(KO4) ett annat fel än en upptagen adress kastas vidare', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA);
  const token = await tokenOf(askChange(db, anna.id));
  const [{ id }] = await rows(db, 'sessions');
  await assert.rejects(() => change(db, anna.id, token, { makeId: () => id }), DatabaseError);
  const broken = new Error('avbruten');
  const between = recorded(db, async (text) => {
    if (text.startsWith('UPDATE users')) {
      throw broken;
    }
  });
  await assert.rejects(() => change(between.db, anna.id, token), (error) => error instanceof DatabaseError && error.cause === broken);
  assert.equal((await rows(db, 'users'))[0].email, ANNA);
});

test('(KO4) av två byten på samma konto, och av två konton till samma adress, går ett igenom', async (t) => {
  const [db, anna, berit] = await openAccounts(t, ANNA, BERIT);
  const first = await tokenOf(askChange(db, anna.id, { email: 'ett@example.se' }));
  const second = await tokenOf(askChange(db, anna.id, { email: 'två@example.se' }));
  const same = await Promise.all([change(db, anna.id, first), change(db, anna.id, second)]);
  // Det första bytet återkallade sessionen som det andra kom från.
  assert.deepEqual(same.map(({ status }) => status).sort(), [200, 401]);
  SESSIONS.set(anna.id, same.find(({ status }) => status === 200).token);

  const annas = await tokenOf(askChange(db, anna.id));
  const berits = await tokenOf(askChange(db, berit.id));
  const race = await Promise.all([change(db, anna.id, annas), change(db, berit.id, berits)]);
  assert.deepEqual(race.map(({ status }) => status).sort(), [200, 410]);
  assert.equal((await rows(db, 'users')).filter(({ email }) => email === NEW).length, 1);
});

// ---------------------------------------------------------------------------
// (KO5) taken
// ---------------------------------------------------------------------------

const OTHER_IPS = (i) => `10.0.${i}.1`;
const LIMIT_CASES = [
  { name: 'userHour', plan: 5, options: (i) => ({ ip: OTHER_IPS(i), email: `n${i}@example.se` }), window: HOUR, same: true },
  { name: 'userDay', plan: 10, options: (i) => ({ ip: OTHER_IPS(i), email: `n${i}@example.se`, now: at(i * HOUR) }), window: DAY, same: true },
  { name: 'newEmailAndUserHour', plan: 3, options: (i) => ({ ip: OTHER_IPS(i) }), window: HOUR, only: 'email', same: true },
  { name: 'newEmailAndUserDay', plan: 6, options: (i) => ({ ip: OTHER_IPS(i), now: at(i * HOUR) }), window: DAY, only: 'email', same: true },
  { name: 'newEmailAndIpHour', plan: 3, accounts: 3, options: () => ({}), window: HOUR, only: 'email' },
  { name: 'newEmailAndIpDay', plan: 6, accounts: 3, options: (i) => ({ now: at(i * HOUR) }), window: DAY, only: 'email' },
  { name: 'newEmailHour', plan: 6, accounts: 3, options: (i) => ({ ip: OTHER_IPS(i) }), window: HOUR, only: 'email' },
  { name: 'ipHour', plan: 10, accounts: 5, options: (i) => ({ email: `n${i}@example.se` }), window: HOUR },
  { name: 'ipDay', plan: 20, accounts: 5, options: (i) => ({ email: `n${i}@example.se`, now: at(i * HOUR / 2) }), window: DAY }
];

for (const { name, plan, accounts = 1, options, window, only, same = false } of LIMIT_CASES) {
  test(`(KO5) ${name}: taket räknar båda ändamålen, nekar nästa begäran utan rad och mejl och släpper den efter fönstret`, async (t) => {
    const [db, ...ids] = await openAccounts(t, ...Array.from({ length: accounts + 1 }, (_, i) => `konto${i}@example.se`));
    const ask = (i, extra) => {
      const { id } = ids[i % accounts];
      return only === 'email' || i % 2 === 0 ? askChange(db, id, { ...options(i), ...extra }) : askDelete(db, id, { ...options(i), ...extra });
    };
    for (let i = 0; i < plan; i += 1) {
      await tokenOf(ask(i));
    }
    const mail = async () => assert.fail('ett mejl skickades');
    // Ett konto som inte har begärt något når bara taken per adress och per IP.
    const last = same ? ids[0].id : ids[accounts].id;
    const next = { ...options(plan), sendOld: mail, sendNew: mail, sendTaken: mail };
    const codes = (await rows(db, 'account_codes')).length;
    assert.deepEqual(await askChange(db, last, { ...next, now: at(window) }), TOO_MANY);
    assert.equal((await rows(db, 'mail_requests')).length, plan);
    assert.equal((await rows(db, 'account_codes')).length, codes);
    await tokenOf(askChange(db, last, { ...options(plan), now: at(window + 1) }));
  });
}

test('(KO5) taken är de som specen anger', () => {
  assert.deepEqual({ ...ACCOUNT_CODE_LIMITS }, {
    userHour: 5, userDay: 10, ipHour: 10, ipDay: 20,
    newEmailAndUserHour: 3, newEmailAndUserDay: 6, newEmailAndIpHour: 3, newEmailAndIpDay: 6, newEmailHour: 6
  });
});

test('(KO5) en radering räknas inte mot den egna adressens tak som ny adress, och glömt lösenord räknas inte alls', async (t) => {
  const [db, anna, berit] = await openAccounts(t, ANNA, BERIT);
  for (let i = 0; i < 4; i += 1) {
    await tokenOf(askDelete(db, anna.id, { ip: OTHER_IPS(i) }));
  }
  for (let i = 0; i < 3; i += 1) {
    await linkTo(db, ANNA);
  }
  await tokenOf(askChange(db, berit.id, { email: ANNA, ip: '10.9.9.9' }));
});

test('(KO5) koder och begäranden äldre än ett dygn rensas, och de på gränsen står kvar', async (t) => {
  const [db, anna] = await openAccounts(t, ANNA);
  await tokenOf(askDelete(db, anna.id));
  await tokenOf(askDelete(db, anna.id, { now: at(1) }));
  await tokenOf(askDelete(db, anna.id, { now: at(DAY + 1) }));
  for (const table of ['account_codes', 'mail_requests']) {
    assert.deepEqual((await rows(db, table)).map((row) => row.created_at).sort(), [at(1), at(DAY + 1)], table);
  }
});

test('(KO5) konton som skapas, begär ett byte till samma offer och raderas ger aldrig offret fler mejl än taket', async (t) => {
  for (const [name, ipOf, apart, most] of [
    ['en IP-adress, ett konto i timmen', () => IP, HOUR, 6],
    ['många IP-adresser, ett konto i timmen', OTHER_IPS, HOUR, 9],
    ['en IP-adress, alla inom en timme', () => IP, MINUTE, 3],
    ['många IP-adresser, alla inom en timme', OTHER_IPS, MINUTE, 6]
  ]) {
    await t.test(name, async (t2) => {
      const [db] = await openAccounts(t2);
      let mails = 0;
      const count = async () => {
        mails += 1;
        return 'sent';
      };
      // Fem konton räcker för taken per timme; fler når taket per IP-adress.
      const accounts = apart === HOUR ? 9 : 5 + (most > 5 ? 4 : 0);
      for (let i = 0; i < accounts; i += 1) {
        const now = at(i * apart);
        const { id } = await createAccount(db, `kast${i}@example.se`, now);
        const asked = await askChange(db, id, { email: 'offer@example.se', ip: ipOf(i), now, sendNew: count, sendTaken: count });
        assert.equal(asked.status, i < most ? 202 : 429, `konto ${i}`);
        const token = await tokenOf(askDelete(db, id, { ip: ipOf(i), now }));
        assert.deepEqual(await remove(db, id, token, { now }), { status: 204 });
      }
      assert.equal(mails, most);
      assert.deepEqual(await rows(db, 'users'), []);
    });
  }
});

test('(KO5) ingen fyller ensam en adress tak för andra, varken med ett konto och många IP-adresser eller tvärtom', async (t) => {
  await t.test('ett konto från många IP-adresser', async (t2) => {
    const [db, anna, berit] = await openAccounts(t2, ANNA, BERIT);
    for (let i = 0; i < 3; i += 1) {
      await tokenOf(askChange(db, anna.id, { ip: OTHER_IPS(i) }));
    }
    assert.deepEqual(await askChange(db, anna.id, { ip: OTHER_IPS(3) }), TOO_MANY);
    await tokenOf(askChange(db, berit.id, { ip: OTHER_IPS(4) }));
  });
  await t.test('tre konton från en IP-adress', async (t2) => {
    const [db, a, b, c, d, berit] = await openAccounts(t2, 'a@example.se', 'b@example.se', 'c@example.se', 'd@example.se', BERIT);
    for (const { id } of [a, b, c]) {
      await tokenOf(askChange(db, id));
    }
    assert.deepEqual(await askChange(db, d.id), TOO_MANY);
    await tokenOf(askChange(db, berit.id, { ip: OTHER_IPS(1) }));
  });
});

test('(KO5) taket per IP-adress för nya konton gäller också när kontona raderas', async (t) => {
  const [db] = await openAccounts(t);
  for (let i = 0; i < 20; i += 1) {
    const email = `kast${i}@example.se`;
    const { token } = await signIn(db, { email, now: NOW, today: TODAY, ip: IP });
    const { userId } = await authenticate(db, { token, now: NOW });
    SESSIONS.set(userId, token);
    assert.equal((await remove(db, userId, await tokenOf(askDelete(db, userId, { ip: OTHER_IPS(i) })))).status, 204);
  }
  const refused = await requestCode(db, { email: 'nästa@example.se', password: TEST_PASSWORD, ip: IP, now: NOW, send: sent });
  assert.equal(refused.status, 429);
});

// (KS2) Mellan hanterarens prövning och låset på kontot: sessionen återkallas men koderna
// gäller, som efter en vanlig utloggning.
for (const [name, run] of Object.entries({
  'epost-kod': (db, id) => askChange(db, id),
  'radera-kod': (db, id) => askDelete(db, id),
  epost: (db, id, codes) => change(db, id, codes.change),
  'ta bort kontot': (db, id, codes) => remove(db, id, codes.remove)
})) {
  test(`(KS2) ${name}: sessionen prövas igen under låset på kontot`, async (t) => {
    const [db, anna, berit] = await openAccounts(t, ANNA, BERIT);
    const codes = { remove: await tokenOf(askDelete(db, anna.id)), change: await tokenOf(askChange(db, anna.id)) };
    // Den första transaktionen väntar tills sessionen har återkallats.
    const late = (revoke) => ({
      run: (sql, params) => db.run(sql, params),
      transaction: async (work) => {
        await revoke();
        return db.transaction(work);
      }
    });
    const kept = async () => [
      await rows(db, 'users'), await readRows(db, 'SELECT id, purpose, used_at FROM account_codes ORDER BY id'), await readRows(db, 'SELECT * FROM mail_requests ORDER BY id')
    ];
    const before = await kept();
    const revoke = () => write(db, 'UPDATE sessions SET revoked_at = ? WHERE user_id = ?', [NOW, anna.id]);
    assert.deepEqual(await run(late(revoke), anna.id, codes), NOT_LOGGED_IN);
    assert.deepEqual(await kept(), before);

    // En annans, en okänd och ingen session.
    await write(db, 'UPDATE sessions SET revoked_at = NULL');
    for (const session of [berit.session, 'okänd', '']) {
      SESSIONS.set(anna.id, session);
      assert.deepEqual(await run(db, anna.id, codes), NOT_LOGGED_IN);
      assert.deepEqual(await kept(), before);
    }
    SESSIONS.set(anna.id, anna.session);
    const spy = recorded(db);
    assert.equal((await run(spy.db, anna.id, codes)).status < 300, true);
    inOrder(spy.statements, [LOCK_USER, /^SELECT id FROM sessions .* FOR SHARE$/, /^(UPDATE account_codes|DELETE FROM account_codes)/]);
  });
}

test('(KS2) Logga ut från alla enheter stänger kontots koder och väntande inbjudan, och rör inte ett annat konto', async (t) => {
  const [db, anna, berit] = await openAccounts(t, ANNA, BERIT);
  const waiting = {};
  for (const { id } of [anna, berit]) {
    waiting[id] = { remove: await tokenOf(askDelete(db, id)), change: await tokenOf(askChange(db, id, { email: `ny-${id}@example.se` })) };
    await write(db, 'INSERT INTO partner_invites (user_id, email, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', [id, 'partner@example.se', `h-${id}`, NOW, at(DAY)]);
    await write(db, 'INSERT INTO partner_links (user_id, partner_id, link_id, shares, created_at) VALUES (?, ?, ?, 1, ?)', [id, id === anna.id ? berit.id : anna.id, 'k', NOW]);
  }
  const annasLink = await linkTo(db, ANNA);
  await logOutEverywhere(db, { userId: anna.id, now: NOW });
  const { token: sessionToken } = await logIn(db, { email: ANNA, password: TEST_PASSWORD, ip: IP, now: NOW });
  assert.deepEqual(await remove(db, anna.id, waiting[anna.id].remove, { sessionToken }), GONE);
  assert.deepEqual(await change(db, anna.id, waiting[anna.id].change, { sessionToken }), GONE);
  assert.deepEqual(await readRows(db, 'SELECT user_id FROM partner_invites'), [{ user_id: berit.id }]);
  // Kopplingen och svaret Ja är inte något som väntar, och länken ligger i ägarens inkorg.
  assert.deepEqual((await rows(db, 'partner_links')).map(({ shares }) => shares), [1, 1]);
  await resetWithLink(db, annasLink);
  assert.deepEqual(await remove(db, berit.id, waiting[berit.id].remove), { status: 204 });
});

test('(KO5) ett fullt kontotak hindrar varken Logga ut överallt eller Glömt lösenord', async (t) => {
  const [db, anna, berit] = await openAccounts(t, ANNA, BERIT);
  for (let i = 0; i < 5; i += 1) {
    await tokenOf(askDelete(db, anna.id));
  }
  assert.deepEqual(await askDelete(db, anna.id), TOO_MANY);
  const second = await logIn(db, { email: ANNA, password: TEST_PASSWORD, ip: IP, now: NOW });
  const spy = recorded(db);
  await logOutEverywhere(spy.db, { userId: anna.id, now: NOW });
  assert.match(spy.statements[1], LOCK_USER);
  for (const token of [anna.session, second.token]) {
    assert.equal(await authenticate(db, { token, now: NOW }), null);
  }
  assert.notEqual(await authenticate(db, { token: berit.session, now: NOW }), null);
  await resetWithLink(db, await linkTo(db, ANNA));
});
