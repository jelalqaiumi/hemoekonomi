import assert from 'node:assert/strict';
import { test } from 'node:test';

import { calendarViewHtml, createDom, createFetch, flush, loadApp } from './helpers/dom.js';

// (VY1) ARKITEKTUR.md, "Etapp 5: mål, avtal och kalender", vyn Kalender.

const IDAG = '2026-12-15';
const VAG = '/api/kalender/';
const NATFEL = 'Det gick inte att nå appens server. Försök igen.';
const TOMT = 'Inga räkningar ännu. Lägg till en räkning i månaden så visas den här.';

const rakning = (name, dueDate, ändringar = {}) => ({
  id: name, name, category: 'housing', amountOre: 10000, dueDate, isBill: dueDate !== null, interval: 'monthly', paid: false, ...ändringar
});
const manad = (month, amountOre, irregular = []) => ({ month, amountOre, irregular });
const kalender = (items, months, month = '2026-12') => ({ status: 200, json: { month, items, months } });

async function starta(t, svar) {
  const dom = createDom();
  const { fetch, anrop } = createFetch((anropet) => {
    if (anropet.url.startsWith(VAG)) {
      return typeof svar === 'function' ? svar(anropet) : svar;
    }
    return Object.entries({
      '/api/mig': { status: 200, json: { email: 'nils@example.se', id: 'konto-nils' } },
      '/api/auth/': { status: 204 },
      '/api/manad/': { status: 200, json: { items: [], totals: { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 }, budgets: [] } },
      '/api/rakningar/': { status: 200, json: { bills: [], reminders: [] } },
      '/api/sparmal/': { status: 200, json: { goals: [] } },
      '/api/rapport/': { status: 200, json: { months: [], rows: [], largest: null } }
    }).find(([vag]) => anropet.url.startsWith(vag))[1];
  });
  await loadApp(t, { document: dom.document, fetch, idag: IDAG });
  await flush();
  return { dom, till: () => anrop.filter(({ url }) => url.startsWith(VAG)) };
}

async function klick(dom, id) {
  dom.falt(id).utlos('click');
  await flush();
}

const text = (dom, ...id) => id.map((ett) => dom.falt(ett).textContent);
const rader = (dom, id) => dom.falt(id).children.map((rad) => rad.children.map(({ textContent }) => textContent));
const synligt = (dom) => ['calendar-empty', 'calendar-content', 'calendar-undated'].filter((id) => !dom.falt(id).hidden);

test('(VY1), (KL4) kalendern visar summan av de återkommande, dagarna med antal, listorna och de tunga månaderna', async (t) => {
  const { dom, till } = await starta(t, kalender([
    rakning('Bredband', '2026-12-20'),
    rakning('El', '2026-12-14'),
    rakning('Hyran', '2026-12-14', { paid: true, amountOre: 900000 }),
    rakning('Vatten', '2026-12-15'),
    rakning('Tandläkaren', '2026-10-30', { interval: null }),
    rakning('Gym', null, { amountOre: 30000 }),
    rakning('Mat', null, { amountOre: 0, category: 'groceries' }),
    rakning('Okänd', null, { amountOre: 0, category: 'borttagen' })
  ], [manad('2026-12', 970000, ['Tandläkaren']), manad('2027-01', 100000), manad('2027-02', 960000)]));
  assert.equal(till().length, 0);
  await klick(dom, 'show-calendar');
  assert.deepEqual(till().map(({ url }) => url), [`${VAG}2026-12`]);
  assert.deepEqual(text(dom, 'calendar-label', 'calendar-error', 'calendar-total', 'calendar-bills-empty', 'calendar-months-note'), ['December 2026', '', '9\u00a0600,00\u00a0kr', '', '']);
  assert.deepEqual(synligt(dom), ['calendar-content', 'calendar-undated']);

  const veckor = dom.falt('calendar-weeks').children;
  assert.equal(veckor.length, 5);
  assert.deepEqual(veckor.map(({ children }) => children.length), [7, 7, 7, 7, 7]);
  assert.deepEqual(veckor[0].children[0].children.length, 0);
  assert.deepEqual(veckor[2].children.map((cell) => cell.children.map(({ textContent }) => textContent)), [
    ['14', '2', ', 2 räkningar'], ['15', '1', ', 1 räkning'], ['16'], ['17'], ['18'], ['19'], ['20', '1', ', 1 räkning']
  ]);
  const [dag, antal, dolt] = veckor[2].children[1].children;
  assert.deepEqual([dag.className, antal.className, antal.getAttribute('aria-hidden'), dolt.className], ['', 'calendar-count', 'true', 'visually-hidden']);
  assert.deepEqual(veckor.flatMap(({ children }) => children).filter((cell) => cell.getAttribute('aria-current') === 'date').map(({ children }) => children[0].textContent), ['15']);

  // En räkning från en annan månad står först.
  assert.deepEqual(rader(dom, 'calendar-bills'), [
    ['2026-10-30', 'Tandläkaren', '100,00\u00a0kr', 'Förfallen'],
    ['2026-12-14', 'El', '100,00\u00a0kr', 'Förfallen'],
    ['2026-12-14', 'Hyran', '9\u00a0000,00\u00a0kr', 'Betald'],
    ['2026-12-15', 'Vatten', '100,00\u00a0kr'],
    ['2026-12-20', 'Bredband', '100,00\u00a0kr']
  ]);
  assert.deepEqual(rader(dom, 'calendar-undated-list'), [
    ['Gym', '300,00\u00a0kr', 'Gör posten till en räkning för att få den i kalendern.'],
    ['Mat', '0,00\u00a0kr', 'Dagen är inte känd.'],
    ['Okänd', '0,00\u00a0kr', 'Dagen är inte känd.']
  ]);
  assert.deepEqual(rader(dom, 'calendar-months'), [
    ['December 2026', '9\u00a0700,00\u00a0kr', 'Tung månad', 'Utöver det vanliga: Tandläkaren.'],
    ['Januari 2027', '1\u00a0000,00\u00a0kr'],
    ['Februari 2027', '9\u00a0600,00\u00a0kr', 'Tung månad']
  ]);
});

