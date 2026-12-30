import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import { closeDatabase, getDatabase } from '../../src/server/db.js';

// API:t mot en tom databas i minnet, utan nätverk. now är tiden för varje anrop.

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
}

function makeRequest(method, body, cookie, saveId, account) {
  const req = new EventEmitter();
  req.method = method;
  req.headers = { ...(cookie !== undefined && { cookie }), ...(saveId !== undefined && { 'x-save-id': saveId }), ...(account !== undefined && { 'x-account': account }) };
  req.socket = { remoteAddress: '198.51.100.7' };
  setImmediate(() => {
    if (body !== undefined) {
      req.emit('data', Buffer.from(JSON.stringify(body), 'utf8'));
    }
    req.emit('end');
  });
  return req;
}

export async function openApi(t, now) {
  const { handleApiRequest } = await import('../../src/server/api.js');
  const previous = process.env.HEMOCHEKONOMI_DB_FILE;
  const previousUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  process.env.HEMOCHEKONOMI_DB_FILE = ':memory:';
  await closeDatabase();
  t.after(async () => {
    await closeDatabase();
    if (previous === undefined) {
      delete process.env.HEMOCHEKONOMI_DB_FILE;
    } else {
      process.env.HEMOCHEKONOMI_DB_FILE = previous;
    }
    if (previousUrl !== undefined) {
      process.env.DATABASE_URL = previousUrl;
    }
  });
  const call = async (method, pathname, { body, cookie, saveId, account } = {}) => {
    const res = new MockResponse();
    assert.equal(await handleApiRequest(makeRequest(method, body, cookie, saveId, account), res, pathname, now), true);
    return res;
  };
  return {
    db: getDatabase(),
    call,
    // Som call, men kräver statusen och ger kroppen.
    async ok(status, method, pathname, options) {
      const res = await call(method, pathname, options);
      assert.equal(res.statusCode, status, `${method} ${pathname}: ${res.text}`);
      return res.text === '' ? null : res.body;
    }
  };
}
