import assert from 'node:assert/strict';
import { test } from 'node:test';

import { requestDeleteCode, requestEmailChange } from '../src/server/account.js';
import { requestCode, requestPasswordReset } from '../src/server/auth.js';
import { MEMORY_PATH, openDatabase, readRows, write } from '../src/server/db.js';
import { ALL_MAIL_PER_DAY } from '../src/server/mail-limits.js';
import { runDailyMailings } from '../src/server/mailings.js';
import { NEWSLETTER_LIMITS, requestSubscription } from '../src/server/newsletter.js';
import { PARTNER_INVITE_LIMITS, requestInvite } from '../src/server/partner.js';
import { TEST_PASSWORD, sessionFor, signIn } from './helpers/account.js';
import { insert } from './helpers/migration.js';
import { insertAccount } from './helpers/sql.js';

// (MT1)-(MT3) ARKITEKTUR.md, "Mejltaken tillsammans". Sändaren är alltid utbytt.

const BASE = 'https://exempel.test';
const NOW = '2026-12-20T22:00:00.000Z';
const HOUR = 3600000;
const at = (hours) => new Date(Date.parse(NOW) + hours * HOUR).toISOString();
const RESEND_PER_DAY = 100;
const RESEND_PER_MONTH = 3000;
const ACCOUNTS = 41;

async function open(t) {
  const db = await openDatabase(MEMORY_PATH, { log: () => undefined });
  t.after(() => db.close());
  const previous = process.env.APP_URL;
  process.env.APP_URL = BASE;
  t.after(() => { if (previous === undefined) { delete process.env.APP_URL; } else { process.env.APP_URL = previous; } });
  for (let i = 0; i < ACCOUNTS; i += 1) {
    const id = `konto-${i}`;
    await insertAccount(db, id, `${id}@example.se`, NOW);
    await insert(db, 'mail_settings', { user_id: id, reminders: 1, monthly_report: 0, unsubscribe_key: id });
    await insert(db, 'month_items', {
      id: `post-${i}`, user_id: id, month: '2026-12', kind: 'expense', name: 'El', amount_ore: 100, category: 'electricity', created_at: NOW,
      occurred_on: '2026-12-22', is_bill: 1, remind_days: 5
    });
  }
  return db;
}

let ip = 0;
const nextIp = () => { ip += 1; return `ip-${ip}`; };

// Varje sort skickar så mycket den får vid now. Svaret är antalet mejl.
const SOURCES = {
  utskick: async (db, now) => {
    let sent = 0;
    await runDailyMailings(db, { today: now.slice(0, 10), now, clock: () => now, sendReminder: async () => { sent += 1; return 'sent'; }, pause: async () => {} });
    return sent;
  },
  inbjudningar: async (db, now) => {
    let sent = 0;
    for (let i = 0; i < ACCOUNTS; i += 1) {
      const userId = `konto-${i}`;
      await requestInvite(db, { userId, sessionToken: await sessionFor(db, userId, now), email: `v${i}-${now.slice(0, 13)}@example.se`, ip: nextIp(), now, appUrl: BASE, send: async () => { sent += 1; return 'sent'; } });
    }
    return sent;
  },
  nyhetsbrev: async (db, now) => {
    let sent = 0;
    for (let i = 0; i < 25; i += 1) {
      const result = await requestSubscription(db, { email: `n${i}-${now.slice(0, 13)}@example.se`, ip: nextIp(), now, appUrl: BASE, send: async () => { sent += 1; return 'sent'; } });
      await result.finish?.();
    }
    return sent;
  }
};

test('(MT1) koderna har minst 40 av 100 mejl varje dygn, också en hel månad inom 3 000', () => {
  assert.equal(ALL_MAIL_PER_DAY, 56);
  assert.ok(RESEND_PER_DAY - ALL_MAIL_PER_DAY >= 40);
  assert.ok(31 * (ALL_MAIL_PER_DAY + 40) <= RESEND_PER_MONTH);
});

