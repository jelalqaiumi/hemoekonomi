import assert from 'node:assert/strict';
import { test } from 'node:test';

import { logOutEverywhere, deleteAccount, requestDeleteCode } from '../src/server/account.js';
import { AUTH_MESSAGES, NOT_LOGGED_IN_MESSAGE, hashToken, lockMailRequests, requestPasswordReset, requireSession, resetPassword } from '../src/server/auth.js';
import { MEMORY_PATH, openDatabase, readRows, write } from '../src/server/db.js';
import { budgetOwnerFor } from '../src/server/partner-access.js';
import {
  INVITE_TTL_MS,
  PARTNER_INVITE_LIMITS,
  PARTNER_MESSAGES,
  answerInvite,
  cancelInvite,
  readInvite,
  readPartner,
  removeLink,
  requestInvite,
  setSharing
} from '../src/server/partner.js';
import { TEST_PASSWORD, sessionFor, signIn } from './helpers/account.js';
import { insertAccount } from './helpers/sql.js';

// (PA9)-(PA12) ARKITEKTUR.md, "Etapp 6.6a". Inget test skickar ett mejl: sändaren är
// alltid utbytt.

const NOW = '2026-12-30T10:00:00.000Z';
const URL_BASE = 'https://exempel.test';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const GONE = { status: 410, message: PARTNER_MESSAGES.inviteGone };
const OTHER = { status: 403, message: PARTNER_MESSAGES.inviteOtherAddress };
const LINKED = { status: 422, message: PARTNER_MESSAGES.alreadyLinked };
const LINK_GONE = { status: 404, message: PARTNER_MESSAGES.linkGone };
const TOO_MANY = { status: 429, message: PARTNER_MESSAGES.tooManyInvites };
const DONE = { status: 204 };
const LOGGED_OUT = { status: 401, message: NOT_LOGGED_IN_MESSAGE };
const SESSION_LOCK = 'SELECT id FROM sessions WHERE token_hash = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ? FOR SHARE';

const at = (ms) => new Date(Date.parse(NOW) + ms).toISOString();
const address = (id) => `${id}@example.se`;

const sessionOf = (id) => `session-${id}`;

// Ett konto med en session som gäller i alla testens tider.
async function account(db, id) {
  await insertAccount(db, id, address(id), NOW);
  await write(db, 'INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', [sessionOf(id), id, hashToken(sessionOf(id)), NOW, at(60 * DAY)]);
}

async function database(t, ids = ['anna', 'berit', 'cecilia', 'doris']) {
  const db = await openDatabase(MEMORY_PATH, { log: () => undefined });
  t.after(() => db.close());
  for (const id of ids) {
    await account(db, id);
  }
  return db;
}

// Skickar en inbjudan och ger svaret, mejlen och tokenet ur länken.
async function invite(db, from, to, { now = NOW, ip = '10.0.0.1', outcome = 'sent' } = {}) {
  const mails = [];
  const answer = await requestInvite(db, {
    userId: from, sessionToken: sessionOf(from), email: to, ip, now, appUrl: URL_BASE,
    send: async (email, content) => {
      mails.push([email, content]);
      return outcome;
    }
  });
  return { answer, mails, token: mails[0]?.[1].link.split('#partner=')[1] };
}

const answerAs = (db, userId, token, accept = true, now = NOW) => answerInvite(db, { userId, sessionToken: sessionOf(userId), token, accept, now });
const shareAs = (db, userId, linkId, shares, sessionToken = sessionOf(userId), now = NOW) => setSharing(db, { userId, sessionToken, linkId, shares, now });
const all = (db, table) => readRows(db, `SELECT * FROM ${table} ORDER BY 1`);
const invited = async (db) => (await all(db, 'partner_invites')).map((row) => row.user_id);
const links = async (db) => (await all(db, 'partner_links')).map((row) => [row.user_id, row.partner_id, row.shares]);
const requests = (db) => all(db, 'mail_requests');

async function link(db, first, second, linkId) {
  for (const [own, other] of [[first, second], [second, first]]) {
    await write(db, 'INSERT INTO partner_links (user_id, partner_id, link_id, shares, created_at) VALUES (?, ?, ?, 0, ?)', [own, other, linkId, NOW]);
  }
}

