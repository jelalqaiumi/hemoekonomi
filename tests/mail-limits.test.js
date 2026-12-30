import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';

import { confirmEmailChange, requestDeleteCode, requestEmailChange, tellEmailChanged } from '../src/server/account.js';
import { hashToken, requestCode, requestPasswordReset } from '../src/server/auth.js';
import { MEMORY_PATH, openDatabase, readRows, write } from '../src/server/db.js';
import { KIND_LIMITS, MAILS_PER_IP_DAY, MAIL_WINDOWS, bookMails, hasRoom, isIpFull, isMailFull, logMailFull } from '../src/server/mail-limits.js';
import { areMailingsDelayed, createMailingJob } from '../src/server/mailing-job.js';
import { runDailyMailings } from '../src/server/mailings.js';
import { confirmSubscription, requestSubscription } from '../src/server/newsletter.js';
import { requestInvite } from '../src/server/partner.js';
import { TEST_PASSWORD, sessionFor, signIn } from './helpers/account.js';
import { insert } from './helpers/migration.js';
import { insertAccount } from './helpers/sql.js';

// (MT1)-(MT8) ARKITEKTUR.md, "Mejltaken tillsammans". Sändaren är alltid utbytt.

const BASE = 'https://exempel.test';
const NOW = '2026-12-20T22:00:00.000Z';
const HOUR = 3600000;
const DAY = 24 * HOUR;
const at = (ms) => new Date(Date.parse(NOW) + ms).toISOString();

async function open(t, accounts = 0) {
  const db = await openDatabase(MEMORY_PATH, { log: () => undefined });
  t.after(() => db.close());
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  const previous = process.env.APP_URL;
  process.env.APP_URL = BASE;
  t.after(() => { if (previous === undefined) { delete process.env.APP_URL; } else { process.env.APP_URL = previous; } });
  for (let i = 0; i < accounts; i += 1) {
    await addAccount(db, `konto-${i}`);
  }
  return db;
}

async function addAccount(db, id) {
  await insertAccount(db, id, `${id}@example.se`, NOW);
  await insert(db, 'sessions', { id: `session-${id}`, user_id: id, token_hash: hashToken(`session-${id}`), created_at: NOW, expires_at: at(60 * DAY) });
  await insert(db, 'mail_settings', { user_id: id, reminders: 1, monthly_report: 0, unsubscribe_key: id });
  await insert(db, 'month_items', {
    id: `post-${id}`, user_id: id, month: '2026-12', kind: 'expense', name: 'El', amount_ore: 100, category: 'electricity', created_at: NOW,
    occurred_on: '2026-12-22', is_bill: 1, remind_days: 5
  });
}

let counter = 0;
const next = () => { counter += 1; return counter; };
const nextIp = () => `ip-${next()}`;
const nextEmail = () => `adress-${next()}@example.se`;

const kinds = async (db) => Object.fromEntries((await readRows(db, 'SELECT kind, COUNT(*) AS antal FROM mail_sends GROUP BY kind')).map((row) => [row.kind, row.antal]));

const invite = (db, i, { now = NOW, ip = nextIp(), send = async () => 'sent' } = {}) => (
  requestInvite(db, { userId: `konto-${i}`, sessionToken: `session-konto-${i}`, email: nextEmail(), ip, now, appUrl: BASE, send })
);

async function subscribe(db, { email = nextEmail(), now = NOW, ip = nextIp(), send = async () => 'sent' } = {}) {
  const { status, finish } = await requestSubscription(db, { email, ip, now, appUrl: BASE, send });
  await finish?.();
  return status;
}

const code = async (db, { email = nextEmail(), now = NOW, ip = nextIp(), send = async () => 'sent' } = {}) => (
  (await requestCode(db, { email, password: TEST_PASSWORD, ip, now, appUrl: BASE, send, sendExists: send })).status
);

async function reset(db, { email = nextEmail(), now = NOW, ip = nextIp(), send = async () => 'sent' } = {}) {
  const { status, finish } = await requestPasswordReset(db, { email, ip, now, appUrl: BASE, send });
  await finish?.();
  return status;
}

const mailings = (db, now = NOW, send = async () => 'sent') => (
  runDailyMailings(db, { today: '2026-12-20', now, clock: () => now, sendReminder: send, pause: async () => {} })
);

