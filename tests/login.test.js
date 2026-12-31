import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { createDom, createFetch, createSessionStorage, ettMakrovarv, flush, loadApp } from './helpers/dom.js';

// Inloggningen, det nya kontot med en kod i två steg (ARKITEKTUR.md del 14,
// "Gränssnittet", (KG14-1)–(KG14-5)) och Mitt konto. Bakåtcachen, (KG14-6), prövas i app.test.js,
// och stegen i Mitt konto i account-view.test.js.
const IDAG = '2026-10-17';
const GENERAL_ERROR = 'Det gick inte att nå appens server. Försök igen.';
const NYCKEL = 'hemochekonomi_inloggning';
const REGISTRERA = '/api/auth/registrera';
const NY_KOD = '/api/auth/ny-kod';
const BEKRAFTA = '/api/auth/bekrafta';
const GLOMT = '/api/auth/glomt-losenord';
const LOGGA_IN = '/api/auth/logga-in';
const ADRESS = 'nils@example.se';
const LOSENORD = 'ett långt lösenord';
const FEL_KOD = 'Fel kod. Kontrollera koden i mejlet och försök igen.';
const BORTA = 'Koden gäller inte längre. Skapa kontot igen, eller logga in om du redan har ett.';
const SKICKAD = `Vi har skickat ett mejl till ${ADRESS}. Skriv in koden som står där. Den gäller i 15 minuter. Titta också i skräpposten.`;
const NY_SKICKAD = `Vi har skickat ett nytt mejl till ${ADRESS}. Skriv in koden som står i det nya mejlet.`;
const OSAKERT = `Mejltjänsten svarade inte, så vi vet inte om mejlet till ${ADRESS} har skickats. Kommer det inom några minuter skriver du in koden här. Annars klickar du på Skicka ny kod.`;
const MIG_401 = Object.freeze({ status: 401, json: { error: 'Du är inte inloggad.' } });
const MIG_200 = Object.freeze({ status: 200, json: { email: ADRESS, id: 'konto-nils' } });
const TOM_MANAD = Object.freeze({
  status: 200,
  json: { items: [], totals: { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 }, budgets: [] }
});
const FEL_400 = Object.freeze({ status: 400, json: { error: FEL_KOD, fieldErrors: [{ field: 'code', message: FEL_KOD }] } });
const FEL_500 = Object.freeze({ status: 500, json: { error: 'Det gick inte att spara. Försök igen.' } });

function fel(status, error) {
  return { status, json: { error } };
}

function inloggadeHamtningar(anropet) {
  if (anropet.url === '/api/mig') {
    return MIG_200;
  }
  if (anropet.url.startsWith('/api/manad/')) {
    return TOM_MANAD;
  }
  if (anropet.url.startsWith('/api/rakningar/')) {
    return { status: 200, json: { bills: [] } };
  }
  if (anropet.url.startsWith('/api/sparmal/')) {
    return { status: 200, json: { goals: [] } };
  }
  if (anropet.url.startsWith('/api/rapport/')) {
    return { status: 200, json: { months: [], rows: [], largest: null } };
  }
  return null;
}

async function starta(t, plan, { search = '', lager = createSessionStorage() } = {}) {
  const dom = createDom();
  const { fetch, anrop } = createFetch(plan);
  const { historik } = await loadApp(t, { document: dom.document, fetch, idag: IDAG, search, sessionStorage: lager });
  await flush();
  return { dom, anrop, historik, lager };
}

function sparat(steg) {
  return createSessionStorage({ [NYCKEL]: JSON.stringify(steg) });
}

// En plan där /api/mig ger 401 tills lage.mig byts, och där varje anrop till
// kontots vägar hålls, så att testet svarar på dem.
function hallande() {
  const lage = { mig: MIG_401 };
  const plan = (anropet) => {
    if (anropet.url === '/api/mig' && anropet.method === 'GET') {
      return lage.mig;
    }
    return anropet.url.startsWith('/api/auth/') ? null : inloggadeHamtningar(anropet);
  };
  return { lage, plan };
}

// Sidan i kodsteget, ur ett sparat steg.
async function startaKodsteg(t) {
  const { lage, plan } = hallande();
  const startad = await starta(t, plan, { lager: sparat({ token: 'token-ett', email: ADRESS }) });
  assert.equal(startad.dom.falt('login-title').textContent, 'Skriv in koden');
  return { ...startad, lage };
}

function kropp(anropet) {
  return JSON.parse(anropet.body);
}

// Sidan i läget Skapa konto med ifyllda fält.
async function startaRegister(t, val) {
  const { lage, plan } = hallande();
  const startad = await starta(t, plan, val);
  startad.dom.falt('tab-register').utlos('click');
  fyllI(startad.dom);
  return { ...startad, lage };
}

function fyllI(dom, email = ADRESS, password = LOSENORD) {
  dom.falt('login-email').value = email;
  dom.falt('login-password').value = password;
}

function skicka(dom) {
  dom.falt('login-form').utlos('submit', { preventDefault() {} });
}

function sista(anrop, url) {
  const anropet = anrop.findLast((a) => a.url === url);
  assert.notEqual(anropet, undefined, `inget anrop till ${url}`);
  return anropet;
}

async function svara(anropet, svar) {
  if (svar instanceof Error) {
    anropet.kasta(svar);
  } else {
    anropet.svara(svar);
  }
  await flush();
}

function steget(lager) {
  return lager.varden.has(NYCKEL) ? JSON.parse(lager.varden.get(NYCKEL)) : null;
}

const DELAR = Object.freeze([
  'login-tabs', 'login-intro', 'login-email-field', 'login-password-field', 'password-hint', 'login-code-field',
  'forgot-link', 'back-to-login', 'resend-code', 'change-email'
]);