// ---------------------------------------------------------------------------
// (PA9) inbjudan
// ---------------------------------------------------------------------------

function spy(db) {
  const statements = [];
  return {
    statements,
    run(sql, params) {
      statements.push(sql);
      return db.run(sql, params);
    },
    transaction: (work) => db.transaction(work)
  };
}

test('(PA9) en adress med och utan konto ger samma svar, samma satser och ett likadant mejl', async (t) => {
  const seen = [];
  for (const email of ['berit@example.se', 'ingen@example.se']) {
    const db = await database(t);
    const spied = spy(db);
    const { answer, mails, token } = await invite(spied, 'anna', email);
    assert.deepEqual(answer, { status: 202, invite: { email, expiresAt: at(INVITE_TTL_MS) } });
    assert.deepEqual(mails, [[email, { inviter: address('anna'), link: `${URL_BASE}/app#partner=${token}` }]]);
    assert.match(token, /^[\w-]{43}$/);
    assert.deepEqual(await all(db, 'partner_invites'), [{ user_id: 'anna', email, token_hash: hashToken(token), created_at: NOW, expires_at: at(INVITE_TTL_MS) }]);
    const [request] = await requests(db);
    assert.deepEqual(request, { ...request, purpose: 'invite', account_ref: 'anna', email, request_ip: '10.0.0.1', created_at: NOW });
    seen.push(spied.statements);
  }
  assert.deepEqual(seen[0], seen[1]);
  // Mejltakens lås är först, och kontot låses före allt annat.
  assert.match(seen[0][0], /pg_advisory_xact_lock/);
  assert.equal(seen[0][1], 'SELECT email FROM users WHERE id = ? FOR UPDATE');
  assert.equal(seen[0][2], SESSION_LOCK);
  assert.equal(seen[0].filter((sql) => /\busers\b/.test(sql)).length, 1, 'den inbjudna adressen slås upp');
  assert.equal(INVITE_TTL_MS, 7 * DAY);
});

test('(PA9) fel adress, den egna adressen, en befintlig partner och ett borttaget konto nekas utan mejl och utan rader', async (t) => {
  const db = await database(t);
  await link(db, 'cecilia', 'doris', 'k');
  for (const [from, to, expected] of [
    ['anna', 'inte-en-adress', { status: 400, message: AUTH_MESSAGES.invalidEmail, field: 'email' }],
    ['anna', undefined, { status: 400, message: AUTH_MESSAGES.invalidEmail, field: 'email' }],
    ['anna', ' ANNA@example.se ', { status: 400, message: PARTNER_MESSAGES.ownAddress, field: 'email' }],
    ['cecilia', address('anna'), LINKED],
    ['borta', address('anna'), { status: 401, message: NOT_LOGGED_IN_MESSAGE }]
  ]) {
    const { answer, mails } = await invite(db, from, to);
    assert.deepEqual(answer, expected, `${from} ${to}`);
    assert.deepEqual(mails, []);
  }
  assert.deepEqual([await invited(db), await requests(db)], [[], []]);
  const { mails } = await invite(db, 'anna', ' Berit@Example.SE ');
  assert.equal(mails[0][0], address('berit'));
});

test('(PA9) en ny inbjudan ersätter den egna gamla, rensar utgångna och rör inte andras', async (t) => {
  const db = await database(t);
  const first = await invite(db, 'anna', address('berit'));
  await invite(db, 'cecilia', address('doris'), { now: at(-INVITE_TTL_MS), ip: '10.0.0.2' });
  await invite(db, 'doris', address('cecilia'), { now: at(1 - INVITE_TTL_MS), ip: '10.0.0.3' });
  assert.deepEqual(await invited(db), ['anna', 'cecilia', 'doris']);
  const second = await invite(db, 'anna', 'ny@example.se');
  assert.deepEqual(await invited(db), ['anna', 'doris']);
  assert.deepEqual(await answerAs(db, 'berit', first.token), GONE);
  assert.notEqual(second.token, first.token);
  await cancelInvite(db, { userId: 'anna' });
  assert.deepEqual(await invited(db), ['doris']);
  await cancelInvite(db, { userId: 'anna' });
});

