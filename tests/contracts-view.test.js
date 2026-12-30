import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resolveCategories } from '../src/core/category.js';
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
  endMonth: null, bindingUntil: null, usage: null, startDate: '2026-01-01', isBill: false, history, ...ändringar
});
const lista = (...contracts) => ({ status: 200, json: { contracts } });
const EL = avtal('Elavtalet', [pris('2025-01', 100000), pris('2026-12', 118000), pris('2027-03', 30000, 'quarterly')]);
const BREDBAND = avtal('Bredbandet', [pris('2026-01', 40000), pris('2027-01', 50000)]);

async function starta(t, svar, { kategorier } = {}) {
  const dom = createDom();
  const { fetch, anrop } = createFetch((anropet) => {
    if (anropet.url === VAG) {
      return typeof svar === 'function' ? svar(anropet) : svar;
    }
    if (anropet.method === 'PUT') {
      return null;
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
  }, kategorier === undefined ? {} : { kategorier: () => kategorier });
  await loadApp(t, { document: dom.document, fetch, idag: IDAG });
  await flush();
  return { dom, till: () => anrop.filter(({ url }) => url === VAG), svaren: () => anrop.filter(({ method }) => method === 'PUT') };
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
    ['Bredbandet', ['Januari 2026: 400,00\u00a0kr, månadsvis', 'Kommande, januari 2027: 500,00\u00a0kr, månadsvis']],
    ['Elavtalet har gått upp 18,0\u00a0% sedan januari 2025.', [
      'Januari 2025: 1\u00a0000,00\u00a0kr, månadsvis', 'December 2026: 1\u00a0180,00\u00a0kr, månadsvis', 'Kommande, mars 2027: 300,00\u00a0kr, kvartalsvis'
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

// 5.5a. Abonnemangen är i kontots kategorier Strömmat, Mobil och Internet.
const TV = avtal('Tv-tjänsten', [pris('2026-01', 12900)], { category: 'subscription' });
const TELEFON = avtal('Telefonen', [pris('2026-11', 99900, 'yearly')], { category: 'mobile', interval: 'yearly', bindingUntil: '2027-05-31' });
const FRAGAN = 'Har du använt den här?';
const JA = 'Du har svarat att du använder den.';
const NEJ = 'Du använder den inte. Säger du upp den sparar du 1\u00a0548,00\u00a0kr per år.';
const I_KVARTALET = Object.freeze({ used: true, answeredOn: '2026-10-01' });

const radens = (dom, i = 0) => {
  const rad = dom.falt('subscription-list').children[i];
  return rad.attlingar().filter(({ tagName }) => ['p', 'button'].includes(tagName)).map(({ textContent }) => textContent);
};
const knappen = (dom, text, i = 0) => dom.falt('subscription-list').children[i].attlingar().find((element) => element.tagName === 'button' && element.textContent === text);
const fokus = (dom) => dom.document.activeElement?.textContent ?? null;

test('(VY1) Abonnemang visar summorna, kostnaden, bindningen och frågan för varje rad, med kategoriernas egna namn', async (t) => {
  const { dom } = await starta(t, lista(TV, TELEFON, EL), {
    kategorier: { status: 200, json: { categories: resolveCategories([{ key: 'subscription', name: 'Strömmat', icon: null, color: null, hidden: false }], []), usage: {} } }
  });
  await oppna(dom);
  assert.equal(dom.falt('subscription-lead').textContent, 'Återkommande utgifter i Strömmat, Mobil och Internet.');
  assert.deepEqual(['subscription-year', 'subscription-month', 'subscription-empty'].map((id) => dom.falt(id).textContent), ['2\u00a0547,00\u00a0kr', '212,25\u00a0kr', '']);
  assert.equal(dom.falt('subscription-result').hidden, false);
  assert.equal(dom.falt('subscription-list').children.length, 2);
  assert.deepEqual(radens(dom), [
    'Tv-tjänsten', '1\u00a0548,00\u00a0kr per år, 129,00\u00a0kr/mån', 'Ingen bindningstid ifylld. Kan sägas upp nu om avtalet inte är bundet.', FRAGAN, 'Ja', 'Nej'
  ]);
  // Serien började i kvartalet, så frågan ställs inte.
  assert.deepEqual(radens(dom, 1), [
    'Telefonen', '999,00\u00a0kr per år, \u2248 83,25\u00a0kr/mån', 'Bunden till 2027-05-31. Kan sägas upp så att det slutar då.'
  ]);
});

test('(VY1) utan abonnemang visas tomtexten utan kort, med standardnamnen', async (t) => {
  const { dom } = await starta(t, lista(EL));
  assert.equal(dom.falt('subscription-lead').textContent, '');
  await oppna(dom);
  assert.equal(dom.falt('subscription-empty').textContent, 'Inga abonnemang ännu. Lägg till en återkommande utgift i Streaming & prenumerationer, Mobil eller Internet så visas den här.');
  assert.equal(dom.falt('subscription-result').hidden, true);
  const html = contractsViewHtml().replace(/\s*\n\s*/g, '');
  for (const del of [
    '<h3>Abonnemang</h3>', '<span class="summary-label">Per år</span>', '<span class="summary-label">Per månad</span>',
    '<p class="contracts-note">Uppsägningstiden står i ditt avtal och kommer utöver bindningstiden.</p>'
  ]) {
    assert.equal(html.split(del).length, 2, del);
  }
});

test('(VY1) flikarna visar en del i taget, och varje öppning börjar i Abonnemang', async (t) => {
  const { dom, till } = await starta(t, lista(TV, EL));
  const DELAR = ['subscriptions', 'whatif', 'prices'];
  const lage = () => [DELAR.filter((del) => !dom.falt(`contracts-${del}`).hidden), DELAR.filter((del) => dom.falt(`contracts-show-${del}`).getAttribute('aria-pressed') === 'true')];
  await oppna(dom);
  for (const del of [...DELAR].reverse()) {
    dom.falt(`contracts-show-${del}`).utlos('click');
    assert.deepEqual(lage(), [[del], [del]]);
  }
  dom.falt('contracts-show-prices').utlos('click');
  assert.equal(till().length, 1, 'ett flikbyte hämtar inget');
  dom.falt('back-from-contracts').utlos('click');
  await oppna(dom);
  assert.deepEqual(lage(), [['subscriptions'], ['subscriptions']]);
});

test('(VY1) svaret i kvartalet visas med besparingen, och Ändra svaret visar frågan igen med fokus', async (t) => {
  for (const [namn, ändringar, facit] of [
    ['ja', { usage: I_KVARTALET }, JA],
    ['nej', { usage: { used: false, answeredOn: '2026-12-29' } }, NEJ],
    ['nej och bunden', { usage: { used: false, answeredOn: '2026-12-29' }, bindingUntil: IDAG }, `${NEJ} Det gäller efter bindningstiden.`],
    ['nej och bindningen har gått ut', { usage: { used: false, answeredOn: '2026-12-29' }, bindingUntil: '2026-12-28' }, NEJ]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom } = await starta(t2, lista({ ...TV, ...ändringar }));
      await oppna(dom);
      assert.deepEqual(radens(dom).slice(3), [facit, 'Ändra svaret']);
      assert.equal(knappen(dom, 'Ändra svaret').getAttribute('aria-label'), `Ändra svaret, ${TV.name}`);
      knappen(dom, 'Ändra svaret').utlos('click');
      assert.deepEqual(radens(dom).slice(3), [FRAGAN, 'Ja', 'Nej']);
      assert.deepEqual(['Ja', 'Nej'].map((text) => knappen(dom, text).getAttribute('aria-label')), [`Ja, ${TV.name}`, `Nej, ${TV.name}`]);
      assert.equal(fokus(dom), 'Ja');
    });
  }
});

test('(VY1) ett svar skickas en gång, vyn hämtas om och fokus går till Ändra svaret', async (t) => {
  let hämtade = lista(TV, TELEFON);
  const { dom, till, svaren } = await starta(t, () => hämtade);
  await oppna(dom);
  knappen(dom, 'Nej').focus();
  assert.equal(knappen(dom, 'Nej').utlos('click'), true);
  assert.equal(knappen(dom, 'Ja').utlos('click'), false, 'knapparna är på medan svaret sparas');
  const [anropet, ...fler] = svaren();
  assert.deepEqual([anropet.url, JSON.parse(anropet.body), fler.length], ['/api/avtal/s-Tv-tjänsten/anvandning'.replace('ä', '%C3%A4'), { used: false, today: IDAG }, 0]);
  hämtade = lista({ ...TV, usage: { used: false, answeredOn: IDAG } }, TELEFON);
  anropet.svara({ status: 204 });
  await flush();
  assert.equal(till().length, 2);
  assert.deepEqual(radens(dom).slice(3), [NEJ, 'Ändra svaret']);
  assert.equal(fokus(dom), 'Ändra svaret');
});

test('(VY1) fokus flyttas inte när användaren har gått vidare', async (t) => {
  let hämtade = lista(TV);
  const { dom, svaren } = await starta(t, () => hämtade);
  await oppna(dom);
  knappen(dom, 'Ja').utlos('click');
  dom.falt('contracts-show-prices').focus();
  hämtade = lista({ ...TV, usage: I_KVARTALET });
  svaren()[0].svara({ status: 204 });
  await flush();
  assert.deepEqual(radens(dom).slice(3), [JA, 'Ändra svaret']);
  assert.equal(fokus(dom), 'Prishistorik');
});

test('(VY1) ett misslyckat svar visar felet och släpper knapparna, och 404 hämtar om vyn med texten kvar', async (t) => {
  let hämtade = lista(TV);
  const { dom, till, svaren } = await starta(t, () => hämtade);
  await oppna(dom);
  for (const [avsluta, facit] of [
    [(anrop) => anrop.svara({ status: 500, json: { error: 'Uppgifterna kunde inte sparas. Försök igen.' } }), 'Uppgifterna kunde inte sparas. Försök igen.'],
    [(anrop) => anrop.kasta(new TypeError('Failed to fetch')), NATFEL]
  ]) {
    knappen(dom, 'Ja').utlos('click');
    avsluta(svaren().at(-1));
    await flush();
    assert.deepEqual([fel(dom), radens(dom).slice(3), knappen(dom, 'Ja').disabled], ['', [FRAGAN, 'Ja', 'Nej', facit], false]);
    const felraden = dom.falt('subscription-list').children[0].attlingar().at(-1);
    assert.deepEqual([felraden.className, felraden.getAttribute('role')], ['form-error', 'alert']);
  }
  assert.equal(till().length, 1);
  knappen(dom, 'Ja').utlos('click');
  assert.deepEqual(radens(dom).slice(3), [FRAGAN, 'Ja', 'Nej'], 'felet står kvar medan nästa svar väntar');
  svaren().at(-1).svara({ status: 404, json: { error: 'Posten finns inte.' } });
  await flush();
  assert.deepEqual([fel(dom), radens(dom).slice(3), till().length], ['', [FRAGAN, 'Ja', 'Nej', 'Posten finns inte.'], 2]);
  hämtade = lista();
  knappen(dom, 'Ja').utlos('click');
  svaren().at(-1).svara({ status: 404, json: { error: 'Posten finns inte.' } });
  await flush();
  assert.deepEqual([fel(dom), dom.falt('subscription-list').children.length], ['', 0]);
});

test('(VY1) misslyckas omhämtningen efter svaret går frågan att besvara igen', async (t) => {
  let hämtade = lista(TV);
  const { dom, svaren } = await starta(t, () => hämtade);
  await oppna(dom);
  knappen(dom, 'Ja').utlos('click');
  hämtade = { status: 500, json: { error: 'Det gick inte att läsa dina uppgifter. Försök igen.' } };
  svaren()[0].svara({ status: 204 });
  await flush();
  assert.equal(fel(dom), 'Det gick inte att läsa dina uppgifter. Försök igen.');
  assert.equal(knappen(dom, 'Ja').disabled, false);
});

test('(VY1) ett svar som kommer efter en ny öppning skriver inget fel men hämtar om, och efter en utloggning händer inget', async (t) => {
  const { dom, till, svaren } = await starta(t, lista(TV));
  await oppna(dom);
  knappen(dom, 'Ja').utlos('click');
  knappen(dom, 'Ja').utlos('click');
  await oppna(dom);
  knappen(dom, 'Nej').utlos('click');
  svaren()[0].svara({ status: 500, json: { error: 'Gammalt fel.' } });
  await flush();
  assert.deepEqual([fel(dom), till().length, radens(dom).includes('Gammalt fel.')], ['', 2, false]);
  await oppna(dom);
  svaren()[1].svara({ status: 204 });
  await flush();
  assert.equal(till().length, 4);
  knappen(dom, 'Ja').utlos('click');
  dom.falt('log-out').utlos('click');
  await flush();
  svaren()[2].svara({ status: 204 });
  await flush();
  assert.deepEqual([till().length, fel(dom), dom.falt('subscription-list').children.length], [4, '', 0]);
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

// 5.5b.
const LON = avtal('Lönen', [pris('2026-01', 3000000)], { kind: 'income', category: 'salary' });
const korten = (dom) => ['month', 'year', 'five'].flatMap((id) => [`whatif-${id}`, `whatif-${id}-change`]).map((id) => dom.falt(id).textContent);
const rutor = (dom, kind) => dom.falt(`whatif-${kind}-list`).attlingar().filter(({ tagName }) => tagName === 'input');
const kryssa = (dom, kind, i, checked) => {
  const ruta = rutor(dom, kind)[i];
  ruta.checked = checked;
  ruta.utlos('change');
};

test('(VY1) Tänk om räknar om korten när en rad kryssas ur, och knappen slår på alla igen', async (t) => {
  const { dom, till } = await starta(t, lista(LON, TV, TELEFON));
  await oppna(dom);
  dom.falt('contracts-show-whatif').utlos('click');
  const ALLA = ['29\u00a0787,75\u00a0kr', '', '357\u00a0453,00\u00a0kr', '', '1\u00a0787\u00a0265,00\u00a0kr', ''];
  assert.deepEqual(korten(dom), ALLA);
  assert.deepEqual(['income', 'expense', 'saving'].map((kind) => [dom.falt(`whatif-${kind}`).hidden, rutor(dom, kind).map(({ checked }) => checked)]), [[false, [true]], [false, [true, true]], [true, []]]);
  assert.deepEqual(dom.falt('whatif-expense-list').children[0].attlingar().filter(({ children, tagName }) => tagName === 'span' && children.length === 0).map(({ textContent }) => textContent), [
    'Tv-tjänsten', '1\u00a0548,00\u00a0kr per år, 129,00\u00a0kr/mån'
  ]);
  assert.equal(dom.falt('whatif-reset').disabled, true);

  kryssa(dom, 'expense', 0, false);
  assert.deepEqual(korten(dom), [
    '29\u00a0916,75\u00a0kr', '+129,00\u00a0kr mot i dag', '359\u00a0001,00\u00a0kr', '+1\u00a0548,00\u00a0kr mot i dag', '1\u00a0795\u00a0005,00\u00a0kr', '+7\u00a0740,00\u00a0kr mot i dag'
  ]);
  kryssa(dom, 'income', 0, false);
  assert.deepEqual(korten(dom).slice(0, 2), ['\u221283,25\u00a0kr', '\u221229\u00a0871,00\u00a0kr mot i dag']);
  dom.falt('contracts-show-prices').utlos('click');
  dom.falt('contracts-show-whatif').utlos('click');
  assert.equal(rutor(dom, 'expense')[0].checked, false, 'flikbytet nollställde kryssen');
  assert.equal(dom.falt('whatif-reset').utlos('click'), true);
  assert.deepEqual([korten(dom), rutor(dom, 'expense')[0].checked, dom.falt('whatif-reset').disabled], [ALLA, true, true]);
  assert.equal(dom.document.activeElement, rutor(dom, 'income')[0]);
  kryssa(dom, 'expense', 0, false);
  kryssa(dom, 'expense', 0, true);
  assert.deepEqual(korten(dom), ALLA);
  assert.equal(till().length, 1);
});

test('(VY1) kryssen står kvar efter ett svar i Abonnemang men nollställs när vyn öppnas', async (t) => {
  const { dom, svaren } = await starta(t, lista(LON, TV));
  await oppna(dom);
  kryssa(dom, 'expense', 0, false);
  knappen(dom, 'Ja').utlos('click');
  svaren()[0].svara({ status: 204 });
  await flush();
  assert.deepEqual([rutor(dom, 'expense')[0].checked, korten(dom)[1]], [false, '+129,00\u00a0kr mot i dag']);
  dom.falt('back-from-contracts').utlos('click');
  await oppna(dom);
  assert.deepEqual([rutor(dom, 'expense')[0].checked, korten(dom)[1]], [true, '']);
});

test('(VY1) Tänk om utan poster visar tomtexten utan kort, och uppmärkningen har specens texter', async (t) => {
  const { dom } = await starta(t, lista());
  await oppna(dom);
  assert.deepEqual([dom.falt('whatif-empty').textContent, dom.falt('whatif-result').hidden], ['Inga återkommande poster ännu. Lägg till en i månaden så kan du prova här.', true]);
  const html = contractsViewHtml().replace(/\s*\n\s*/g, '');
  for (const del of [
    '<h3>Tänk om</h3><p class="lead">Kryssa ur det du funderar på att ta bort och se vad som blir kvar. Inget ändras i din budget.</p>',
    'aria-live="polite"><p class="card summary-card"><span class="summary-label">Kvar per månad</span>',
    '<span class="summary-label">Kvar per år</span>', '<span class="summary-label">Kvar på 5 år</span>',
    '>Räknat på dagens återkommande poster. Engångsposter, insättningar på sparmål och ändringar för en enda månad är inte med.</p>',
    '<button type="button" class="secondary" id="whatif-reset" disabled>Slå på alla igen</button>',
    '<h4>Inkomster</h4>', '<h4>Utgifter</h4>', '<h4>Sparande</h4>',
    '>Abonnemang</button><button type="button" class="secondary" id="contracts-show-whatif" aria-pressed="false">Tänk om</button><button'
  ]) {
    assert.equal(html.split(del).length, 2, del);
  }
});

test('(AB5) två svar i följd där den första hämtningen kommer sist: båda raderna visar sina svar', async (t) => {
  const MOBIL = avtal('Mobilen', [pris('2026-01', 19900)], { category: 'mobile' });
  let oppnad = false;
  const { dom, till, svaren } = await starta(t, () => {
    const svar = oppnad ? null : lista(TV, MOBIL);
    oppnad = true;
    return svar;
  });
  await oppna(dom);
  knappen(dom, 'Ja').utlos('click');
  svaren()[0].svara({ status: 204 });
  await flush();
  knappen(dom, 'Nej', 1).utlos('click');
  svaren()[1].svara({ status: 204 });
  await flush();
  assert.equal(till().length, 3);
  const FACIT = [[JA, 'Ändra svaret'], ['Du använder den inte. Säger du upp den sparar du 2\u00a0388,00\u00a0kr per år.', 'Ändra svaret']];
  till()[2].svara(lista({ ...TV, usage: I_KVARTALET }, { ...MOBIL, usage: { used: false, answeredOn: IDAG } }));
  await flush();
  assert.deepEqual([radens(dom).slice(3), radens(dom, 1).slice(3)], FACIT);
  till()[1].svara(lista({ ...TV, usage: I_KVARTALET }, MOBIL));
  await flush();
  assert.deepEqual([radens(dom).slice(3), radens(dom, 1).slice(3)], FACIT);
});

test('(AB5) misslyckas den sista av två hämtningar går båda raderna att besvara', async (t) => {
  const MOBIL = avtal('Mobilen', [pris('2026-01', 19900)], { category: 'mobile' });
  let oppnad = false;
  const { dom, till, svaren } = await starta(t, () => {
    const svar = oppnad ? null : lista(TV, MOBIL);
    oppnad = true;
    return svar;
  });
  await oppna(dom);
  for (const i of [0, 1]) {
    knappen(dom, 'Ja', i).utlos('click');
    svaren()[i].svara({ status: 204 });
    await flush();
  }
  till()[2].svara({ status: 500, json: { error: 'Trasigt.' } });
  till()[1].svara({ status: 500, json: { error: 'Trasigt.' } });
  await flush();
  assert.equal(fel(dom), 'Trasigt.');
  assert.deepEqual([0, 1].map((i) => knappen(dom, 'Ja', i).disabled), [false, false]);
});

test('(AB5) ett abonnemang med slutmånad visar vad som återstår, och Nej säger att det är uppsagt', async (t) => {
  const NEJ_I_KVARTALET = { used: false, answeredOn: '2026-12-01' };
  const { dom } = await starta(t, lista(
    { ...TV, endMonth: '2026-12', usage: NEJ_I_KVARTALET },
    { ...TV, seriesId: 's-2', endMonth: '2027-02', usage: NEJ_I_KVARTALET }
  ));
  await oppna(dom);
  assert.deepEqual(radens(dom), [
    'Tv-tjänsten', '129,00\u00a0kr per år, 129,00\u00a0kr/mån', 'Slutar i december 2026.', 'Du använder den inte. Den är redan uppsagd.', 'Ändra svaret'
  ]);
  assert.deepEqual(radens(dom, 1), [
    'Tv-tjänsten', '387,00\u00a0kr per år, 129,00\u00a0kr/mån', 'Slutar i februari 2027.', 'Ingen bindningstid ifylld. Kan sägas upp nu om avtalet inte är bundet.',
    'Du använder den inte. Säger du upp den sparar du 258,00\u00a0kr per år.', 'Ändra svaret'
  ]);
  assert.equal(dom.falt('subscription-year').textContent, '516,00\u00a0kr');
  assert.deepEqual(korten(dom).filter((text) => text !== ''), ['\u221243,00\u00a0kr', '\u2212516,00\u00a0kr', '\u2212516,00\u00a0kr']);
});

test('(KN12) ett svar som inte sparas efter att Avtal lämnats visas i månaden, och i raden om vyn är öppen igen', async (t) => {
  const { dom, svaren } = await starta(t, lista(TV));
  const tillbaka = () => dom.falt('back-from-contracts').utlos('click');
  await oppna(dom);
  knappen(dom, 'Ja').utlos('click');
  tillbaka();
  svaren()[0].svara({ status: 500, json: { error: 'Trasigt.' } });
  await flush();
  assert.equal(dom.falt('month-error').textContent, 'Svaret för Tv-tjänsten sparades inte: Trasigt.');
  await oppna(dom);
  assert.equal(dom.falt('month-error').textContent, '');
  knappen(dom, 'Ja').utlos('click');
  tillbaka();
  await oppna(dom);
  svaren()[1].svara({ status: 500, json: { error: 'Trasigt.' } });
  await flush();
  assert.deepEqual([radens(dom).at(-1), fel(dom), dom.falt('month-error').textContent], ['Trasigt.', '', '']);
});

// (VY3) Reglerna ur Etapp 2, paket 2.3, i vyn Avtal.
test('(VY3) korten märker långa belopp, så att de ryms på en telefon', async (t) => {
  const { dom } = await starta(t, lista(
    { ...TV, amountOre: 999999999, history: [pris('2026-01', 999999999)] },
    avtal('Lönen', [pris('2026-01', 1000)], { kind: 'income', category: 'salary' })
  ));
  await oppna(dom);
  const KORTEN = ['subscription-year', 'subscription-month', 'whatif-month', 'whatif-year', 'whatif-five'];
  const markta = () => KORTEN.map((id) => dom.falt(id).getAttribute('data-long'));
  assert.deepEqual(markta(), ['true', 'true', 'true', 'true', 'true']);
  kryssa(dom, 'expense', 0, false);
  assert.deepEqual(markta(), ['true', 'true', 'false', 'false', 'false']);
});

test('(VY3) det andra klicket i ett dubbelklick svarar inte på frågan och öppnar den inte', async (t) => {
  const { dom, svaren } = await starta(t, lista(TV, { ...TV, seriesId: 's-2', usage: I_KVARTALET }));
  await oppna(dom);
  for (const [text, rad] of [['Ja', 0], ['Nej', 0], ['Ändra svaret', 1]]) {
    const fore = radens(dom, rad);
    knappen(dom, text, rad).utlos('click', { detail: 2 });
    assert.deepEqual([radens(dom, rad), svaren().length], [fore, 0], text);
  }
  knappen(dom, 'Ändra svaret', 1).utlos('click', { detail: 1 });
  knappen(dom, 'Ja', 1).utlos('click', { detail: 2 });
  assert.equal(svaren().length, 0);
  knappen(dom, 'Ja', 1).utlos('click', { detail: 1 });
  assert.equal(svaren().length, 1);
});

test('(VY3) den som gör något annat medan svaret väntar eller vyn hämtas om får inget nytt fokus', async (t) => {
  for (const handling of ['inget', 'pointerdown', 'keydown', 'wheel', 'touchmove']) {
    for (const nar of ['svaret', 'hämtningen']) {
      await t.test(`${handling} under ${nar}`, async (t2) => {
        const hämtade = [lista(TV), null];
        const { dom, till, svaren } = await starta(t2, () => hämtade.shift());
        await oppna(dom);
        // Det som sker före svaret räknas inte.
        window.utlos('pointerdown');
        knappen(dom, 'Ja').focus();
        knappen(dom, 'Ja').utlos('click');
        if (nar === 'svaret' && handling !== 'inget') { window.utlos(handling); }
        svaren()[0].svara({ status: 204 });
        await flush();
        if (nar === 'hämtningen' && handling !== 'inget') { window.utlos(handling); }
        till()[1].svara(lista({ ...TV, usage: I_KVARTALET }));
        await flush();
        assert.deepEqual(radens(dom).slice(3), [JA, 'Ändra svaret']);
        assert.equal(fokus(dom) === 'Ändra svaret', handling === 'inget');
      });
    }
  }
});