test('(VY1) en månad utan räkningar har sin text, och utan något alls visas bara tomtexten', async (t) => {
  const svaren = [
    kalender([], [manad('2026-12', 0), manad('2027-01', 0)]),
    kalender([], [manad('2026-12', 0), manad('2027-01', 100)]),
    kalender([rakning('Gym', null, { amountOre: 100 })], [manad('2026-12', 100), manad('2027-01', 100)])
  ];
  const { dom } = await starta(t, () => svaren.shift());
  await klick(dom, 'show-calendar');
  assert.deepEqual([synligt(dom), ...text(dom, 'calendar-empty', 'calendar-label')], [['calendar-empty'], TOMT, 'December 2026']);
  await klick(dom, 'calendar-next');
  assert.deepEqual([synligt(dom), ...text(dom, 'calendar-bills-empty')], [['calendar-content'], 'Inga räkningar i månaden.']);
  await klick(dom, 'calendar-next');
  assert.deepEqual([synligt(dom), ...text(dom, 'calendar-months-note')], [['calendar-content', 'calendar-undated'], 'Ingen månad sticker ut.']);

  const html = calendarViewHtml().replace(/\s*\n\s*/g, '');
  for (const del of [
    '<h2>Kalender</h2><button type="button" id="back-from-calendar">Tillbaka till månaden</button>',
    '<button type="button" id="calendar-prev">Föregående</button><h2 id="calendar-label"></h2><button type="button" id="calendar-next">Nästa</button>',
    '<span class="summary-label">Återkommande utgifter i månaden</span>',
    `<tr>${['Mån', 'Tis', 'Ons', 'Tors', 'Fre', 'Lör', 'Sön'].map((namn) => `<th scope="col">${namn}</th>`).join('')}</tr>`,
    '<h3>Räkningar per dag</h3>',
    '<h3>Utan förfallodag</h3><ul',
    '<h3>Tolv månader framåt</h3>'
  ]) {
    assert.equal(html.split(del).length, 2, del);
  }
});

test('(VY1) månadsbytet hämtar kalendern för sin månad, rör inte översikten, och nästa öppning börjar där igen', async (t) => {
  const { dom, till } = await starta(t, kalender([], [manad('2026-12', 0)]));
  dom.falt('month-error').textContent = 'Ett gammalt fel.';
  await klick(dom, 'show-calendar');
  assert.deepEqual([dom.falt('calendar-view').hidden, dom.falt('month-view').hidden, ...text(dom, 'month-error')], [false, true, '']);
  assert.equal(dom.falt('back-from-calendar').fokusanrop, 1);
  await klick(dom, 'calendar-next');
  await klick(dom, 'calendar-next');
  await klick(dom, 'calendar-prev');
  assert.deepEqual(text(dom, 'calendar-label', 'month-label'), ['Januari 2027', 'December 2026']);
  await klick(dom, 'back-from-calendar');
  assert.deepEqual([dom.falt('calendar-view').hidden, dom.falt('month-view').hidden, dom.falt('show-calendar').fokusanrop], [true, false, 1]);
  await klick(dom, 'show-calendar');
  assert.deepEqual(till().map(({ url }) => url.slice(VAG.length)), ['2026-12', '2027-01', '2027-02', '2027-01', '2026-12']);
});