// ---------------------------------------------------------------------------
// (PA10) taken och utfallet av mejlet
// ---------------------------------------------------------------------------

test('(PA10) failed tar bort inbjudan men räknas, unknown lämnar den, och en senare inbjudan rörs inte', async (t) => {
  const db = await database(t);
  const failed = await invite(db, 'anna', address('berit'), { outcome: 'failed' });
  assert.deepEqual(failed.answer, { status: 502, message: AUTH_MESSAGES.mailSendFailed });
  assert.deepEqual([await invited(db), (await requests(db)).length], [[], 1]);
  assert.deepEqual(await answerAs(db, 'berit', failed.token), GONE);

  const unknown = await invite(db, 'anna', address('berit'), { outcome: 'unknown' });
  assert.deepEqual(unknown.answer, { status: 202, invite: { email: address('berit'), expiresAt: at(INVITE_TTL_MS) }, uncertain: true });
  assert.deepEqual(await invited(db), ['anna']);

  // Medan det första mejlet nekas har kontot skickat en ny inbjudan: den står kvar.
  const db2 = await database(t);
  let newer;
  const answer = await requestInvite(db2, {
    userId: 'anna', sessionToken: sessionOf('anna'), email: address('berit'), now: NOW, appUrl: URL_BASE,
    send: async () => {
      newer = await invite(db2, 'anna', 'annan@example.se');
      return 'failed';
    }
  });
  assert.equal(answer.status, 502);
  assert.deepEqual((await all(db2, 'partner_invites')).map((row) => row.token_hash), [hashToken(newer.token)]);
});

// Rader som redan är räknade: count stycken med samma värden, age millisekunder gamla.
async function counted(db, count, { purpose = 'invite', account = null, email = null, ip = null, age = 0 }) {
  const { n } = (await readRows(db, 'SELECT COUNT(*) AS n FROM mail_requests'))[0];
  for (let i = n; i < n + count; i += 1) {
    await write(
      db,
      'INSERT INTO mail_requests (id, purpose, account_ref, email, request_ip, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [`rad-${i}`, purpose, account ?? `konto-${i}`, email ?? `adress-${i}@example.se`, ip ?? `ip-${i}`, at(-age)]
    );
  }
}

test('(PA10) varje tak på båda sidor om gränsen, i antal och i tid, och andra mejl räknas inte', async (t) => {
  assert.deepEqual(PARTNER_INVITE_LIMITS, { userHour: 3, userDay: 5, ipHour: 5, ipDay: 10, emailAndUserDay: 2, emailAndIpDay: 2, emailDay: 4, appDay: 30 });
  const email = address('berit');
  const ip = '10.0.0.1';
  for (const [name, limit, same, window] of [
    ['kontot per timme', 3, { account: 'anna' }, HOUR],
    ['kontot per dygn', 5, { account: 'anna' }, DAY],
    ['IP-adressen per timme', 5, { ip }, HOUR],
    ['IP-adressen per dygn', 10, { ip }, DAY],
    ['adressen och kontot per dygn', 2, { email, account: 'anna' }, DAY],
    ['adressen och IP-adressen per dygn', 2, { email, ip }, DAY],
    ['adressen per dygn', 4, { email }, DAY],
    ['hela appen per dygn', 30, {}, DAY]
  ]) {
    await t.test(name, async (t2) => {
      // Ett dygnstak prövas med rader äldre än en timme, så att timtaket inte svarar.
      const age = window === DAY ? HOUR + 1 : 0;
      for (const [count, extra, expected] of [
        [limit - 1, {}, 202],
        [limit, {}, 429],
        [limit, { age: window }, 429],
        [limit, { age: window + 1 }, 202],
        // Ett mejl var, så att 30 ryms i det gemensamma taket.
        [limit, { purpose: 'delete' }, 202]
      ]) {
        const db = await database(t2, ['anna']);
        await counted(db, count, { ...same, age, ...extra });
        const { answer, mails } = await invite(db, 'anna', email, { ip });
        const label = `${count} ${JSON.stringify(extra)}`;
        assert.equal(answer.status, expected, label);
        if (expected === 429) {
          assert.deepEqual([answer, mails, await invited(db)], [TOO_MANY, [], []], label);
          assert.equal((await requests(db)).length, count, 'en nekad inbjudan räknas inte');
        }
      }
    });
  }
});

