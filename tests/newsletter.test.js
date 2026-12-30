import assert from 'node:assert/strict';
import { test } from 'node:test';

import { hashToken, requestCode, requestPasswordReset } from '../src/server/auth.js';
import { deleteAccount, requestDeleteCode, requestEmailChange } from '../src/server/account.js';
import { MEMORY_PATH, openDatabase, readRows, write } from '../src/server/db.js';
import { runDailyMailings } from '../src/server/mailings.js';
import { canEndNewsletter, CONFIRM_TTL_MS, NEWSLETTER_LIMITS, NEWSLETTER_MESSAGES, confirmSubscription, endSubscription, isNewsletterOpen, requestSubscription } from '../src/server/newsletter.js';
import { TEST_PASSWORD, sessionFor, signIn } from './helpers/account.js';
import { insert } from './helpers/migration.js';

// (E8-16) till (E8-19) ARKITEKTUR.md, "Etapp 8, paket 8.5". Sändaren är alltid utbytt.

const BASE = 'https://exempel.test';
const NOW = '2026-12-30T10:00:00.000Z';
const ANNA = 'anna@example.se';
const at = (ms) => new Date(Date.parse(NOW) + ms).toISOString();
const HOUR = 3600000;
const DAY = 24 * HOUR;
const TOO_MANY = { status: 429, message: NEWSLETTER_MESSAGES.tooMany };

async function open(t) {
  const db = await openDatabase(MEMORY_PATH, { log: () => undefined });
  t.after(() => db.close());
  return db;
}

// En anmälan med arbetet efter svaret gjort. mails är de skickade mejlen.
async function subscribe(db, { email = ANNA, ip = '10.0.0.1', now = NOW, outcome = 'sent' } = {}) {
  const mails = [];
  const send = async (...args) => {
    mails.push(args);
    return outcome;
  };
  const result = await requestSubscription(db, { email, ip, now, appUrl: BASE, send });
  await result.finish?.();
  return { result, mails };
}

const tokenOf = (link) => new URLSearchParams(new URL(link).hash.slice(1)).get('token');
const subscribers = (db) => readRows(db, 'SELECT * FROM newsletter_subscribers ORDER BY email');
const requests = async (db) => (await readRows(db, "SELECT email FROM mail_requests WHERE purpose = 'newsletter' ORDER BY id")).map(({ email }) => email);

test('nyhetsbrevet är öppet bara när NEWSLETTER_OPEN är exakt ja, och går att avsluta också när den är exakt stangt', () => {
  const both = (value) => [isNewsletterOpen({ NEWSLETTER_OPEN: value }), canEndNewsletter({ NEWSLETTER_OPEN: value })];
  assert.deepEqual([both('ja'), both('stangt')], [[true, true], [false, true]]);
  for (const value of [undefined, '', 'nej', 'JA', 'true', '1', ' ja', 'STANGT', 'stängt', 'stangt ']) {
    assert.deepEqual(both(value), [false, false], String(value));
  }
});

