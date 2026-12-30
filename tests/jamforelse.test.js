import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import '../src/core/consumer-costs.js';
import { comparisonCardHtml, createDom, createFetch, flush as varv, loadApp } from './helpers/dom.js';

// (JF4) till (JF6) ARKITEKTUR.md, "Etapp 6.5: jämförelse med Konsumentverkets siffror".

const NATFEL = 'Det gick inte att nå appens server. Försök igen.';
const TOTALT = { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 };
const OVERSIKT = { months: Array.from({ length: 12 }, (_, index) => ({ month: `2026-${String(index + 1).padStart(2, '0')}`, ...TOTALT })), savedThisYearOre: 0, averageLeftOre: 0, bestMonth: null, bills: { overdue: 0, reminders: 0 } };
const RAPPORT = Object.freeze({ months: ['2026-09', '2026-10', '2026-11'], largest: null, rows: [
  { kind: 'expense', category: 'groceries', perMonthOre: [300000, 300000, 300000] },
  { kind: 'expense', category: 'clothing', perMonthOre: [84000, 84000, 84000] },
  { kind: 'expense', category: 'mobile', perMonthOre: [150000, 150000, 150000] }
] });

async function starta(t, { visa = true, idag = '2026-12-15', konsumenttal, rapport = () => ({ status: 200, json: RAPPORT }) } = {}) {
  const dom = createDom();
  const läge = { konto: 'nils@example.se' };
  const { fetch, anrop } = createFetch((anropet) => {
    if (/^\/api\/rapport\/[^/]+\/3$/.test(anropet.url)) {
      return rapport(anropet);
    }
    return Object.entries({
      '/api/mig': { status: 200, json: { email: läge.konto, id: läge.konto } },
      '/api/auth/': { status: 204 },
      '/api/manad/': { status: 200, json: { items: [], totals: TOTALT, budgets: [] } },
      '/api/oversikt/': { status: 200, json: OVERSIKT },
      '/api/rakningar/': { status: 200, json: { bills: [], reminders: [] } },
      '/api/sparmal/': { status: 200, json: { goals: [] } },
      '/api/rapport/': { status: 200, json: { months: [], rows: [], largest: null } }
    }).find(([väg]) => anropet.url.startsWith(väg))[1];
  });
  await loadApp(t, { document: dom.document, fetch, idag, visaJamforelse: visa, konsumenttal });
  await flush();
  const öppna = async () => {
    dom.falt('show-overview').utlos('click');
    await flush();
  };
  await öppna();
  return { dom, anrop, läge, öppna, till: () => anrop.filter(({ url }) => url.endsWith('/3')) };
}

// En modul som laddas med import() är klar först efter att händelseloopen har gått vidare.
async function flush() {
  for (let i = 0; i < 5; i += 1) {
    await varv();
    await new Promise((resolve) => { setImmediate(resolve); });
  }
}

const text = (dom, id) => dom.falt(id).textContent;
const synliga = (dom) => ['comparison-card', 'comparison-retry', 'comparison-result', 'comparison-young'].filter((id) => !dom.falt(id).hidden);
const tabell = (dom) => dom.falt('comparison-rows').children.map((rad) => rad.children.map(({ textContent }) => textContent));
const väljare = (dom) => dom.falt('comparison-people').children.map((fält) => fält.children[1]);

// Gruppernas ordning är Konsumentverkets: 3 är 7-10 år, 4 är 11-14 år, 7 är 25-50 år.
function välj(dom, grupp, antal) {
  const select = väljare(dom)[grupp];
  select.value = String(antal);
  select.utlos('change');
}

test('(JF6) med brytaren av är kortet dolt och tomt, och inget hämtas', async (t) => {
  const { dom, till, öppna } = await starta(t, { visa: false });
  await öppna();
  assert.equal(dom.falt('overview-view').hidden, false);
  assert.deepEqual([synliga(dom), till().length, väljare(dom).length, text(dom, 'comparison-lead'), text(dom, 'comparison-source')], [[], 0, 0, '', '']);
  assert.equal(comparisonCardHtml().startsWith('<section class="card" id="comparison-card" hidden>'), true);
  const app = await fs.readFile(new URL('../src/web/app.js', import.meta.url), 'utf8');
  assert.equal(app.split('visible: COMPARISON_VISIBLE,').length, 2);
});

