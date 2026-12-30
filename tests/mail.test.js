import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import {
  MAIL_TIMEOUT_MS,
  mailSettings,
  sendAccountExistsMail,
  sendCodeMail,
  sendDeleteCodeMail,
  sendEmailChangedMail,
  sendNewEmailCodeMail,
  sendNewEmailTakenMail,
  sendNewsletterConfirmMail,
  sendOldEmailCodeMail,
  sendPartnerInviteMail,
  sendReminderMail,
  sendReportMail,
  sendResetMail
} from '../src/server/mail.js';

// ARKITEKTUR.md del 14, "Mejlen: src/server/mail.js" och (ML1)-(ML4), och
// "Etapp 1", "Mejlen", (ML5). Inget test skickar något:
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

const LANK = 'https://exempel.test/app?aterstall=hemligt-token';
const INBJUDAN = 'https://exempel.test/app#partner=hemligt-token';
const BREVLANK = 'https://exempel.test/nyhetsbrev/bekrafta#token=hemligt-token';
const BREVAVSLUT = 'https://exempel.test/nyhetsbrev/avsluta#token=hemligt-token-2';

// Varje mejl: funktionen, argumentet, ämnet, texten och terminalraden.
const MEJL = [
  {
    namn: 'koden',
    skicka: sendCodeMail,
    del: KOD,
    ämne: 'Din kod till Hem och Ekonomi',
    rad: `Kod för nytt konto till ${EPOST}: ${KOD}`,
    text: `Hej!

Din kod för att skapa ett konto i Hem och Ekonomi är:

${KOD}

Skriv in den på sidan där du skapar kontot. Den gäller i 15 minuter och kan bara användas en gång.

Har du inte försökt skapa ett konto kan du strunta i det här mejlet. Inget konto skapas utan koden. Lämna inte ut den till någon.`
  },
  {
    namn: 'kontot finns',
    skicka: sendAccountExistsMail,
    del: LANK,
    ämne: 'Du har redan ett konto i Hem och Ekonomi',
    rad: `Adressen ${EPOST} har redan ett konto. Logga in: ${LANK}`,
    text: `Hej!

Någon (förhoppningsvis du) har försökt skapa ett konto med din e-postadress. Du har redan ett konto, så inget nytt har skapats och ditt lösenord är oförändrat.

Logga in här:

${LANK}

Har du glömt lösenordet klickar du på Glömt lösenordet? på samma sida.

Var det inte du kan du strunta i det här mejlet.`
  },
  {
    namn: 'nytt lösenord',
    skicka: sendResetMail,
    del: LANK,
    ämne: 'Nytt lösenord till Hem och Ekonomi',
    rad: `Länk för nytt lösenord till ${EPOST}: ${LANK}`,
    text: `Hej!

Någon (förhoppningsvis du) har bett om ett nytt lösenord till Hem och Ekonomi.
Öppna länken nedan för att välja ett nytt lösenord. Länken gäller i en timme.

${LANK}

Har du inte bett om det kan du strunta i det här mejlet. Ditt lösenord är oförändrat.`
  },
  // (PA14), "Etapp 6.6a"
  {
    namn: 'inbjudan till partner',
    skicka: sendPartnerInviteMail,
    del: { inviter: 'berit@example.se', link: INBJUDAN },
    ämne: 'Inbjudan till Hem och Ekonomi',
    rad: `Inbjudan till ${EPOST}: ${INBJUDAN}`,
    text: `Hej!

berit@example.se vill koppla ihop sitt konto i Hem och Ekonomi med ditt, som partner.

Öppna länken för att svara. Logga in eller skapa ett konto med den här e-postadressen. Länken gäller i sju dagar.

${INBJUDAN}

Att tacka ja visar ingenting av din budget. Var och en väljer sedan själv om partnern får se den.

Känner du inte igen adressen kan du strunta i det här mejlet. Då händer ingenting.`
  },
  // (ML5)
  {
    namn: 'radera kontot',
    skicka: sendDeleteCodeMail,
    del: KOD,
    ämne: 'Kod för att ta bort ditt konto i Hem och Ekonomi',
    rad: `Kod för att ta bort kontot ${EPOST}: ${KOD}`,
    text: `Hej!

Din kod för att ta bort kontot ${EPOST} i Hem och Ekonomi är:

${KOD}

Skriv in den under Mitt konto. Den gäller i 15 minuter. När du bekräftar tas kontot och allt du har sparat bort för gott.

Har du inte bett om det kan någon annan ditt lösenord. Lämna inte ut koden. Välj ett nytt lösenord med Glömt lösenordet? på inloggningssidan, så loggas alla ut.`
  },
  {
    namn: 'den gamla adressen',
    skicka: sendOldEmailCodeMail,
    del: KOD,
    ämne: 'Kod för att byta e-postadress i Hem och Ekonomi',
    rad: `Kod till den gamla adressen ${EPOST}: ${KOD}`,
    text: `Hej!

Någon (förhoppningsvis du) vill byta e-postadress för kontot ${EPOST} i Hem och Ekonomi. Koden från den här adressen är:

${KOD}

Skriv in den under Mitt konto, tillsammans med koden som har skickats till den nya adressen. Den gäller i 15 minuter.

Har du inte bett om det är någon annan inloggad på ditt konto. Lämna inte ut koden. Välj ett nytt lösenord med Glömt lösenordet? på inloggningssidan, så loggas alla ut.`
  },
  {
    namn: 'den nya adressen',
    skicka: sendNewEmailCodeMail,
    del: KOD,
    ämne: 'Bekräfta din nya e-postadress i Hem och Ekonomi',
    rad: `Kod till den nya adressen ${EPOST}: ${KOD}`,
    text: `Hej!

Någon (förhoppningsvis du) vill använda den här adressen för sitt konto i Hem och Ekonomi. Koden från den här adressen är:

${KOD}

Skriv in den under Mitt konto, tillsammans med koden som har skickats till den gamla adressen. Den gäller i 15 minuter.

Var det inte du kan du strunta i det här mejlet. Lämna inte ut koden till någon.`
  },
  {
    namn: 'en upptagen adress',
    skicka: sendNewEmailTakenMail,
    del: undefined,
    ämne: 'Adressen har redan ett konto i Hem och Ekonomi',
    rad: `Adressen ${EPOST} har redan ett konto, så bytet går inte att göra.`,
    text: `Hej!

Någon (förhoppningsvis du) har försökt byta till den här adressen för ett konto i Hem och Ekonomi. Adressen har redan ett eget konto, så bytet går inte att göra.

Var det du kan du logga in på det andra kontot, eller välja en annan adress. Var det inte du kan du strunta i det här mejlet.`
  },
  {
    namn: 'adressen är bytt',
    skicka: sendEmailChangedMail,
    del: undefined,
    ämne: 'Din e-postadress i Hem och Ekonomi har bytts',
    rad: `Adressen till kontot har bytts. Besked till ${EPOST}.`,
    text: `Hej!

E-postadressen för kontot ${EPOST} i Hem och Ekonomi har bytts. Du loggar nu in med den nya adressen, och den här adressen används inte längre.

Var det inte du? Skriv till info@hemochekonomi.se så fort du kan.`
  },
  {
    namn: 'nyhetsbrevet',
    skicka: (epost, lank) => sendNewsletterConfirmMail(epost, lank, BREVAVSLUT),
    del: BREVLANK,
    ämne: 'Bekräfta nyhetsbrevet från Hem och Ekonomi',
    rad: `Bekräfta nyhetsbrevet för ${EPOST}: ${BREVLANK}`,
    text: `Hej!

Någon (förhoppningsvis du) har anmält den här adressen till nyhetsbrevet från Hem och Ekonomi. Öppna länken för att bekräfta. Den gäller i sju dagar.

${BREVLANK}

Var det inte du kan du strunta i det här mejlet. Du får inget nyhetsbrev utan att bekräfta.

Du kan avsluta när du vill med den här länken:
${BREVAVSLUT}`
  }
];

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