test('(E8-16) en ny, en väntande och en bekräftad adress ger samma svar och samma satser före svaret, och bara de två första ett mejl', async (t) => {
  const db = await open(t);
  const runs = [];
  const links = [];
  for (const [step, mailCount] of [['ny', 1], ['väntande', 1], ['bekräftad', 0]]) {
    const log = [];
    const recorded = {
      run: (sql, params) => {
        log.push(sql);
        return db.run(sql, params);
      },
      transaction: (work) => {
        log.push('BEGIN');
        return db.transaction(work);
      }
    };
    const mails = [];
    const result = await requestSubscription(recorded, { email: ` ${ANNA.toUpperCase()} `, ip: '10.0.0.1', now: at(runs.length * DAY), appUrl: BASE, send: async (...args) => mails.push(args) });
    assert.deepEqual([Object.keys(result), result.status, mails.length], [['status', 'finish'], 202, 0], step);
    runs.push([...log]);
    await result.finish();
    assert.equal(mails.length, mailCount, step);
    if (mailCount === 1) {
      const [email, confirm, end] = mails[0];
      assert.equal(email, ANNA);
      assert.match(confirm, /^https:\/\/exempel\.test\/nyhetsbrev\/bekrafta#token=[A-Za-z0-9_-]{43}$/);
      assert.match(end, /^https:\/\/exempel\.test\/nyhetsbrev\/avsluta#token=[A-Za-z0-9_-]{43}$/);
      links.push([tokenOf(confirm), tokenOf(end)]);
    }
    if (step === 'väntande') {
      // Den gamla länken gäller inte längre, men avslutslänken i det första mejlet gör det.
      assert.notEqual(links[0][0], links[1][0]);
      assert.equal(links[0][1], links[1][1]);
      assert.equal((await confirmSubscription(db, { token: links[0][0], now: at(DAY) })).status, 410);
      assert.equal((await confirmSubscription(db, { token: links[1][0], now: at(DAY) })).status, 204);
    }
  }
  assert.deepEqual(runs[1], runs[0]);
  assert.deepEqual(runs[2], runs[0]);
  assert.deepEqual(runs[0].slice(0, 2), ['BEGIN', 'SELECT pg_advisory_xact_lock(?)'], 'låset är transaktionens första sats');
  const [row] = await subscribers(db);
  assert.deepEqual([row.email, row.confirm_token_hash, row.unsubscribe_token, row.created_at, row.confirmed_at], [ANNA, hashToken(links[1][0]), links[1][1], NOW, at(DAY)]);
  assert.equal((await subscribers(db)).length, 1);
});

test('(E8-16) en ogiltig adress ger 400 och sparar inget', async (t) => {
  const db = await open(t);
  for (const email of ['', 'anna', 'anna@', 42, null, { a: 1 }, `${'a'.repeat(300)}@example.se`]) {
    assert.deepEqual((await subscribe(db, { email })).result, { status: 400, message: 'Ange en giltig e-postadress.' }, String(email));
  }
  assert.deepEqual([await subscribers(db), await requests(db)], [[], []]);
});

let filled = 0;
async function fill(db, count, { purpose = 'newsletter', email = null, ip = null, createdAt = NOW } = {}) {
  for (let i = 0; i < count; i += 1) {
    filled += 1;
    await insert(db, 'mail_requests', { id: `fyll-${filled}`, purpose, email: email ?? `e-${filled}`, request_ip: ip ?? `ip-${filled}`, created_at: createdAt });
  }
}

test('(E8-17) varje tak på båda sidor om gränsen, där bara det taket avgör', async (t) => {
  assert.deepEqual(NEWSLETTER_LIMITS, { emailAndIpHour: 2, emailAndIpDay: 3, emailDay: 6, ipHour: 5, ipDay: 10, allDay: 20 });
  const db = await open(t);
  const IP = '10.0.0.1';
  const [hour, day] = [at(-HOUR), at(-DAY)];
  const [beforeHour, beforeDay] = [at(-HOUR - 1), at(-DAY - 1)];
  const cases = {
    'adress och IP per timme': [[2, { email: ANNA, ip: IP, createdAt: hour }], [2, { email: ANNA, ip: IP, createdAt: beforeHour }]],
    'adress och IP per dygn': [[3, { email: ANNA, ip: IP, createdAt: day }], [3, { email: ANNA, ip: IP, createdAt: beforeDay }]],
    'adress per dygn': [[6, { email: ANNA, createdAt: day }], [6, { email: ANNA, createdAt: beforeDay }]],
    'IP per timme': [[5, { ip: IP, createdAt: hour }], [5, { ip: IP, createdAt: beforeHour }]],
    'IP per dygn': [[10, { ip: IP, createdAt: day }], [10, { ip: IP, createdAt: beforeDay }]],
    'alla per dygn': [[20, { createdAt: day }], [20, { createdAt: beforeDay }]]
  };
  for (const [name, [[count, reached], outside]] of Object.entries(cases)) {
    for (const [amount, options, expected] of [[count, reached, 429], [count - 1, reached, 202], [...outside, 202]]) {
      await write(db, 'DELETE FROM mail_requests');
      await fill(db, amount, options);
      const before = (await requests(db)).length;
      const { result, mails } = await subscribe(db);
      assert.equal(result.status, expected, `${name}: ${amount} ${options.createdAt}`);
      if (expected === 429) {
        assert.deepEqual(result, TOO_MANY, name);
        // En nekad anmälan räknas inte.
        assert.deepEqual([mails.length, (await requests(db)).length], [0, before], name);
      }
      await write(db, 'DELETE FROM newsletter_subscribers');
    }
  }
});

test('(E8-17) nyhetsbrevet nekas när alla mejl tillsammans har nått 56, vilken sort de än är', async (t) => {
  const db = await open(t);
  for (const [name, work] of Object.entries({
    utskick: async (count) => {
      for (let i = 0; i < count; i += 1) {
        await insert(db, 'mail_sends', { id: `s-${i}`, created_at: NOW });
      }
    },
    koder: (count) => fill(db, count, { purpose: 'reset' })
  })) {
    for (const [count, status] of [[55, 202], [56, 429]]) {
      await write(db, 'DELETE FROM mail_requests');
      await write(db, 'DELETE FROM mail_sends');
      await work(count);
      assert.equal((await subscribe(db)).result.status, status, `${count} ${name}`);
    }
  }
});

test('(E8-17) ett fullt nyhetsbrev stoppar varken kontots koder eller utskicken', async (t) => {
  const db = await open(t);
  await signIn(db, { email: ANNA, now: NOW });
  const [{ id: userId }] = await readRows(db, 'SELECT id FROM users');
  await fill(db, 10, { email: ANNA, ip: '10.0.0.1' });
  await fill(db, 10, { email: 'ny@example.se', ip: '10.0.0.1' });
  assert.deepEqual((await subscribe(db)).result, TOO_MANY);
  const sessionToken = await sessionFor(db, userId, NOW);
  const options = { ip: '10.0.0.1', now: NOW, appUrl: BASE, password: TEST_PASSWORD, send: async () => 'sent' };
  assert.equal((await requestCode(db, { ...options, email: 'ny@example.se' })).status, 202);
  assert.equal((await requestDeleteCode(db, { ...options, userId, sessionToken })).status, 202);
  assert.equal((await requestPasswordReset(db, { ...options, email: ANNA })).status, 202);
  assert.equal((await requestEmailChange(db, { ...options, userId, sessionToken, email: 'ny@example.se', sendOld: options.send, sendNew: options.send })).status, 202);

  // Utskicken får plats bredvid nyhetsbrevets 20 upp till det gemensamma taket.
  await write(db, "DELETE FROM mail_requests WHERE purpose <> 'newsletter'");
  await write(db, 'DELETE FROM login_codes');
  for (let i = 0; i < 35; i += 1) {
    await insert(db, 'mail_sends', { id: `s-${i}`, created_at: NOW });
  }
  await insert(db, 'mail_settings', { user_id: userId, reminders: 1, monthly_report: 0, unsubscribe_key: 'n' });
  await insert(db, 'month_items', {
    id: 'el', user_id: userId, month: '2026-12', kind: 'expense', name: 'El', amount_ore: 100, category: 'electricity', created_at: NOW,
    occurred_on: '2026-12-31', is_bill: 1, remind_days: 3
  });
  const previous = process.env.APP_URL;
  process.env.APP_URL = BASE;
  t.after(() => { if (previous === undefined) { delete process.env.APP_URL; } else { process.env.APP_URL = previous; } });
  const { sent } = await runDailyMailings(db, { today: '2026-12-30', now: NOW, clock: () => NOW, sendReminder: async () => 'sent', pause: async () => {} });
  assert.equal(sent, 1);
});

test('(E8-17) ett mejl som misslyckas räknas mot taken, och adressen väntar kvar', async (t) => {
  const db = await open(t);
  for (const outcome of ['failed', 'unknown']) {
    assert.equal((await subscribe(db, { outcome })).result.status, 202);
  }
  assert.deepEqual((await subscribe(db)).result, TOO_MANY);
  assert.deepEqual((await subscribers(db)).map(({ confirmed_at: confirmed }) => confirmed), [null]);
});

test('(E8-16) en ny anmälan ger den nya länken sju nya dagar', async (t) => {
  const db = await open(t);
  await subscribe(db);
  const { mails } = await subscribe(db, { now: at(DAY) });
  assert.deepEqual(await confirmSubscription(db, { token: tokenOf(mails[0][1]), now: at(7.5 * DAY) }), { status: 204 });
});

test('(E8-17) misslyckas det andra mejlet gäller den första länken med sin tid, men inte vid ett okänt utfall', async (t) => {
  const db = await open(t);
  const confirm = async (link, now) => (await confirmSubscription(db, { token: tokenOf(link), now })).status;
  const first = (await subscribe(db)).mails[0];
  const second = (await subscribe(db, { outcome: 'failed', now: at(DAY) })).mails[0];
  assert.equal(await confirm(second[1], at(DAY)), 410);
  assert.equal(await confirm(first[1], at(7 * DAY)), 410);
  assert.equal(await confirm(first[1], at(7 * DAY - 1)), 204);

  // Hinner en tredje anmälan före svaret om den andra gäller den tredje.
  const ids = { email: 'berit@example.se', now: NOW, appUrl: BASE };
  const old = (await subscribe(db, { email: ids.email, ip: '2' })).mails[0];
  let third;
  const slow = await requestSubscription(db, { ...ids, ip: '3', send: async () => { third = (await subscribe(db, { email: ids.email, ip: '4' })).mails[0]; return 'failed'; } });
  await slow.finish();
  assert.equal(await confirm(old[1], NOW), 410);
  assert.equal(await confirm(third[1], NOW), 204);

  // Kom mejlet kanske fram gäller den nya länken.
  await subscribe(db, { email: 'cecilia@example.se', ip: '5' });
  const unknown = (await subscribe(db, { email: 'cecilia@example.se', ip: '5', outcome: 'unknown' })).mails[0];
  assert.equal(await confirm(unknown[1], NOW), 204);
});

test('(E8-18) länken gäller till strax före sju dagar, två gånger, och en bekräftad efter det', async (t) => {
  const db = await open(t);
  assert.equal(CONFIRM_TTL_MS, 7 * DAY);
  const GONE = { status: 410, message: 'Länken gäller inte längre. Anmäl dig igen på startsidan.' };
  const token = tokenOf((await subscribe(db)).mails[0][1]);
  assert.deepEqual(await confirmSubscription(db, { token, now: at(7 * DAY) }), GONE);
  assert.equal((await subscribers(db))[0].confirmed_at, null);
  for (const ms of [7 * DAY - 1, 7 * DAY - 1, 30 * DAY]) {
    assert.deepEqual(await confirmSubscription(db, { token, now: at(ms) }), { status: 204 });
    assert.equal((await subscribers(db))[0].confirmed_at, at(7 * DAY - 1), 'tidpunkten för det första klicket');
  }
  for (const wrong of ['', 'okand', undefined, null, 42, ['x'], 'x'.repeat(201)]) {
    assert.deepEqual(await confirmSubscription(db, { token: wrong, now: NOW }), GONE, String(wrong));
  }
  // Avslutets nyckel bekräftar inget.
  const second = (await subscribe(db, { email: 'berit@example.se' })).mails[0];
  assert.deepEqual(await confirmSubscription(db, { token: tokenOf(second[2]), now: NOW }), GONE);
});

test('(E8-18) väntande adresser som har gått ut tas bort vid nästa anmälan, men inga andra', async (t) => {
  const db = await open(t);
  await subscribe(db, { email: 'utgangen@example.se', ip: '1' });
  const { mails } = await subscribe(db, { email: 'med@example.se', ip: '2' });
  await confirmSubscription(db, { token: tokenOf(mails[0][1]), now: NOW });
  await subscribe(db, { email: 'vantar@example.se', ip: '3', now: at(1) });
  await subscribe(db, { email: 'ny@example.se', ip: '4', now: at(7 * DAY) });
  assert.deepEqual((await subscribers(db)).map(({ email }) => email), ['med@example.se', 'ny@example.se', 'vantar@example.se']);
});

test('(E8-18) gamla uppgifter rensas också när anmälan nekas, och vid ett avslut', async (t) => {
  const db = await open(t);
  await subscribe(db);
  await insert(db, 'mail_requests', { id: 'gammal', purpose: 'reset', email: 'x', request_ip: 'x', created_at: NOW });
  for (let i = 0; i < 56; i += 1) {
    await insert(db, 'mail_sends', { id: `s-${i}`, created_at: at(7 * DAY) });
  }
  assert.deepEqual((await subscribe(db, { now: at(7 * DAY) })).result, TOO_MANY);
  assert.deepEqual([await subscribers(db), await readRows(db, 'SELECT id FROM mail_requests')], [[], []]);
  await write(db, 'DELETE FROM mail_sends');
  await subscribe(db);
  assert.equal((await endSubscription(db, { token: 'okand', now: at(7 * DAY) })).status, 404);
  assert.deepEqual(await subscribers(db), []);
});

test('(E8-19) avslutet görs helt eller inte alls', async (t) => {
  const db = await open(t);
  const { mails } = await subscribe(db);
  await write(db, 'ALTER TABLE mail_requests RENAME TO undan');
  await assert.rejects(() => endSubscription(db, { token: tokenOf(mails[0][2]), now: NOW }));
  assert.equal((await subscribers(db)).length, 1);
});

test('(E8-19) avslutet tar bort adressen överallt, väntande och bekräftad, och rör ingen annan', async (t) => {
  const db = await open(t);
  const NOT_FOUND = { status: 404, message: 'Länken är inte hel, eller så har du redan avslutat. Öppna länken från mejlet igen om du är osäker.' };
  const other = await subscribe(db, { email: 'berit@example.se', ip: '2' });
  await insert(db, 'mail_requests', { id: 'kod', purpose: 'reset', email: ANNA, request_ip: '9', created_at: NOW });
  for (const confirmed of [false, true]) {
    const { mails: [[, confirm, end]] } = await subscribe(db);
    if (confirmed) {
      await confirmSubscription(db, { token: tokenOf(confirm), now: NOW });
    }
    // Varken bekräftelsens nyckel eller en avkortad länk avslutar något.
    assert.deepEqual(await endSubscription(db, { token: tokenOf(end).slice(0, -1), now: NOW }), NOT_FOUND);
    assert.equal((await subscribers(db)).length, 2);
    assert.deepEqual(await endSubscription(db, { token: tokenOf(confirm), now: NOW }), NOT_FOUND);
    assert.deepEqual(await endSubscription(db, { token: tokenOf(end), now: NOW }), { status: 204 });
    assert.deepEqual((await subscribers(db)).map(({ email }) => email), ['berit@example.se']);
    assert.equal((await requests(db)).includes(ANNA), false);
    assert.deepEqual(await endSubscription(db, { token: tokenOf(end), now: NOW }), NOT_FOUND);
  }
  assert.equal((await requests(db)).filter((email) => email === 'berit@example.se').length, 1);
  assert.deepEqual(await readRows(db, "SELECT email FROM mail_requests WHERE purpose = 'reset'"), [{ email: ANNA }], 'kontots begäran är orörd');
  // IP-adressens tak räknar de avslutade anmälningarna.
  assert.equal((await readRows(db, "SELECT id FROM mail_requests WHERE request_ip = '10.0.0.1'")).length, 2);
  for (const wrong of ['', undefined, null, 42, 'x'.repeat(201)]) {
    assert.deepEqual(await endSubscription(db, { token: wrong, now: NOW }), NOT_FOUND, String(wrong));
  }
  assert.equal((await endSubscription(db, { token: tokenOf(other.mails[0][2]), now: NOW })).status, 204);
  assert.deepEqual(await subscribers(db), []);
});

test('(E8-19) kontots borttagning rör inte nyhetsbrevets rader', async (t) => {
  const db = await open(t);
  await signIn(db, { email: ANNA, now: NOW });
  const [{ id: userId }] = await readRows(db, 'SELECT id FROM users');
  await subscribe(db);
  const before = await subscribers(db);
  const codes = [];
  const sessionToken = await sessionFor(db, userId, NOW);
  const { token } = await requestDeleteCode(db, { userId, sessionToken, password: TEST_PASSWORD, ip: '1', now: NOW, send: async (email, code) => { codes.push(code); return 'sent'; } });
  assert.equal((await deleteAccount(db, { userId, sessionToken, token, code: codes[0], now: NOW })).status, 204);
  assert.equal((await readRows(db, 'SELECT id FROM users')).length, 0);
  assert.deepEqual([await subscribers(db), await requests(db)], [before, [ANNA]]);
});
