import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';

import { nowIso } from '../src/core/dates.js';
import { logOutEverywhere } from '../src/server/account.js';
import { requestPasswordReset, resetPassword } from '../src/server/auth.js';
import { closeDatabase, getDatabase, readRows, write } from '../src/server/db.js';
import { requestInvite } from '../src/server/partner.js';
import { createServer } from '../src/server/server.js';
import { signIn } from './helpers/account.js';

// Granskningen av 6.6a: sessionen prövas när huvudena kommer, men den som skickar bestämmer
// hur länge kroppen väntar. Här skickas kroppen klart först efter att sessionen har spärrats.

const HOST = '127.0.0.1';
// Hängningsspärr för rollen ett svar från servern. Den avgör inget prov som blir av.
const RESPONSE_TIMEOUT_MS = 30000;
const PATH = '/api/partner';
const TODAY = nowIso().slice(0, 10);
const BUDGET = `/api/partner/budget/${TODAY.slice(0, 7)}/${TODAY}`;

function guard(reject, text) {
  AbortSignal.timeout(RESPONSE_TIMEOUT_MS).addEventListener('abort', () => reject(new Error(text)));
}

async function open(t, names) {
  const saved = Object.fromEntries(['HEMOCHEKONOMI_DB_FILE', 'DATABASE_URL', 'RESEND_API_KEY', 'APP_URL', 'NODE_ENV'].map((name) => [name, process.env[name]]));
  for (const name of Object.keys(saved)) {
    delete process.env[name];
  }
  process.env.HEMOCHEKONOMI_DB_FILE = ':memory:';
  await closeDatabase();
  t.mock.method(console, 'log', () => {});
  const server = createServer();
  await new Promise((resolve) => { server.listen(0, HOST, resolve); });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
    await closeDatabase();
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  });
  const db = getDatabase();
  const accounts = {};
  for (const name of names) {
    const email = `${name}@example.se`;
    const { cookie } = await signIn(db, { email, now: nowIso() });
    const [{ id }] = await readRows(db, 'SELECT id FROM users WHERE email = ?', [email]);
    accounts[name] = { email, id, cookie };
  }
  const { port } = server.address();
  return {
    db, port, accounts,
    async budget(name, query = '') {
      const res = await fetch(`http://${HOST}:${port}${BUDGET}${query}`, { headers: { cookie: accounts[name].cookie } });
      assert.equal(res.status, 200);
      return (await res.json()).budget;
    },
    async link(first, second, linkId, shares = 0) {
      for (const [own, partner] of [[first, second], [second, first]]) {
        await write(db, 'INSERT INTO partner_links (user_id, partner_id, link_id, shares, created_at) VALUES (?, ?, ?, ?, ?)', [
          accounts[own].id, accounts[partner].id, linkId, own === first ? shares : 0, nowIso()
        ]);
      }
    }
  };
}

// Skickar huvudena och kroppens första fem byte. finish skickar resten och ger svarets status.
async function hold(t, { db, port, accounts }, name, method, path, body) {
  const { engine } = await db;
  const { cookie, id } = accounts[name];
  const real = engine.query;
  let checked;
  const isChecked = new Promise((resolve, reject) => {
    checked = resolve;
    guard(reject, `sessionen prövades inte för ${method} ${path}`);
  });
  const spy = t.mock.method(engine, 'query', async (sql, params) => {
    const result = await real(sql, params);
    if (sql.includes('FROM sessions WHERE token_hash')) {
      checked(result.rows.length);
    }
    return result;
  });
  const socket = net.connect(port, HOST);
  t.after(() => socket.destroy());
  let received = '';
  const answered = new Promise((resolve, reject) => {
    socket.on('data', (chunk) => {
      received += chunk;
      if (received.includes('\r\n\r\n')) {
        resolve(Number(received.split(' ')[1]));
      }
    });
    socket.on('error', reject);
    guard(reject, `inget svar på ${method} ${path}`);
  });
  const text = JSON.stringify(body);
  socket.write(`${method} ${path} HTTP/1.1\r\nHost: ${HOST}\r\nCookie: ${cookie}\r\nX-Account: ${id}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text.slice(0, 5)}`);
  assert.equal(await isChecked, 1, 'servern prövade inte sessionen innan kroppen kom');
  spy.mock.restore();
  assert.equal(received, '', 'servern väntade inte på kroppen');
  return {
    finish: () => {
      socket.write(text.slice(5));
      return answered;
    }
  };
}

const REVOKE = Object.freeze({
  'Glömt lösenordet': async ({ db, accounts }) => {
    let link;
    const { finish } = await requestPasswordReset(db, { email: accounts.anna.email, now: nowIso(), appUrl: '', send: async (_, sent) => { link = sent; return 'sent'; } });
    await finish();
    assert.equal((await resetPassword(db, { token: link.split('aterstall=')[1], password: 'ett nytt långt lösenord', now: nowIso() })).status, 204);
  },
  'Logga ut från alla enheter': ({ db, accounts }) => logOutEverywhere(db, { userId: accounts.anna.id, now: nowIso() })
});