// Varje sort gör så mycket den får vid now. Svaret är antalet mejl.
const SOURCES = {
  utskick: async (db) => (await mailings(db)).sent,
  inbjudningar: async (db) => {
    let sent = 0;
    for (let i = 0; i < 45; i += 1) {
      sent += (await invite(db, i)).status === 202 ? 1 : 0;
    }
    return sent;
  },
  nyhetsbrev: async (db) => {
    let sent = 0;
    for (let i = 0; i < 25; i += 1) {
      sent += await subscribe(db) === 202 ? 1 : 0;
    }
    return sent;
  },
  koder: async (db) => {
    let sent = 0;
    for (let i = 0; i < 90; i += 1) {
      sent += await code(db) === 202 ? 1 : 0;
    }
    return sent;
  }
};

test('(MT1) taken ryms i Resends 100 per dygn och 3 000 per månad, och delarna får plats bredvid varandra', () => {
  assert.deepEqual(MAIL_WINDOWS.map((window) => ({ ...window })), [
    { days: 1, total: 100, forMailings: 20, forCodes: 40 },
    { days: 31, total: 3000, forMailings: 620, forCodes: 1240 }
  ]);
  assert.deepEqual({ ...KIND_LIMITS }, { mailing: [40, 1200], invite: [30], newsletter: [20] });
  assert.equal(MAILS_PER_IP_DAY, 20);
});

test('(MT2) varje blandning: ett mejl får plats exakt när ingen av summorna passeras', () => {
  const [day] = MAIL_WINDOWS;
  const steps = [0, 19, 20, 21, 39, 40, 41, 59, 60, 61, 79, 80, 100];
  for (const codes of steps) {
    for (const mailing of steps) {
      for (const others of steps) {
        const counts = { code: codes, mailing, invite: others };
        const sum = codes + mailing + others;
        const label = JSON.stringify(counts);
        assert.equal(hasRoom(day, counts, 'mailing', 1), sum < 100 && mailing + others < 60, `utskick ${label}`);
        assert.equal(hasRoom(day, counts, 'code', 1), sum < 100 && codes + others < 80, `kod ${label}`);
        assert.equal(hasRoom(day, counts, 'code', 2), sum < 99 && codes + others < 79, `två koder ${label}`);
        for (const kind of ['invite', 'newsletter']) {
          assert.equal(hasRoom(day, counts, kind, 1), sum < 100 && codes + others < 80 && mailing + others < 60 && others < 40, `${kind} ${label}`);
        }
      }
    }
  }
  assert.equal(hasRoom(day, { invite: 20, newsletter: 20 }, 'invite', 1), false);
  assert.equal(hasRoom(day, { invite: 20, newsletter: 19 }, 'newsletter', 1), true);
});

test('(MT2) i en hel månad har utskicken 620 och koderna 1 240 kvar när allt annat är fullt', async (t) => {
  const db = await open(t);
  const old = at(-30 * DAY);
  const isFull = (kind) => isMailFull(db, { kind, now: NOW });
  const fill = async (kind, count, createdAt = old) => {
    const first = next();
    await write(db, "INSERT INTO mail_sends (id, kind, created_at) SELECT ? || '-' || n, ?, ? FROM generate_series(1, ?) AS n", [`fyll-${first}`, kind, createdAt, count]);
  };
  await fill('code', 2380);
  assert.deepEqual([await isFull('code'), await isFull('invite'), await isFull('mailing')], [true, true, false]);
  await fill('mailing', 619);
  assert.equal(await isFull('mailing'), false);
  await fill('mailing', 1);
  assert.equal(await isFull('mailing'), true);

  await write(db, 'DELETE FROM mail_sends');
  await fill('mailing', 1200);
  await fill('invite', 560);
  assert.deepEqual([await isFull('mailing'), await isFull('invite'), await isFull('newsletter'), await isFull('code')], [true, true, true, false]);
  await fill('code', 1239);
  assert.equal(await isFull('code'), false);
  await fill('code', 1);
  assert.equal(await isFull('code'), true);

  // Precis 31 dagar gamla mejl räknas inte.
  await write(db, 'UPDATE mail_sends SET created_at = ?', [at(-31 * DAY)]);
  assert.equal(await isFull('code'), false);
});

