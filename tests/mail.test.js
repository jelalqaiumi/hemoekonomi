import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { MAIL_TIMEOUT_MS, mailSettings, sendCodeMail } from '../src/server/mail.js';

// ARKITEKTUR.md del 14, "Utskicket" och (ML1)-(ML4). Inget test skickar något:
// globalThis.fetch är alltid utbytt.

const EPOST = 'anna@example.se';
const KOD = '482913';
const NYCKEL = 're_abc123';
const AVSANDARE = 'noreply@exempel.test';
const VISAD_AVSANDARE = 'Hem och Ekonomi <noreply@exempel.test>';
const SAKNAR_NYCKEL = 'RESEND_API_KEY saknas.';
const FEL_NYCKEL = 'RESEND_API_KEY innehåller otillåtna tecken.';
const SAKNAR_AVSANDARE = 'RESEND_FROM saknas.';
const FEL_AVSANDARE = 'RESEND_FROM är ingen giltig avsändare.';

const TEXT = `Hej!

Din kod för att logga in i Hem och Ekonomi är:

482913

Skriv in den på sidan där du bad om koden. Den gäller i 15 minuter och kan bara användas en gång. Har du inget konto skapas det när du skriver in koden.

Har du inte bett om koden kan du strunta i det här mejlet. Lämna inte ut koden till någon.`;

function inställningar(key, from = AVSANDARE) {
  return mailSettings({ RESEND_API_KEY: key, RESEND_FROM: from });
}

test('(ML1) en ren adress får visningsnamnet, och en adress med namn används som den är', () => {
  assert.deepEqual(inställningar(NYCKEL), { key: NYCKEL, from: VISAD_AVSANDARE });
  for (const from of ['Namn <a@b.se>', 'Hushållets kassa <a@b.se>']) {
    assert.deepEqual(inställningar(NYCKEL, from), { key: NYCKEL, from });
  }
});

test('(ML1) blanktecken och radbrytningar i kanterna trimmas för båda värdena', () => {
  assert.deepEqual(inställningar(` ${NYCKEL}\r\n`, `\n${AVSANDARE} `), { key: NYCKEL, from: VISAD_AVSANDARE });
  assert.deepEqual(inställningar(NYCKEL, ' Namn <a@b.se>\n'), { key: NYCKEL, from: 'Namn <a@b.se>' });
});

test('(ML1) osatta och blanka värden saknas, med nyckeln först', () => {
  for (const tomt of [undefined, '', ' \n']) {
    assert.deepEqual(mailSettings({ RESEND_API_KEY: tomt, RESEND_FROM: AVSANDARE }), { message: SAKNAR_NYCKEL });
    assert.deepEqual(mailSettings({ RESEND_API_KEY: NYCKEL, RESEND_FROM: tomt }), { message: SAKNAR_AVSANDARE });
  }
  assert.deepEqual(mailSettings({}), { message: SAKNAR_NYCKEL });
  // Nyckelns form prövas före avsändaren.
  assert.deepEqual(mailSettings({ RESEND_API_KEY: 're_å' }), { message: FEL_NYCKEL });
});

test('(ML1) en nyckel med ett otillåtet tecken inuti avvisas, och varje annat synligt ASCII-tecken godtas', () => {
  for (const tecken of ['\n', '\r', '\t', ' ', '"', "'", 'å', '\u007f', '\u00a0']) {
    assert.deepEqual(inställningar(`re_a${tecken}b`), { message: FEL_NYCKEL }, JSON.stringify(tecken));
  }
  for (let kod = 0x21; kod <= 0x7e; kod += 1) {
    const tecken = String.fromCharCode(kod);
    if (tecken !== '"' && tecken !== "'") {
      assert.equal(inställningar(`re${tecken}b`).key, `re${tecken}b`);
    }
  }
});

test('(ML1) en avsändare som inte är en adress eller ett namn med en adress avvisas', () => {
  for (const from of [
    'noreply', 'nor eply@exempel.test', '"noreply@exempel.test"', "'noreply@exempel.test'", '"Namn" <a@b.se>',
    'Namn <a@b.se', 'Namn a@b.se>', '<a@b.se>', 'Namn <a b@c.se>', 'Namn <a>', 'a@b@c.se', 'Namn<a@b.se>',
    'Na\nmn <a@b.se>', 'Namn <a@b.se> x'
  ]) {
    assert.deepEqual(inställningar(NYCKEL, from), { message: FEL_AVSANDARE }, from);
  }
});

