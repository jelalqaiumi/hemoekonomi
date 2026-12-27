import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createDom, createFetch, createSessionStorage, ettMakrovarv, flush, loadApp } from './helpers/dom.js';

// Inloggningen med engångskod i två steg (ARKITEKTUR.md del 14, "Gränssnittet",
// (KG14-1)–(KG14-5)) och Mitt konto. Bakåtcachen, (KG14-6), prövas i app.test.js.
const IDAG = '2026-10-17';
const GENERAL_ERROR = 'Det gick inte att nå appens server. Försök igen.';
const NYCKEL = 'hemochekonomi_inloggning';
const KOD = '/api/auth/kod';
const LOGGA_IN = '/api/auth/logga-in';
const ADRESS = 'nils@example.se';
const FEL_KOD = 'Fel kod. Kontrollera koden i mejlet och försök igen.';
const SKICKAD = `Vi har skickat en kod till ${ADRESS}. Den gäller i 15 minuter. Titta också i skräpposten.`;
const NY_SKICKAD = `Vi har skickat en ny kod till ${ADRESS}. Skriv in den nya koden.`;
const OSAKERT = `Mejltjänsten svarade inte, så vi vet inte om koden till ${ADRESS} har skickats. Kommer den inom några minuter skriver du in den här. Annars klickar du på Skicka ny kod.`;
const MIG_401 = Object.freeze({ status: 401, json: { error: 'Du är inte inloggad.' } });
const MIG_200 = Object.freeze({ status: 200, json: { email: ADRESS } });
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

// En plan där /api/mig ger 401 tills lage.mig byts, och där varje anrop till de två
// vägarna för inloggningen hålls, så att testet svarar på dem.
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

const DELAR = Object.freeze(['login-intro', 'login-email-field', 'login-code-field', 'resend-code', 'change-email']);

function bild(dom) {
  return {
    titel: dom.falt('login-title').textContent,
    knapp: dom.falt('login-submit').textContent,
    synligt: DELAR.filter((id) => !dom.falt(id).hidden),
    not: dom.falt('login-note').textContent,
    adress: dom.falt('login-email').value,
    kod: dom.falt('login-code').value,
    fel: ['error-email', 'error-code', 'login-error'].map((id) => dom.falt(id).textContent)
  };
}

// Hur många gånger fokus har flyttats till adressfältet respektive kodfältet.
function fokus(dom) {
  return [dom.falt('login-email').fokusanrop, dom.falt('login-code').fokusanrop];
}

function avslagna(dom) {
  return ['login-submit', 'resend-code', 'change-email'].filter((id) => dom.falt(id).disabled);
}

function adresslage(andrat = {}) {
  return {
    titel: 'Logga in eller skapa konto',
    knapp: 'Skicka kod',
    synligt: ['login-intro', 'login-email-field'],
    not: '',
    adress: '',
    kod: '',
    fel: ['', '', ''],
    ...andrat
  };
}

function kodlage(andrat = {}) {
  return {
    titel: 'Skriv in koden',
    knapp: 'Logga in',
    synligt: ['login-code-field', 'resend-code', 'change-email'],
    not: SKICKAD,
    adress: '',
    kod: '',
    fel: ['', '', ''],
    ...andrat
  };
}

test('(KG14-1) hela flödet: adressen, koden och månaden, med steget sparat bara däremellan', async (t) => {
  const { lage, plan } = hallande();
  const { dom, anrop, lager } = await starta(t, plan);
  assert.deepEqual(anrop.map((a) => a.url), ['/api/mig']);
  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
  assert.deepEqual(bild(dom), adresslage());
  assert.deepEqual(fokus(dom), [0, 0]);
  assert.equal(steget(lager), null);

  dom.falt('login-email').value = `  ${ADRESS} `;
  dom.falt('login-note').textContent = 'Kontot är borttaget.';
  skicka(dom);
  await flush();
  assert.equal(dom.falt('login-note').textContent, '');
  const begaran = sista(anrop, KOD);
  assert.equal(begaran.method, 'POST');
  assert.deepEqual(kropp(begaran), { email: ADRESS });
  await svara(begaran, { status: 202, json: { token: 'token-ett' } });
  assert.deepEqual(bild(dom), kodlage({ adress: `  ${ADRESS} ` }));
  assert.deepEqual(fokus(dom), [0, 1]);
  assert.deepEqual(steget(lager), { token: 'token-ett', email: ADRESS });

  dom.falt('login-code').value = ' 012 345 ';
  skicka(dom);
  await flush();
  const inloggning = sista(anrop, LOGGA_IN);
  assert.equal(inloggning.method, 'POST');
  assert.deepEqual(kropp(inloggning), { token: 'token-ett', code: ' 012 345 ' });
  assert.equal([...lager.varden.values()].some((varde) => varde.includes('012')), false, 'koden står i sessionStorage');

  lage.mig = null;
  await svara(inloggning, { status: 204 });
  assert.equal(steget(lager), null, 'steget är sparat efter 204');
  await svara(sista(anrop, '/api/mig'), MIG_200);
  assert.equal(dom.falt('login-view').hidden, true);
  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(dom.falt('user-email').textContent, ADRESS);
  assert.equal(dom.falt('account-email').textContent, ADRESS);
});