test('(MT3) i varje ordning: högst 100 mejl, minst 20 utskick och minst 40 koder', async (t) => {
  for (const [order, expected] of [
    [['koder', 'nyhetsbrev', 'inbjudningar', 'utskick'], [80, 0, 0, 20]],
    [['utskick', 'inbjudningar', 'nyhetsbrev', 'koder'], [40, 20, 0, 40]],
    [['inbjudningar', 'nyhetsbrev', 'utskick', 'koder'], [30, 10, 20, 40]],
    [['nyhetsbrev', 'inbjudningar', 'koder', 'utskick'], [20, 20, 40, 20]]
  ]) {
    await t.test(order.join(), async (t2) => {
      const db = await open(t2, 45);
      const sent = [];
      for (const source of order) {
        sent.push(await SOURCES[source](db));
      }
      assert.deepEqual(sent, expected);
      assert.equal(Object.values(await kinds(db)).reduce((sum, count) => sum + count), sent.reduce((sum, count) => sum + count));
      // Klockan 01 är det ett nytt dygn hos Resend, men mejlen räknas ännu.
      if (order[0] === 'koder') {
        assert.deepEqual([await code(db, { now: at(3 * HOUR) }), (await mailings(db, at(DAY - 1))).sent], [429, 0]);
        assert.equal(await code(db, { now: at(DAY) }), 202);
      }
    });
  }
});

test('(MT3) kontots övriga mejl prövas och räknas: borttagning ett, byte två, nytt lösenord ett och beskedet ett', async (t) => {
  const db = await open(t);
  await signIn(db, { email: 'anna@example.se', now: at(-2 * DAY) });
  const [{ id: userId }] = await readRows(db, 'SELECT id FROM users');
  const mails = [];
  const send = async (email) => { mails.push(email); return 'sent'; };
  const options = { userId, sessionToken: await sessionFor(db, userId, NOW), now: NOW, appUrl: BASE, send, sendOld: send, sendNew: send };
  const askDelete = async () => (await requestDeleteCode(db, { ...options, ip: nextIp(), password: TEST_PASSWORD })).status;
  const askChange = async () => (await requestEmailChange(db, { ...options, ip: nextIp(), email: nextEmail() })).status;
  const cases = [
    ['ta bort', askDelete, 1, 429],
    ['byta adress', askChange, 2, 429],
    ['nytt lösenord', () => reset(db, { email: 'anna@example.se', send }), 1, 202],
    ['beskedet', () => tellEmailChanged(db, { email: 'x', now: NOW, send }), 1, undefined]
  ];
  for (const [name, ask, count, refused] of cases) {
    for (const [before, isSent] of [[80 - count, true], [81 - count, false]]) {
      await write(db, 'DELETE FROM mail_sends');
      await bookMails(db, { kind: 'code', count: before, now: NOW });
      mails.length = 0;
      const status = await ask();
      assert.deepEqual([mails.length, (await kinds(db)).code], isSent ? [count, 80] : [0, before], `${name} efter ${before}`);
      if (!isSent) {
        assert.equal(status, refused, name);
      }
    }
  }
  const [{ antal }] = await readRows(db, 'SELECT COUNT(*) AS antal FROM password_resets');
  assert.equal(antal, 1, 'ingen länk sparas utan mejl');
});