function bild(dom) {
  return {
    titel: dom.falt('login-title').textContent,
    knapp: dom.falt('login-submit').textContent,
    synligt: DELAR.filter((id) => !dom.falt(id).hidden),
    not: dom.falt('login-note').textContent,
    adress: dom.falt('login-email').value,
    losenord: dom.falt('login-password').value,
    kod: dom.falt('login-code').value,
    fel: ['error-email', 'error-password', 'error-code', 'login-error'].map((id) => dom.falt(id).textContent)
  };
}

// Hur många gånger fokus har flyttats till adressfältet respektive kodfältet.
function fokus(dom) {
  return [dom.falt('login-email').fokusanrop, dom.falt('login-code').fokusanrop];
}

function avslagna(dom) {
  return ['login-submit', 'resend-code', 'change-email'].filter((id) => dom.falt(id).disabled);
}

const INGA_FEL = Object.freeze(['', '', '', '']);

function inloggningslage(andrat = {}) {
  return {
    titel: 'Logga in',
    knapp: 'Logga in',
    synligt: ['login-tabs', 'login-email-field', 'login-password-field', 'forgot-link'],
    not: '',
    adress: '',
    losenord: '',
    kod: '',
    fel: INGA_FEL,
    ...andrat
  };
}

function registerlage(andrat = {}) {
  return inloggningslage({
    titel: 'Skapa konto',
    knapp: 'Skicka kod',
    synligt: ['login-tabs', 'login-intro', 'login-email-field', 'login-password-field', 'password-hint'],
    ...andrat
  });
}

function aterstallningslage(andrat = {}) {
  return inloggningslage({
    titel: 'Välj ett nytt lösenord',
    knapp: 'Spara nytt lösenord',
    synligt: ['login-password-field', 'password-hint', 'back-to-login'],
    ...andrat
  });
}

function kodlage(andrat = {}) {
  return inloggningslage({
    titel: 'Skriv in koden',
    knapp: 'Skapa konto',
    synligt: ['login-code-field', 'resend-code', 'change-email'],
    not: SKICKAD,
    ...andrat
  });
}

test('ett 401 vid laddningen visar läget Logga in med två fält och länken Glömt lösenordet?', async (t) => {
  const { dom, anrop } = await starta(t, () => MIG_401);
  assert.deepEqual(anrop.map((a) => a.url), ['/api/mig']);
  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
  assert.equal(dom.falt('login-title').textContent, 'Logga in');
  assert.equal(dom.falt('login-submit').textContent, 'Logga in');
  assert.equal(dom.falt('login-tabs').hidden, false);
  assert.equal(dom.falt('tab-login').getAttribute('aria-pressed'), 'true');
  assert.equal(dom.falt('tab-register').getAttribute('aria-pressed'), 'false');
  assert.equal(dom.falt('login-email-field').hidden, false);
  assert.equal(dom.falt('login-password-field').hidden, false);
  assert.equal(dom.falt('login-password').getAttribute('autocomplete'), 'current-password');
  assert.equal(dom.falt('password-hint').hidden, true);
  assert.equal(dom.falt('forgot-link').hidden, false);
  assert.equal(dom.falt('back-to-login').hidden, true);
  assert.equal(dom.falt('login-error').textContent, '');
});

test('Logga in skickar e-post och lösenord och laddar månadsvyn vid 204', async (t) => {
  let inloggad = false;
  const { dom, anrop } = await starta(t, (anropet) => {
    if (anropet.url === '/api/mig' && !inloggad) {
      return MIG_401;
    }
    if (anropet.url === '/api/auth/logga-in') {
      inloggad = true;
      return { status: 204 };
    }
    return inloggadeHamtningar(anropet);
  });
  dom.falt('login-email').value = 'Nils@Example.se';
  dom.falt('login-password').value = 'ett långt lösenord';
  skicka(dom);
  await flush();
  const post = anrop.find((a) => a.url === '/api/auth/logga-in');
  assert.equal(post.method, 'POST');
  assert.deepEqual(kropp(post), { email: 'Nils@Example.se', password: 'ett långt lösenord' });
  assert.equal(dom.falt('login-view').hidden, true);
  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(dom.falt('user-email').textContent, 'nils@example.se');
  assert.equal(dom.falt('account-email').textContent, 'nils@example.se');
  assert.equal(dom.falt('login-password').value, '');
});

test('fel lösenord visar serverns text ordagrant och stannar i vyn', async (t) => {
  const serverns = 'Fel e-postadress eller lösenord.';
  const { dom } = await starta(t, (anropet) =>
    anropet.url === '/api/auth/logga-in' ? { status: 401, json: { error: serverns } } : MIG_401
  );
  dom.falt('login-email').value = 'nils@example.se';
  dom.falt('login-password').value = 'fel lösenord här';
  skicka(dom);
  await flush();
  assert.equal(dom.falt('login-error').textContent, serverns);
  assert.equal(dom.falt('login-view').hidden, false);
});

test('ett avvisat fetch vid inloggningen ger den allmänna texten och knappen släpps', async (t) => {
  const { dom } = await starta(t, (anropet) => (anropet.url === '/api/auth/logga-in' ? new Error('nätet nere') : MIG_401));
  skicka(dom);
  await flush();
  assert.equal(dom.falt('login-error').textContent, GENERAL_ERROR);
  assert.equal(dom.falt('login-submit').disabled, false);
});

