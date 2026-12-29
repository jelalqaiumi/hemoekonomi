import assert from 'node:assert/strict';
import { test } from 'node:test';

import { contractsViewHtml, createDom, createFetch, flush, loadApp } from './helpers/dom.js';

// (VY1) ARKITEKTUR.md, "Etapp 5: mål, avtal och kalender", vyn Avtal.

const IDAG = '2026-12-29';
const VAG = `/api/avtal/${IDAG}`;
const NATFEL = 'Det gick inte att nå appens server. Försök igen.';
const TOMT = 'Inga prisändringar ännu. När du ändrar beloppet på en återkommande post från och med en viss månad sparas det gamla här.';
const UTLOGGAD = Object.freeze({ status: 401, json: { error: 'Du är inte inloggad.' } });

const pris = (fromMonth, amountOre, interval = 'monthly') => ({ fromMonth, amountOre, interval });
const avtal = (name, history, ändringar = {}) => ({
  seriesId: `s-${name}`, kind: 'expense', name, category: 'electricity', amountOre: history.at(-1).amountOre, interval: 'monthly',
  endMonth: null, bindingUntil: null, history, ...ändringar
});
const lista = (...contracts) => ({ status: 200, json: { contracts } });
const EL = avtal('Elavtalet', [pris('2025-01', 100000), pris('2026-12', 118000), pris('2027-03', 30000, 'quarterly')]);
const BREDBAND = avtal('Bredbandet', [pris('2026-01', 40000), pris('2027-01', 50000)]);

async function starta(t, svar) {
  const dom = createDom();
  const { fetch, anrop } = createFetch((anropet) => {
    if (anropet.url === VAG) {
      return typeof svar === 'function' ? svar(anropet) : svar;
    }
    const [, resten] = Object.entries({
      '/api/mig': { status: 200, json: { email: 'nils@example.se', id: 'konto-nils' } },
      '/api/auth/': { status: 204 },
      '/api/manad/': { status: 200, json: { items: [], totals: { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 }, budgets: [] } },
      '/api/rakningar/': { status: 200, json: { bills: [], reminders: [] } },
      '/api/sparmal/': { status: 200, json: { goals: [] } },
      '/api/rapport/': { status: 200, json: { months: [], rows: [], largest: null } }
    }).find(([vag]) => anropet.url.startsWith(vag));
    return resten;
  });
  await loadApp(t, { document: dom.document, fetch, idag: IDAG });
  await flush();
  return { dom, till: () => anrop.filter(({ url }) => url === VAG) };
}

async function oppna(dom) {
  dom.falt('show-contracts').utlos('click');
  await flush();
}

const fel = (dom) => dom.falt('contracts-error').textContent;
const priserna = (dom) => dom.falt('price-list').children.map((rad) => [
  rad.children[0].textContent, rad.children[1].children.map(({ textContent }) => textContent)
]);

test('(VY1) prishistoriken visar ändringen, varje pris och de kommande, och bara serier med minst två priser', async (t) => {
  const { dom, till } = await starta(t, lista(BREDBAND, EL, avtal('Hyran', [pris('2026-01', 900000)])));
  assert.equal(till().length, 0, 'hämtas innan vyn öppnas');
  await oppna(dom);
  assert.deepEqual(priserna(dom), [
    // Bara ett pris har gällt: ändringen är kommande, så raden har namnet.
    ['Bredbandet', ['Januari 2026: 400,00\u00a0kr, månadsvis', 'Kommande, Januari 2027: 500,00\u00a0kr, månadsvis']],
    ['Elavtalet har gått upp 18,0\u00a0% sedan januari 2025.', [
      'Januari 2025: 1\u00a0000,00\u00a0kr, månadsvis', 'December 2026: 1\u00a0180,00\u00a0kr, månadsvis', 'Kommande, Mars 2027: 300,00\u00a0kr, kvartalsvis'
    ]]
  ]);
  assert.deepEqual([dom.falt('price-empty').textContent, fel(dom), till().length], ['', '', 1]);
});

