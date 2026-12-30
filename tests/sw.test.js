import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';

import { getWebDir } from '../src/server/paths.js';

// ARKITEKTUR.md, "Etapp 6.2: installera som app", (IN1) till (IN3).

const ADRESS = 'https://exempel.test';
const FILER = Object.freeze(['/offline.html', '/offline.css', '/tema.css']);
const readWeb = async (name) => (await fs.readFile(path.join(getWebDir(), name), 'utf8')).replaceAll('\r\n', '\n');
const KALLA = await readWeb('sw.js');
const CACHE = /^const CACHE = '([^']+)';$/m.exec(KALLA)?.[1];

// En lista ur vm-kontexten har en annan prototyp, så den läses över hit innan den jämförs.
const har = (list) => Array.from(list);

// sw.js i en egen kontext. nat svarar på varje hämtning eller kastar. cacherna börjar med
// det som skickas in, och varje skrivning utom addAll fäller testet.
function startaSw({ nat, cacher = {} }) {
  const sparat = new Map(Object.entries(cacher).map(([name, content]) => [name, new Map(Object.entries(content))]));
  const lyssnare = new Map();
  const anrop = [];
  const hamtat = [];
  const fetch = async (request) => {
    hamtat.push(typeof request === 'string' ? request : request.url);
    return nat(request);
  };
  const cache = (name) => ({
    addAll: async (requests) => {
      for (const request of requests) {
        anrop.push(['addAll', name, request.url, request.init?.cache]);
        sparat.get(name).set(request.url, await fetch(request));
      }
    },
    match: async (url) => sparat.get(name).get(typeof url === 'string' ? url : new URL(url.url).pathname),
    put: () => assert.fail('cache.put anropades'),
    add: () => assert.fail('cache.add anropades')
  });
  const kontext = {
    URL,
    Request: class {
      constructor(url, init) {
        this.url = url;
        this.init = init;
      }
    },
    fetch,
    caches: {
      open: async (name) => {
        if (!sparat.has(name)) {
          sparat.set(name, new Map());
        }
        return cache(name);
      },
      keys: async () => [...sparat.keys()],
      delete: async (name) => sparat.delete(name)
    }
  };
  kontext.self = {
    location: { origin: ADRESS },
    addEventListener: (type, listener) => { lyssnare.set(type, listener); },
    skipWaiting: async () => { anrop.push(['skipWaiting']); },
    clients: { claim: async () => { anrop.push(['claim']); } }
  };
  vm.runInNewContext(KALLA, kontext);
  const livscykel = async (type) => {
    let vantar = null;
    lyssnare.get(type)({ waitUntil: (promise) => { vantar = promise; } });
    await vantar;
  };
  // null när sw.js inte rör anropet: då sköter webbläsaren det som vanligt.
  const hamta = (url, { method = 'GET', mode = 'cors' } = {}) => {
    let svar = null;
    lyssnare.get('fetch')({ request: { url: new URL(url, ADRESS).href, method, mode }, respondWith: (promise) => { svar = promise; } });
    return svar;
  };
  const innehall = () => Object.fromEntries([...sparat].map(([name, content]) => [name, [...content]]));
  return { livscykel, hamta, anrop, hamtat, innehall };
}

const natfel = () => { throw new TypeError('Failed to fetch'); };
const MED_FILER = Object.freeze({ [CACHE]: Object.fromEntries(FILER.map((fil) => [fil, `sparad ${fil}`])) });

test('(IN1) nätets svar gäller alltid när det finns ett, också ett fel, och inget av det sparas', async () => {
  for (const status of [200, 304, 401, 404, 500, 503]) {
    const svaret = { status };
    const sw = startaSw({ nat: () => svaret, cacher: MED_FILER });
    const fore = sw.innehall();
    for (const [url, mode] of [['/app', 'navigate'], ['/', 'navigate'], ['/artiklar/en', 'navigate'], ['/offline.html', 'navigate'], ['/tema.css', 'no-cors'], ['/offline.css', 'no-cors']]) {
      assert.equal(await sw.hamta(url, { mode }) === svaret, true, `${status} ${url}`);
    }
    assert.equal(sw.hamtat.length, 6);
    assert.deepEqual(sw.innehall(), fore, 'cachen ändrades');
  }
});