test('Skapa konto byter läge och skickar till /api/auth/registrera, med fältfel under fälten', async (t) => {
  const { dom, anrop } = await starta(t, (anropet) => {
    if (anropet.url === '/api/auth/registrera') {
      return {
        status: 400,
        json: {
          error: 'Lösenordet måste vara minst 10 tecken.',
          fieldErrors: [{ field: 'password', message: 'Lösenordet måste vara minst 10 tecken.' }]
        }
      };
    }
    return MIG_401;
  });
  dom.falt('tab-register').utlos('click');
  assert.equal(dom.falt('login-title').textContent, 'Skapa konto');
  assert.equal(dom.falt('login-submit').textContent, 'Skicka kod');
  assert.equal(dom.falt('login-password-label').textContent, 'Välj ett lösenord');
  assert.equal(dom.falt('login-password').getAttribute('autocomplete'), 'new-password');
  assert.equal(dom.falt('password-hint').hidden, false);
  assert.equal(dom.falt('forgot-link').hidden, true);
  assert.equal(dom.falt('tab-register').getAttribute('aria-pressed'), 'true');

  dom.falt('login-email').value = 'nils@example.se';
  dom.falt('login-password').value = 'kort';
  skicka(dom);
  await flush();
  const post = anrop.find((a) => a.url === '/api/auth/registrera');
  assert.deepEqual(kropp(post), { email: 'nils@example.se', password: 'kort' });
  assert.equal(dom.falt('error-password').textContent, 'Lösenordet måste vara minst 10 tecken.');
  assert.equal(dom.falt('login-error').textContent, '');
});

test('?registrera öppnar vyn i läget Skapa konto', async (t) => {
  const { dom } = await starta(t, () => MIG_401, { search: '?registrera' });
  assert.equal(dom.falt('login-title').textContent, 'Skapa konto');
});

test('efter inloggningen tas ?registrera bort, så att nästa utloggning visar Logga in', async (t) => {
  const { dom, historik } = await starta(t, (anropet) =>
    anropet.url === '/api/auth/logga-ut' ? { status: 204 } : inloggadeHamtningar(anropet), { search: '?registrera' });
  assert.deepEqual(historik, ['/app']);
  dom.falt('log-out').utlos('click');
  await flush();
  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('login-title').textContent, 'Logga in');
  assert.equal(dom.falt('forgot-link').hidden, false);
});

test('byte av läge tömmer lösenordet och gamla fel men behåller adressen', async (t) => {
  const { dom } = await starta(t, (anropet) =>
    anropet.url === '/api/auth/logga-in' ? { status: 401, json: { error: 'Fel.' } } : MIG_401
  );
  dom.falt('login-email').value = 'nils@example.se';
  dom.falt('login-password').value = 'något lösenord';
  skicka(dom);
  await flush();
  assert.equal(dom.falt('login-error').textContent, 'Fel.');
  dom.falt('tab-register').utlos('click');
  assert.equal(dom.falt('login-error').textContent, '');
  assert.equal(dom.falt('login-password').value, '');
  assert.equal(dom.falt('login-email').value, 'nils@example.se');
});

test('Glömt lösenord skickar bara adressen och visar beskedet vid 202', async (t) => {
  const { dom, anrop } = await starta(t, (anropet) => (anropet.url === '/api/auth/glomt-losenord' ? { status: 202 } : MIG_401));
  dom.falt('forgot-link').utlos('click');
  assert.equal(dom.falt('login-title').textContent, 'Glömt lösenord');
  assert.equal(dom.falt('login-submit').textContent, 'Skicka länk');
  assert.equal(dom.falt('login-password-field').hidden, true);
  assert.equal(dom.falt('login-tabs').hidden, true);
  assert.equal(dom.falt('back-to-login').hidden, false);
  dom.falt('login-email').value = 'nils@example.se';
  skicka(dom);
  await flush();
  assert.deepEqual(kropp(anrop.find((a) => a.url === '/api/auth/glomt-losenord')), { email: 'nils@example.se' });
  assert.equal(
    dom.falt('login-note').textContent,
    'Om adressen har ett konto har vi skickat en länk dit. Den gäller i en timme. Titta också i skräpposten.'
  );
  dom.falt('back-to-login').utlos('click');
  assert.equal(dom.falt('login-title').textContent, 'Logga in');
  assert.equal(dom.falt('login-note').textContent, '');
});

test('länken i mejlet öppnar Nytt lösenord utan att fråga /api/mig, och tokenet skickas med', async (t) => {
  let klart = false;
  const { dom, anrop, historik } = await starta(
    t,
    (anropet) => {
      if (anropet.url === '/api/auth/nytt-losenord') {
        klart = true;
        return { status: 204 };
      }
      if (anropet.url === '/api/mig' && !klart) {
        return MIG_401;
      }
      return inloggadeHamtningar(anropet);
    },
    { search: '?aterstall=abc123' }
  );
  assert.deepEqual(anrop.map((a) => a.url), []);
  assert.equal(dom.falt('login-title').textContent, 'Välj ett nytt lösenord');
  assert.equal(dom.falt('login-email-field').hidden, true);
  assert.equal(dom.falt('login-password-label').textContent, 'Nytt lösenord');
  assert.equal(dom.falt('password-hint').hidden, false);
  dom.falt('login-password').value = 'ett nytt långt lösenord';
  skicka(dom);
  await flush();
  assert.deepEqual(kropp(anrop[0]), { token: 'abc123', password: 'ett nytt långt lösenord' });
  assert.deepEqual(historik, ['/app']);
  assert.equal(dom.falt('month-view').hidden, false);
});

test('en ogiltig länk visar serverns text under fältet för token i den allmänna felraden', async (t) => {
  const text = 'Länken är ogiltig eller har gått ut. Begär en ny länk.';
  const { dom } = await starta(
    t,
    () => ({ status: 400, json: { error: text, fieldErrors: [{ field: 'token', message: text }] } }),
    { search: '?aterstall=gammal' }
  );
  dom.falt('login-password').value = 'ett nytt långt lösenord';
  skicka(dom);
  await flush();
  assert.equal(dom.falt('login-error').textContent, text);
});