test('(VY1) utan prisändringar står tomtexten, och uppmärkningen har specens texter', async (t) => {
  const { dom } = await starta(t, lista(avtal('Hyran', [pris('2026-01', 900000)])));
  assert.equal(dom.falt('price-empty').textContent, '');
  await oppna(dom);
  assert.deepEqual([priserna(dom), dom.falt('price-empty').textContent], [[], TOMT]);

  const html = contractsViewHtml().replace(/\s*\n\s*/g, '');
  for (const del of [
    '<h2>Avtal</h2><button type="button" id="back-from-contracts">Tillbaka till månaden</button>',
    '<p class="form-error" id="contracts-error" role="alert"></p>',
    '<h3>Prishistorik</h3><p class="lead">Så har priset ändrats på dina återkommande poster.</p>'
  ]) {
    assert.equal(html.split(del).length, 2, del);
  }
});

test('(VY1) vyn öppnas och stängs med fokus på rätt knapp, tömmer månadens fel och hämtar en gång per öppning', async (t) => {
  const { dom, till } = await starta(t, lista(EL));
  dom.falt('month-error').textContent = 'Ett gammalt fel.';
  await oppna(dom);
  assert.deepEqual([dom.falt('contracts-view').hidden, dom.falt('month-view').hidden, dom.falt('month-error').textContent], [false, true, '']);
  assert.equal(dom.falt('back-from-contracts').fokusanrop, 1);
  dom.falt('back-from-contracts').utlos('click');
  await flush();
  assert.deepEqual([dom.falt('contracts-view').hidden, dom.falt('month-view').hidden], [true, false]);
  assert.equal(dom.falt('show-contracts').fokusanrop, 1);
  await oppna(dom);
  assert.equal(till().length, 2);
});

test('(VY1) ett fel visar serverns text eller den allmänna, och töms av nästa öppning', async (t) => {
  const svaren = [
    { status: 500, json: { error: 'Det gick inte att läsa dina uppgifter. Försök igen.' } },
    { status: 500, json: {} }, null, { status: 200, json: {} }, { status: 200, json: null }, lista(EL)
  ];
  const { dom, till } = await starta(t, () => svaren.shift());
  await oppna(dom);
  assert.deepEqual([fel(dom), priserna(dom), dom.falt('price-empty').textContent], ['Det gick inte att läsa dina uppgifter. Försök igen.', [], '']);
  await oppna(dom);
  assert.equal(fel(dom), NATFEL);
  await oppna(dom);
  assert.equal(fel(dom), '', 'felet står kvar medan nästa svar väntar');
  till().at(-1).kasta(new TypeError('Failed to fetch'));
  await flush();
  assert.equal(fel(dom), NATFEL);
  await oppna(dom);
  assert.equal(fel(dom), NATFEL, 'ett svar utan lista');
  await oppna(dom);
  assert.equal(fel(dom), NATFEL, 'null som kropp');
  await oppna(dom);
  assert.deepEqual([fel(dom), priserna(dom).length], ['', 1]);
});

test('(VY1) det äldre av två svar skrivs inte, också när det är ett fel eller avvisas', async (t) => {
  for (const [namn, avsluta] of [
    ['en lista', (anrop) => anrop.svara(lista(BREDBAND, EL))],
    ['ett 500', (anrop) => anrop.svara({ status: 500, json: { error: 'Gammalt fel.' } })],
    ['avvisat', (anrop) => anrop.kasta(new TypeError('Failed to fetch'))]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, till } = await starta(t2, null);
      await oppna(dom);
      await oppna(dom);
      till()[1].svara(lista(EL));
      await flush();
      avsluta(till()[0]);
      await flush();
      assert.deepEqual([fel(dom), priserna(dom).length], ['', 1]);
    });
  }
});

test('(VY1) 401 ger inloggningsvyn', async (t) => {
  const { dom } = await starta(t, UTLOGGAD);
  await oppna(dom);
  assert.deepEqual([dom.falt('login-view').hidden, dom.falt('contracts-view').hidden], [false, true]);
});

test('(VY2) ett sent svar för konto A skrivs inte efter utloggningen', async (t) => {
  for (const [namn, avsluta] of [
    ['en lista', (anrop) => anrop.svara(lista(EL))],
    ['ett 500', (anrop) => anrop.svara({ status: 500, json: { error: 'Konto A:s fel.' } })],
    ['avvisat', (anrop) => anrop.kasta(new TypeError('Failed to fetch'))]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, till } = await starta(t2, null);
      await oppna(dom);
      dom.falt('log-out').utlos('click');
      await flush();
      avsluta(till()[0]);
      await flush();
      assert.deepEqual([fel(dom), priserna(dom)], ['', []]);
    });
  }
});
