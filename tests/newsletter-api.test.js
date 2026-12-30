import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';

import { backgroundIdle } from '../src/server/background.js';
import { closeDatabase, getDatabase, readRows, write } from '../src/server/db.js';
import { insertNewsletter } from '../src/server/newsletter-pages.js';
import { createServer } from '../src/server/server.js';

// (E8-14) och (E8-15) ARKITEKTUR.md, "Etapp 8, paket 8.5". RESEND_API_KEY är alltid osatt
// och fetch utbytt, så inget mejl kan skickas.

const ANNA = 'anna@example.se';
const PAGES = ['/nyhetsbrev/bekrafta', '/nyhetsbrev/avsluta'];
const ROUTES = ['/api/nyhetsbrev', '/api/nyhetsbrev/bekrafta', '/api/nyhetsbrev/avsluta'];

function request(port, method, path, { body, ip } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port, method, path, host: '127.0.0.1', headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(ip === undefined ? {} : { 'X-Forwarded-For': ip }) } }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const { date, ...headers } = res.headers;
        resolve({ status: res.statusCode, headers, text: Buffer.concat(chunks).toString('utf8') });
      });
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  });
}

async function starta(t, env) {
  const values = { HEMOCHEKONOMI_DB_FILE: ':memory:', DATABASE_URL: undefined, RESEND_API_KEY: undefined, RESEND_FROM: undefined, NODE_ENV: undefined, APP_URL: undefined, TRUST_PROXY: undefined, NEWSLETTER_OPEN: undefined, ...env };
  const previous = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  const set = (entries) => Object.entries(entries).forEach(([name, value]) => { if (value === undefined) { delete process.env[name]; } else { process.env[name] = value; } });
  set(values);
  await closeDatabase();
  const terminal = [];
  t.mock.method(console, 'log', (line) => terminal.push(line));
  t.mock.method(globalThis, 'fetch', () => assert.fail('ett anrop lämnade servern'));
  const server = createServer();
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  t.after(async () => {
    await backgroundIdle();
    await new Promise((resolve) => { server.close(resolve); });
    await closeDatabase();
    set(previous);
  });
  const { port } = server.address();
  return { port, terminal, call: (...args) => request(port, ...args), subscribers: () => readRows(getDatabase(), 'SELECT * FROM newsletter_subscribers') };
}

test('(E8-14) stängt: sidorna, skriptet och vägarna är okända adresser, och inget sparas', async (t) => {
  const drift = { NODE_ENV: 'production', APP_URL: 'https://exempel.test' };
  for (const [name, env] of [['osatt', {}], ['nej', { NEWSLETTER_OPEN: 'nej' }], ['tom', { NEWSLETTER_OPEN: '' }], ['STANGT', { NEWSLETTER_OPEN: 'STANGT' }], ['osatt i drift', drift], ['nej i drift', { ...drift, NEWSLETTER_OPEN: 'nej' }]]) {
    await t.test(name, async (t2) => {
      const { call, subscribers } = await starta(t2, env);
      for (const method of ['GET', 'POST', 'HEAD', 'PUT']) {
        const body = method === 'POST' ? { email: ANNA, token: 'x' } : undefined;
        const unknown = await call(method, '/nyhetsbrev/finns-inte', { body });
        for (const page of PAGES) {
          assert.deepEqual(await call(method, page, { body }), unknown, `${method} ${page}`);
        }
        assert.deepEqual(await call(method, '/nyhetsbrev.js', { body }), await call(method, '/finns-inte.js', { body }), method);
        const unknownRoute = await call(method, '/api/finns-inte', { body });
        assert.equal(unknownRoute.status, 404);
        for (const route of ROUTES) {
          assert.deepEqual(await call(method, route, { body }), unknownRoute, `${method} ${route}`);
        }
      }
      for (const page of ['/', '/integritet']) {
        const { status, text } = await call('GET', page);
        assert.equal(status, 200);
        assert.deepEqual([/nyhetsbrev|newsletter/i.test(text), text.includes('{{')], [false, false], page);
      }
      assert.deepEqual([await subscribers(), await readRows(getDatabase(), 'SELECT * FROM mail_requests')], [[], []]);
    });
  }
});