test('ett andra submit medan anropet pågår skickar inget nytt anrop', async (t) => {
  const { dom, anrop } = await starta(t, (anropet) => (anropet.url === '/api/auth/logga-in' ? null : MIG_401));
  skicka(dom);
  skicka(dom);
  await flush();
  assert.equal(anrop.filter((a) => a.url === '/api/auth/logga-in').length, 1);
  assert.equal(dom.falt('login-submit').disabled, true);
});

test('(KG14-1) skapa konto hela vägen: adressen och lösenordet, koden och månaden, med steget sparat bara däremellan', async (t) => {
  const { lage, plan } = hallande();
  const { dom, anrop, lager } = await starta(t, plan);
  assert.deepEqual(anrop.map((a) => a.url), ['/api/mig']);
  assert.deepEqual(bild(dom), inloggningslage());
  dom.falt('tab-register').utlos('click');
  assert.deepEqual(bild(dom), registerlage());
  assert.equal(dom.falt('login-password-label').textContent, 'Välj ett lösenord');
  assert.equal(dom.falt('login-password').getAttribute('autocomplete'), 'new-password');
  assert.deepEqual(fokus(dom), [0, 0]);
  assert.equal(steget(lager), null);
  const hemligt = (nar) => {
    for (const varde of lager.varden.values()) {
      assert.equal(varde.includes(LOSENORD) || varde.includes('012'), false, `${nar}: ${varde}`);
    }
  };

  fyllI(dom, `  ${ADRESS} `);
  dom.falt('login-note').textContent = 'Kontot är borttaget.';
  skicka(dom);
  await flush();
  assert.equal(dom.falt('login-note').textContent, '');
  const begaran = sista(anrop, REGISTRERA);
  assert.equal(begaran.method, 'POST');
  assert.deepEqual(kropp(begaran), { email: `  ${ADRESS} `, password: LOSENORD });
  await svara(begaran, { status: 202, json: { token: 'token-ett' } });
  assert.deepEqual(bild(dom), kodlage({ adress: `  ${ADRESS} ` }));
  assert.deepEqual(fokus(dom), [0, 1]);
  assert.deepEqual(steget(lager), { token: 'token-ett', email: ADRESS });
  hemligt('i kodsteget');

  dom.falt('login-code').value = ' 012 345 ';
  skicka(dom);
  await flush();
  const bekraftelsen = sista(anrop, BEKRAFTA);
  assert.equal(bekraftelsen.method, 'POST');
  assert.deepEqual(kropp(bekraftelsen), { token: 'token-ett', code: ' 012 345 ' });
  hemligt('medan koden prövas');

  lage.mig = null;
  await svara(bekraftelsen, { status: 204 });
  assert.equal(steget(lager), null, 'steget är sparat efter 204');
  await svara(sista(anrop, '/api/mig'), MIG_200);
  assert.equal(dom.falt('login-view').hidden, true);
  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(dom.falt('user-email').textContent, ADRESS);
  assert.equal(dom.falt('account-email').textContent, ADRESS);
  assert.equal(lager.varden.size, 0);
});

test('(KG14-1) knappen är på när app.js har körts, också medan GET /api/mig väntar', async (t) => {
  const dom = createDom();
  assert.equal(dom.falt('login-submit').disabled, true, 'attrappen följer inte index.html');
  const { fetch, anrop } = createFetch(() => null);
  const laddningen = loadApp(t, { document: dom.document, fetch, idag: IDAG });
  // Många varv: importen läser filer, och på en upptagen dator räcker inte några hundra.
  for (let varv = 0; varv < 100000 && anrop.length === 0; varv += 1) {
    await ettMakrovarv();
  }
  assert.equal(anrop.length, 1);
  assert.equal(dom.falt('login-submit').disabled, false);
  anrop[0].svara(MIG_401);
  await laddningen;
  assert.equal(dom.falt('login-submit').disabled, false);
});

test('(KG14-1) ett osäkert utskick har sin egen text, vid första begäran och vid Skicka ny kod', async (t) => {
  const { dom, anrop, lager } = await startaRegister(t);
  skicka(dom);
  await flush();
  await svara(sista(anrop, REGISTRERA), { status: 202, json: { token: 'token-ett', uncertain: true } });
  assert.deepEqual(bild(dom), kodlage({ adress: ADRESS, not: OSAKERT }));
  dom.falt('resend-code').utlos('click');
  await flush();
  await svara(sista(anrop, NY_KOD), { status: 202, json: { token: 'token-tva' } });
  assert.equal(dom.falt('login-note').textContent, NY_SKICKAD);
  dom.falt('resend-code').utlos('click');
  await flush();
  await svara(sista(anrop, NY_KOD), { status: 202, json: { token: 'token-tre', uncertain: true } });
  assert.equal(dom.falt('login-note').textContent, OSAKERT);
  assert.deepEqual(steget(lager), { token: 'token-tre', email: ADRESS });
});

test('(KG14-2) en omladdning öppnar kodsteget med lägets text, och steget går att använda', async (t) => {
  const { dom, anrop } = await startaKodsteg(t);
  assert.deepEqual(bild(dom), kodlage());
  assert.deepEqual(fokus(dom), [0, 0]);
  dom.falt('login-code').value = '012345';
  skicka(dom);
  await flush();
  assert.deepEqual(kropp(sista(anrop, BEKRAFTA)), { token: 'token-ett', code: '012345' });
  await svara(sista(anrop, BEKRAFTA), FEL_400);
  dom.falt('resend-code').utlos('click');
  await flush();
  assert.deepEqual(kropp(sista(anrop, NY_KOD)), { token: 'token-ett' });
});

test('(KG14-1) är användaren inloggad visas månaden, och det sparade steget är borta på båda ställena', async (t) => {
  const { dom, lager } = await starta(
    t,
    (anropet) => (anropet.url === '/api/auth/logga-ut' ? { status: 204 } : inloggadeHamtningar(anropet)),
    { lager: sparat({ token: 'token-ett', email: ADRESS }) }
  );
  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(steget(lager), null);
  dom.falt('log-out').utlos('click');
  await flush();
  assert.deepEqual(bild(dom), inloggningslage());
});

