import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { NOT_LOGGED_IN_MESSAGE } from '../src/server/auth.js';
import { DATABASE_MESSAGES, closeDatabase, exec, getDatabase } from '../src/server/db.js';
import { prepare } from './helpers/sql.js';

// POST /api/sparvarning, ARKITEKTUR.md del 13, "Varningen om samma pengar" och
// spec delsteg 1, "HTTP-API" (kravpunkt (KG9), vägens statuskoder).

const NU = '2026-11-24T10:00:00.000Z';
const IP = '198.51.100.7';
const EPOST = 'anna@example.se';
const ANNAN_EPOST = 'berit@example.se';
const LOSENORD = 'ett-langt-losenord';
const FEL_METOD = 'Metoden stöds inte.';
const OTOLKBART = 'Kunde inte tolka anropet.';
const FINNS_INTE = 'Sparposten eller sparmålet finns inte.';
const VAG = '/api/sparvarning';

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
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-sparvarning-'));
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


async function sparmal(db, user, id) {
  await prepare(db, 'INSERT INTO goals (id, user_id, name, target_ore, target_date, created_at) VALUES (?, ?, ?, 100000, NULL, ?)').run(id, user, `Mål ${id}`, NU);
}

async function sparmall(db, user, seriesId, kind = 'saving') {
  await prepare(
    db,
    "INSERT INTO templates (id, user_id, series_id, kind, name, amount_ore, category, interval, start_date, from_month, to_month, created_at) VALUES (?, ?, ?, ?, 'Spara', 50000, ?, 'monthly', '2026-11-01', '2026-11', NULL, ?)"
  ).run(`t-${seriesId}`, user, seriesId, kind, kind === 'saving' ? 'buffer' : 'other_variable', NU);
}

async function sparrad(db, user, id, kind = 'saving') {
  await prepare(
    db,
    "INSERT INTO month_items (id, user_id, month, kind, name, amount_ore, category, created_at) VALUES (?, ?, '2026-11', ?, 'Spara', 50000, ?, ?)"
  ).run(id, user, kind, kind === 'saving' ? 'buffer' : 'other_variable', NU);
}

async function avfardanden(db) {
  return (await prepare(db, 'SELECT user_id, post_key, goal_id, created_at FROM saving_overlap_dismissals ORDER BY post_key').all());
}

async function konton(db, call) {
  const cookie = await loggaIn(call);
  const annanCookie = await loggaIn(call, ANNAN_EPOST);
  const anna = await userId(db, EPOST);
  const berit = await userId(db, ANNAN_EPOST);
  await sparmal(db, anna, 'g-anna');
  await sparmal(db, berit, 'g-berit');
  await sparmall(db, anna, 's-anna');
  await sparmall(db, berit, 's-berit');
  await sparrad(db, anna, 'm-anna');
  await sparrad(db, berit, 'm-berit');
  return { cookie, annanCookie, anna, berit };
}

test('(KG9) POST /api/sparvarning ger 204 och skriver en rad, också vid ett andra klick', async (t) => {
  const { db, call } = await apiDatabase(t);
  const { cookie, anna } = await konton(db, call);

  for (const postKey of ['series:s-anna', 'item:m-anna']) {
    for (const varv of [1, 2]) {
      const { res } = await call('POST', VAG, { cookie, body: { postKey, goalId: 'g-anna' } });
      assert.equal(res.statusCode, 204, `${postKey} varv ${varv}`);
      assert.equal(res.text, '', `${postKey} varv ${varv}`);
    }
  }
  assert.deepEqual(await avfardanden(db), [
    { user_id: anna, post_key: 'item:m-anna', goal_id: 'g-anna', created_at: NU },
    { user_id: anna, post_key: 'series:s-anna', goal_id: 'g-anna', created_at: NU }
  ]);
});