test('(JF4) valen räknar om utan nytt anrop, och hushållet skickas aldrig', async (t) => {
  const { dom, anrop, till } = await starta(t);
  assert.deepEqual(till().map(({ url }) => url), ['/api/rapport/2026-11/3']);
  assert.deepEqual([synliga(dom), text(dom, 'comparison-message')], [['comparison-card'], 'Välj vilka som bor i hushållet.']);
  assert.equal(text(dom, 'comparison-lead'), 'Beräkningarna gäller 2027 och ett hushåll i lägenhet. De är uppskattningar, inte ett facit. Boende, transporter, vård och restaurangbesök ingår inte.');
  assert.deepEqual(dom.falt('comparison-people').children.map((fält) => fält.children[0].textContent), ['0 år', '1\u20133 år', '4\u20136 år', '7\u201310 år', '11\u201314 år', '15\u201317 år', '18\u201324 år', '25\u201350 år', '51\u201370 år', '71+ år']);
  assert.deepEqual([väljare(dom)[0].value, väljare(dom)[0].children.map(({ value }) => value)], ['0', ['0', '1', '2', '3', '4', '5', '6', '7']]);

  const antal = anrop.length;
  välj(dom, 7, 1);
  assert.deepEqual([synliga(dom), text(dom, 'comparison-message')], [['comparison-card', 'comparison-result'], '']);
  assert.deepEqual(tabell(dom), [
    ['Mat & dagligvaror', '3\u00a0000,00\u00a0kr', '2\u00a0970,00\u00a0kr', '30,00\u00a0kr mer'],
    ['Kläder', '840,00\u00a0kr', '840,00\u00a0kr', 'Lika'],
    ['Mobil och internet', '1\u00a0500,00\u00a0kr', '1\u00a0010,00\u00a0kr', '490,00\u00a0kr mer'],
    ['Streaming & prenumerationer', '0,00\u00a0kr', '730,00\u00a0kr', 'Inget inlagt'],
    ['El', '0,00\u00a0kr', '500,00\u00a0kr', 'Inget inlagt'],
    ['Hem', '0,00\u00a0kr', '930,00\u00a0kr', 'Inget inlagt']
  ]);
  välj(dom, 3, 1);
  assert.deepEqual(tabell(dom).slice(0, 3), [
    ['Mat & dagligvaror', '3\u00a0000,00\u00a0kr', '4\u00a0740,00\u00a0kr', '1\u00a0740,00\u00a0kr mindre'],
    ['Kläder', '840,00\u00a0kr', '1\u00a0990,00\u00a0kr', '1\u00a0150,00\u00a0kr mindre'],
    ['Mobil och internet', '1\u00a0500,00\u00a0kr', 'Jämförs inte', '']
  ]);
  assert.deepEqual(synliga(dom), ['comparison-card', 'comparison-result', 'comparison-young']);
  välj(dom, 3, 0);
  välj(dom, 4, 6);
  assert.deepEqual(synliga(dom), ['comparison-card', 'comparison-result']);
  välj(dom, 4, 7);
  assert.deepEqual([synliga(dom), text(dom, 'comparison-message'), tabell(dom)], [['comparison-card'], 'Beräkningarna finns för högst 7 personer.', []]);
  assert.equal(anrop.length, antal);
  assert.equal(/age|hush/i.test(JSON.stringify(anrop)), false);
});

test('(JF6) källan och de tre styckena står vid tabellen', async (t) => {
  const { dom } = await starta(t);
  välj(dom, 7, 1);
  assert.deepEqual([text(dom, 'comparison-source'), dom.falt('comparison-source').getAttribute('href')], [
    'Källa: Konsumentverket, Hushållskostnader 2027, hämtad 2026-12-29.', 'https://publikationer.konsumentverket.se/downloads/beraknade-hushallskostnader/2989/view'
  ]);
  const resultat = dom.falt('comparison-result').attlingar();
  assert.equal(resultat.includes(dom.falt('comparison-source')) && resultat.includes(dom.falt('comparison-young')), true);
  for (const stycke of [
    'Ditt snitt gäller de senaste tre månaderna. Egna kategorier räknas inte med.',
    'Mat: vuxna äter alla mål hemma, och barn under 18 år äter lunch någon annanstans på vardagar. Hygienartiklar ingår inte.',
    'El: siffran gäller en lägenhet. Har du elvärme går den inte att jämföra med din.'
  ]) {
    assert.equal(resultat.filter(({ textContent, hidden }) => textContent === stycke && !hidden).length, 1, stycke);
  }
  assert.equal(text(dom, 'comparison-young'), 'Konsumentverket räknar av en del för barn under 8 år. Därför visar vi ingen siffra för mobil och internet när någon är 10 år eller yngre.');
  assert.equal(comparisonCardHtml().includes('>Vi sparar inte vad du väljer.<'), true);
  assert.equal(/rimlig|skälig/i.test(comparisonCardHtml()), false);
});