test('(KG14-2) ett oläsligt eller ofullständigt sparat steg ger läget Logga in utan fel', async (t) => {
  for (const text of [
    'skräp', 'null', '42', '"token"', '[]', '{}',
    '{"token":"","email":"nils@example.se"}', '{"token":"t","email":""}', '{"token":"t"}', '{"email":"nils@example.se"}',
    '{"token":1,"email":"nils@example.se"}', '{"token":"t","email":["nils@example.se"]}'
  ]) {
    await t.test(text, async (t2) => {
      const { dom } = await starta(t2, () => MIG_401, { lager: createSessionStorage({ [NYCKEL]: text }) });
      assert.deepEqual(bild(dom), inloggningslage());
    });
  }
});

test('(KG14-2) en sessionStorage som kastar hindrar varken laddningen, kodsteget eller inloggningen', async (t) => {
  const kasta = () => {
    throw new Error('SecurityError');
  };
  const { lage, plan } = hallande();
  const { dom, anrop } = await starta(t, plan, { lager: { getItem: kasta, setItem: kasta, removeItem: kasta } });
  assert.deepEqual(bild(dom), inloggningslage());
  dom.falt('tab-register').utlos('click');
  fyllI(dom);
  skicka(dom);
  await flush();
  await svara(sista(anrop, REGISTRERA), { status: 202, json: { token: 'token-ett' } });
  assert.deepEqual(bild(dom), kodlage({ adress: ADRESS }));
  skicka(dom);
  await flush();
  assert.equal(kropp(sista(anrop, BEKRAFTA)).token, 'token-ett');
  lage.mig = MIG_200;
  await svara(sista(anrop, BEKRAFTA), { status: 204 });
  assert.equal(dom.falt('month-view').hidden, false);
});

test('(KG14-2) startläget: återställningslänken går före det sparade steget, som går före ?registrera', async (t) => {
  const steg = { token: 'token-ett', email: ADRESS };
  for (const [namn, search, lagrat, vantad, anropen] of [
    ['länken och steget', '?aterstall=x', steg, aterstallningslage(), []],
    ['länken och ?registrera', '?registrera&aterstall=x', null, aterstallningslage(), []],
    ['steget och ?registrera', '?registrera', steg, kodlage(), ['/api/mig']],
    ['bara ?registrera', '?registrera', null, registerlage(), ['/api/mig']],
    ['inget', '', null, inloggningslage(), ['/api/mig']]
  ]) {
    await t.test(namn, async (t2) => {
      const lager = lagrat === null ? createSessionStorage() : sparat(lagrat);
      const { dom, anrop } = await starta(t2, () => MIG_401, { search, lager });
      assert.deepEqual(bild(dom), vantad);
      assert.deepEqual(anrop.map((a) => a.url), anropen);
      assert.deepEqual(fokus(dom), [0, 0]);
      assert.equal(dom.falt('login-submit').disabled, false);
    });
  }
});

test('(KG14-3) ett fel på begäran om kod visas, och Skapa konto och fälten står kvar', async (t) => {
  const OGILTIG = 'Ange en giltig e-postadress.';
  const KORT = 'Lösenordet måste vara minst 10 tecken.';
  for (const [namn, svar, fellista] of [
    ['400 om adressen', { status: 400, json: { error: OGILTIG, fieldErrors: [{ field: 'email', message: OGILTIG }] } }, [OGILTIG, '', '', '']],
    ['400 om lösenordet', { status: 400, json: { error: KORT, fieldErrors: [{ field: 'password', message: KORT }] } }, ['', KORT, '', '']],
    ['429', fel(429, 'För många koder har skickats. Vänta en stund och försök igen.'), ['', '', '', 'För många koder har skickats. Vänta en stund och försök igen.']],
    ['500', FEL_500, ['', '', '', FEL_500.json.error]],
    ['502', fel(502, 'Det gick inte att skicka mejlet. Försök igen om en stund.'), ['', '', '', 'Det gick inte att skicka mejlet. Försök igen om en stund.']],
    ['avvisat fetch', new Error('nätet nere'), ['', '', '', GENERAL_ERROR]]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop, lager } = await startaRegister(t2);
      skicka(dom);
      await flush();
      await svara(sista(anrop, REGISTRERA), svar);
      assert.deepEqual(bild(dom), registerlage({ adress: ADRESS, losenord: LOSENORD, fel: fellista }));
      assert.equal(steget(lager), null);
      assert.equal(dom.falt('login-submit').disabled, false);
    });
  }
});

test('(KG14-3) ett fel på koden visas, och koden och steget står kvar', async (t) => {
  for (const [namn, svar, fellista] of [
    ['400', FEL_400, ['', '', FEL_KOD, '']],
    ['500', FEL_500, ['', '', '', FEL_500.json.error]],
    ['avvisat fetch', new Error('nätet nere'), ['', '', '', GENERAL_ERROR]]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop, lager } = await startaKodsteg(t2);
      dom.falt('login-code').value = '111111';
      skicka(dom);
      await flush();
      await svara(sista(anrop, BEKRAFTA), svar);
      assert.deepEqual(bild(dom), kodlage({ kod: '111111', fel: fellista }));
      assert.deepEqual(steget(lager), { token: 'token-ett', email: ADRESS });
      assert.equal(dom.falt('login-submit').disabled, false);
      skicka(dom);
      assert.deepEqual(bild(dom).fel, INGA_FEL, 'felet står kvar medan nästa försök väntar');
    });
  }
});