test('(MT4) en IP-adress orsakar högst 20 mejl på ett dygn, alla sorter tillsammans', async (t) => {
  const ip = '10.0.0.1';
  const db = await open(t, 5);
  await signIn(db, { email: 'anna@example.se', now: at(-2 * DAY) });
  const [{ id: userId }] = await readRows(db, "SELECT id FROM users WHERE email = 'anna@example.se'");
  const mails = [];
  const send = async (email) => { mails.push(email); return 'sent'; };
  const account = { userId, sessionToken: await sessionFor(db, userId, NOW), ip, now: NOW, appUrl: BASE, send, sendOld: send, sendNew: send };
  const change = await requestEmailChange(db, { ...account, email: 'ny@example.se', makeCode: () => '123456' });
  assert.equal(change.status, 202);
  assert.equal((await requestDeleteCode(db, { ...account, password: TEST_PASSWORD })).status, 202);
  assert.equal((await confirmEmailChange(db, { userId, sessionToken: account.sessionToken, token: change.token, oldCode: '123456', newCode: '123456', now: NOW })).status, 200);
  // Bytet loggade ut kontot.
  account.sessionToken = await sessionFor(db, userId, NOW);
  await tellEmailChanged(db, { email: 'anna@example.se', now: NOW, send });
  for (let i = 0; i < 4; i += 1) {
    assert.equal((await invite(db, i, { ip, send })).status, 202);
    assert.equal(await subscribe(db, { ip, send }), 202);
  }
  for (let i = 0; i < 4; i += 1) {
    assert.equal(await reset(db, { ip, send, email: `konto-${i}@example.se` }), 202);
    assert.equal(await code(db, { ip, send }), 202);
  }
  assert.equal(mails.length, 20);
  for (const [name, status] of [
    ['kod', await code(db, { ip, send })],
    ['nytt lösenord', await reset(db, { ip, send, email: 'konto-4@example.se' })],
    ['inbjudan', (await invite(db, 4, { ip, send })).status],
    ['nyhetsbrev', await subscribe(db, { ip, send })],
    ['ta bort', (await requestDeleteCode(db, { ...account, password: TEST_PASSWORD })).status],
    ['byta', (await requestEmailChange(db, { ...account, email: 'nyare@example.se' })).status]
  ]) {
    assert.equal(status, 429, name);
  }
  assert.equal(mails.length, 20);
  assert.equal(await code(db, { ip, send, now: at(DAY + 1) }), 202);
});

test('(MT4) varje slags begäran räknas mot IP-adressen, ett byte av adress som tre', async (t) => {
  const db = await open(t);
  const row = (purpose, ip, createdAt) => insert(db, 'mail_requests', { id: `r-${next()}`, purpose, email: 'x', request_ip: ip, created_at: createdAt });
  for (const [purpose, weight] of [['reset', 1], ['delete', 1], ['invite', 1], ['newsletter', 1], ['email', 3]]) {
    await write(db, 'DELETE FROM mail_requests');
    await row(purpose, 'ip', NOW);
    for (let i = 0; i < 20 - weight; i += 1) {
      assert.equal(await isIpFull(db, { ip: 'ip', now: NOW }), false, `${purpose} ${i}`);
      await row('reset', 'ip', at(-DAY));
    }
    assert.equal(await isIpFull(db, { ip: 'ip', now: NOW }), true, purpose);
    assert.equal(await isIpFull(db, { ip: 'annan', now: NOW }), false);
    assert.equal(await isIpFull(db, { ip: 'ip', now: at(1) }), false, 'en millisekund senare');
  }
  await write(db, 'DELETE FROM mail_requests');
  for (let i = 0; i < 17; i += 1) {
    await row('reset', 'ip', NOW);
  }
  assert.equal(await isIpFull(db, { ip: 'ip', purpose: 'email', now: NOW }), false);
  await row('reset', 'ip', NOW);
  assert.deepEqual([await isIpFull(db, { ip: 'ip', purpose: 'email', now: NOW }), await isIpFull(db, { ip: 'ip', now: NOW })], [true, false]);
});

// Granskarens angrepp på 5.8: påhittade adresser mellan klockan 3 och 5.
test('(MT5) 20 koder och 10 lösenord två gånger från en eller två IP-adresser stoppar inte Annas påminnelse', async (t) => {
  for (const ips of [['10.0.0.1'], ['10.0.0.1', '10.0.0.2']]) {
    await t.test(`${ips.length} IP-adresser`, async (t2) => {
      const db = await open(t2);
      await addAccount(db, 'anna');
      const mails = [];
      const send = async (email) => { mails.push(email); return 'sent'; };
      for (const now of [at(5 * HOUR), at(6 * HOUR + 1)]) {
        for (const ip of ips) {
          for (let i = 0; i < 20; i += 1) {
            await code(db, { ip, now, send });
          }
          for (let i = 0; i < 10; i += 1) {
            await reset(db, { ip, now, send });
          }
        }
      }
      assert.equal(mails.length, 20 * ips.length);
      const reminders = [];
      const job = createMailingJob({
        run: (jobDb, args) => runDailyMailings(jobDb, { ...args, clock: () => args.now, sendReminder: async (email) => { reminders.push(email); return 'sent'; }, pause: async () => {} })
      });
      const now = at(8 * HOUR);
      assert.equal(await job(db, { now }), 204);
      assert.deepEqual(reminders, ['anna@example.se']);
      assert.equal(await areMailingsDelayed(db, { now }), false);
    });
  }
});