test('(PA10) ett borttaget konto nollställer inte taken för adressen och IP-adressen', async (t) => {
  const db = await database(t, []);
  await signIn(db, { email: 'anna@example.se', now: NOW });
  const [{ id: anna }] = await readRows(db, 'SELECT id FROM users');
  await write(db, 'INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', ['s', anna, hashToken(sessionOf(anna)), NOW, at(DAY)]);
  await account(db, 'cecilia');
  for (let i = 0; i < 2; i += 1) {
    assert.equal((await invite(db, anna, address('berit'))).answer.status, 202);
  }
  const sessionToken = await sessionFor(db, anna, NOW);
  const { token } = await requestDeleteCode(db, { userId: anna, sessionToken, password: TEST_PASSWORD, now: NOW, makeCode: () => '123456', send: async () => 'sent' });
  assert.deepEqual(await deleteAccount(db, { userId: anna, sessionToken, token, code: '123456', now: NOW }), DONE);
  assert.deepEqual(await invited(db), []);
  assert.deepEqual((await invite(db, 'cecilia', address('berit'))).answer, TOO_MANY, 'samma IP-adress');
  assert.equal((await invite(db, 'cecilia', address('berit'), { ip: '10.0.0.9' })).answer.status, 202, 'en annan IP-adress');
});

test('(PA10) ett konto kan inte ensamt fylla den inbjudna adressens tak', async (t) => {
  const db = await database(t);
  const statuses = [];
  for (let i = 0; i < 6; i += 1) {
    statuses.push((await invite(db, 'cecilia', address('berit'), { ip: `10.0.1.${i}`, now: at(i * HOUR + i) })).answer.status);
  }
  assert.deepEqual(statuses, [202, 202, 429, 429, 429, 429]);
  assert.equal((await invite(db, 'anna', address('berit'), { ip: '10.0.0.7', now: at(6 * HOUR) })).answer.status, 202);
});

test('(PA10) inbjudningarna tar inte av taken för nytt lösenord och kontots koder', async (t) => {
  const db = await database(t);
  await counted(db, 29, { email: address('berit'), ip: '10.0.0.1' });
  const { status } = await requestPasswordReset(db, { email: address('berit'), ip: '10.0.0.1', now: NOW, appUrl: URL_BASE, send: async () => 'sent' });
  assert.equal(status, 202);
});

// ---------------------------------------------------------------------------
// (PA11) svaret på inbjudan
// ---------------------------------------------------------------------------

test('(PA11) Tacka ja kopplar ihop båda med Nej, och tar bort bådas inbjudningar men inte andras', async (t) => {
  const db = await database(t);
  const { token } = await invite(db, 'anna', address('berit'));
  await invite(db, 'berit', address('doris'), { ip: '10.0.0.2' });
  await invite(db, 'cecilia', address('doris'), { ip: '10.0.0.3' });
  assert.deepEqual(await readInvite(db, { userId: 'berit', token, now: NOW }), { status: 200, email: address('anna') });
  assert.deepEqual(await links(db), [], 'att läsa inbjudan kopplar ingen');
  assert.deepEqual(await answerInvite(db, { userId: 'berit', sessionToken: sessionOf('berit'), token, accept: true, now: NOW, makeId: () => 'koppling' }), DONE);
  assert.deepEqual(await all(db, 'partner_links'), [
    { user_id: 'anna', partner_id: 'berit', link_id: 'koppling', shares: 0, created_at: NOW },
    { user_id: 'berit', partner_id: 'anna', link_id: 'koppling', shares: 0, created_at: NOW }
  ]);
  assert.deepEqual(await invited(db), ['cecilia']);
  assert.deepEqual([await budgetOwnerFor(db, 'anna'), await budgetOwnerFor(db, 'berit')], [null, null]);
  assert.deepEqual(await answerAs(db, 'berit', token), GONE, 'länken gäller en gång');
});