// Kör ett av mejlen, förvalt koden, med utbytt fetch, console och miljö. svara(url, init) är
// det Resend gör; utan svara får inget anrop göras.
async function skicka(t, val = {}) {
  const { key, from, drift, svara, mejl } = { key: NYCKEL, from: AVSANDARE, drift: true, svara: null, mejl: MEJL[0], ...val };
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
    return { svar: await mejl.skicka(EPOST, mejl.del), anrop, fel, ut };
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
  let gränser = [];
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    gränser.push(ms);
    return signal;
  });
  for (const mejl of MEJL) {
    gränser = [];
    const { svar, anrop, fel, ut } = await skicka(t, { key: ` ${NYCKEL}\n`, svara: resend(200, { id: 'x' }), mejl });
    assert.equal(svar, 'sent', mejl.namn);
    assert.deepEqual([fel, ut], [[], []]);
    assert.equal(anrop.length, 1);
    const [{ url, init }] = anrop;
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(init.method, 'POST');
    assert.deepEqual(init.headers, { Authorization: `Bearer ${NYCKEL}`, 'Content-Type': 'application/json' });
    assert.deepEqual(JSON.parse(init.body), {
      from: VISAD_AVSANDARE, to: [EPOST], subject: mejl.ämne, text: mejl.text
    });
    assert.equal(init.signal, signal);
    assert.deepEqual(gränser, [10000]);
  }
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
    assert.deepEqual(fel, [`Mejlet skickades inte: ${text}`]);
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
    assert.deepEqual(fel, [`Oklart om mejlet skickades: inget svar från Resend (${namn}).`]);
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
    assert.deepEqual(fel, [`Mejlet skickades inte: Resend svarade ${status} (${namn}).`]);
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
  assert.deepEqual(fel, ['Mejlet skickades inte: Resend svarade 503 (okänt fel).']);
});

