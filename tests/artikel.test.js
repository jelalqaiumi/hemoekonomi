import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { growthPlan } from '../src/core/calc.js';
import { RATE_OLD_TEXT, conversionText, exampleTexts, rateText } from '../src/core/exchange.js';
import { formatSek } from '../src/core/money.js';
import { renderArticlePage } from '../src/server/articles.js';
import { calcViewHtml, createArtikelDom, createDom, createFetch, createRaknareDom, flush, loadApp, loadArtikel, loadRaknare } from './helpers/dom.js';
import { PROVARTIKEL_ALLT, PROVARTIKEL_UTAN, PROVDAG, PROVKURS, provartikel, readTemplate, synligText } from './helpers/sidor.js';

// ARKITEKTUR.md del 16 B: (AR12) och (AR13).

const KURSVAG = '/api/valutakurser';
const NY = Object.freeze({ currency: 'USD', rateE5: 1062500, date: '2026-12-28' });
const EUR = Object.freeze({ currency: 'EUR', rateE5: 1099450, date: '2026-12-23' });
const kurser = (...rates) => ({ status: 200, json: { source: 'Sveriges riksbank', rates } });
const template = await readTemplate();

function artikelHtml(text, rate = PROVKURS) {
  const source = text === undefined ? PROVARTIKEL_ALLT : PROVARTIKEL_UTAN.replace(/Ett stycke[^\n]*/, () => text);
  return renderArticlePage(template, provartikel('prov', source), { rate, today: PROVDAG });
}

async function starta(t, html, svar = kurser(EUR, NY), idag = PROVDAG) {
  const dom = createArtikelDom(html);
  const { fetch, anrop } = createFetch(() => svar);
  const fore = dom.ids.filter((id) => dom.falt(id).hidden);
  await loadArtikel(t, { document: dom.document, window: dom.window, fetch, idag });
  await flush();
  return { dom, anrop, fore };
}

const text = (dom, id) => dom.falt(id).textContent;
const rutan = (dom) => [text(dom, 'artikel-kurs-text'), dom.falt('artikel-kurs-lista').children.map((li) => li.textContent), text(dom, 'artikel-kurs-not')];

function skriv(dom, form, varden) {
  for (const [id, value] of Object.entries(varden)) {
    dom.falt(id).value = value;
    dom.falt(form).utlos('input', { target: dom.falt(id) });
  }
}

test('(AR12) räknarna är dolda före skriptet, visas efter det och räknar', async (t) => {
  const { dom, anrop, fore } = await starta(t, artikelHtml());
  for (const id of ['artikel-valuta', 'artikel-ranta']) {
    assert.ok(fore.includes(id), `${id} syns före skriptet`);
    assert.equal(dom.falt(id).hidden, false, `${id} är dold efter skriptet`);
  }
  assert.deepEqual(anrop.map(({ method, url }) => [method, url]), [['GET', KURSVAG]]);
  assert.equal(dom.falt('calc-currency-code').value, 'USD');
  assert.equal(dom.falt('calc-currency-direction').value, 'to-sek');
  skriv(dom, 'calc-currency-form', { 'calc-currency-amount': '95' });
  assert.equal(text(dom, 'calc-currency-value'), conversionText(9500, NY, 'to-sek'));
  assert.equal(dom.falt('calc-currency-result').hidden, false);

  skriv(dom, 'calc-growth-form', { 'calc-growth-start': '100000', 'calc-growth-monthly': '1000', 'calc-growth-rate': '7', 'calc-growth-years': '3' });
  const plan = growthPlan({ startOre: 10000000, monthlyOre: 100000, rateHundredths: 700, years: 3 });
  assert.deepEqual(
    [text(dom, 'calc-growth-final'), text(dom, 'calc-growth-paid'), text(dom, 'calc-growth-return'), text(dom, 'calc-growth-end')],
    [formatSek(plan.finalOre), formatSek(plan.paidOre), formatSek(plan.returnOre), 'Om 3 år']
  );
  assert.equal(dom.falt('calc-growth-rows').children.length, 3);
  assert.equal(dom.falt('calc-growth-chart').children[0].tagName, 'svg');

  for (const form of ['calc-currency-form', 'calc-growth-form']) {
    let avbrutet = 0;
    dom.falt(form).utlos('submit', { preventDefault() { avbrutet += 1; } });
    assert.equal(avbrutet, 1, form);
  }
});