test('(PA11) Tacka nej tar bort bara den inbjudan', async (t) => {
  const db = await database(t);
  const { token } = await invite(db, 'anna', address('berit'));
  await invite(db, 'cecilia', address('berit'), { ip: '10.0.0.3' });
  assert.deepEqual(await answerAs(db, 'berit', token, false), DONE);
  assert.deepEqual([await invited(db), await links(db)], [['cecilia'], []]);
  assert.deepEqual(await answerAs(db, 'berit', token, false), GONE);
});

test('(PA11) både länken och adressen krävs, också för att se vem som bjöd in och för att tacka nej', async (t) => {
  const db = await database(t);
  const { token } = await invite(db, 'anna', address('berit'));
  const before = await all(db, 'partner_invites');
  for (const [name, userId, given, expected, answered = expected] of [
    ['rätt länk och fel adress', 'cecilia', token, OTHER],
    ['fel länk och rätt adress', 'berit', 'x'.repeat(43), GONE],
    ['tom länk', 'berit', '', GONE],
    ['länken är inget', 'berit', undefined, GONE],
    ['för lång länk', 'berit', 'x'.repeat(201), GONE],
    ['den som bjöd in', 'anna', token, GONE],
    ['ett borttaget konto', 'borta', token, OTHER, LOGGED_OUT]
  ]) {
    assert.deepEqual(await readInvite(db, { userId, token: given, now: NOW }), expected, `${name}: visa`);
    for (const accept of [true, false]) {
      assert.deepEqual(await answerAs(db, userId, given, accept), answered, `${name}: ${accept}`);
    }
  }
  assert.deepEqual([await all(db, 'partner_invites'), await links(db)], [before, []]);
});

test('(PA11) länken gäller i sju dygn', async (t) => {
  for (const [ms, expected] of [[INVITE_TTL_MS - 1, true], [INVITE_TTL_MS, false]]) {
    const db = await database(t);
    const { token } = await invite(db, 'anna', address('berit'));
    const now = at(ms);
    assert.equal((await readInvite(db, { userId: 'berit', token, now })).status, expected ? 200 : 410);
    assert.equal((await readPartner(db, { userId: 'anna', now })).invite !== null, expected);
    assert.equal((await answerAs(db, 'berit', token, true, now)).status, expected ? 204 : 410);
  }
});

test('(PA11) den som har en partner får inte en till, och två inbjudningar till samma person', async (t) => {
  const db = await database(t);
  const first = await invite(db, 'anna', address('berit'));
  const second = await invite(db, 'cecilia', address('berit'), { ip: '10.0.0.3' });
  assert.deepEqual(await answerAs(db, 'berit', first.token), DONE);
  assert.deepEqual(await answerAs(db, 'berit', second.token), LINKED);
  assert.deepEqual([await invited(db), await links(db)], [['cecilia'], [['anna', 'berit', 0], ['berit', 'anna', 0]]]);
  // Efter att kopplingen tagits bort gäller den andra.
  const { partner } = await readPartner(db, { userId: 'berit', now: NOW });
  assert.deepEqual(await removeLink(db, { userId: 'berit', linkId: partner.linkId }), DONE);
  assert.deepEqual(await answerAs(db, 'berit', second.token), DONE);
  assert.deepEqual(await links(db), [['berit', 'cecilia', 0], ['cecilia', 'berit', 0]]);
});

test('(PA11) korsade inbjudningar och två svar samtidigt ger en koppling', async (t) => {
  const db = await database(t);
  const fromAnna = await invite(db, 'anna', address('berit'));
  const fromBerit = await invite(db, 'berit', address('anna'), { ip: '10.0.0.2' });
  const crossed = await Promise.all([answerAs(db, 'berit', fromAnna.token), answerAs(db, 'anna', fromBerit.token)]);
  assert.deepEqual(crossed.map(({ status }) => status).sort(), [204, 410]);
  assert.deepEqual([(await links(db)).length, await invited(db)], [2, []]);

  const db2 = await database(t);
  const { token } = await invite(db2, 'anna', address('berit'));
  const twice = await Promise.all([answerAs(db2, 'berit', token), answerAs(db2, 'berit', token)]);
  assert.deepEqual(twice.map(({ status }) => status).sort(), [204, 410]);
  assert.equal((await links(db2)).length, 2);
});

