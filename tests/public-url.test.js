import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { closeDatabase } from '../src/server/db.js';
import { ORIGIN_PATTERN, publicBaseUrl } from '../src/server/public-url.js';
import { ServerStartError, start } from '../src/server/server.js';

// ARKITEKTUR.md del 11, (SEO1)-(SEO3), och "Etapp 1", (IP1) och (DB1)-(DB3).

const SRC_DIR = fileURLToPath(new URL('../src/', import.meta.url));
const SERVER_PATH = fileURLToPath(new URL('../src/server/server.js', import.meta.url));

const START_TEXT = 'APP_URL saknas eller är ingen giltig adress. Sätt den till appens adress med https:// först och inget efter domänen, och starta om.';
const TRUST_PROXY_TEXT = 'TRUST_PROXY har ett ogiltigt värde. Använd 1 eller sista:1 till sista:5.';

const CHILD_START_TIMEOUT_MS = 30000;

// Mönstret för en basadress, skrivet här och inte importerat: en kontroll mot den
// importerade konstanten ändras tillsammans med den och kan aldrig fälla en
// mutation av mönstret. ORIGIN_PATTERN importeras bara för att jämföras med den här.
const ORIGIN_LITERAL = /^https?:\/\/[a-z0-9.-]+(:[0-9]{1,5})?$/;

// Sätter (värde) eller tar bort (undefined) varje namngiven variabel och lägger
// tillbaka den i t.after, också när den var osatt.
function useEnv(t, values) {
  const previous = {};
  for (const name of Object.keys(values)) {
    previous[name] = process.env[name];
  }
  setEnv(values);
  t.after(() => {
    setEnv(previous);
  });
}

function setEnv(values) {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}

// Miljöregeln i del 11 för varje test som anropar start().
function useStartEnv(t, values) {
  useEnv(t, {
    HEMOCHEKONOMI_DB_FILE: ':memory:',
    DATABASE_URL: undefined,
    HOST: undefined,
    PORT: undefined,
    ...values
  });
  void closeDatabase();
  t.after(async () => {
    await closeDatabase();
  });
}

const SAKNAS = Symbol('saknas');
const NULL_REQ = Symbol('null');

const SEO1_RADER = [
  ['production', 'https://exempel.test', 'ond.example', 'https://exempel.test'],
  [undefined, '  https://EXEMPEL.test/  ', SAKNAS, 'https://exempel.test'],
  ['production', 'https://exempel.test/app', SAKNAS, null],
  ['production', 'https://exempel.test/?a=1', SAKNAS, null],
  ['production', 'https://exempel.test/#x', SAKNAS, null],
  ['production', 'https://u:p@exempel.test', SAKNAS, null],
  ['production', 'http://exempel.test', SAKNAS, null],
  [undefined, 'http://exempel.test', SAKNAS, 'http://exempel.test'],
  [undefined, 'ftp://exempel.test', SAKNAS, null],
  [undefined, 'https://[::1]', SAKNAS, null],
  [undefined, 'exempel.test', SAKNAS, null],
  ['production', undefined, 'ond.example', null],
  ['production', '   ', 'ond.example', null],
  [undefined, undefined, '127.0.0.1:3000', 'http://127.0.0.1:3000'],
  [undefined, undefined, 'LOCALHOST:8080', 'http://localhost:8080'],
  [undefined, undefined, 'ond"><x', 'http://127.0.0.1:3000'],
  [undefined, undefined, '[::1]:3000', 'http://127.0.0.1:3000'],
  [undefined, undefined, NULL_REQ, 'http://127.0.0.1:3000'],
  ['production', 'https://u@exempel.test', SAKNAS, null],
  ['production', 'https://:p@exempel.test', SAKNAS, null],
  [undefined, undefined, '127.0.0.1:65535', 'http://127.0.0.1:65535'],
  [undefined, '   ', '127.0.0.1:3000', 'http://127.0.0.1:3000'],
  [undefined, undefined, 'a/http://b', 'http://127.0.0.1:3000'],
  [undefined, undefined, '127.0.0.1:3000/x', 'http://127.0.0.1:3000'],
  [undefined, undefined, '127.0.0.1:123456', 'http://127.0.0.1:3000']
];

function beskriv(varde) {
  if (varde === undefined) {
    return 'osatt';
  }
  if (varde === SAKNAS) {
    return 'saknas';
  }
  if (varde === NULL_REQ) {
    return 'req är null';
  }
  return JSON.stringify(varde);
}

test('(SEO1) publicBaseUrl följer tabellen i beslut 2, en assertion per rad', (t) => {
  useEnv(t, { NODE_ENV: undefined, APP_URL: undefined });
  for (const [nodeEnv, appUrl, host, vantat] of SEO1_RADER) {
    setEnv({ NODE_ENV: nodeEnv, APP_URL: appUrl });
    let req;
    if (host === NULL_REQ) {
      req = null;
    } else if (host === SAKNAS) {
      req = { headers: {} };
    } else {
      req = { headers: { host } };
    }
    const rad = `NODE_ENV=${beskriv(nodeEnv)}, APP_URL=${beskriv(appUrl)}, Host=${beskriv(host)}`;
    const svar = publicBaseUrl(req);
    assert.equal(svar, vantat, rad);
    assert.equal(svar === null || ORIGIN_LITERAL.test(svar), true, `${rad}: svaret ${svar} matchar inte testets origin-mönster`);
  }
});