test('(E8-15) öppet: anmälan, bekräftelsen och avslutet hela vägen, med länkarna ur mejlet', async (t) => {
  const { call, terminal, subscribers, port } = await starta(t, { NEWSLETTER_OPEN: 'ja', TRUST_PROXY: '1' });
  const signUp = await call('POST', ROUTES[0], { body: { email: ANNA }, ip: '203.0.113.9' });
  assert.deepEqual([signUp.status, signUp.text], [202, '']);
  await backgroundIdle();
  const [, base, token] = new RegExp(`^Bekräfta nyhetsbrevet för ${ANNA}: (.*)/nyhetsbrev/bekrafta#token=([^ ]{43})$`).exec(terminal.at(-1));
  assert.equal(base, `http://127.0.0.1:${port}`);
  assert.deepEqual(await readRows(getDatabase(), 'SELECT purpose, account_ref, email, request_ip FROM mail_requests'), [
    { purpose: 'newsletter', account_ref: null, email: ANNA, request_ip: '203.0.113.9' }
  ]);
  const [{ unsubscribe_token: end, confirmed_at: before }] = await subscribers();
  assert.equal(before, null);

  for (const [route, body, status, text] of [
    [ROUTES[0], { email: 'anna' }, 400, { error: 'Ange en giltig e-postadress.' }],
    [ROUTES[1], { token: 'okand' }, 410, { error: 'Länken gäller inte längre. Anmäl dig igen på startsidan.' }],
    [ROUTES[1], {}, 410, { error: 'Länken gäller inte längre. Anmäl dig igen på startsidan.' }],
    [ROUTES[1], { token }, 204, null],
    [ROUTES[1], { token }, 204, null],
    [ROUTES[2], { token }, 404, { error: 'Länken är inte hel, eller så har du redan avslutat. Öppna länken från mejlet igen om du är osäker.' }]
  ]) {
    const answer = await call('POST', route, { body });
    assert.deepEqual([answer.status, answer.text === '' ? null : JSON.parse(answer.text)], [status, text], `${route} ${JSON.stringify(body)}`);
  }
  assert.notEqual((await subscribers())[0].confirmed_at, null);
  // En bekräftad adress får samma svar men inget mejl.
  const lines = terminal.length;
  const again = await call('POST', ROUTES[0], { body: { email: ANNA }, ip: '203.0.113.9' });
  await backgroundIdle();
  assert.deepEqual([again, terminal.length], [signUp, lines]);
  const full = await call('POST', ROUTES[0], { body: { email: ANNA }, ip: '203.0.113.9' });
  assert.deepEqual([full.status, JSON.parse(full.text)], [429, { error: 'För många anmälningar just nu. Försök igen senare.' }]);
  assert.equal((await call('POST', ROUTES[2], { body: { token: end } })).status, 204);
  assert.deepEqual(await subscribers(), []);
});

test('(E8-14) stangt: ingen kan anmäla sig eller bekräfta, men den som är med kan avsluta', async (t) => {
  const { call, subscribers } = await starta(t, { NEWSLETTER_OPEN: 'ja' });
  await call('POST', ROUTES[0], { body: { email: ANNA } });
  await backgroundIdle();
  const [{ unsubscribe_token: end }] = await subscribers();
  process.env.NEWSLETTER_OPEN = 'stangt';
  assert.deepEqual(await call('GET', PAGES[0]), await call('GET', '/nyhetsbrev/finns-inte'));
  for (const route of ROUTES.slice(0, 2)) {
    for (const method of ['GET', 'POST']) {
      const body = method === 'POST' ? { email: 'berit@example.se', token: 'x' } : undefined;
      assert.deepEqual(await call(method, route, { body }), await call(method, '/api/finns-inte', { body }), `${method} ${route}`);
    }
  }
  assert.equal((await call('GET', '/')).text.includes('newsletter'), false);
  assert.equal((await call('GET', '/integritet')).text.includes('<h2>Nyhetsbrevet</h2>'), true);
  for (const page of [PAGES[1], '/nyhetsbrev.js']) {
    assert.equal((await call('GET', page)).status, 200, page);
  }
  assert.equal((await call('GET', ROUTES[2])).status, 405);
  assert.equal((await call('POST', ROUTES[2], { body: { token: end } })).status, 204);
  assert.deepEqual(await subscribers(), []);
});