test('(MT5) är utskickens del full ger jobbet 502 och ingen färdig körning, men bara när något väntade', async (t) => {
  const db = await open(t);
  await addAccount(db, 'anna');
  await bookMails(db, { kind: 'mailing', count: 40, now: NOW });
  const run = (jobDb, args) => runDailyMailings(jobDb, { ...args, clock: () => args.now, sendReminder: async () => 'sent', pause: async () => {} });
  assert.equal(await createMailingJob({ run })(db, { now: NOW }), 502);
  assert.deepEqual(await readRows(db, 'SELECT * FROM job_runs'), []);
  assert.deepEqual(await readRows(db, 'SELECT * FROM mailings'), []);
  await write(db, 'UPDATE mail_settings SET reminders = 0');
  assert.equal(await createMailingJob({ run })(db, { now: NOW }), 204);
});

test('(MT5) ett konto vars adress alltid nekas får inte alla att läsa att mejlen står still', async (t) => {
  const db = await open(t);
  await addAccount(db, 'anna');
  const run = (jobDb, args) => runDailyMailings(jobDb, { ...args, clock: () => args.now, sendReminder: async () => 'refused', pause: async () => {} });
  await write(db, "UPDATE month_items SET occurred_on = '2026-12-25'");
  for (let day = 0; day < 4; day += 1) {
    const now = at(day * DAY);
    assert.equal(await createMailingJob({ run })(db, { now }), 204);
    assert.equal(await areMailingsDelayed(db, { now }), false, `dag ${day + 1}`);
  }
});

test('(MT6) bara mejl som kan ha gått iväg räknas', async (t) => {
  const db = await open(t, 1);
  await signIn(db, { email: 'anna@example.se', now: at(-2 * DAY) });
  const [{ id: userId }] = await readRows(db, "SELECT id FROM users WHERE email = 'anna@example.se'");
  const sessionToken = await sessionFor(db, userId, NOW);
  const account = () => ({ userId, sessionToken, ip: nextIp(), now: NOW, appUrl: BASE });
  for (const [name, kind, ask] of [
    ['kod', 'code', (send) => code(db, { send })],
    ['nytt lösenord', 'code', (send) => reset(db, { email: 'anna@example.se', send })],
    ['ta bort', 'code', (send) => requestDeleteCode(db, { ...account(), password: TEST_PASSWORD, send })],
    ['beskedet', 'code', (send) => tellEmailChanged(db, { email: 'x', now: NOW, send })],
    ['inbjudan', 'invite', (send) => invite(db, 0, { send })],
    ['nyhetsbrev', 'newsletter', (send) => subscribe(db, { send })],
    ['utskick', 'mailing', (send) => mailings(db, NOW, send)]
  ]) {
    for (const [outcome, expected] of [['failed', {}], ['unknown', { [kind]: 1 }]]) {
      await write(db, 'DELETE FROM mail_sends');
      await ask(async () => outcome);
      assert.deepEqual(await kinds(db), expected, `${name} ${outcome}`);
    }
  }
  for (const [sendOld, sendNew, expected] of [['failed', 'failed', {}], ['sent', 'failed', { code: 1 }], ['failed', 'unknown', { code: 1 }], ['sent', 'sent', { code: 2 }]]) {
    await write(db, 'DELETE FROM mail_sends');
    await write(db, 'DELETE FROM mail_requests');
    await requestEmailChange(db, { ...account(), email: nextEmail(), sendOld: async () => sendOld, sendNew: async () => sendNew });
    assert.deepEqual(await kinds(db), expected, `${sendOld} ${sendNew}`);
  }
});