test('(JF4) året: ett tidigare år sägs, i år och nästa år gör det inte', async (t) => {
  for (const [idag, väntat] of [['2026-12-15', ''], ['2027-01-01', ''], ['2028-01-01', 'Siffrorna för 2028 är inte inlagda ännu.']]) {
    await t.test(idag, async (t2) => {
      const { dom, till } = await starta(t2, { idag });
      assert.equal(text(dom, 'comparison-year'), väntat);
      assert.equal(till()[0].url, `/api/rapport/${{ '2026-12-15': '2026-11', '2027-01-01': '2026-12', '2028-01-01': '2027-12' }[idag]}/3`);
    });
  }
});

test('(JF4) inga utgifter, fel och Försök igen, med valen kvar', async (t) => {
  let svar = () => ({ status: 200, json: { months: RAPPORT.months, largest: null, rows: [{ kind: 'income', category: 'salary', perMonthOre: [1, 1, 1] }, { kind: 'expense', category: 'home', perMonthOre: [0, 0, 0] }] } });
  const { dom, öppna, till } = await starta(t, { rapport: (anropet) => svar(anropet) });
  const TOMT = 'Det finns inga utgifter att jämföra de senaste tre månaderna.';
  assert.equal(text(dom, 'comparison-message'), TOMT);
  välj(dom, 7, 1);
  assert.deepEqual([text(dom, 'comparison-message'), synliga(dom)], [TOMT, ['comparison-card']]);
  for (const [felet, väntat] of [
    [() => ({ status: 500, json: { error: 'Databasen svarar inte.', ...RAPPORT } }), 'Databasen svarar inte.'],
    [() => ({ status: 200, json: { months: [] } }), NATFEL],
    [() => ({ status: 200, json: { rows: [] } }), NATFEL],
    [() => { throw new TypeError('Failed to fetch'); }, NATFEL]
  ]) {
    svar = felet;
    await öppna();
    assert.deepEqual([text(dom, 'comparison-error'), text(dom, 'comparison-message'), synliga(dom)], [väntat, '', ['comparison-card', 'comparison-retry']]);
  }
  svar = () => ({ status: 200, json: RAPPORT });
  const antal = till().length;
  dom.falt('comparison-retry').utlos('click');
  await flush();
  assert.deepEqual([till().length, text(dom, 'comparison-error'), synliga(dom), väljare(dom)[7].value], [antal + 1, '', ['comparison-card', 'comparison-result'], '1']);
});

test('(JF4) ett sent svar skrivs inte, och valen försvinner vid kontobytet', async (t) => {
  const hållna = [];
  let håll = false;
  const { dom, läge, öppna } = await starta(t, { rapport: (anropet) => {
    if (!håll) {
      return { status: 200, json: RAPPORT };
    }
    hållna.push(anropet);
    return null;
  } });
  välj(dom, 7, 2);
  håll = true;
  await öppna();
  assert.deepEqual([tabell(dom), text(dom, 'comparison-message')], [[], '']);
  håll = false;
  await öppna();
  const före = tabell(dom);
  hållna[0].svara({ status: 500, json: { error: 'Sent fel.' } });
  await flush();
  assert.deepEqual([tabell(dom), text(dom, 'comparison-error')], [före, '']);

  håll = true;
  await öppna();
  läge.konto = 'berit@example.se';
  globalThis.window.utlos('pageshow', { persisted: true });
  await flush();
  hållna.at(-1).svara({ status: 200, json: RAPPORT });
  await flush();
  assert.deepEqual([synliga(dom), väljare(dom).length, tabell(dom), text(dom, 'comparison-message'), text(dom, 'comparison-error')], [[], 0, [], '', '']);
  håll = false;
  await öppna();
  assert.deepEqual([väljare(dom)[7].value, text(dom, 'comparison-message')], ['0', 'Välj vilka som bor i hushållet.']);
});

test('(JF4) 401 visar inloggningen', async (t) => {
  let svar = { status: 200, json: RAPPORT };
  const { dom, öppna } = await starta(t, { rapport: () => svar });
  svar = { status: 401, json: { error: 'Du är inte inloggad.' } };
  await öppna();
  assert.deepEqual([dom.falt('login-view').hidden, synliga(dom)], [false, []]);
});