for (const [how, revoke] of Object.entries(REVOKE)) {
  test(`ett Ja, Tacka ja och Bjud in vars kropp kommer efter ${how} ger 401 och ändrar inget`, async (t) => {
    const api = await open(t, ['anna', 'berit', 'cecilia', 'david']);
    const { db, accounts } = api;
    const state = async () => [await readRows(db, 'SELECT user_id, partner_id, shares FROM partner_links ORDER BY user_id'), await readRows(db, 'SELECT user_id, email FROM partner_invites ORDER BY user_id')];
    const signInAnna = async () => {
      const password = how === 'Glömt lösenordet' ? 'ett nytt långt lösenord' : undefined;
      accounts.anna.cookie = (await signIn(db, { email: accounts.anna.email, now: nowIso(), ...(password !== undefined && { password }) })).cookie;
    };

    // Utan spärren går varje anrop igenom, så att 401 nedan inte har en annan orsak.
    let token;
    await requestInvite(db, {
      userId: accounts.cecilia.id, sessionToken: accounts.cecilia.cookie.split('=')[1], email: accounts.anna.email, ip: '10.9.9.9', now: nowIso(), appUrl: '',
      send: async (_, { link }) => { token = link.split('#partner=')[1]; return 'sent'; }
    });
    assert.equal(typeof token, 'string');
    const invite = await hold(t, api, 'anna', 'POST', `${PATH}/inbjudan`, { email: accounts.david.email });
    const accept = await hold(t, api, 'anna', 'POST', `${PATH}/inbjudan/svar`, { token, accept: true });
    await revoke(api);
    let before = await state();
    assert.equal(await accept.finish(), 401);
    assert.equal(await invite.finish(), 401);
    assert.deepEqual(await state(), before);

    await signInAnna();
    const accepted = await hold(t, api, 'anna', 'POST', `${PATH}/inbjudan/svar`, { token, accept: true });
    assert.equal(await accepted.finish(), 204);
    await write(db, 'DELETE FROM partner_links');

    await api.link('anna', 'berit', 'k-1');
    const share = { linkId: 'k-1', shares: true };
    const yes = await hold(t, api, 'anna', 'PUT', PATH, share);
    await revoke(api);
    before = await state();
    assert.equal(await yes.finish(), 401);
    assert.deepEqual(await state(), before);
    assert.equal(await api.budget('berit'), null);

    await signInAnna();
    const again = await hold(t, api, 'anna', 'PUT', PATH, share);
    assert.equal(await again.finish(), 204);
    assert.equal((await api.budget('berit')).email, accounts.anna.email);
  });
}

for (const [how, revoke] of Object.entries(REVOKE)) {
  test(`(GU15) en utgift, en betalning och Ta bort kopplingen vars kropp kommer efter ${how} ger 401 och ändrar inget`, async (t) => {
    const api = await open(t, ['anna', 'berit']);
    const { db } = api;
    await api.link('anna', 'berit', 'k-1');
    const calls = [
      ['POST', `${PATH}/gemensamt`, { linkId: 'k-1', kind: 'expense', name: 'Kapad', amountSek: 500, percent: 100, spentOn: TODAY }, 201],
      ['POST', `${PATH}/gemensamt`, { linkId: 'k-1', kind: 'payment', amountSek: 500, spentOn: TODAY }, 201],
      ['DELETE', PATH, { linkId: 'k-1' }, 204]
    ];
    const state = async () => [await readRows(db, 'SELECT * FROM shared_entries ORDER BY entry_id, user_id'), await readRows(db, 'SELECT * FROM partner_links ORDER BY user_id')];
    // Utan spärren går samma anrop igenom.
    for (const [method, path, body, status] of calls) {
      const held = await hold(t, api, 'anna', method, path, body);
      assert.equal(await held.finish(), status, `${method} ${path}`);
    }
    await write(db, 'DELETE FROM shared_entries');
    await api.link('anna', 'berit', 'k-1');
    const held = [];
    for (const [method, path, body] of calls) {
      held.push(await hold(t, api, 'anna', method, path, body));
    }
    await revoke(api);
    const before = await state();
    for (const { finish } of held) {
      assert.equal(await finish(), 401);
    }
    assert.deepEqual(await state(), before);
  });
}

test('ett konto i frågedelen ändrar inte vems budget som visas', async (t) => {
  const api = await open(t, ['anna', 'berit', 'cecilia', 'david']);
  const { anna, cecilia } = api.accounts;
  await api.link('anna', 'berit', 'k-1', 1);
  await api.link('cecilia', 'david', 'k-2', 1);
  assert.equal((await api.budget('berit')).email, anna.email);
  assert.equal((await api.budget('david')).email, cecilia.email);
  for (const name of ['userId', 'user_id', 'accountId', 'account', 'partnerId', 'owner', 'id']) {
    assert.equal((await api.budget('david', `?${name}=${anna.id}`)).email, cecilia.email, name);
    assert.equal(await api.budget('cecilia', `?${name}=${anna.id}`), null, name);
  }
});