test('(AR12) en ny kurs skriver om blocket, också ersättningstexten och en gammal not', async (t) => {
  for (const [namn, rate, idag, not] of [['serverns kurs', PROVKURS, PROVDAG, ''], ['utan kurs', null, PROVDAG, ''], ['gammal ny kurs', null, '2027-01-08', RATE_OLD_TEXT]]) {
    await t.test(namn, async (t2) => {
      const { dom } = await starta(t2, artikelHtml(undefined, rate), kurser(EUR, NY), idag);
      assert.deepEqual(rutan(dom), [rateText(NY), exampleTexts(NY), not]);
    });
  }
});

test('(AR12) ett misslyckat anrop och en lista utan valutan lämnar serverns text', async (t) => {
  for (const [namn, svar] of [['500', { status: 500, json: { error: 'x' } }], ['avvisat', new TypeError('Failed to fetch')], ['utan USD', kurser(EUR)], ['tom', kurser()], ['väntar', null]]) {
    await t.test(namn, async (t2) => {
      const { dom } = await starta(t2, artikelHtml(), svar);
      assert.deepEqual(rutan(dom), [rateText(PROVKURS), exampleTexts(PROVKURS), '']);
      assert.equal(dom.falt('artikel-valuta').hidden, false);
    });
  }
});

test('(AR12) en artikel med bara den ena räknaren startar bara den', async (t) => {
  await t.test('räntan', async (t2) => {
    const { dom, anrop } = await starta(t2, artikelHtml('::: rantaraknare\n:::'));
    assert.equal(dom.falt('artikel-ranta').hidden, false);
    assert.equal(anrop.length, 0);
  });
  await t.test('valutan', async (t2) => {
    const { dom } = await starta(t2, artikelHtml('::: valutaraknare\ncurrency: EUR\n:::'));
    assert.equal(dom.falt('artikel-valuta').hidden, false);
    assert.equal(dom.falt('calc-currency-code').value, 'EUR', 'blockets valuta behålls när kurserna kommer');
    assert.equal(text(dom, 'calc-currency-rate'), rateText(EUR));
  });
});

