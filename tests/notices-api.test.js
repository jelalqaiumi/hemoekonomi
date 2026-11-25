import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { NOT_LOGGED_IN_MESSAGE } from '../src/server/auth.js';
import { DATABASE_MESSAGES, closeDatabase, exec, getDatabase } from '../src/server/db.js';
import { prepare } from './helpers/sql.js';

// GET /api/notiser och POST /api/notiser/<kind>/visad, ARKITEKTUR.md del 13,
// "Engångsnotisen om räkningarna" (vägarna) och spec delsteg 1 (paket 5).

const NU = '2026-11-24T10:00:00.000Z';
const SENARE = '2026-11-25T08:00:00.000Z';
const IP = '198.51.100.7';
const EPOST = 'anna@example.se';
const ANNAN_EPOST = 'berit@example.se';
const LOSENORD = 'ett-langt-losenord';
const FEL_METOD = 'Metoden stöds inte.';
const FINNS_INTE = 'Notisen finns inte.';
const OVRIGT = 'Övrigt har delats upp i Övrig fast kostnad och Övrigt. Ditt budgettak gäller nu Övrigt (rörliga utgifter).';
const VAG = '/api/notiser/other_budget_moved/visad';

class MockResponse {
  constructor() {
    this.statusCode = null;
    this.headers = null;
    this.chunks = [];
  }

  writeHead(statusCode, headers) {
    this.statusCode = statusCode;
    this.headers = headers ?? null;
    return this;
  }

  end(chunk) {
    if (chunk !== undefined) {
      this.chunks.push(chunk);
    }
  }

  get text() {
    return this.chunks.join('');
  }

  get body() {
    return JSON.parse(this.text);
  }

  get cookie() {
    return this.headers?.['Set-Cookie'] ?? null;
  }
}

function makeRequest(method, body, { cookie } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.headers = {};
  if (typeof cookie === 'string') {
    req.headers.cookie = cookie;
  }
  req.socket = { remoteAddress: IP };
  setImmediate(() => {
    if (typeof body === 'string') {
      req.emit('data', Buffer.from(body, 'utf8'));
    }
    req.emit('end');
  });
  return req;
}

async function apiDatabase(t) {
  const { handleApiRequest } = await import('../src/server/api.js');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-notis-'));
  const tidigare = process.env.HEMOCHEKONOMI_DB_FILE;
  process.env.HEMOCHEKONOMI_DB_FILE = path.join(dir, 'databas');
  await closeDatabase();
  t.after(async () => {
    await closeDatabase();
    if (tidigare === undefined) {
      delete process.env.HEMOCHEKONOMI_DB_FILE;
    } else {
      process.env.HEMOCHEKONOMI_DB_FILE = tidigare;
    }
    await fs.rm(dir, { recursive: true, force: true });
  });
  return {
    db: getDatabase(),
    async call(method, pathname, { body, rawBody, cookie } = {}) {
      const res = new MockResponse();
      const text = rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
      const handled = await handleApiRequest(makeRequest(method, text, { cookie }), res, pathname, NU);
      return { handled, res };
    }
  };
}

async function loggaIn(call, email = EPOST) {
  const { res } = await call('POST', '/api/auth/registrera', { body: { email, password: LOSENORD } });
  assert.equal(res.statusCode, 201, res.text);
  return res.cookie;
}

async function userId(db, email) {
  return (await prepare(db, 'SELECT id FROM users WHERE email = ?').get(email)).id;
}

async function notisFor(db, anna) {
  await prepare(db, "INSERT INTO account_notices (id, user_id, kind, month, shown_at, created_at) VALUES ('n-1', ?, 'other_budget_moved', '2026-11', NULL, ?)").run(anna, NU);
}

async function visadVid(db, anna) {
  return (await prepare(db, 'SELECT shown_at FROM account_notices WHERE user_id = ?').all(anna)).map((rad) => rad.shown_at);
}

test('GET /api/notiser ger kontots notiser som inte är visade, med texten ordagrant', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn(call);
  assert.deepEqual((await call('GET', '/api/notiser', { cookie })).res.body, { notices: [] });

  await notisFor(db, await userId(db, EPOST));
  const { handled, res } = await call('GET', '/api/notiser', { cookie });
  assert.equal(handled, true);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { notices: [{ kind: 'other_budget_moved', text: OVRIGT }] });
});