const MILJO = ['RESEND_API_KEY', 'RESEND_FROM', 'NODE_ENV'];

// Kör sendCodeMail med utbytt fetch, console och miljö. svara(url, init) är
// det Resend gör; utan svara får inget anrop göras.
async function skicka(t, val = {}) {
  const { key, from, drift, svara } = { key: NYCKEL, from: AVSANDARE, drift: true, svara: null, ...val };
  const miljö = { RESEND_API_KEY: key, RESEND_FROM: from, NODE_ENV: drift ? 'production' : undefined };
  for (const namn of MILJO) {
    const tidigare = process.env[namn];
    t.after(() => sätt(namn, tidigare));
    sätt(namn, miljö[namn]);
  }
  const anrop = [];
  const fel = [];
  const ut = [];
  const mockar = [
    t.mock.method(globalThis, 'fetch', async (url, init) => {
      anrop.push({ url, init });
      if (svara === null) {
        throw new Error('fetch får inte anropas här');
      }
      return svara(url, init);
    }),
    t.mock.method(console, 'error', (...delar) => fel.push(delar.join(' '))),
    t.mock.method(console, 'log', (...delar) => ut.push(delar.join(' ')))
  ];
  try {
    return { svar: await sendCodeMail(EPOST, KOD), anrop, fel, ut };
  } finally {
    for (const mock of mockar) {
      mock.mock.restore();
    }
  }
}

function sätt(namn, värde) {
  if (värde === undefined) {
    delete process.env[namn];
  } else {
    process.env[namn] = värde;
  }
}

function resend(status, body) {
  return async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}

function kravInget(rader, hemligt) {
  for (const rad of rader) {
    for (const del of hemligt) {
      assert.equal(rad.includes(del), false, `${rad} innehåller ${del}`);
    }
  }
}

test('(ML2) anropet till Resend har avsändaren ur RESEND_FROM, mottagaren, ämnet, texten, nyckeln och en tidsgräns', async (t) => {
  const signal = new AbortController().signal;
  const gränser = [];
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    gränser.push(ms);
    return signal;
  });
  const { svar, anrop, fel, ut } = await skicka(t, { key: ` ${NYCKEL}\n`, svara: resend(200, { id: 'x' }) });
  assert.equal(svar, 'sent');
  assert.deepEqual([fel, ut], [[], []]);
  assert.equal(anrop.length, 1);
  const [{ url, init }] = anrop;
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(init.method, 'POST');
  assert.deepEqual(init.headers, { Authorization: `Bearer ${NYCKEL}`, 'Content-Type': 'application/json' });
  assert.deepEqual(JSON.parse(init.body), {
    from: VISAD_AVSANDARE, to: [EPOST], subject: 'Din kod till Hem och Ekonomi', text: TEXT
  });
  assert.equal(init.signal, signal);
  assert.deepEqual(gränser, [10000]);
  assert.equal(MAIL_TIMEOUT_MS, 10000);
});

test('(ML2) kroppen läses inte när Resend svarar 2xx', async (t) => {
  const { svar } = await skicka(t, {
    svara: async () => ({
      ok: true,
      status: 201,
      json() {
        throw new Error('kroppen lästes');
      }
    })
  });
  assert.equal(svar, 'sent');
});

test('(ML3) rad 2-5: fel i inställningarna ger failed utan fetch, med loggraden ordagrant', async (t) => {
  for (const [val, text] of [
    [{ key: undefined }, SAKNAR_NYCKEL],
    [{ key: 're_hem\nlig' }, FEL_NYCKEL],
    [{ key: 're_hem lig' }, FEL_NYCKEL],
    [{ key: 're_hem"lig' }, FEL_NYCKEL],
    [{ key: 're_hemåig' }, FEL_NYCKEL],
    [{ from: ' ' }, SAKNAR_AVSANDARE],
    [{ from: 'hemlig avsändare' }, FEL_AVSANDARE]
  ]) {
    const { svar, anrop, fel, ut } = await skicka(t, val);
    assert.equal(svar, 'failed', text);
    assert.equal(anrop.length, 0, text);
    assert.deepEqual(fel, [`Mejlet med koden skickades inte: ${text}`]);
    assert.deepEqual(ut, []);
    kravInget(fel, [EPOST, KOD, NYCKEL, 're_hem', 'hemlig avsändare']);
  }
});

