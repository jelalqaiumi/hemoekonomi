import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import { readRows, write } from '../../src/server/db.js';
import { signIn } from './account.js';
import { openApi } from './api.js';

// Recensionernas vägar mot en tom databas i minnet, med en ägare och en egen tid per anrop.

export const NOW = '2026-12-31T10:00:00.000Z';
export const OWNER = 'agaren@example.se';
export const REVIEW = '/api/recension';
export const LIST = '/api/recensioner';
export const minutes = (count) => new Date(Date.parse(NOW) + count * 60000).toISOString();

// Så många varv av händelseloopen väntas högst på att servern börjar läsa kroppen.
const MAX_TURNS = 100000;

function makeResponse() {
  let text = '';
  return {
    statusCode: null,
    writeHead(status) {
      this.statusCode = status;
    },
    end(chunk = '') {
      text += chunk;
      this.onEnd?.();
    },
    get text() { return text; },
    get body() { return text === '' ? null : JSON.parse(text); }
  };
}

export function useOwner(t, value = OWNER) {
  const previous = process.env.REVIEW_OWNER_EMAIL;
  setOwner(value);
  t.after(() => setOwner(previous));
}

export function setOwner(value) {
  if (value === undefined) {
    delete process.env.REVIEW_OWNER_EMAIL;
  } else {
    process.env.REVIEW_OWNER_EMAIL = value;
  }
}

export async function openReviews(t, names = ['anna', 'berit', 'agaren']) {
  useOwner(t);
  const { db } = await openApi(t, NOW);
  const { handleApiRequest } = await import('../../src/server/api.js');
  const accounts = {};
  for (const name of names) {
    const email = `${name}@example.se`;
    const { cookie, token } = await signIn(db, { email, now: NOW });
    const [{ id }] = await readRows(db, 'SELECT id FROM users WHERE email = ?', [email]);
    accounts[name] = { email, id, cookie, token };
  }

  // Skickar anropet men kroppen först när finish() anropas.
  function begin(name, method, path, { body, raw, now = NOW, account = accounts[name]?.id, onEnd } = {}) {
    const req = new EventEmitter();
    req.method = method;
    req.pause = () => {};
    req.headers = { ...(name !== null && { cookie: accounts[name].cookie }), ...(account !== undefined && account !== null && { 'x-account': account }) };
    req.socket = { remoteAddress: '198.51.100.7' };
    const res = makeResponse();
    res.onEnd = onEnd;
    let isDone = false;
    const handled = handleApiRequest(req, res, path, now).finally(() => { isDone = true; });
    // Om servern läser kroppen: allt som prövas före den är då prövat. Falskt när svaret kom ändå.
    const isReading = async () => {
      for (let turn = 0; !isDone && req.listenerCount('end') === 0; turn += 1) {
        assert.equal(turn < MAX_TURNS, true, `${method} ${path} läste aldrig kroppen`);
        await new Promise((resolve) => { setImmediate(resolve); });
      }
      return !isDone;
    };
    return {
      isReading,
      async finish() {
        if (await isReading()) {
          const text = raw ?? (body === undefined ? '' : JSON.stringify(body));
          if (text !== '') {
            req.emit('data', Buffer.from(text, 'utf8'));
          }
          req.emit('end');
        }
        assert.equal(await handled, true);
        return res;
      }
    };
  }
  const send = (name, method, path, options) => begin(name, method, path, options).finish();
  const ok = async (status, name, method, path, options) => {
    const res = await send(name, method, path, options);
    assert.equal(res.statusCode, status, `${method} ${path}: ${res.text}`);
    return res.body;
  };
  const rows = () => readRows(db, 'SELECT * FROM reviews ORDER BY user_id');
  const idOf = async (name) => (await readRows(db, 'SELECT id FROM reviews WHERE user_id = ?', [accounts[name].id]))[0]?.id;
  return {
    db, accounts, begin, send, ok, rows, idOf,
    save: async (name, changes = {}, now = NOW) => (await ok(200, name, 'PUT', REVIEW, { body: { ...draft(name), ...changes }, now })).review,
    judge: async (name, status, now = NOW) => ok(204, 'agaren', 'PUT', `${LIST}/${await idOf(name)}`, { body: { status }, now }),
    list: () => ok(200, 'agaren', 'GET', LIST),
    // En rad som finns från före ägarskapet, eller som skrivs förbi appen.
    insert: (name, status = 'approved', at = NOW, stars = 5) => write(
      db,
      'INSERT INTO reviews (user_id, id, stars, name, body, status, created_at, updated_at, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [accounts[name].id, `sql-${name}`, stars, name, `Recension av ${name}`, status, at, at, status === 'waiting' ? null : at]
    )
  };
}

export const draft = (name) => ({ stars: 4, name, body: `Recension av ${name}` });