// Ett annat innehåll för modulen med talen, som räknar hur många gånger den laddats.
const modul = (kod) => `data:text/javascript;base64,${Buffer.from(kod, 'utf8').toString('base64')}`;

test('(JF7) talen laddas först när kortet öppnas, och aldrig med brytaren av', async (t) => {
  const adress = modul(`globalThis.TALEN_LADDADE = (globalThis.TALEN_LADDADE ?? 0) + 1; export { CONSUMER_COSTS } from '${new URL('../src/core/consumer-costs.js', import.meta.url).href}';`);
  t.after(() => { delete globalThis.TALEN_LADDADE; });
  await t.test('av', async (t2) => {
    await starta(t2, { visa: false, konsumenttal: adress });
    await flush();
    assert.equal(globalThis.TALEN_LADDADE, undefined);
  });
  await t.test('på', async (t2) => {
    const { dom } = await starta(t2, { konsumenttal: adress });
    assert.deepEqual([globalThis.TALEN_LADDADE, väljare(dom).length], [1, 10]);
  });
});

test('(JF7) bara jamforelse.js i appen når talen, och bara med import()', async () => {
  const mappar = ['../src/web/', '../src/core/'].map((mapp) => new URL(mapp, import.meta.url));
  const träffar = [];
  for (const mapp of mappar) {
    for (const namn of (await fs.readdir(mapp)).filter((fil) => fil.endsWith('.js'))) {
      const kod = await fs.readFile(new URL(namn, mapp), 'utf8');
      träffar.push(...[...kod.matchAll(/(.{7})['"`][^'"`]*consumer-costs\.js['"`]/g)].map(([, före]) => [namn, före]));
    }
  }
  assert.deepEqual(träffar, [['jamforelse.js', 'import(']]);
});

test('(JF7) loggar användaren ut medan talen laddas ritas inget och inget hämtas', async (t) => {
  let släpp;
  globalThis.TALEN_VÄNTAR = new Promise((resolve) => { släpp = resolve; });
  t.after(() => { delete globalThis.TALEN_VÄNTAR; });
  const adress = modul(`await globalThis.TALEN_VÄNTAR; export { CONSUMER_COSTS } from '${new URL('../src/core/consumer-costs.js', import.meta.url).href}';`);
  const { dom, till } = await starta(t, { konsumenttal: adress });
  dom.falt('log-out').utlos('click');
  await flush();
  släpp();
  await flush();
  assert.deepEqual([väljare(dom).length, till().length, synliga(dom)], [0, 0, []]);
});

test('(JF7) går talen inte att ladda visas felet, och inget hämtas', async (t) => {
  const { dom, till } = await starta(t, { konsumenttal: modul('throw new Error("nej");') });
  assert.deepEqual([text(dom, 'comparison-error'), synliga(dom), till().length], [NATFEL, ['comparison-card', 'comparison-retry'], 0]);
});

test('(JF8) tabellen har sina roller utskrivna, och varje värde sin etikett', async (t) => {
  const { dom } = await starta(t);
  välj(dom, 7, 1);
  for (const rad of dom.falt('comparison-rows').children) {
    assert.equal(rad.getAttribute('role'), 'row');
    assert.deepEqual(rad.children.map((cell) => [cell.tagName, cell.getAttribute('role'), cell.getAttribute('data-label')]), [
      ['th', 'rowheader', null], ['td', 'cell', 'Ditt snitt'], ['td', 'cell', 'Konsumentverket'], ['td', 'cell', 'Skillnad']
    ]);
  }
  const html = comparisonCardHtml().replace(/\s*\n\s*/g, '');
  assert.equal(html.includes(`<table class="comparison-table" role="table"><thead role="rowgroup"><tr role="row">${['Område', 'Ditt snitt', 'Konsumentverket', 'Skillnad'].map((namn) => `<th scope="col" role="columnheader">${namn}</th>`).join('')}</tr></thead><tbody id="comparison-rows" role="rowgroup"></tbody></table>`), true);
});

test('(JF5) appen laddar aldrig årets avdragsvärden', async () => {
  for (const file of ['../src/web/app.js', '../src/web/jamforelse.js', '../src/core/comparison.js', '../src/core/consumer-costs.js']) {
    assert.equal((await fs.readFile(new URL(file, import.meta.url), 'utf8')).includes('yearly-values'), false, file);
  }
});