test('(SEO1) ORIGIN_PATTERN i public-url.js är samma mönster som testets literal', () => {
  assert.equal(String(ORIGIN_PATTERN), String(ORIGIN_LITERAL));
});

async function jsFiles(dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...await jsFiles(full));
    } else if (entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
  return out;
}

test('(SEO2) APP_URL har en ägare: public-url.js, och bara de två felmeddelandena nämner den', async () => {
  const files = await jsFiles(SRC_DIR);
  assert.equal(files.length > 0, true);
  const antal = new Map();
  for (const file of files) {
    const text = await fs.readFile(file, 'utf8');
    const relative = path.relative(SRC_DIR, file).split(path.sep).join('/');
    antal.set(relative, text.split('APP_URL').length - 1);
  }
  for (const [file, count] of antal) {
    if (file === 'server/api.js' || file === 'server/server.js') {
      assert.equal(count, 1, `${file} nämner APP_URL ${count} gånger, väntat 1`);
    } else if (file === 'server/public-url.js') {
      assert.equal(count >= 1, true, `${file} nämner inte APP_URL`);
    } else {
      assert.equal(count, 0, `${file} nämner APP_URL ${count} gånger, väntat 0`);
    }
  }
  assert.equal(antal.has('server/api.js'), true);
  assert.equal(antal.has('server/server.js'), true);
  assert.equal(antal.has('server/public-url.js'), true);
  const api = await fs.readFile(path.join(SRC_DIR, 'server', 'api.js'), 'utf8');
  assert.equal(api.includes('function appUrl'), false, 'api.js har kvar function appUrl');
});

function closeServer(server) {
  return new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
}

// En start() som felaktigt lyckas stängs innan testet fälls, så att en lyssnande
// server inte håller testprocessen vid liv.
async function assertStartRefused(text = START_TEXT) {
  const utfall = await start(0).then((server) => ({ server }), (error) => ({ error }));
  if (utfall.server !== undefined) {
    await closeServer(utfall.server);
    assert.fail('start(0) startade servern i stället för att avvisa');
  }
  assert.equal(utfall.error instanceof ServerStartError, true, `fick ${utfall.error?.name}: ${utfall.error?.message}`);
  assert.equal(utfall.error.message, text);
}

test('(SEO3) start(0) avvisar i drift utan APP_URL', async (t) => {
  useStartEnv(t, { NODE_ENV: 'production', APP_URL: undefined });
  await assertStartRefused();
});

test('(SEO3) start(0) avvisar utanför drift med ett APP_URL som har en sökväg', async (t) => {
  useStartEnv(t, { NODE_ENV: undefined, APP_URL: 'https://exempel.test/x' });
  await assertStartRefused();
});

test('(SEO3) start(0) startar och stängs utanför drift utan APP_URL', async (t) => {
  useStartEnv(t, { NODE_ENV: undefined, APP_URL: undefined });
  const server = await start(0);
  await closeServer(server);
});

// En ledig port, tagen som probeFreePort() i tests/server.test.js: lyssna på
// port 0, läs porten, stäng. PORT=0 går inte, eftersom resolvePort ger 3000 för '0'.
async function probeFreePort() {
  const server = http.createServer();
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  assert.equal(typeof port, 'number');
  assert.notEqual(port, 0);
  await closeServer(server);
  return port;
}

// (IP1) ARKITEKTUR.md, "Etapp 1", "Klientens IP-adress".
test('(IP1) start(0) avvisar en ogiltig TRUST_PROXY innan databasen öppnas, och startar med en giltig', async (t) => {
  useStartEnv(t, { NODE_ENV: undefined, APP_URL: undefined, TRUST_PROXY: undefined });
  for (const value of ['sista:0', 'sista:6', 'ja', 'sista:', '11', 'sista:11', '1,sista:1']) {
    process.env.TRUST_PROXY = value;
    await assertStartRefused(TRUST_PROXY_TEXT);
  }
  for (const value of ['', '1', 'sista:1', 'sista:5']) {
    process.env.TRUST_PROXY = value;
    await closeServer(await start(0));
  }
});