test('(KG14-3) 410 på koden och på Skicka ny kod ger Skapa konto med adressen ifylld och serverns text', async (t) => {
  for (const [namn, vag, klicka] of [
    ['koden', BEKRAFTA, skicka],
    ['Skicka ny kod', NY_KOD, (dom) => dom.falt('resend-code').utlos('click')]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop, lager } = await startaKodsteg(t2);
      dom.falt('login-code').value = '111111';
      klicka(dom);
      await flush();
      await svara(sista(anrop, vag), fel(410, BORTA));
      assert.deepEqual(bild(dom), registerlage({ adress: ADRESS, fel: ['', '', '', BORTA] }));
      assert.deepEqual(fokus(dom), [1, 0]);
      assert.equal(steget(lager), null);
      assert.deepEqual(avslagna(dom), []);
    });
  }
});

test('(KG14-4) Skicka ny kod byter token, tömmer koden och felen och visar sin text', async (t) => {
  const { dom, anrop, lager } = await startaKodsteg(t);
  dom.falt('login-code').value = '111111';
  skicka(dom);
  await flush();
  await svara(sista(anrop, BEKRAFTA), FEL_400);
  dom.falt('resend-code').utlos('click');
  await flush();
  const begaran = sista(anrop, NY_KOD);
  assert.equal(begaran.method, 'POST');
  assert.deepEqual(kropp(begaran), { token: 'token-ett' });
  assert.deepEqual(bild(dom), kodlage({ kod: '111111', fel: ['', '', FEL_KOD, ''] }), 'medan svaret väntar');
  assert.deepEqual(avslagna(dom), ['login-submit', 'resend-code', 'change-email']);
  await svara(begaran, { status: 202, json: { token: 'token-tva' } });
  assert.deepEqual(bild(dom), kodlage({ not: NY_SKICKAD }));
  assert.deepEqual(fokus(dom), [0, 1]);
  assert.deepEqual(avslagna(dom), []);
  assert.deepEqual(steget(lager), { token: 'token-tva', email: ADRESS });
  dom.falt('login-code').value = '222222';
  skicka(dom);
  await flush();
  assert.deepEqual(kropp(sista(anrop, BEKRAFTA)), { token: 'token-tva', code: '222222' });
});

test('(KG14-4) misslyckas Skicka ny kod gäller den förra koden, och det gamla felet är borta', async (t) => {
  for (const [namn, svar, text] of [
    ['429', fel(429, 'För många koder har skickats. Vänta en stund och försök igen.'), 'För många koder har skickats. Vänta en stund och försök igen.'],
    ['502', fel(502, 'Det gick inte att skicka mejlet. Försök igen om en stund.'), 'Det gick inte att skicka mejlet. Försök igen om en stund.'],
    ['avvisat fetch', new Error('nätet nere'), GENERAL_ERROR]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop, lager } = await startaKodsteg(t2);
      dom.falt('login-code').value = '111111';
      skicka(dom);
      await flush();
      await svara(sista(anrop, BEKRAFTA), FEL_400);
      dom.falt('resend-code').utlos('click');
      await flush();
      await svara(sista(anrop, NY_KOD), svar);
      assert.deepEqual(bild(dom), kodlage({ kod: '111111', fel: ['', '', '', text] }));
      assert.deepEqual(steget(lager), { token: 'token-ett', email: ADRESS });
      assert.deepEqual(avslagna(dom), []);
      skicka(dom);
      await flush();
      assert.equal(kropp(sista(anrop, BEKRAFTA)).token, 'token-ett');
    });
  }
});

test('(KG14-4) ett andra klick medan svaret väntar ger inget nytt anrop', async (t) => {
  const { dom, anrop } = await startaKodsteg(t);
  dom.falt('resend-code').utlos('click');
  await flush();
  assert.equal(dom.falt('resend-code').utlos('click'), false);
  await flush();
  assert.equal(anrop.filter((a) => a.url === NY_KOD).length, 1);
  await svara(sista(anrop, NY_KOD), { status: 202, json: { token: 'token-tva' } });
  skicka(dom);
  skicka(dom);
  await flush();
  assert.equal(anrop.filter((a) => a.url === BEKRAFTA).length, 1);
  assert.deepEqual(avslagna(dom), ['login-submit']);
});

test('(KG14-4) Skapa konto förblir avslagen tills både koden och Skicka ny kod har fått svar', async (t) => {
  for (const [namn, forst, sist, emellan] of [
    ['ny kod först', NY_KOD, BEKRAFTA, ['login-submit']],
    ['koden först', BEKRAFTA, NY_KOD, ['login-submit', 'resend-code', 'change-email']]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop } = await startaKodsteg(t2);
      skicka(dom);
      dom.falt('resend-code').utlos('click');
      await flush();
      await svara(sista(anrop, forst), FEL_500);
      assert.deepEqual(avslagna(dom), emellan);
      await svara(sista(anrop, sist), FEL_500);
      assert.deepEqual(avslagna(dom), []);
    });
  }
});

test('(KG14-4) Tillbaka ger Skapa konto med adressen ifylld, utan anrop och utan sparat steg', async (t) => {
  const { dom, anrop, lager } = await startaKodsteg(t);
  dom.falt('login-code').value = '012';
  dom.falt('change-email').utlos('click');
  await flush();
  assert.deepEqual(bild(dom), registerlage({ adress: ADRESS }));
  assert.deepEqual(fokus(dom), [1, 0]);
  assert.equal(steget(lager), null);
  assert.equal(anrop.length, 1);
});

test('(KG14-4) Glömt lösenordet? och Tillbaka till inloggningen flyttar fokus till adressen, flikarna gör det inte', async (t) => {
  const { dom } = await starta(t, () => MIG_401);
  for (const [id, antal] of [['tab-register', 0], ['tab-login', 0], ['forgot-link', 1], ['back-to-login', 2]]) {
    dom.falt(id).utlos('click');
    assert.deepEqual(fokus(dom), [antal, 0], id);
  }
});