test('(AR12) artikel.js har exakt sina importer', async () => {
  const kalla = await fs.readFile(fileURLToPath(new URL('../src/web/artikel.js', import.meta.url)), 'utf8');
  assert.deepEqual([...kalla.matchAll(/\bfrom\s*(['"])(.*?)\1/g)].map((traff) => traff[2]), ['/core/dates.js', '/core/exchange.js', '/rakna.js']);
  assert.equal(/\bimport\s*[('"]/.test(kalla), false);
});

// Räknarens fält, väljare, texter och förklaring, som [tagg, id, name, text].
function innehall(html) {
  const ut = new Map();
  for (const [, tagg, attribut, inre] of html.matchAll(/<(form|input|select|label|p|div|span|strong|tbody|details|summary|th)\b([^>]*)>([^<]*)/g)) {
    const las = (namn) => new RegExp(`\\s${namn}="([^"]*)"`).exec(attribut)?.[1];
    const nyckel = las('id') ?? (tagg === 'label' ? `label ${las('for')}` : null);
    if (nyckel?.includes('calc-')) {
      ut.set(nyckel, [las('name'), las('role'), las('type'), las('inputmode'), /\shidden\b/.test(attribut), /\snovalidate\b/.test(attribut), inre.trim()]);
    }
  }
  return ut;
}

test('(AR12) räknarna har samma id, namn, etiketter, tomtexter och förklaring som i index.html', () => {
  const vyn = calcViewHtml();
  const del = (html, fran, till) => html.slice(html.indexOf(fran), html.indexOf(till, html.indexOf(fran)));
  const usd = artikelHtml();
  for (const [namn, iAppen, iArtikeln] of [
    ['valutan', del(vyn, '<section class="card" id="calc-currency"', '</section>'), del(usd, 'id="artikel-valuta"', '<noscript>')],
    ['räntan', del(vyn, '<section class="card" id="calc-growth"', '</section>'), del(usd, 'id="artikel-ranta"', '<noscript>')]
  ]) {
    const appens = innehall(iAppen);
    appens.delete('calc-currency');
    appens.delete('calc-growth');
    const artikelns = innehall(iArtikeln);
    assert.ok(appens.size > 8, namn);
    assert.deepEqual([...artikelns].sort(), [...appens].sort(), namn);
    const [stycke] = /<p>([^<]*)<\/p>/.exec(del(iAppen, '<h4>Så räknar vi</h4>', '</div>')).slice(1);
    assert.ok(iArtikeln.replaceAll('\n', '').includes(`<h3>Så räknar vi</h3><p class="artikel-not">${stycke}</p>`), namn);
  }
  const val = (html) => [...html.matchAll(/<option value="([^"]*)">([^<]*)/g)].map((traff) => [traff[1], traff[2]]);
  assert.deepEqual(val(usd), [['to-sek', 'Till svenska kronor'], ['from-sek', 'Från svenska kronor'], ['USD', 'USD \u2013 amerikanska dollar']]);
  assert.ok(usd.includes('<h2>Räkna om dollar och kronor</h2>') && usd.includes('<h2>Räkna på ditt sparande</h2>'));
  assert.ok(artikelHtml('::: valutaraknare\ncurrency: EUR\n:::').includes('<h2>Räkna om valuta</h2>'));
  assert.equal(usd.split('</div>\n<noscript><p>Räknaren behöver JavaScript. Resten av artikeln fungerar utan.</p></noscript>').length - 1, 2);
  assert.ok(synligText(usd).includes('Räknaren behöver JavaScript.'));
});

test('(AR12) laddaren avvisar en andra sida i samma test, åt båda håll', async (t) => {
  const { dom } = await starta(t, artikelHtml());
  const val = { document: dom.document, window: dom.window, fetch: async () => {}, idag: PROVDAG };
  await assert.rejects(loadArtikel(t, val), /lever redan/);
  await assert.rejects(loadApp(t, val), /artikel\.js lever redan/);
  await assert.rejects(loadRaknare(t, { ...val, document: createRaknareDom().document }), /artikel\.js lever redan/);
});

const MIG = Object.freeze({ status: 200, json: { email: 'nils@example.se' } });
const UTLOGGAD = Object.freeze({ status: 401, json: { error: 'Du är inte inloggad.' } });

// inne avgör svaret på GET /api/mig och kan ändras av testet.
async function startaApp(t, search, inne) {
  const dom = createDom();
  const lage = { inne, mig: undefined };
  const { fetch, anrop } = createFetch(({ url }) => {
    if (url === '/api/mig' && lage.mig !== undefined) {
      return lage.mig;
    }
    const [, svar] = Object.entries({
      '/api/mig': lage.inne ? MIG : UTLOGGAD,
      '/api/auth/registrera': { status: 202, json: { token: 'T', email: 'nils@example.se' } },
      '/api/auth/': { status: 204 },
      '/api/manad/': { status: 200, json: { items: [], totals: { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 }, budgets: [] } },
      '/api/rakningar/': { status: 200, json: { bills: [], reminders: [] } },
      '/api/sparmal/': { status: 200, json: { goals: [] } },
      '/api/rapport/': { status: 200, json: { months: [], rows: [], largest: null } },
      [KURSVAG]: kurser(NY)
    }).sort(([a], [b]) => b.length - a.length).find(([vag]) => url.startsWith(vag));
    return svar;
  });
  const { historik } = await loadApp(t, { document: dom.document, fetch, idag: PROVDAG, search });
  await flush();
  const logga = async () => {
    dom.falt('login-email').value = 'nils@example.se';
    dom.falt('login-password').value = 'ett-langt-losenord';
    dom.falt('login-form').utlos('submit', { preventDefault() {} });
    await flush();
  };
  const vy = () => ['login-view', 'month-view', 'calc-view'].filter((id) => !dom.falt(id).hidden);
  return { dom, lage, anrop, historik, logga, vy };
}

test('(AR13) /app?rakna visar Räkna direkt för den inloggade, med månaden laddad bakom', async (t) => {
  const { dom, vy, anrop, historik } = await startaApp(t, '?rakna', true);
  assert.deepEqual(vy(), ['calc-view']);
  assert.deepEqual(historik, [], 'adressen är redan rätt');
  assert.ok(anrop.some(({ url }) => url === '/api/manad/2026-12'), 'månaden laddades inte');
  assert.equal(anrop.filter(({ url }) => url === KURSVAG).length, 1, 'kurserna hämtas som vid ett klick');
  assert.equal(dom.falt('back-from-calc').fokusanrop, 1);
  dom.falt('back-from-calc').utlos('click');
  assert.deepEqual(vy(), ['month-view']);
});

test('(AR13) utloggad visas inloggningen, sedan Räkna, och nästa inloggning visar månaden', async (t) => {
  const { dom, lage, logga, vy } = await startaApp(t, '?rakna', false);
  assert.deepEqual(vy(), ['login-view']);
  lage.inne = true;
  await logga();
  assert.deepEqual(vy(), ['calc-view']);
  dom.falt('back-from-calc').utlos('click');
  lage.inne = false;
  dom.falt('log-out').utlos('click');
  await flush();
  assert.deepEqual(vy(), ['login-view']);
  lage.inne = true;
  await logga();
  assert.deepEqual(vy(), ['month-view']);
});

test('(AR13) Räkna visas också efter ett nytt konto med kod', async (t) => {
  const { dom, lage, logga, vy } = await startaApp(t, '?rakna', false);
  dom.falt('tab-register').utlos('click');
  await logga();
  assert.equal(dom.falt('login-code-field').hidden, false, 'kodsteget visas inte');
  lage.inne = true;
  dom.falt('login-code').value = '123456';
  dom.falt('login-form').utlos('submit', { preventDefault() {} });
  await flush();
  assert.deepEqual(vy(), ['calc-view']);
});

// ARKITEKTUR.md, "Etapp 3", "Adressen medan Räkna är öppen i appen", (E3-14).
const tillbaka = () => globalThis.window.utlos('pageshow', { persisted: true });

test('(E3-14) adressen är /app?rakna medan Räkna visas och /app annars', async (t) => {
  const { dom, historik, vy } = await startaApp(t, '', true);
  assert.deepEqual(historik, []);
  dom.falt('show-calc').utlos('click');
  await flush();
  assert.deepEqual([vy(), historik], [['calc-view'], ['/app?rakna']]);
  dom.falt('back-from-calc').utlos('click');
  assert.deepEqual([vy(), historik], [['month-view'], ['/app?rakna', '/app']]);
  dom.falt('show-calc').utlos('click');
  dom.falt('log-out').utlos('click');
  await flush();
  assert.deepEqual([vy(), historik.slice(2)], [['login-view'], ['/app?rakna', '/app']]);
});

for (const [namn, start, svar, vantadVy, adress] of [
  ['200 från Räkna', 'show-calc', MIG, 'calc-view', '?rakna'],
  ['200 från månaden', null, MIG, 'month-view', ''],
  ['401 från Räkna', 'show-calc', UTLOGGAD, 'login-view', '?rakna'],
  ['ett avvisat svar från Räkna', 'show-calc', new TypeError('Failed to fetch'), 'login-view', '?rakna']
]) {
  test(`(E3-14) ur bakåtcachen, ${namn}`, async (t) => {
    const { dom, lage, anrop, logga, vy } = await startaApp(t, '', true);
    if (start !== null) {
      dom.falt(start).utlos('click');
      await flush();
    }
    dom.falt('calc-buffer-saved').value = '777';
    lage.mig = null;
    tillbaka();
    await flush();
    assert.deepEqual(vy(), ['login-view'], 'något av kontot visas före svaret');
    assert.deepEqual([dom.falt('account-email').textContent, dom.falt('calc-buffer-saved').value], ['', '']);
    const fragan = anrop.filter(({ url }) => url === '/api/mig').at(-1);
    if (svar instanceof Error) {
      fragan.kasta(svar);
    } else {
      fragan.svara(svar);
    }
    await flush();
    assert.deepEqual([vy(), globalThis.location.search], [[vantadVy], adress]);
    if (vantadVy === 'login-view') {
      lage.mig = MIG;
      await logga();
      assert.deepEqual(vy(), ['calc-view'], 'Räkna öppnas inte efter inloggningen');
    }
  });
}

test('(E3-14) en ny laddning av /app?rakna: utloggad står adressen kvar, och efter Logga ut är den /app', async (t) => {
  const { dom, lage, historik, logga, vy } = await startaApp(t, '?rakna', false);
  assert.deepEqual([vy(), historik], [['login-view'], []]);
  lage.inne = true;
  await logga();
  assert.deepEqual([vy(), historik], [['calc-view'], []]);
  lage.inne = false;
  dom.falt('log-out').utlos('click');
  await flush();
  assert.deepEqual([vy(), historik], [['login-view'], ['/app']]);
});

test('(AR13) /app utan rakna visar månaden', async (t) => {
  const { vy, anrop } = await startaApp(t, '', true);
  assert.deepEqual(vy(), ['month-view']);
  assert.equal(anrop.some(({ url }) => url === KURSVAG), false);
});