test('(ML3) varje mejl: fel, inget svar och felsvar ger rätt utfall, och loggen saknar adress, kod och länk', async (t) => {
  for (const mejl of MEJL) {
    const hemligt = `${NYCKEL} ${EPOST} ${mejl.del}`;
    for (const [val, utfall, rad] of [
      [{ from: 'hemlig avsändare' }, 'failed', `Mejlet skickades inte: ${FEL_AVSANDARE}`],
      [{ key: undefined }, 'failed', `Mejlet skickades inte: ${SAKNAR_NYCKEL}`],
      [{ svara: async () => { throw new TypeError(hemligt); } }, 'unknown', 'Oklart om mejlet skickades: inget svar från Resend (TypeError).'],
      [{ svara: resend(422, { name: 'validation_error', message: hemligt }) }, 'failed', 'Mejlet skickades inte: Resend svarade 422 (validation_error).']
    ]) {
      const { svar, fel, ut } = await skicka(t, { ...val, mejl });
      assert.equal(svar, utfall, `${mejl.namn}: ${rad}`);
      assert.deepEqual(fel, [rad], mejl.namn);
      assert.deepEqual(ut, [], mejl.namn);
      kravInget(fel, [EPOST, mejl.del, 'hemligt-token', NYCKEL]);
    }
  }
});