// Svaret med en kropp som testet släpper: statusen har kommit, men inte json().
function medHallenKropp(status) {
  let slapp;
  const json = new Promise((resolve) => {
    slapp = resolve;
  });
  return { svar: { status, json }, slapp };
}

test('(KG14-5) ett sent fel på koden skrivs inte efter Tillbaka eller efter en ny kod', async (t) => {
  for (const [namn, byt, efter] of [
    ['Tillbaka', async (dom) => dom.falt('change-email').utlos('click'), registerlage({ adress: ADRESS })],
    ['en ny kod', async (dom, anrop) => {
      dom.falt('resend-code').utlos('click');
      await flush();
      await svara(sista(anrop, NY_KOD), { status: 202, json: { token: 'token-tva' } });
    }, kodlage({ not: NY_SKICKAD })]
  ]) {
    for (const status of [400, 410]) {
      for (const hallKroppen of [false, true]) {
        await t.test(`${namn}, ${status}, ${hallKroppen ? 'kroppen kommer sent' : 'svaret kommer sent'}`, async (t2) => {
          const { dom, anrop, lager } = await startaKodsteg(t2);
          skicka(dom);
          await flush();
          const { svar, slapp } = medHallenKropp(status);
          if (hallKroppen) {
            await svara(sista(anrop, BEKRAFTA), svar);
          }
          await byt(dom, anrop);
          const sparatSteg = steget(lager);
          if (!hallKroppen) {
            sista(anrop, BEKRAFTA).svara(svar);
          }
          slapp(FEL_400.json);
          await flush();
          assert.deepEqual(bild(dom), efter);
          assert.deepEqual(steget(lager), sparatSteg);
          assert.equal(dom.falt('login-submit').disabled, false, 'knappen släpptes inte');
          const fore = anrop.length;
          skicka(dom);
          await flush();
          assert.equal(anrop.length, fore + 1, 'formuläret går inte att skicka igen');
        });
      }
    }
  }
});

test('(KG14-5) ett sent 204 efter Tillbaka öppnar månaden', async (t) => {
  const { dom, anrop, lager, lage } = await startaKodsteg(t);
  skicka(dom);
  await flush();
  dom.falt('change-email').utlos('click');
  lage.mig = MIG_200;
  await svara(sista(anrop, BEKRAFTA), { status: 204 });
  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(steget(lager), null);
});

for (const [knapp, id] of [['Tillbaka', 'change-email'], ['Skicka ny kod', 'resend-code']]) {
  test(`(KG14-5) ${knapp} mellan 204 på koden och svaret på GET /api/mig gör ingenting, och månaden öppnas`, async (t) => {
    const { dom, anrop, lager, lage } = await startaKodsteg(t);
    dom.falt('login-code').value = '123456';
    skicka(dom);
    lage.mig = null;
    await svara(sista(anrop, BEKRAFTA), { status: 204 });
    const vantande = sista(anrop, '/api/mig');
    const antal = anrop.length;
    dom.falt(id).utlos('click');
    // Ett fel i den asynkrona lyssnaren fäller testet först efter ett makrovarv.
    await ettMakrovarv();
    assert.equal(anrop.length, antal, 'klicket gjorde ett anrop');
    assert.equal(dom.falt('login-title').textContent, 'Skriv in koden');
    assert.equal(steget(lager), null);
    await svara(vantande, MIG_200);
    assert.equal(dom.falt('month-view').hidden, false);
    assert.equal(dom.falt('login-view').hidden, true);
  });
}

test('(KG14-5) en ny kod som kommer efter ett 410 på den gamla öppnar inte kodsteget och skriver inget fel', async (t) => {
  for (const [namn, status, json] of [['202', 202, { token: 'token-tva' }], ['502', 502, { error: 'Det gick inte att skicka mejlet.' }]]) {
    for (const hallKroppen of [false, true]) {
      await t.test(`${namn}, ${hallKroppen ? 'kroppen kommer sent' : 'svaret kommer sent'}`, async (t2) => {
        const { dom, anrop, lager } = await startaKodsteg(t2);
        skicka(dom);
        dom.falt('resend-code').utlos('click');
        await flush();
        const { svar, slapp } = medHallenKropp(status);
        if (hallKroppen) {
          await svara(sista(anrop, NY_KOD), svar);
        }
        await svara(sista(anrop, BEKRAFTA), fel(410, BORTA));
        if (!hallKroppen) {
          sista(anrop, NY_KOD).svara(svar);
        }
        slapp(json);
        await flush();
        assert.deepEqual(bild(dom), registerlage({ adress: ADRESS, fel: ['', '', '', BORTA] }));
        assert.equal(steget(lager), null);
        assert.deepEqual(avslagna(dom), []);
      });
    }
  }
});

test('(KG14-5) en ny kod som kommer efter att den gamla har skapat kontot sparar inget steg', async (t) => {
  const { dom, anrop, lager, lage } = await startaKodsteg(t);
  skicka(dom);
  dom.falt('resend-code').utlos('click');
  await flush();
  lage.mig = MIG_200;
  await svara(sista(anrop, BEKRAFTA), { status: 204 });
  assert.equal(dom.falt('month-view').hidden, false);
  await svara(sista(anrop, NY_KOD), { status: 202, json: { token: 'token-tva' } });
  assert.equal(steget(lager), null);
  assert.equal(dom.falt('month-view').hidden, false);
});