test('(IN1) utan nät ger en sida offline-sidan, och dess två stilmallar kommer ur cachen', async () => {
  const sw = startaSw({ nat: natfel, cacher: MED_FILER });
  for (const url of ['/', '/app', '/app?rakna', '/integritet', '/api/mig/export', '/tema.css', '/finns-inte']) {
    assert.equal(await sw.hamta(url, { mode: 'navigate' }), 'sparad /offline.html', url);
  }
  assert.equal(await sw.hamta('/tema.css'), 'sparad /tema.css');
  assert.equal(await sw.hamta('/offline.css'), 'sparad /offline.css');
  assert.equal(sw.hamtat.length, 9, 'nätet prövas inte först');

  // Har webbläsaren tömt cachen blir det webbläsarens egen felsida.
  const tom = startaSw({ nat: natfel });
  await assert.rejects(tom.hamta('/app', { mode: 'navigate' }), { name: 'TypeError', message: 'Failed to fetch' });
});

test('(IN1) API:t, appens filer, allt utom GET och andra adresser rörs inte', () => {
  const sw = startaSw({ nat: () => assert.fail('sw.js hämtade'), cacher: MED_FILER });
  for (const [url, init] of [
    ['/api/manad/2026-12'], ['/api/mig'], ['/api/mig/export'], ['/app.js'], ['/style.css'], ['/core/money.js'], ['/bilder/app-192.png'],
    ['/offline.html'], ['/tema.css/'], ['/sw.js'],
    ['/app', { method: 'POST', mode: 'navigate' }], ['/tema.css', { method: 'POST' }], ['/app', { method: 'HEAD', mode: 'navigate' }],
    ['https://annan.test/', { mode: 'navigate' }], ['https://annan.test/tema.css'], ['http://exempel.test/tema.css']
  ]) {
    assert.equal(sw.hamta(url, init), null, `${init?.method ?? 'GET'} ${url}`);
  }
});

test('(IN2) installationen sparar bara de tre filerna, och en äldre version tas bort', async () => {
  const sw = startaSw({ nat: ({ url }) => `ny ${url}`, cacher: { 'offline-gammal': { '/offline.html': 'gammal' }, annan: {} } });
  await sw.livscykel('install');
  assert.deepEqual(sw.anrop.map(har), [...FILER.map((fil) => ['addAll', CACHE, fil, 'reload']), ['skipWaiting']]);
  assert.deepEqual(Object.keys(sw.innehall()), ['offline-gammal', 'annan', CACHE]);

  await sw.livscykel('activate');
  assert.deepEqual(sw.innehall(), { [CACHE]: FILER.map((fil) => [fil, `ny ${fil}`]) });
  assert.deepEqual(sw.anrop.at(-1), ['claim']);

  // Går en fil inte att hämta blir installationen inte av, och den förra versionen är kvar.
  await assert.rejects(startaSw({ nat: natfel }).livscykel('install'), { name: 'TypeError' });
});

test('(IN2) sw.js skriver bara till cachen med addAll och bara listan', () => {
  assert.equal(/\.\s*put\b|\[\s*['"`]|\.\s*add\s*\(|importScripts|indexedDB/.test(KALLA), false);
  assert.equal(KALLA.split('addAll').length, 2);
  assert.deepEqual([...KALLA.matchAll(/addEventListener\('([a-z]+)'/g)].map((match) => match[1]), ['install', 'activate', 'fetch']);
});

test('(IN3) namnet på cachen följer filernas innehåll, så att en ändrad fil når den som har installerat', async () => {
  const hash = createHash('sha256');
  for (const fil of FILER) {
    hash.update(await readWeb(fil.slice(1)));
  }
  assert.equal(CACHE, `offline-${hash.digest('hex').slice(0, 12)}`, 'sätt CACHE i sw.js till det väntade namnet');
});