test('(ML4) utan nyckel utanför drift skrivs mejlets rad i terminalen, utan fetch', async (t) => {
  for (const mejl of MEJL) {
    for (const key of [undefined, ' ']) {
      const { svar, anrop, fel, ut } = await skicka(t, { key, drift: false, mejl });
      assert.equal(svar, 'sent', mejl.namn);
      assert.equal(anrop.length, 0);
      assert.deepEqual(ut, [mejl.rad]);
      assert.deepEqual(fel, []);
    }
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

// (UT10) och (UT14) ARKITEKTUR.md, "Etapp 5.7": mejlen ur utskicken.
const STOPPLANK = 'https://exempel.test/api/avregistrera/hemlig-nyckel';
const BUDGETTEXT = 'Hyra: 9 876,00 kr\n\nhttps://exempel.test/app#avregistrera=hemlig-nyckel';
const UTSKICK = [
  { namn: 'påminnelsen', skicka: sendReminderMail, ämne: 'Påminnelse från Hem och Ekonomi', rad: 'En påminnelse skulle ha mejlats.' },
  { namn: 'rapporten', skicka: sendReportMail, ämne: 'Din månadsrapport för november 2026', rad: 'En månadsrapport skulle ha mejlats.' }
].map((mejl) => ({ ...mejl, del: { month: '2026-11', text: BUDGETTEXT, unsubscribeUrl: STOPPLANK } }));

test('(UT10) utskicken har huvudena för att stänga av, och inget annat mejl har några', async (t) => {
  for (const mejl of UTSKICK) {
    const { svar, anrop } = await skicka(t, { svara: resend(200, {}), mejl });
    assert.equal(svar, 'sent');
    assert.deepEqual(JSON.parse(anrop[0].init.body), {
      from: VISAD_AVSANDARE,
      to: [EPOST],
      subject: mejl.ämne,
      text: BUDGETTEXT,
      headers: { 'List-Unsubscribe': `<${STOPPLANK}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
    });
    assert.equal(mejl.ämne.includes('Hyra'), false);
  }
  for (const mejl of MEJL) {
    const { anrop } = await skicka(t, { svara: resend(200, {}), mejl });
    assert.equal('headers' in JSON.parse(anrop[0].init.body), false, mejl.namn);
  }
});

test('(UT10) utskickens utfall, och loggen utan adress, namn, belopp och nyckel', async (t) => {
  for (const mejl of UTSKICK) {
    const message = `${EPOST} ${BUDGETTEXT} ${NYCKEL}`;
    for (const [val, utfall, fel, ut] of [
      [{ key: undefined, drift: false }, 'sent', [], [mejl.rad]],
      [{ key: undefined }, 'failed', [`Mejlet skickades inte: ${SAKNAR_NYCKEL}`], []],
      [{ svara: async () => { throw new TypeError(message); } }, 'unknown', ['Oklart om mejlet skickades: inget svar från Resend (TypeError).'], []],
      [{ svara: resend(422, { name: 'validation_error', message }) }, 'refused', ['Mejlet skickades inte: Resend svarade 422 (validation_error).'], []],
      [{ svara: resend(422, { name: 'invalid_from_address', message }) }, 'failed', ['Mejlet skickades inte: Resend svarade 422 (invalid_from_address).'], []]
    ]) {
      const resultat = await skicka(t, { ...val, mejl });
      assert.deepEqual([resultat.svar, resultat.fel, resultat.ut], [utfall, fel, ut], mejl.namn);
      kravInget([...resultat.fel, ...resultat.ut], [EPOST, 'Hyra', '876', 'hemlig-nyckel', NYCKEL]);
    }
  }
});

test('(UT14) varje status har sitt utfall för utskicken, och ger failed för kontots koder', async (t) => {
  for (const [status, utfall] of [
    [302, 'unknown'], [400, 'refused'], [401, 'failed'], [403, 'failed'], [407, 'failed'], [408, 'unknown'], [409, 'failed'], [422, 'refused'], [499, 'failed'],
    [500, 'unknown'], [502, 'unknown'], [503, 'unknown'], [504, 'unknown']
  ]) {
    for (const mejl of [...UTSKICK, ...MEJL]) {
      const väntat = UTSKICK.includes(mejl) ? utfall : 'failed';
      const { svar, fel } = await skicka(t, { svara: resend(status, { name: 'fel_hos_resend', message: EPOST }), mejl });
      assert.equal(svar, väntat, `${mejl.namn} ${status}`);
      const början = väntat === 'unknown' ? 'Oklart om mejlet skickades' : 'Mejlet skickades inte';
      assert.deepEqual(fel, [`${början}: Resend svarade ${status} (fel_hos_resend).`]);
    }
  }
});

test('(UT14) 429 ger limited bara för utskicken; kontots koder får failed', async (t) => {
  for (const name of ['daily_quota_exceeded', 'monthly_quota_exceeded', 'rate_limit_exceeded']) {
    for (const [mejl, utfall] of [...UTSKICK.map((rad) => [rad, 'limited']), ...MEJL.map((rad) => [rad, 'failed'])]) {
      const { svar, fel, anrop } = await skicka(t, { svara: resend(429, { name }), mejl });
      assert.equal(svar, utfall, `${mejl.namn} ${name}`);
      assert.equal(anrop.length, 1);
      assert.deepEqual(fel, [`Mejlet skickades inte: Resend svarade 429 (${name}).`]);
    }
  }
});