test('(PA11) båda kontona låses i ordning, och inbjudan läses igen under låset', async (t) => {
  const db = await database(t);
  const { token } = await invite(db, 'berit', address('anna'));
  const spied = spy(db);
  assert.deepEqual(await answerAs(spied, 'anna', token), DONE);
  assert.deepEqual(spied.statements.slice(0, 4), [
    'SELECT user_id, email, expires_at FROM partner_invites WHERE token_hash = ?',
    'SELECT id, email FROM users WHERE id IN (?, ?) ORDER BY id FOR UPDATE',
    SESSION_LOCK,
    'SELECT user_id, email, expires_at FROM partner_invites WHERE token_hash = ? FOR UPDATE'
  ]);
  // Inbjudan försvinner mellan de två läsningarna.
  const { token: next } = await invite(db, 'cecilia', address('doris'), { ip: '10.0.0.3' });
  const interrupted = {
    async run(sql, params) {
      if (sql.includes('FROM users WHERE id IN')) {
        await db.run('DELETE FROM partner_invites', []);
      }
      return db.run(sql, params);
    },
    transaction: (work) => db.transaction(work)
  };
  assert.deepEqual(await answerAs(interrupted, 'doris', next), GONE);
  assert.equal((await links(db)).length, 2);
});

test('(PA11) byter den inbjudna adress går inbjudan inte att besvara, och byter den som bjöd in visas den nya', async (t) => {
  const db = await database(t);
  const { token } = await invite(db, 'anna', address('berit'));
  await write(db, "UPDATE users SET email = 'nya-berit@example.se' WHERE id = 'berit'");
  assert.deepEqual(await answerAs(db, 'berit', token), OTHER);
  await write(db, "UPDATE users SET email = 'berit@example.se' WHERE id = 'berit'");
  await write(db, "UPDATE users SET email = 'nya-anna@example.se' WHERE id = 'anna'");
  assert.deepEqual(await readInvite(db, { userId: 'berit', token, now: NOW }), { status: 200, email: 'nya-anna@example.se' });
});

test('(PA11) raderas den som bjöd in är inbjudan borta', async (t) => {
  const db = await database(t);
  const { token } = await invite(db, 'anna', address('berit'));
  await write(db, "DELETE FROM users WHERE id = 'anna'");
  assert.deepEqual(await readInvite(db, { userId: 'berit', token, now: NOW }), GONE);
  assert.deepEqual(await answerAs(db, 'berit', token), GONE);
});

// ---------------------------------------------------------------------------
// (PA12) det egna svaret och kopplingen
// ---------------------------------------------------------------------------