test('(ML3) rad 6: inget svar från Resend ger unknown, med felets kod eller namn', async (t) => {
  const hemligt = `Bearer ${NYCKEL} ${EPOST} ${KOD}`;
  for (const [error, namn] of [
    [Object.assign(new TypeError(hemligt), { cause: { code: 'ENOTFOUND' } }), 'ENOTFOUND'],
    [new TypeError(hemligt), 'TypeError'],
    [new DOMException(hemligt, 'TimeoutError'), 'TimeoutError'],
    [Object.assign(new TypeError(hemligt), { cause: { code: 'fel kod' } }), 'okänt fel'],
    [Object.assign(new Error(hemligt), { name: 'a'.repeat(51) }), 'okänt fel'],
    [Object.assign(new Error(hemligt), { name: 'a'.repeat(50) }), 'a'.repeat(50)],
    [undefined, 'okänt fel']
  ]) {
    const { svar, anrop, fel, ut } = await skicka(t, { svara: async () => { throw error; } });
    assert.equal(svar, 'unknown', namn);
    assert.equal(anrop.length, 1);
    assert.deepEqual(fel, [`Oklart om mejlet med koden skickades: inget svar från Resend (${namn}).`]);
    assert.deepEqual(ut, []);
    kravInget(fel, [EPOST, KOD, NYCKEL]);
  }
});

test('(ML3) rad 7: ett felsvar ger failed med status och felnamn, aldrig Resends message', async (t) => {
  const message = `The address ${EPOST} is not allowed for ${NYCKEL}`;
  for (const [status, body, namn] of [
    [403, { name: 'validation_error', message }, 'validation_error'],
    [429, { name: 'med mellanslag', message }, 'okänt fel'],
    [422, { name: 42, message }, 'okänt fel'],
    [422, { message }, 'okänt fel'],
    [500, 'null', 'okänt fel'],
    [502, `<html>${message}</html>`, 'okänt fel'],
    [302, { name: 'omdirigering' }, 'omdirigering']
  ]) {
    const { svar, fel, ut } = await skicka(t, { svara: resend(status, body) });
    assert.equal(svar, 'failed', String(status));
    assert.deepEqual(fel, [`Mejlet med koden skickades inte: Resend svarade ${status} (${namn}).`]);
    assert.deepEqual(ut, []);
    kravInget(fel, [EPOST, KOD, NYCKEL]);
  }
});

test('(ML3) rad 7: ett felsvar vars kropp aldrig kommer avbryts av tidsgränsen och är fortfarande failed', async (t) => {
  const avbrott = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => avbrott.signal);
  const { svar, fel } = await skicka(t, {
    svara: async (url, init) => ({
      ok: false,
      status: 503,
      json: () => new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason));
        avbrott.abort(new DOMException('tiden är ute', 'TimeoutError'));
      })
    })
  });
  assert.equal(svar, 'failed');
  assert.deepEqual(fel, ['Mejlet med koden skickades inte: Resend svarade 503 (okänt fel).']);
});

test('(ML4) utan nyckel utanför drift skrivs koden i terminalen, utan fetch', async (t) => {
  for (const key of [undefined, ' ']) {
    const { svar, anrop, fel, ut } = await skicka(t, { key, drift: false });
    assert.equal(svar, 'sent');
    assert.equal(anrop.length, 0);
    assert.deepEqual(ut, [`Inloggningskod till ${EPOST}: ${KOD}`]);
    assert.deepEqual(fel, []);
  }
  // En trasig nyckel är inte en saknad nyckel.
  const trasig = await skicka(t, { key: 're å', drift: false });
  assert.equal(trasig.svar, 'failed');
  assert.deepEqual(trasig.ut, []);
});

test('(ML4) utan nyckel i drift står varken adress eller kod i loggen', async (t) => {
  const { svar, fel, ut } = await skicka(t, { key: undefined });
  assert.equal(svar, 'failed');
  assert.deepEqual(ut, []);
  assert.equal(fel.length, 1);
  kravInget(fel, [EPOST, KOD]);
});

test('(ML4) render.yaml och .env.example har RESEND_FROM, och exempelvärdet är en giltig avsändare', async () => {
  const läs = (namn) => fs.readFile(new URL(`../${namn}`, import.meta.url), 'utf8');
  assert.match(await läs('render.yaml'), /^\s*- key: RESEND_FROM\s*$/m);
  const exempel = await läs('.env.example');
  assert.match(exempel, /^RESEND_FROM=noreply@hemochekonomi\.se\r?$/m);
  assert.equal(exempel.includes('EMAIL_FROM'), false);
});