test('en visad notis kommer inte tillbaka, och ett andra POST ger 204 utan att tiden skrivs om', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn(call);
  const anna = await userId(db, EPOST);
  await notisFor(db, anna);

  const forsta = await call('POST', VAG, { cookie });
  assert.equal(forsta.handled, true);
  assert.equal(forsta.res.statusCode, 204);
  assert.equal(forsta.res.text, '');
  assert.deepEqual(await visadVid(db, anna), [NU]);
  assert.deepEqual((await call('GET', '/api/notiser', { cookie })).res.body, { notices: [] });

  const { handleApiRequest } = await import('../src/server/api.js');
  const res = new MockResponse();
  await handleApiRequest(makeRequest('POST', undefined, { cookie }), res, VAG, SENARE);
  assert.equal(res.statusCode, 204);
  assert.deepEqual(await visadVid(db, anna), [NU], 'shown_at behåller den första tiden');
});

test('POST för en notis kontot inte har ger 404, och konto B kan inte markera konto A:s notis', async (t) => {
  const { db, call } = await apiDatabase(t);
  const annas = await loggaIn(call);
  const berits = await loggaIn(call, ANNAN_EPOST);
  const anna = await userId(db, EPOST);

  const utan = await call('POST', VAG, { cookie: annas });
  assert.equal(utan.res.statusCode, 404);
  assert.deepEqual(utan.res.body, { error: FINNS_INTE });

  await notisFor(db, anna);
  const beritsForsok = await call('POST', VAG, { cookie: berits });
  assert.equal(beritsForsok.res.statusCode, 404);
  assert.deepEqual(beritsForsok.res.body, { error: FINNS_INTE });
  assert.deepEqual(await visadVid(db, anna), [null]);
  assert.deepEqual((await call('GET', '/api/notiser', { cookie: berits })).res.body, { notices: [] });

  for (const kind of ['bills_counted', 'okand', 'constructor']) {
    const { res } = await call('POST', `/api/notiser/${kind}/visad`, { cookie: annas });
    assert.equal(res.statusCode, 404, kind);
    assert.deepEqual(res.body, { error: FINNS_INTE }, kind);
  }
  assert.deepEqual(await visadVid(db, anna), [null]);
});

test('notisvägarna ger 401 utan session och 405 för fel metod', async (t) => {
  const { call } = await apiDatabase(t);
  const cookie = await loggaIn(call);
  for (const [method, vag] of [['GET', '/api/notiser'], ['POST', VAG]]) {
    const { res } = await call(method, vag);
    assert.equal(res.statusCode, 401, `${method} ${vag}`);
    assert.deepEqual(res.body, { error: NOT_LOGGED_IN_MESSAGE });
  }
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const { res } = await call(method, '/api/notiser', { cookie });
    assert.equal(res.statusCode, 405, method);
    assert.deepEqual(res.body, { error: FEL_METOD });
  }
  for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
    const { res } = await call(method, VAG, { cookie });
    assert.equal(res.statusCode, 405, method);
    assert.deepEqual(res.body, { error: FEL_METOD });
  }
});

test('notisvägarna ger 500 med lagringens text vid databasfel', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn(call);
  await exec(db, 'DROP TABLE account_notices');
  const las = await call('GET', '/api/notiser', { cookie });
  assert.equal(las.res.statusCode, 500);
  assert.deepEqual(las.res.body, { error: DATABASE_MESSAGES.readFailed });
  const skriv = await call('POST', VAG, { cookie });
  assert.equal(skriv.res.statusCode, 500);
  assert.deepEqual(skriv.res.body, { error: DATABASE_MESSAGES.writeFailed });
});

test('bara /api/notiser/<kind>/visad når markeringen; andra former är okända adresser', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn(call);
  const anna = await userId(db, EPOST);
  await notisFor(db, anna);
  for (const vag of ['/api/notiser/other_budget_moved/annat', '/api/notiser//visad', '/api/notiser/other_budget_moved/visad/mer', '/api/notiser/other_budget_moved']) {
    const { res } = await call('POST', vag, { cookie });
    assert.equal(res.statusCode, 404, vag);
    assert.deepEqual(res.body, { error: 'Okänd adress.' }, vag);
  }
  assert.deepEqual(await visadVid(db, anna), [null]);
});