test('(KG14-1) knappen är på när app.js har körts, också medan GET /api/mig väntar', async (t) => {
  const dom = createDom();
  assert.equal(dom.falt('login-submit').disabled, true, 'attrappen följer inte index.html');
  const { fetch, anrop } = createFetch(() => null);
  const laddningen = loadApp(t, { document: dom.document, fetch, idag: IDAG });
  for (let varv = 0; varv < 200 && anrop.length === 0; varv += 1) {
    await ettMakrovarv();
  }
  assert.equal(anrop.length, 1);
  assert.equal(dom.falt('login-submit').disabled, false);
  anrop[0].svara(MIG_401);
  await laddningen;
  assert.equal(dom.falt('login-submit').disabled, false);
});

test('(KG14-1) ett osäkert utskick har sin egen text, vid första begäran och vid Skicka ny kod', async (t) => {
  const { dom, anrop, lager } = await starta(t, hallande().plan);
  dom.falt('login-email').value = ADRESS;
  skicka(dom);
  await flush();
  await svara(sista(anrop, KOD), { status: 202, json: { token: 'token-ett', uncertain: true } });
  assert.deepEqual(bild(dom), kodlage({ adress: ADRESS, not: OSAKERT }));
  dom.falt('resend-code').utlos('click');
  await flush();
  await svara(sista(anrop, KOD), { status: 202, json: { token: 'token-tva' } });
  assert.equal(dom.falt('login-note').textContent, NY_SKICKAD);
  dom.falt('resend-code').utlos('click');
  await flush();
  await svara(sista(anrop, KOD), { status: 202, json: { token: 'token-tre', uncertain: true } });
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
  assert.deepEqual(kropp(sista(anrop, LOGGA_IN)), { token: 'token-ett', code: '012345' });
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
  assert.deepEqual(bild(dom), adresslage());
});

test('(KG14-2) ett oläsligt eller ofullständigt sparat steg ger adresssteget utan fel', async (t) => {
  for (const text of [
    'skräp', 'null', '42', '"token"', '[]', '{}',
    '{"token":"","email":"nils@example.se"}', '{"token":"t","email":""}', '{"token":"t"}', '{"email":"nils@example.se"}',
    '{"token":1,"email":"nils@example.se"}', '{"token":"t","email":["nils@example.se"]}'
  ]) {
    await t.test(text, async (t2) => {
      const { dom } = await starta(t2, () => MIG_401, { lager: createSessionStorage({ [NYCKEL]: text }) });
      assert.deepEqual(bild(dom), adresslage());
    });
  }
});

test('(KG14-2) en sessionStorage som kastar hindrar varken laddningen, kodsteget eller inloggningen', async (t) => {
  const kasta = () => {
    throw new Error('SecurityError');
  };
  const { lage, plan } = hallande();
  const { dom, anrop } = await starta(t, plan, { lager: { getItem: kasta, setItem: kasta, removeItem: kasta } });
  assert.deepEqual(bild(dom), adresslage());
  dom.falt('login-email').value = ADRESS;
  skicka(dom);
  await flush();
  await svara(sista(anrop, KOD), { status: 202, json: { token: 'token-ett' } });
  assert.deepEqual(bild(dom), kodlage({ adress: ADRESS }));
  skicka(dom);
  await flush();
  assert.equal(kropp(sista(anrop, LOGGA_IN)).token, 'token-ett');
  lage.mig = MIG_200;
  await svara(sista(anrop, LOGGA_IN), { status: 204 });
  assert.equal(dom.falt('month-view').hidden, false);
});