test('(MT6) en begäran som inte ger något mejl räknas inte', async (t) => {
  const db = await open(t);
  let link;
  await subscribe(db, { email: 'med@example.se', send: async (email, content) => { link = JSON.stringify([email, content]); return 'sent'; } });
  const token = /[#=]([\w-]{43})/.exec(link)?.[1];
  assert.deepEqual(await confirmSubscription(db, { token, now: NOW }), { status: 204 });
  await write(db, 'DELETE FROM mail_sends');
  assert.equal(await subscribe(db, { email: 'med@example.se' }), 202);
  assert.equal(await reset(db), 202);
  assert.deepEqual(await kinds(db), {});
});

test('(MT6) tar en annan anmälan den sista platsen efter svaret skickas inget mejl', async (t) => {
  const db = await open(t);
  const { status, finish } = await requestSubscription(db, { email: 'sen@example.se', ip: nextIp(), now: NOW, appUrl: BASE, send: async () => assert.fail('ett mejl skickades') });
  assert.equal(status, 202);
  await bookMails(db, { kind: 'newsletter', count: 20, now: NOW });
  await finish();
  assert.deepEqual([await kinds(db), await readRows(db, 'SELECT * FROM newsletter_subscribers')], [{ newsletter: 20 }, []]);
});

test('(MT7) bara mail.js når Resend, och varje modul som skickar mejl bokför dem', async () => {
  const directory = new URL('../src/server/', import.meta.url);
  const files = (await readdir(directory)).filter((name) => name.endsWith('.js'));
  const sources = new Map(await Promise.all(files.map(async (name) => [name, await readFile(new URL(name, directory), 'utf8')])));
  const having = (text) => files.filter((name) => sources.get(name).includes(text)).sort();
  assert.deepEqual(having('resend.com'), ['mail.js']);
  const senders = having("'./mail.js'");
  assert.deepEqual(senders, ['account.js', 'auth.js', 'mailings.js', 'newsletter.js', 'partner.js']);
  assert.deepEqual(having('bookMails(db').filter((name) => name !== 'mail-limits.js'), senders);
});

test('(MT8) är taket nått skrivs en rad per sort och timme, med antalet sedan förra raden', (t) => {
  const lines = [];
  t.mock.method(console, 'error', (line) => lines.push(line));
  const row = (sort) => `Mejlet skickades inte: taket för antalet mejl är nått (${sort}).`;
  const start = 100 * DAY;
  const log = (sort, ms) => logMailFull(sort, { now: at(start + ms) });
  for (let i = 0; i < 20; i += 1) {
    log('nytt lösenord', i);
  }
  log('nyhetsbrev', 1);
  assert.deepEqual(lines.splice(0), [row('nytt lösenord'), row('nyhetsbrev')]);
  log('nytt lösenord', HOUR - 1);
  assert.deepEqual(lines.splice(0), []);
  log('nytt lösenord', HOUR);
  assert.deepEqual(lines.splice(0), [`${row('nytt lösenord')} 20 till sedan förra raden.`]);
  log('nytt lösenord', 2 * HOUR - 1);
  assert.deepEqual(lines.splice(0), []);
  log('nytt lösenord', 2 * HOUR);
  assert.deepEqual(lines.splice(0), [`${row('nytt lösenord')} 1 till sedan förra raden.`]);
  log('nytt lösenord', 3 * HOUR);
  log('nytt lösenord', 0);
  assert.deepEqual(lines, [row('nytt lösenord'), row('nytt lösenord')]);
});

test('(MT8) nytt lösenord, bytt adress och nyhetsbrev skriver raden för sin egen sort', async (t) => {
  const db = await open(t, 1);
  const lines = [];
  console.error.mock.mockImplementation((line) => lines.push(line));
  const now = at(300 * DAY);
  // Taket nås efter att begäran har godtagits.
  const fill = () => bookMails(db, { kind: 'code', count: 100, now });
  const { finish: finishReset } = await requestPasswordReset(db, { email: 'konto-0@example.se', ip: nextIp(), now, appUrl: BASE, send: async () => 'sent' });
  const { finish: finishNewsletter } = await requestSubscription(db, { email: nextEmail(), ip: nextIp(), now, appUrl: BASE, send: async () => 'sent' });
  await fill();
  await finishReset();
  await finishNewsletter();
  await tellEmailChanged(db, { email: 'konto-0@example.se', now, send: async () => 'sent' });
  assert.deepEqual(lines, ['nytt lösenord', 'nyhetsbrev', 'bytt adress'].map((sort) => `Mejlet skickades inte: taket för antalet mejl är nått (${sort}).`));
});