test('(VY1) ett fel visar serverns text eller den allmänna, och vyn är tom medan nästa svar väntar', async (t) => {
  const FULL = kalender([rakning('El', '2026-12-14')], [manad('2026-12', 10000)]);
  const svaren = [
    { status: 500, json: { error: 'Det gick inte att läsa dina uppgifter. Försök igen.' } }, { status: 500, json: {} },
    { status: 200, json: {} }, { status: 200, json: null }, FULL, null
  ];
  const { dom, till } = await starta(t, () => svaren.shift());
  await klick(dom, 'show-calendar');
  assert.deepEqual([...text(dom, 'calendar-error'), synligt(dom)], ['Det gick inte att läsa dina uppgifter. Försök igen.', []]);
  for (const namn of ['500 utan text', 'utan listor', 'null']) {
    await klick(dom, 'calendar-next');
    assert.deepEqual([...text(dom, 'calendar-error'), synligt(dom)], [NATFEL, []], namn);
  }
  await klick(dom, 'calendar-next');
  assert.deepEqual([...text(dom, 'calendar-error'), synligt(dom)], ['', ['calendar-content']]);
  await klick(dom, 'calendar-next');
  assert.deepEqual([...text(dom, 'calendar-error', 'calendar-total'), synligt(dom), rader(dom, 'calendar-bills')], ['', '', [], []]);
  till().at(-1).kasta(new TypeError('Failed to fetch'));
  await flush();
  assert.deepEqual(text(dom, 'calendar-error'), [NATFEL]);
});

test('(VY1) det äldre av två svar skrivs inte, och inte ett svar för konto A efter utloggningen', async (t) => {
  const GAMMAL = kalender([rakning('Gammal', '2026-12-14')], [manad('2026-12', 10000)]);
  for (const [namn, avsluta] of [
    ['en kalender', (anrop) => anrop.svara(GAMMAL)],
    ['ett 500', (anrop) => anrop.svara({ status: 500, json: { error: 'Gammalt fel.' } })],
    ['avvisat', (anrop) => anrop.kasta(new TypeError('Failed to fetch'))]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, till } = await starta(t2, null);
      await klick(dom, 'show-calendar');
      await klick(dom, 'calendar-next');
      till()[1].svara(kalender([rakning('Ny', '2027-01-14')], [manad('2027-01', 10000)], '2027-01'));
      await flush();
      avsluta(till()[0]);
      await flush();
      assert.deepEqual([...text(dom, 'calendar-error', 'calendar-label'), rader(dom, 'calendar-bills').map((rad) => rad[1])], ['', 'Januari 2027', ['Ny']]);

      await klick(dom, 'calendar-prev');
      await klick(dom, 'log-out');
      avsluta(till()[2]);
      await flush();
      assert.deepEqual([...text(dom, 'calendar-error', 'calendar-label', 'calendar-total'), synligt(dom), rader(dom, 'calendar-bills')], ['', '', '', [], []]);
    });
  }
});

test('(VY1) 401 ger inloggningsvyn', async (t) => {
  const { dom } = await starta(t, { status: 401, json: { error: 'Du är inte inloggad.' } });
  await klick(dom, 'show-calendar');
  assert.deepEqual([dom.falt('login-view').hidden, dom.falt('calendar-view').hidden], [false, true]);
});

test('(VY3) kortet märker ett långt belopp', async (t) => {
  for (const [amountOre, langt] of [[99999999, 'false'], [100000000, 'true']]) {
    await t.test(langt, async (t2) => {
      const { dom } = await starta(t2, kalender([rakning('Hyran', '2026-12-14', { amountOre })], [manad('2026-12', amountOre)]));
      await klick(dom, 'show-calendar');
      assert.equal(dom.falt('calendar-total').getAttribute('data-long'), langt);
    });
  }
});