test('(KG14-2) en parameter i adressen tas bort före första anropet och ändrar inget annat', async (t) => {
  for (const [search, vantad] of [['', []], ['?registrera', ['/app']], ['?aterstall=x', ['/app']]]) {
    await t.test(search === '' ? 'utan parameter' : search, async (t2) => {
      let vidForstaAnropet = null;
      const { dom, anrop, historik } = await starta(t2, () => {
        vidForstaAnropet ??= globalThis.location.search;
        return MIG_401;
      }, { search });
      assert.deepEqual(historik, vantad);
      assert.equal(vidForstaAnropet, '');
      assert.deepEqual(anrop.map((a) => a.url), ['/api/mig']);
      assert.deepEqual(bild(dom), adresslage());
    });
  }
});

test('(KG14-3) ett fel på begäran om kod visas, och adresssteget står kvar', async (t) => {
  const OGILTIG = 'Ange en giltig e-postadress.';
  for (const [namn, svar, fellista] of [
    ['400', { status: 400, json: { error: OGILTIG, fieldErrors: [{ field: 'email', message: OGILTIG }] } }, [OGILTIG, '', '']],
    ['429', fel(429, 'För många koder har skickats. Vänta en stund och försök igen.'), ['', '', 'För många koder har skickats. Vänta en stund och försök igen.']],
    ['500', FEL_500, ['', '', FEL_500.json.error]],
    ['502', fel(502, 'Det gick inte att skicka mejlet. Försök igen om en stund.'), ['', '', 'Det gick inte att skicka mejlet. Försök igen om en stund.']],
    ['avvisat fetch', new Error('nätet nere'), ['', '', GENERAL_ERROR]]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop, lager } = await starta(t2, hallande().plan);
      dom.falt('login-email').value = ADRESS;
      skicka(dom);
      await flush();
      await svara(sista(anrop, KOD), svar);
      assert.deepEqual(bild(dom), adresslage({ adress: ADRESS, fel: fellista }));
      assert.equal(steget(lager), null);
      assert.equal(dom.falt('login-submit').disabled, false);
    });
  }
});

test('(KG14-3) ett fel på inloggningen visas, och koden och steget står kvar', async (t) => {
  for (const [namn, svar, fellista] of [
    ['400', FEL_400, ['', FEL_KOD, '']],
    ['500', FEL_500, ['', '', FEL_500.json.error]],
    ['avvisat fetch', new Error('nätet nere'), ['', '', GENERAL_ERROR]]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop, lager } = await startaKodsteg(t2);
      dom.falt('login-code').value = '111111';
      skicka(dom);
      await flush();
      await svara(sista(anrop, LOGGA_IN), svar);
      assert.deepEqual(bild(dom), kodlage({ kod: '111111', fel: fellista }));
      assert.deepEqual(steget(lager), { token: 'token-ett', email: ADRESS });
      assert.equal(dom.falt('login-submit').disabled, false);
      skicka(dom);
      assert.deepEqual(bild(dom).fel, ['', '', ''], 'felet står kvar medan nästa försök väntar');
    });
  }
});

test('(KG14-3) 410 på inloggningen ger adresssteget med adressen ifylld och serverns text', async (t) => {
  const text = 'Koden gäller inte längre. Skriv din e-postadress för att få en ny.';
  const { dom, anrop, lager } = await startaKodsteg(t);
  dom.falt('login-code').value = '111111';
  skicka(dom);
  await flush();
  await svara(sista(anrop, LOGGA_IN), fel(410, text));
  assert.deepEqual(bild(dom), adresslage({ adress: ADRESS, fel: ['', '', text] }));
  assert.deepEqual(fokus(dom), [1, 0]);
  assert.equal(steget(lager), null);
});