test('(KG14-5) ett svar som kommer efter ett byte av läge skrivs inte, från något av formulärets lägen', async (t) => {
  const FEL = 'Fel e-postadress eller lösenord.';
  for (const [namn, val, dit, vag, svar, bort, efter] of [
    ['401 på Logga in', {}, null, LOGGA_IN, [401, { error: FEL }], 'tab-register', registerlage({ adress: ADRESS })],
    ['202 på Skapa konto', {}, 'tab-register', REGISTRERA, [202, { token: 'token-ett' }], 'tab-login', inloggningslage({ adress: ADRESS })],
    ['502 på Skapa konto', {}, 'tab-register', REGISTRERA, [502, { error: FEL }], 'tab-login', inloggningslage({ adress: ADRESS })],
    ['202 på Glömt lösenord', {}, 'forgot-link', GLOMT, [202, {}], 'back-to-login', inloggningslage({ adress: ADRESS })],
    ['400 på det nya lösenordet', { search: '?aterstall=x' }, null, '/api/auth/nytt-losenord', [400, { error: FEL }], 'back-to-login', inloggningslage({ adress: ADRESS })]
  ]) {
    for (const hallKroppen of [false, true]) {
      await t.test(`${namn}, ${hallKroppen ? 'kroppen kommer sent' : 'svaret kommer sent'}`, async (t2) => {
        const { dom, anrop, lager } = await starta(t2, hallande().plan, val);
        if (dit !== null) {
          dom.falt(dit).utlos('click');
        }
        fyllI(dom);
        skicka(dom);
        await flush();
        const { svar: hallet, slapp } = medHallenKropp(svar[0]);
        if (hallKroppen) {
          await svara(sista(anrop, vag), hallet);
        }
        dom.falt(bort).utlos('click');
        if (!hallKroppen) {
          sista(anrop, vag).svara(hallet);
        }
        slapp(svar[1]);
        await flush();
        assert.deepEqual(bild(dom), efter);
        assert.equal(steget(lager), null);
        assert.deepEqual(avslagna(dom), []);
      });
    }
  }
});

test('(KG14-5) ett sent 204 på Logga in öppnar månaden också efter ett byte av läge', async (t) => {
  const { lage, plan } = hallande();
  const { dom, anrop } = await starta(t, plan);
  fyllI(dom);
  skicka(dom);
  await flush();
  dom.falt('tab-register').utlos('click');
  lage.mig = MIG_200;
  await svara(sista(anrop, LOGGA_IN), { status: 204 });
  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(dom.falt('login-password').value, '');
});

test('Mitt konto visar adressen och Tillbaka byter till månaden', async (t) => {
  const { dom } = await starta(t, inloggadeHamtningar);
  assert.equal(dom.falt('show-account').utlos('click'), true);
  assert.equal(dom.falt('account-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
  assert.equal(dom.falt('account-email').textContent, 'nils@example.se');
  dom.falt('back-from-account').utlos('click');
  assert.equal(dom.falt('account-view').hidden, true);
  assert.equal(dom.falt('month-view').hidden, false);
});

test('(E2-25) en länk i appen öppnas i en ny flik, så att det ifyllda är kvar', async () => {
  const html = await fs.readFile(new URL('../src/web/index.html', import.meta.url), 'utf8');
  const stycken = [...html.matchAll(/<p\b(?:(?!<\/p>)[\s\S])*<a\b[\s\S]*?<\/p>/g)].map(([stycke]) => stycke);
  const lankar = (text) => [...text.matchAll(/<a\b[^>]*>/gi)].map(([lank]) => lank);
  assert.equal(stycken.flatMap(lankar).length, lankar(html).length, 'en länk står utanför ett stycke');
  assert.notEqual(stycken.length, 0);
  for (const stycke of stycken) {
    assert.ok(stycke.includes('(öppnas i ny flik)'), stycke);
    for (const lank of lankar(stycke)) {
      assert.match(lank, /^<a href="[^"]+"(?: id="[a-z-]+")? target="_blank" rel="noopener">$/);
    }
  }
});

test('(SA2) efter en nekad inloggning visas vägen till Skapa konto, lika för varje adress', async (t) => {
  const svaren = [];
  const { dom, anrop } = await starta(t, (anropet) => (anropet.url === '/api/mig' ? MIG_401 : svaren.shift()));
  const raden = dom.falt('login-new');
  const skicka = async (svar) => {
    svaren.push(svar);
    dom.falt('login-form').utlos('submit', { preventDefault() {} });
    await flush();
    return raden.hidden;
  };
  const nekad = { status: 401, json: { error: 'Fel e-postadress eller lösenord.' } };
  assert.equal(raden.hidden, true);
  dom.falt('login-email').value = 'ny@example.se';
  assert.equal(await skicka(nekad), false);
  assert.equal(dom.falt('login-error').textContent, 'Fel e-postadress eller lösenord.');
  for (const status of [429, 400, 500]) {
    assert.equal(await skicka({ status, json: { error: 'Annat.' } }), true, String(status));
  }

  // Raden försvinner redan när nästa försök skickas.
  await skicka(nekad);
  assert.equal(await skicka(null), true);
  anrop.at(-1).svara({ status: 500, json: { error: 'Annat.' } });
  await flush();
  dom.falt('tab-login').utlos('click');
  assert.equal(await skicka(nekad), false);
  dom.falt('tab-register').utlos('click');
  assert.equal(raden.hidden, true);
  assert.equal(await skicka(nekad), true, 'i Skapa konto');

  dom.falt('tab-login').utlos('click');
  assert.equal(await skicka(nekad), false);
  dom.falt('login-new-register').utlos('click');
  assert.deepEqual([dom.falt('login-title').textContent, dom.falt('login-email').value, raden.hidden], ['Skapa konto', 'ny@example.se', true]);
  assert.equal(dom.document.activeElement?.id, 'login-password');
  dom.falt('login-email').value = '';
  dom.falt('login-new-register').utlos('click');
  assert.equal(dom.document.activeElement?.id, 'login-email');

  const html = await fs.readFile(new URL('../src/web/index.html', import.meta.url), 'utf8');
  assert.match(html, /<div role="status">\s*<p class="login-new" id="login-new" hidden>Är du ny här\? <button type="button" class="link-button" id="login-new-register">Skapa konto<\/button><\/p>\s*<\/div>/);
});
