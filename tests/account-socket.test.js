import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';

import { nowIso } from '../src/core/dates.js';
import { logOutEverywhere, requestDeleteCode, requestEmailChange } from '../src/server/account.js';
import { requestPasswordReset, resetPassword } from '../src/server/auth.js';
import { closeDatabase, getDatabase, readRows } from '../src/server/db.js';
import { createServer } from '../src/server/server.js';
import { TEST_PASSWORD, sessionFor, signIn } from './helpers/account.js';

// (KS2) ARKITEKTUR.md, "Etapp 1", "Sessionen prövas igen". Den som skickar bestämmer hur
// länge kroppen väntar: här återkallas sessionen innan resten av kroppen skickas.

const HOST = '127.0.0.1';
// Hängningsspärr för rollen ett svar från servern. Den avgör inget prov som blir av.
const RESPONSE_TIMEOUT_MS = 30000;
const ANNA = 'anna@example.se';
const NEW = 'nyanna@example.se';
const NEW_PASSWORD = 'ett nytt långt lösenord';

function guard(reject, text) {
  AbortSignal.timeout(RESPONSE_TIMEOUT_MS).addEventListener('abort', () => reject(new Error(text)));
}

async function open(t) {
  const saved = Object.fromEntries(['HEMOCHEKONOMI_DB_FILE', 'DATABASE_URL', 'RESEND_API_KEY', 'APP_URL', 'NODE_ENV'].map((name) => [name, process.env[name]]));
  for (const name of Object.keys(saved)) {
    delete process.env[name];
  }
  process.env.HEMOCHEKONOMI_DB_FILE = ':memory:';
  await closeDatabase();
  const terminal = [];
  t.mock.method(console, 'log', (row) => terminal.push(row));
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
  const { cookie } = await signIn(db, { email: ANNA, now: nowIso() });
  const [{ id }] = await readRows(db, 'SELECT id FROM users');
  return { db, id, cookie, terminal, port: server.address().port };
}

// Skickar huvudena och kroppens första fem byte. Svaret är en funktion som skickar resten och
// ger svarets status och kropp.
async function hold(t, { db, port, cookie, id }, method, path, body) {
  const { engine } = await db;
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
    socket.on('data', (chunk) => { received += chunk; });
    socket.on('end', () => resolve({ status: Number(received.split(' ')[1]), text: received }));
    socket.on('error', reject);
    guard(reject, `inget svar på ${method} ${path}`);
  });
  const text = JSON.stringify(body);
  socket.write(`${method} ${path} HTTP/1.1\r\nHost: ${HOST}\r\nConnection: close\r\nCookie: ${cookie}\r\nX-Account: ${id}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text.slice(0, 5)}`);
  assert.equal(await isChecked, 1, 'servern prövade inte sessionen innan kroppen kom');
  spy.mock.restore();
  assert.equal(received, '', 'servern väntade inte på kroppen');
  return () => {
    socket.write(text.slice(5));
    return answered;
  };
}

const sent = async () => 'sent';

// Koderna begärs från en annan session, så att bara den hållna sessionen avgör.
async function codeFor({ db, id }, purpose) {
  const base = { userId: id, sessionToken: await sessionFor(db, id, nowIso()), now: nowIso(), makeCode: () => '123456' };
  const answer = purpose === 'delete'
    ? await requestDeleteCode(db, { ...base, password: TEST_PASSWORD, send: sent })
    : await requestEmailChange(db, { ...base, email: NEW, sendOld: sent, sendNew: sent, sendTaken: sent });
  assert.equal(answer.status, 202);
  return answer.token;
}

const ROUTES = Object.freeze({
  'epost-kod': { method: 'POST', path: '/api/mig/epost-kod', status: 202, body: async () => ({ email: NEW }) },
  epost: { method: 'PUT', path: '/api/mig/epost', status: 200, body: async (api) => ({ token: await codeFor(api, 'email'), oldCode: '123456', newCode: '123456' }) },
  'radera-kod': { method: 'POST', path: '/api/mig/radera-kod', status: 202, body: async () => ({ password: TEST_PASSWORD }) },
  'ta bort kontot': { method: 'DELETE', path: '/api/mig', status: 204, body: async (api) => ({ token: await codeFor(api, 'delete'), code: '123456' }) }
});

const REVOKE = Object.freeze({
  'Glömt lösenordet': async ({ db }) => {
    let link;
    const { finish } = await requestPasswordReset(db, { email: ANNA, now: nowIso(), appUrl: '', send: async (_, reset) => { link = reset; return 'sent'; } });
    await finish();
    assert.equal((await resetPassword(db, { token: link.split('aterstall=')[1], password: NEW_PASSWORD, now: nowIso() })).status, 204);
  },
  'Logga ut från alla enheter': ({ db, id }) => logOutEverywhere(db, { userId: id, now: nowIso() }),
  'Logga ut': async ({ port, cookie }) => {
    assert.equal((await fetch(`http://${HOST}:${port}/api/auth/logga-ut`, { method: 'POST', headers: { cookie } })).status, 204);
  }
});

for (const [name, { method, path, status, body }] of Object.entries(ROUTES)) {
  for (const [how, revoke] of Object.entries(REVOKE)) {
    test(`(KS2) ${name}: kroppen kommer efter ${how}, och svaret är 401 utan att något ändras`, async (t) => {
      const api = await open(t);
      const finish = await hold(t, api, method, path, await body(api));
      await revoke(api);
      const state = async () => [await readRows(api.db, 'SELECT * FROM users'), await readRows(api.db, 'SELECT * FROM account_codes'), await readRows(api.db, 'SELECT * FROM sessions ORDER BY id'), await readRows(api.db, 'SELECT * FROM mail_requests ORDER BY id'), api.terminal.length];
      const before = await state();
      const answer = await finish();
      assert.equal(answer.status, 401, answer.text);
      assert.match(answer.text, /Du är inte inloggad\./);
      assert.equal(/set-cookie/i.test(answer.text), false);
      assert.deepEqual(await state(), before);
    });
  }

  test(`(KS2) ${name}: utan återkallelsen går samma hållna anrop igenom`, async (t) => {
    const api = await open(t);
    const finish = await hold(t, api, method, path, await body(api));
    const answer = await finish();
    assert.equal(answer.status, status, answer.text);
  });
}