test('(KG14-4) Skicka ny kod byter token, tömmer koden och felen och visar sin text', async (t) => {
  const { dom, anrop, lager } = await startaKodsteg(t);
  dom.falt('login-code').value = '111111';
  skicka(dom);
  await flush();
  await svara(sista(anrop, LOGGA_IN), FEL_400);
  dom.falt('resend-code').utlos('click');
  await flush();
  const begaran = sista(anrop, KOD);
  assert.equal(begaran.method, 'POST');
  assert.deepEqual(kropp(begaran), { email: ADRESS });
  assert.deepEqual(bild(dom), kodlage({ kod: '111111', fel: ['', FEL_KOD, ''] }), 'medan svaret väntar');
  assert.deepEqual(avslagna(dom), ['login-submit', 'resend-code', 'change-email']);
  await svara(begaran, { status: 202, json: { token: 'token-tva' } });
  assert.deepEqual(bild(dom), kodlage({ not: NY_SKICKAD }));
  assert.deepEqual(fokus(dom), [0, 1]);
  assert.deepEqual(avslagna(dom), []);
  assert.deepEqual(steget(lager), { token: 'token-tva', email: ADRESS });
  dom.falt('login-code').value = '222222';
  skicka(dom);
  await flush();
  assert.deepEqual(kropp(sista(anrop, LOGGA_IN)), { token: 'token-tva', code: '222222' });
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
      await svara(sista(anrop, LOGGA_IN), FEL_400);
      dom.falt('resend-code').utlos('click');
      await flush();
      await svara(sista(anrop, KOD), svar);
      assert.deepEqual(bild(dom), kodlage({ kod: '111111', fel: ['', '', text] }));
      assert.deepEqual(steget(lager), { token: 'token-ett', email: ADRESS });
      assert.deepEqual(avslagna(dom), []);
      skicka(dom);
      await flush();
      assert.equal(kropp(sista(anrop, LOGGA_IN)).token, 'token-ett');
    });
  }
});

test('(KG14-4) ett andra klick medan svaret väntar ger inget nytt anrop', async (t) => {
  const { dom, anrop } = await startaKodsteg(t);
  dom.falt('resend-code').utlos('click');
  await flush();
  assert.equal(dom.falt('resend-code').utlos('click'), false);
  await flush();
  assert.equal(anrop.filter((a) => a.url === KOD).length, 1);
  await svara(sista(anrop, KOD), { status: 202, json: { token: 'token-tva' } });
  skicka(dom);
  skicka(dom);
  await flush();
  assert.equal(anrop.filter((a) => a.url === LOGGA_IN).length, 1);
  assert.deepEqual(avslagna(dom), ['login-submit']);
});

test('(KG14-4) Logga in förblir avslagen tills både inloggningen och Skicka ny kod har fått svar', async (t) => {
  for (const [namn, forst, sist, emellan] of [
    ['ny kod först', KOD, LOGGA_IN, ['login-submit']],
    ['inloggningen först', LOGGA_IN, KOD, ['login-submit', 'resend-code', 'change-email']]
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

test('(KG14-4) Tillbaka ger adresssteget med adressen ifylld, utan anrop och utan sparat steg', async (t) => {
  const { dom, anrop, lager } = await startaKodsteg(t);
  dom.falt('login-code').value = '012';
  dom.falt('change-email').utlos('click');
  await flush();
  assert.deepEqual(bild(dom), adresslage({ adress: ADRESS }));
  assert.deepEqual(fokus(dom), [1, 0]);
  assert.equal(steget(lager), null);
  assert.equal(anrop.length, 1);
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
    ['Tillbaka', async (dom) => dom.falt('change-email').utlos('click'), adresslage({ adress: ADRESS })],
    ['en ny kod', async (dom, anrop) => {
      dom.falt('resend-code').utlos('click');
      await flush();
      await svara(sista(anrop, KOD), { status: 202, json: { token: 'token-tva' } });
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
            await svara(sista(anrop, LOGGA_IN), svar);
          }
          await byt(dom, anrop);
          const sparatSteg = steget(lager);
          if (!hallKroppen) {
            sista(anrop, LOGGA_IN).svara(svar);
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
  await svara(sista(anrop, LOGGA_IN), { status: 204 });
  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(steget(lager), null);
});

const BORTA = 'Koden gäller inte längre. Skriv din e-postadress för att få en ny.';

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
          await svara(sista(anrop, KOD), svar);
        }
        await svara(sista(anrop, LOGGA_IN), fel(410, BORTA));
        if (!hallKroppen) {
          sista(anrop, KOD).svara(svar);
        }
        slapp(json);
        await flush();
        assert.deepEqual(bild(dom), adresslage({ adress: ADRESS, fel: ['', '', BORTA] }));
        assert.equal(steget(lager), null);
        assert.deepEqual(avslagna(dom), []);
      });
    }
  }
});