test('(MT2) allt utom koderna får tillsammans plats i 56 mejl, i vilken ordning de än kommer och över midnatt UTC', async (t) => {
  const own = { utskick: 40, inbjudningar: PARTNER_INVITE_LIMITS.appDay, nyhetsbrev: NEWSLETTER_LIMITS.allDay };
  assert.ok(Object.values(own).reduce((sum, limit) => sum + limit) > ALL_MAIL_PER_DAY, 'utan det gemensamma taket får de inte plats');
  for (const order of [['utskick', 'inbjudningar', 'nyhetsbrev'], ['inbjudningar', 'nyhetsbrev', 'utskick'], ['nyhetsbrev', 'utskick', 'inbjudningar']]) {
    await t.test(order.join(), async (t2) => {
      const db = await open(t2);
      const sent = [];
      for (const source of order) {
        sent.push(await SOURCES[source](db, NOW));
      }
      const [first, second, third] = order.map((source) => own[source]);
      assert.deepEqual(sent, [first, Math.min(second, 56 - first), Math.max(0, Math.min(third, 56 - first - second))]);
      assert.equal(sent.reduce((sum, count) => sum + count), 56);
      // Klockan 01 dagen efter är det ett nytt dygn hos Resend, men mejlen räknas ännu.
      for (const hours of [3, 23.9]) {
        for (const source of order) {
          assert.equal(await SOURCES[source](db, at(hours)), 0, `${source} efter ${hours} timmar`);
        }
      }
      assert.ok(await SOURCES[order[0]](db, at(24.1)) > 0, 'ett dygn senare är platsen ledig');
    });
  }
});

test('(MT2) koderna för konton går igenom när allt annat är fullt', async (t) => {
  const db = await open(t);
  for (const source of Object.keys(SOURCES)) {
    await SOURCES[source](db, NOW);
  }
  let sent = 0;
  const send = async () => { sent += 1; return 'sent'; };
  const base = { now: NOW, appUrl: BASE, send };
  await signIn(db, { email: 'anna@example.se', now: '2026-12-18T00:00:00.000Z' });
  const [{ id: userId }] = await readRows(db, "SELECT id FROM users WHERE email = 'anna@example.se'");
  const sessionToken = await sessionFor(db, userId, NOW);
  for (let i = 0; i < 20; i += 1) {
    assert.equal((await requestCode(db, { ...base, ip: nextIp(), email: `k${i}@example.se`, password: TEST_PASSWORD })).status, 202);
    const reset = await requestPasswordReset(db, { ...base, ip: nextIp(), email: `konto-${i}@example.se` });
    assert.equal(reset.status, 202);
    await reset.finish();
  }
  assert.equal(sent, 40);
  assert.equal((await requestDeleteCode(db, { ...base, userId, sessionToken, ip: nextIp(), password: TEST_PASSWORD })).status, 202);
  assert.equal((await requestEmailChange(db, { ...base, userId, sessionToken, ip: nextIp(), email: 'ny@example.se', sendOld: send, sendNew: send })).status, 202);
  assert.equal(sent + 56 <= RESEND_PER_DAY, true);
});

test('(MT3) koderna räknas: vid 56 är allt annat stopp, och vid 55 får ett mejl plats', async (t) => {
  for (const source of Object.keys(SOURCES)) {
    await t.test(source, async (t2) => {
      const db = await open(t2);
      for (const [count, expected] of [[56, 0], [55, 1]]) {
        await write(db, 'DELETE FROM login_codes');
        for (let i = 0; i < count; i += 1) {
          await insert(db, 'login_codes', {
            id: `k-${i}`, email: `k${i}@example.se`, token_hash: `t-${i}`, code_hash: 'c', request_ip: `x-${i}`, attempts: 0, created_at: NOW, expires_at: NOW, password_hash: 'h', password_salt: 's'
          });
        }
        assert.equal(await SOURCES[source](db, NOW), expected, `${count} koder`);
      }
    });
  }
});