// Startar servern som en egen process i drift och väntar tills den har stängt.
// Ett värde som är undefined tar bort variabeln.
async function runServerInProduction(values, cwd) {
  const env = { ...process.env, NODE_ENV: 'production', ...values };
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) {
      delete env[name];
    }
  }
  delete env.HOST;
  env.PORT = String(await probeFreePort());
  const child = spawn(process.execPath, [SERVER_PATH], { env, cwd, stdio: ['ignore', 'pipe', 'pipe'] });

  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });

  const closed = new Promise((resolve) => {
    child.once('close', (code, signal) => resolve({ sort: 'close', code, signal }));
  });
  const utfall = await Promise.race([closed, new Promise((resolve) => {
    child.once('error', (error) => resolve({ sort: 'error', error }));
    AbortSignal.timeout(CHILD_START_TIMEOUT_MS).addEventListener(
      'abort',
      () => resolve({ sort: 'timeout' }),
      { once: true }
    );
  })]);
  const beskrivning = `barnprocessen ${SERVER_PATH} avslutades aldrig (${utfall.sort}${utfall.error ? `: ${utfall.error.message}` : ''}): `
    + `exitCode=${child.exitCode}, signalCode=${child.signalCode}, stdout=${JSON.stringify(stdout)}, stderr=${stderr}`;
  if (utfall.sort === 'timeout') {
    child.kill('SIGKILL');
    await closed;
  }

  assert.equal(utfall.sort, 'close', beskrivning);
  return { code: utfall.code, signal: utfall.signal, stdout, stderr };
}

test('(SEO3) node src/server/server.js i drift utan APP_URL skriver starttexten till stderr och avslutas med 1', async () => {
  const { code, signal, stdout, stderr } = await runServerInProduction({
    APP_URL: undefined,
    DATABASE_URL: undefined,
    HEMOCHEKONOMI_DB_FILE: ':memory:'
  });
  assert.equal(code, 1, `signal=${signal}, stderr=${stderr}`);
  assert.equal(stdout, '');
  assert.equal(stderr, `${START_TEXT}\n`);
});

// ARKITEKTUR.md, "Etapp 1", "Ingen start i drift utan PostgreSQL": (DB1)-(DB3).
const DATABASE_URL_TEXT = 'DATABASE_URL saknas eller har fel form. Sätt den till databasens adress, som börjar med postgresql:// i små bokstäver, utan citattecken, och starta om.';
const DATABASE_FAILED_TEXT = 'Databasen gick inte att öppna. Kontrollera DATABASE_URL och försök igen.';

const DB1_RADER = [
  [undefined, false],
  ['', false],
  ['   ', false],
  ['påhittat', false],
  [':memory:', false],
  ['mysql://anna:hemligt@127.0.0.1:1/budget', false],
  ['postgresql:anna', false],
  ['POSTGRESQL://anna:hemligt@127.0.0.1:1/budget', false],
  ['"postgresql://anna:hemligt@127.0.0.1:1/budget"', false],
  ["psql 'postgresql://anna:hemligt@127.0.0.1:1/budget'", false],
  ['postgresql://anna:hemligt@127.0.0.1:1/budget', true],
  ['  postgres://anna:hemligt@127.0.0.1:1/budget  ', true]
];

test('(DB1) i drift startar servern bara med en PostgreSQL-adress, och skapar aldrig en lokal databas', async () => {
  for (const [value, godtas] of DB1_RADER) {
    const rad = `DATABASE_URL=${beskriv(value)}`;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-db1-'));
    try {
      const { code, signal, stdout, stderr } = await runServerInProduction({
        APP_URL: 'https://exempel.test',
        TRUST_PROXY: undefined,
        DATABASE_URL: value,
        HEMOCHEKONOMI_DB_FILE: path.join(dir, 'databas')
      }, dir);
      assert.deepEqual(await fs.readdir(dir), [], `${rad}: katalogen är inte tom`);
      assert.equal(code, 1, `${rad}: signal=${signal}, stderr=${stderr}`);
      assert.equal(stdout, '', rad);
      if (godtas) {
        const rader = stderr.split('\n');
        assert.deepEqual([rader.length, rader[0], rader[2]], [3, DATABASE_FAILED_TEXT, ''], `${rad}: ${stderr}`);
        assert.equal(rader[1].startsWith('Orsak: '), true, `${rad}: ${stderr}`);
        assert.equal(/anna|hemligt/i.test(stderr), false, `${rad}: ${stderr}`);
      } else {
        assert.equal(stderr, `${DATABASE_URL_TEXT}\n`, rad);
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  }
});

test('(DB2) TRUST_PROXY prövas före DATABASE_URL, och utanför drift startar servern med :memory:', async (t) => {
  useStartEnv(t, { NODE_ENV: 'production', APP_URL: 'https://exempel.test', TRUST_PROXY: 'ja' });
  await assertStartRefused(TRUST_PROXY_TEXT);
  setEnv({ NODE_ENV: undefined, TRUST_PROXY: undefined, DATABASE_URL: ':memory:' });
  await closeServer(await start(0));
});

test('(DB3) mönstret för en PostgreSQL-adress står på ett enda ställe i src', async () => {
  let antal = 0;
  for (const file of await jsFiles(SRC_DIR)) {
    antal += (await fs.readFile(file, 'utf8')).split('postgres(ql)?').length - 1;
  }
  assert.equal(antal, 1);
});