test('(KG14-5) en ny kod som kommer efter att den gamla har loggat in sparar inget steg', async (t) => {
  const { dom, anrop, lager, lage } = await startaKodsteg(t);
  skicka(dom);
  dom.falt('resend-code').utlos('click');
  await flush();
  lage.mig = MIG_200;
  await svara(sista(anrop, LOGGA_IN), { status: 204 });
  assert.equal(dom.falt('month-view').hidden, false);
  await svara(sista(anrop, KOD), { status: 202, json: { token: 'token-tva' } });
  assert.equal(steget(lager), null);
  assert.equal(dom.falt('month-view').hidden, false);
});

test('(KG14-5) ett 202 på begäran från före bakåtcachen öppnar inte kodsteget och sparar inget', async (t) => {
  for (const hallKroppen of [false, true]) {
    await t.test(hallKroppen ? 'kroppen kommer sent' : 'svaret kommer sent', async (t2) => {
      const { dom, anrop, lager } = await starta(t2, hallande().plan);
      dom.falt('login-email').value = ADRESS;
      skicka(dom);
      await flush();
      const { svar, slapp } = medHallenKropp(202);
      if (hallKroppen) {
        await svara(sista(anrop, KOD), svar);
      }
      globalThis.window.utlos('pageshow', { persisted: true });
      await flush();
      assert.equal(anrop.filter((a) => a.url === '/api/mig').length, 2);
      if (!hallKroppen) {
        sista(anrop, KOD).svara(svar);
      }
      slapp({ token: 'token-ett' });
      await flush();
      assert.deepEqual(bild(dom), adresslage());
      assert.equal(steget(lager), null);
      assert.equal(dom.falt('login-submit').disabled, false);
    });
  }
});

test('Mitt konto visar adressen, exportlänken och Tillbaka byter till månaden', async (t) => {
  const { dom } = await starta(t, inloggadeHamtningar);
  assert.equal(dom.falt('show-account').utlos('click'), true);
  assert.equal(dom.falt('account-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
  assert.equal(dom.falt('account-email').textContent, ADRESS);
  assert.equal(dom.falt('account-export').href, '/api/mig/export');
  dom.falt('back-from-account').utlos('click');
  assert.equal(dom.falt('account-view').hidden, true);
  assert.equal(dom.falt('month-view').hidden, false);
});

test('Ta bort kontot skickar adressen och visar inloggningsvyn vid 204', async (t) => {
  const { dom, anrop } = await starta(t, (anropet) =>
    anropet.method === 'DELETE' && anropet.url === '/api/mig' ? { status: 204 } : inloggadeHamtningar(anropet)
  );
  dom.falt('show-account').utlos('click');
  dom.falt('delete-email').value = ADRESS;
  dom.falt('delete-form').utlos('submit', { preventDefault() {} });
  await flush();
  const del = anrop.find((a) => a.method === 'DELETE');
  assert.deepEqual(kropp(del), { email: ADRESS });
  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('account-view').hidden, true);
  assert.equal(dom.falt('login-note').textContent, 'Kontot är borttaget.');
  assert.equal(dom.falt('delete-email').value, '');
});

const FEL_ADRESS = 'Adressen stämmer inte med kontots e-postadress.';

test('fel adress vid borttagningen visar serverns text och kontot står kvar', async (t) => {
  const { dom } = await starta(t, (anropet) => (anropet.method === 'DELETE' ? fel(400, FEL_ADRESS) : inloggadeHamtningar(anropet)));
  dom.falt('show-account').utlos('click');
  dom.falt('delete-email').value = 'fel@example.se';
  dom.falt('delete-form').utlos('submit', { preventDefault() {} });
  await flush();
  assert.equal(dom.falt('delete-error').textContent, FEL_ADRESS);
  assert.equal(dom.falt('account-view').hidden, false);
});

test('att öppna Mitt konto igen tömmer adressen och felet', async (t) => {
  const { dom } = await starta(t, (anropet) => (anropet.method === 'DELETE' ? fel(400, FEL_ADRESS) : inloggadeHamtningar(anropet)));
  dom.falt('show-account').utlos('click');
  dom.falt('delete-email').value = 'fel@example.se';
  dom.falt('delete-form').utlos('submit', { preventDefault() {} });
  await flush();
  dom.falt('back-from-account').utlos('click');
  dom.falt('show-account').utlos('click');
  assert.equal(dom.falt('delete-error').textContent, '');
  assert.equal(dom.falt('delete-email').value, '');
});