test('(E8-15) öppet: andra metoder ger 405, trasiga kroppar 400 och databasfel 500', async (t) => {
  const { call } = await starta(t, { NEWSLETTER_OPEN: 'ja' });
  for (const route of ROUTES) {
    for (const method of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE']) {
      assert.equal((await call(method, route)).status, 405, `${method} ${route}`);
    }
    for (const body of ['{trasig', '[]', 'null', '"x"']) {
      assert.equal((await call('POST', route, { body })).status, 400, `${route} ${body}`);
    }
  }
  t.mock.method(console, 'error', () => {});
  await write(getDatabase(), 'ALTER TABLE newsletter_subscribers DROP COLUMN unsubscribe_token');
  assert.equal((await call('POST', ROUTES[2], { body: { token: 'x' } })).status, 500);
  // Ett fel efter svaret loggas utan adressen.
  const log = [];
  console.error.mock.mockImplementation((line) => log.push(line));
  assert.equal((await call('POST', ROUTES[0], { body: { email: ANNA } })).status, 202);
  await backgroundIdle();
  assert.equal(log.length, 1);
  assert.match(log[0], /^Fel: nyhetsbrev \(DatabaseError, 42703, [a-z-]+\.js:\d+\)\.$/);
});

test('(E8-15) öppet: sidorna har noindex och finns inte i sitemapen, och startsidan och policyn har texterna', async (t) => {
  const { call } = await starta(t, { NEWSLETTER_OPEN: 'ja' });
  for (const page of PAGES) {
    const { status, headers, text } = await call('GET', page);
    assert.deepEqual([status, headers['x-robots-tag'], text.includes('{{')], [200, 'noindex', false], page);
    assert.match(headers['content-security-policy'], /script-src 'self'/);
  }
  assert.equal((await call('GET', '/nyhetsbrev/annat')).status, 404);
  assert.equal((await call('GET', '/sitemap.xml')).text.includes('nyhetsbrev'), false);
  assert.match((await call('GET', '/nyhetsbrev.js')).headers['content-type'], /^text\/javascript/);
  const start = await call('GET', '/');
  assert.equal(start.text.includes('{{'), false);
  assert.match(start.text, /<section class="nyhetsbrev" id="nyhetsbrev" hidden>[\s\S]*<h2>Nyhetsbrev<\/h2>\n<p>Ingen spam\. Avprenumerera när du vill\.<\/p>[\s\S]*<\/section>\s*<section class="faq faq-mjuk"/);
  const policy = await call('GET', '/integritet');
  assert.equal(policy.text.includes('{{'), false);
  assert.match(policy.text, /<h2>Nyhetsbrevet<\/h2>\n(<p>[^\n]*<\/p>\n){3}<p>[^\n]*<\/p>\s*<h2>Hur länge sparas de\?<\/h2>/);
  for (const sentence of [
    'Anmäler du dig till nyhetsbrevet sparar vi din e-postadress, när du anmälde dig och när du bekräftade. Vi gör det med ditt samtycke, och adressen används bara till nyhetsbrevet.',
    'Du får inget nyhetsbrev förrän du har bekräftat med länken i mejlet vi skickar. Länken gäller i sju dagar. Bekräftar du inte tas adressen bort efter det, nästa gång någon anmäler sig eller avslutar.',
    'För att stoppa den som skickar många mejl sparar vi också e-postadressen, IP-adressen och tidpunkten för varje anmälan. De rensas när ett dygn har gått, nästa gång någon anmäler sig eller begär ett mejl om sitt konto.',
    'Du kan avsluta när du vill med länken som står i varje mejl. Då tas adressen bort ur databasen direkt. Mejlen skickas genom Resend, som lagrar dem i USA i 30 dagar.'
  ]) {
    assert.equal(policy.text.includes(sentence), true, sentence);
  }
  // En sida utan platshållarna ändras inte.
  assert.equal(insertNewsletter('<p>$&</p>', true), '<p>$&</p>');
});
