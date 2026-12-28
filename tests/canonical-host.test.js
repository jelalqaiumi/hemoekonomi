import assert from 'node:assert/strict';
import { test } from 'node:test';

import { redirectTarget } from '../src/server/canonical-host.js';

// ARKITEKTUR.md, "Etapp 1", (SK3).
const APP = 'https://hemochekonomi.se';

function useEnv(t, values) {
  const previous = Object.keys(values).map((name) => [name, process.env[name]]);
  const set = (entries) => {
    for (const [name, value] of entries) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  };
  set(Object.entries(values));
  t.after(() => set(previous));
}

function target(host, rawUrl = '/app') {
  const headers = host === undefined ? {} : { host };
  return redirectTarget({ headers }, new URL(rawUrl, 'http://127.0.0.1'));
}

test('(SK3) bara Renders subdomän omdirigeras, i drift och med APP_URL', (t) => {
  useEnv(t, { NODE_ENV: 'production', APP_URL: APP });
  for (const host of ['x.onrender.com', 'X.OnRender.COM', 'x.onrender.com:443', 'hemochekonomi.onrender.com']) {
    assert.equal(target(host), `${APP}/app`, host);
  }
  for (const host of [
    'hemochekonomi.se', 'www.hemochekonomi.se', 'ond.example', 'xonrender.com', 'onrender.com',
    'x.onrender.com.ond.example', '127.0.0.1:3000', '', undefined
  ]) {
    assert.equal(target(host), null, String(host));
  }
  assert.equal(target('x.onrender.com', '/healthz'), null);
  assert.equal(target('x.onrender.com', '/healthz/'), `${APP}/healthz/`);
});

test('(SK3) utanför drift, utan APP_URL och när APP_URL själv är subdomänen sker ingen omdirigering', (t) => {
  useEnv(t, { NODE_ENV: undefined, APP_URL: APP });
  assert.equal(target('x.onrender.com'), null, 'utanför drift');
  process.env.NODE_ENV = 'production';
  assert.equal(target('x.onrender.com'), `${APP}/app`);
  delete process.env.APP_URL;
  assert.equal(target('x.onrender.com'), null, 'utan APP_URL');
  process.env.APP_URL = 'https://x.onrender.com';
  assert.equal(target('X.onrender.com:443'), null, 'APP_URL är subdomänen');
  assert.equal(target('y.onrender.com'), 'https://x.onrender.com/app');
});

test('(SK3) sökvägen och frågan följer med, och värden kommer alltid ur APP_URL', (t) => {
  useEnv(t, { NODE_ENV: 'production', APP_URL: APP });
  for (const [rawUrl, expected] of [
    ['/', '/'],
    ['/app?registrera', '/app?registrera'],
    ['/a%2fb?q=%2f&å=1', '/a%2fb?q=%2f&%C3%A5=1'],
    ['/å', '/%C3%A5'],
    ['//ond.example/x', '/x'],
    ['http://ond.example/x?y=1', '/x?y=1'],
    ['http://ond.example//ond.example/x', '//ond.example/x'],
    ['http://namn:hemligt@ond.example/x', '/x']
  ]) {
    assert.equal(target('x.onrender.com', rawUrl), `${APP}${expected}`, rawUrl);
  }
});