test('(PA12) svaret och borttagningen kräver den egna kopplingens linkId, och ändrar bara det egna', async (t) => {
  const db = await database(t);
  await link(db, 'anna', 'berit', 'k-1');
  await link(db, 'cecilia', 'doris', 'k-2');
  const share = (userId, linkId, shares) => shareAs(db, userId, linkId, shares);
  assert.deepEqual(await share('anna', 'k-1', true), DONE);
  const expected = [['anna', 'berit', 1], ['berit', 'anna', 0], ['cecilia', 'doris', 0], ['doris', 'cecilia', 0]];
  assert.deepEqual(await links(db), expected);
  assert.deepEqual([await budgetOwnerFor(db, 'berit'), await budgetOwnerFor(db, 'anna')], ['anna', null]);
  assert.deepEqual(await readPartner(db, { userId: 'anna', now: NOW }), { partner: { linkId: 'k-1', email: address('berit'), shares: true, partnerShares: false }, invite: null });
  assert.deepEqual(await readPartner(db, { userId: 'berit', now: NOW }), { partner: { linkId: 'k-1', email: address('anna'), shares: false, partnerShares: true }, invite: null });

  for (const linkId of ['k-0', 'k-2', '']) {
    assert.deepEqual(await share('berit', linkId, true), LINK_GONE, linkId);
    assert.deepEqual(await removeLink(db, { userId: 'berit', linkId }), LINK_GONE, linkId);
  }
  await account(db, 'eva');
  // En annans väntande inbjudan syns inte heller.
  await write(db, "INSERT INTO partner_invites (user_id, email, token_hash, created_at, expires_at) VALUES ('anna', 'inbjuden@example.se', 'h', ?, ?)", [NOW, at(DAY)]);
  assert.deepEqual(await share('eva', 'k-1', true), LINK_GONE);
  assert.deepEqual(await removeLink(db, { userId: 'eva', linkId: 'k-1' }), LINK_GONE);
  assert.deepEqual(await readPartner(db, { userId: 'eva', now: NOW }), { partner: null, invite: null });
  assert.deepEqual(await links(db), expected);

  assert.deepEqual(await share('anna', 'k-1', false), DONE);
  assert.equal(await budgetOwnerFor(db, 'berit'), null);
  assert.deepEqual(await share('anna', 'k-1', true), DONE);
  assert.deepEqual(await removeLink(db, { userId: 'berit', linkId: 'k-1' }), DONE);
  assert.deepEqual(await links(db), [['cecilia', 'doris', 0], ['doris', 'cecilia', 0]]);
  assert.equal(await budgetOwnerFor(db, 'berit'), null);
});

test('(PA12) en gammal flik kan inte svara Ja till en ny partner', async (t) => {
  const db = await database(t);
  await link(db, 'anna', 'berit', 'k-1');
  await removeLink(db, { userId: 'anna', linkId: 'k-1' });
  await link(db, 'anna', 'cecilia', 'k-3');
  assert.deepEqual(await shareAs(db, 'anna', 'k-1', true), LINK_GONE);
  assert.deepEqual(await removeLink(db, { userId: 'anna', linkId: 'k-1' }), LINK_GONE);
  assert.deepEqual(await links(db), [['anna', 'cecilia', 0], ['cecilia', 'anna', 0]]);
});

test('(PA6) ett nytt lösenord genom Glömt lösenordet? gör svaret till Nej och tar bort inbjudan, bara för det kontot', async (t) => {
  const db = await database(t);
  await link(db, 'anna', 'berit', 'k-1');
  await write(db, 'UPDATE partner_links SET shares = 1');
  await invite(db, 'cecilia', address('doris'));
  for (const [userId, expectedLinks, expectedInvites] of [
    ['anna', [['anna', 'berit', 0], ['berit', 'anna', 1]], ['cecilia']],
    ['cecilia', [['anna', 'berit', 0], ['berit', 'anna', 1]], []]
  ]) {
    let resetLink;
    const { finish } = await requestPasswordReset(db, {
      email: address(userId), now: NOW, appUrl: URL_BASE,
      send: async (_, sent) => {
        resetLink = sent;
        return 'sent';
      }
    });
    await finish();
    assert.equal((await resetPassword(db, { token: 'fel', password: TEST_PASSWORD, now: NOW })).status, 400);
    assert.equal((await resetPassword(db, { token: resetLink.split('aterstall=')[1], password: TEST_PASSWORD, now: NOW })).status, 204);
    assert.deepEqual([await links(db), await invited(db)], [expectedLinks, expectedInvites]);
  }
});

// De tre skrivningarna som ger eller ändrar rätten att läsa Annas budget eller Berits, var
// och en gjord av Berit, och det som ska stå kvar när den nekas.
const RIGHTS = Object.freeze({
  svaret: {
    prepare: (db) => link(db, 'anna', 'berit', 'k-1'),
    run: (db, sessionToken, now) => shareAs(db, 'berit', 'k-1', true, sessionToken, now)
  },
  'ja till en inbjudan': {
    prepare: async (db) => (await invite(db, 'anna', address('berit'))).token,
    run: (db, sessionToken, now, token) => answerInvite(db, { userId: 'berit', sessionToken, token, accept: true, now })
  },
  'en ny inbjudan': {
    prepare: () => undefined,
    run: (db, sessionToken, now) => requestInvite(db, {
      userId: 'berit', sessionToken, email: address('cecilia'), ip: '10.0.0.9', now, appUrl: URL_BASE,
      send: async () => { throw new Error('ett nekat anrop skickade ett mejl'); }
    })
  }
});