test('(KG9) POST /api/sparvarning ger 404 för konto B:s sparmål, konto B:s sparpost och en post som inte är sparande', async (t) => {
  const { db, call } = await apiDatabase(t);
  const { cookie } = await konton(db, call);
  const anna = await userId(db, EPOST);
  await sparmall(db, anna, 's-utgift', 'expense');
  await sparrad(db, anna, 'm-utgift', 'expense');

  const fall = [
    ['series:s-anna', 'g-berit'],
    ['series:s-berit', 'g-anna'],
    ['item:m-berit', 'g-anna'],
    ['series:s-utgift', 'g-anna'],
    ['item:m-utgift', 'g-anna'],
    ['series:finns-inte', 'g-anna'],
    ['item:finns-inte', 'g-anna'],
    ['item:m-anna', 'g-finns-inte'],
    ['series:m-anna', 'g-anna'],
    ['item:s-anna', 'g-anna']
  ];
  for (const [postKey, goalId] of fall) {
    const { res } = await call('POST', VAG, { cookie, body: { postKey, goalId } });
    assert.equal(res.statusCode, 404, `${postKey} ${goalId}`);
    assert.deepEqual(res.body, { error: FINNS_INTE }, `${postKey} ${goalId}`);
  }
  assert.deepEqual(await avfardanden(db), []);
});

test('(KG9) POST /api/sparvarning ger 400 när kroppen inte är ett objekt med två strängar och en giltig postKey', async (t) => {
  const { db, call } = await apiDatabase(t);
  const { cookie } = await konton(db, call);

  const kroppar = [
    { rawBody: '{' },
    { rawBody: '' },
    { body: null },
    { body: [] },
    { body: 'series:s-anna' },
    { body: {} },
    { body: { postKey: 'series:s-anna' } },
    { body: { goalId: 'g-anna' } },
    { body: { postKey: 'series:s-anna', goalId: 42 } },
    { body: { postKey: 42, goalId: 'g-anna' } },
    // En lista vars text matchar mönstret: bara typkontrollen fäller den.
    { body: { postKey: ['series:s-anna'], goalId: 'g-anna' } },
    { body: { postKey: 'serie:s-anna', goalId: 'g-anna' } },
    { body: { postKey: 'series:', goalId: 'g-anna' } },
    { body: { postKey: 'series:s anna', goalId: 'g-anna' } },
    { body: { postKey: 'x series:s-anna', goalId: 'g-anna' } },
    { body: { postKey: 'item:m-anna\n', goalId: 'g-anna' } },
    { body: { postKey: 'SERIES:s-anna', goalId: 'g-anna' } }
  ];
  for (const kropp of kroppar) {
    const { res } = await call('POST', VAG, { cookie, ...kropp });
    assert.equal(res.statusCode, 400, JSON.stringify(kropp));
    assert.deepEqual(res.body, { error: OTOLKBART }, JSON.stringify(kropp));
  }
  assert.deepEqual(await avfardanden(db), []);
});

test('(KG9) POST /api/sparvarning ger 401 utan session och 405 för fel metod', async (t) => {
  const { db, call } = await apiDatabase(t);
  const { cookie } = await konton(db, call);

  const { res } = await call('POST', VAG, { body: { postKey: 'series:s-anna', goalId: 'g-anna' } });
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: NOT_LOGGED_IN_MESSAGE });
  for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
    const svar = await call(method, VAG, { cookie, body: { postKey: 'series:s-anna', goalId: 'g-anna' } });
    assert.equal(svar.res.statusCode, 405, method);
    assert.deepEqual(svar.res.body, { error: FEL_METOD }, method);
  }
  assert.deepEqual(await avfardanden(db), []);
});

test('(KG9) POST /api/sparvarning ger 500 med lagringens text vid databasfel', async (t) => {
  const { db, call } = await apiDatabase(t);
  const { cookie } = await konton(db, call);
  await exec(db, 'DROP TABLE saving_overlap_dismissals');
  const { res } = await call('POST', VAG, { cookie, body: { postKey: 'series:s-anna', goalId: 'g-anna' } });
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: DATABASE_MESSAGES.writeFailed });
});