// Som databasen, men transaktionens första sats väntar tills release anropas.
function heldDatabase(db) {
  let release;
  let markReached;
  const gate = new Promise((resolve) => { release = resolve; });
  const reached = new Promise((resolve) => { markReached = resolve; });
  return {
    release,
    reached,
    db: {
      async run(sql, params) {
        markReached();
        await gate;
        return db.run(sql, params);
      },
      transaction: (work) => db.transaction(work)
    }
  };
}

test('(PA11) ett nytt lösenord och Logga ut från alla enheter vinner över en skrivning som redan var godkänd', async (t) => {
  for (const [name, { prepare, run }] of Object.entries(RIGHTS)) {
    for (const way of ['nytt lösenord', 'logga ut överallt']) {
      await t.test(`${name}, ${way}`, async (t2) => {
        const db = await database(t2);
        const token = await prepare(db);
        let resetLink;
        const { finish } = await requestPasswordReset(db, { email: address('berit'), now: NOW, appUrl: URL_BASE, send: async (_, sent) => { resetLink = sent; return 'sent'; } });
        await finish();
        const before = [await links(db), await invited(db)];
        // Anropet är godkänt innan den andra transaktionen börjar.
        assert.equal((await requireSession(db, { token: sessionOf('berit'), now: NOW })).session.userId, 'berit');

        const held = heldDatabase(db);
        const closing = way === 'nytt lösenord'
          ? resetPassword(held.db, { token: resetLink.split('aterstall=')[1], password: TEST_PASSWORD, now: NOW })
          : logOutEverywhere(held.db, { userId: 'berit', now: NOW });
        await Promise.race([held.reached, closing]);
        const writing = run(db, sessionOf('berit'), NOW, token);
        held.release();
        const [, answer] = await Promise.all([closing, writing]);
        assert.deepEqual(answer, LOGGED_OUT);
        assert.deepEqual([await links(db), await invited(db)], before);
      });
    }
  }
});

test('(PA11) en annans, en okänd och en utgången session ger 401 och skriver inget', async (t) => {
  for (const [name, { prepare, run }] of Object.entries(RIGHTS)) {
    await t.test(name, async (t2) => {
      const db = await database(t2);
      const token = await prepare(db);
      await write(db, "UPDATE sessions SET expires_at = ? WHERE user_id = 'berit'", [at(1)]);
      const before = [await links(db), await invited(db)];
      for (const [session, now] of [[sessionOf('anna'), NOW], ['okänd', NOW], [sessionOf('berit'), at(1)]]) {
        assert.deepEqual(await run(db, session, now, token), LOGGED_OUT, session);
      }
      assert.deepEqual([await links(db), await invited(db)], before);
    });
  }
});

test('(PA12) svaret låser kontot och prövar sessionen innan något skrivs', async (t) => {
  const db = await database(t);
  await link(db, 'anna', 'berit', 'k-1');
  const spied = spy(db);
  assert.deepEqual(await shareAs(spied, 'anna', 'k-1', true), DONE);
  assert.deepEqual(spied.statements, [
    'SELECT id FROM users WHERE id = ? FOR UPDATE', SESSION_LOCK, 'UPDATE partner_links SET shares = ? WHERE user_id = ? AND link_id = ?'
  ]);
});

test('låset för mejltaken är detsamma som för kontots andra mejl', async (t) => {
  const db = await database(t);
  const taken = spy(db);
  await db.transaction(() => lockMailRequests(taken));
  const inviting = spy(db);
  await invite(inviting, 'anna', address('berit'));
  assert.equal(inviting.statements[0], taken.statements[0]);
});
