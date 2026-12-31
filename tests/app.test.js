import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { monthLabel, overdueSinceText } from '../src/core/dates.js';
import { CATEGORY_COLORS, CATEGORY_ICONS, CATEGORY_TYPES, CATEGORY_TYPE_LABELS, findCategory, resolveCategories } from '../src/core/category.js';
import { INTERVAL_LABELS } from '../src/core/entry.js';
import { REMIND_DAYS_DEFAULT, REMIND_DAYS_MAX, REMIND_DAYS_MIN, reminderNoticeText } from '../src/core/bill.js';
import { divideRoundHalfUp, formatSek } from '../src/core/money.js';
import { GOAL_STATUSES } from '../src/core/goal.js';
import { ITEM_KIND_LABELS } from '../src/core/item.js';
import { reportFileName } from '../src/core/report-csv.js';
import { OVERVIEW_MAX_MONTHS, OVERVIEW_MIN_MONTHS } from '../src/server/months.js';
import { SAVE_ID_PATTERN } from '../src/server/save-requests.js';
import { ICON_DRAWINGS } from '../src/web/ikoner.js';
import {
  KATEGORIER_200,
  createDom,
  createFetch,
  createSessionStorage,
  ettMakrovarv,
  flush,
  idsFranIndexHtml,
  loadApp,
  oppningstagg
} from './helpers/dom.js';

const GENERAL_ERROR = 'Det gick inte att nå appens server. Försök igen.';
const CHART_EMPTY_TEXT = 'Inga utgifter att visa i diagrammet ännu.';
const CHART_TITLE = 'Utgifter per kategori';
const RECURRING_MARK = '\u21bb';
const RECURRING_TITLE = 'Återkommande varje månad';
const BILL_PAID_LABEL = 'Markera som betald';
const TOM_INKOMSTLISTA = 'Inga inkomster i september ännu - lägg till din första.';
const TOMMA_FASTA = 'Inga fasta kostnader i september ännu - lägg till din första.';
const TOMMA_RORLIGA = 'Inga rörliga utgifter i september ännu - lägg till din första.';
const TOMT_SPARANDE = 'Inget sparande i september ännu - lägg till ditt första.';

const FETCH_FORE_TESTERNA = globalThis.fetch;
const CREATE_OBJECT_URL_FORE_TESTERNA = URL.createObjectURL;
const SESSION_STORAGE_FORE_TESTERNA = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');

const FRYST_IDAG = '2026-09-16';
const MANAD = '2026-09';
const MANAD_RUBRIK = 'September 2026';
const FOREGAENDE_MANAD = '2026-08';
const FOREGAENDE_RUBRIK = 'Augusti 2026';
const MANADSVAG = `/api/manad/${MANAD}`;

const FRYST_IDAG_DECEMBER = '2026-12-05';
const DECEMBER = '2026-12';
const JANUARI_NASTA_AR = '2027-01';
const JANUARI_RUBRIK = 'Januari 2027';

const MIG_200 = Object.freeze({ status: 200, json: { email: 'nils@example.se', id: 'konto-nils' } });
const MIG_401 = Object.freeze({ status: 401, json: { error: 'Du är inte inloggad.' } });

// Standardlistan, som ett nytt konto har, och namnet för en nyckel i den.
const KATEGORIER = resolveCategories([], []);
function kategorinamn(key) {
  return findCategory(KATEGORIER, key).name;
}

const NOLLOR = Object.freeze({ incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 });

const RAKNINGSVAG_PREFIX = '/api/rakningar/';
const RAKNINGSVAG = `${RAKNINGSVAG_PREFIX}${FRYST_IDAG}`;
const RAKNINGAR_TOM = Object.freeze({ status: 200, json: { bills: [], reminders: [] } });

const SPARMALSVAG_PREFIX = '/api/sparmal/';
const SPARMALSVAG = `${SPARMALSVAG_PREFIX}${FRYST_IDAG}`;
const SPARMAL_TOM = Object.freeze({ status: 200, json: { goals: [] } });

const RAPPORTVAG_PREFIX = '/api/rapport/';
const RAPPORT_TOM = Object.freeze({ status: 200, json: { months: [], rows: [], largest: null } });

function post(id, kind, name, amountOre, category, extra = {}) {
  return {
    id,
    kind,
    name,
    amountOre,
    category,
    dueDate: null,
    recurring: false,
    seriesId: null,
    overridden: false,
    interval: null,
    toMonth: null,
    goalId: null,
    ...extra
  };
}

function manadssvar(items, totals = NOLLOR, budgets = []) {
  return { status: 200, json: { items, totals, budgets } };
}

async function starta(t, plan, idag = FRYST_IDAG, { createObjectURL, kategorier, notiser, partner, recension } = {}) {
  const dom = createDom();
  const forstaSvaretMasteKomma = (anropet, index) => {
    const svar = plan(anropet, index);
    if (index === 0 && svar === null) {
      return new Error('planen lämnade app.js första anrop hängande');
    }
    return svar;
  };
  const valfria = {};
  if (kategorier !== undefined) {
    valfria.kategorier = kategorier;
  }
  if (notiser !== undefined) {
    valfria.notiser = notiser;
  }
  if (partner !== undefined) {
    valfria.partner = partner;
  }
  if (recension !== undefined) {
    valfria.recension = recension;
  }
  const { fetch, anrop, kategorianrop, notisanrop } = createFetch(forstaSvaretMasteKomma, valfria);
  const { bytDag } = await loadApp(t, { document: dom.document, fetch, idag, createObjectURL });
  return { dom, anrop, kategorianrop, notisanrop, bytDag, window: globalThis.window };
}

function planInloggad(
  hamtaManad,
  ovrigt = () => null,
  hamtaRakningar = () => RAKNINGAR_TOM,
  hamtaSparmal = () => SPARMAL_TOM,
  hamtaRapport = () => RAPPORT_TOM
) {
  return (anropet, index) => {
    if (anropet.url === '/api/mig') {
      return MIG_200;
    }
    if (anropet.method === 'GET' && anropet.url.startsWith(RAKNINGSVAG_PREFIX)) {
      return hamtaRakningar(anropet, index);
    }
    if (anropet.method === 'GET' && anropet.url.startsWith(SPARMALSVAG_PREFIX)) {
      return hamtaSparmal(anropet, index);
    }
    if (anropet.method === 'GET' && anropet.url.startsWith(RAPPORTVAG_PREFIX)) {
      return hamtaRapport(anropet, index);
    }
    if (anropet.method === 'GET') {
      return hamtaManad(anropet.url);
    }
    return ovrigt(anropet, index);
  };
}

function ikoordning(svar) {
  let nasta = 0;
  return () => svar[Math.min(nasta++, svar.length - 1)];
}

// Elementets text som i en webbläsare: ett element med barn har barnens text
// (del 13, paket 6: kategorins cell innehåller märket, inte en text).
function texten(element) {
  return element.children.length === 0 ? element.textContent : element.children.map(texten).join('');
}

function celltext(rad, className) {
  const cell = rad.children.find((barn) => barn.className === className);
  assert.notEqual(cell, undefined, `raden saknar cellen ${className}`);
  return texten(cell);
}

function knapp(rad, className) {
  const element = rad.children.find((barn) => barn.className === className);
  assert.notEqual(element, undefined, `raden saknar knappen ${className}`);
  return element;
}

function namnen(dom, slag) {
  return dom.poster(slag).map((rad) => celltext(rad, 'item-name'));
}

function fyllFormularet(dom, { name = 'Hyra', amountSek = '1234,50', category = 'housing' } = {}) {
  dom.falt('item-name').value = name;
  dom.falt('item-amount').value = amountSek;
  dom.falt('item-category').value = category;
}

function skickaFormularet(dom) {
  let forhindrad = false;
  dom.form.utlos('submit', {
    preventDefault() {
      forhindrad = true;
    }
  });
  return forhindrad;
}

function kropp(anropet) {
  return JSON.parse(anropet.body);
}

test('(37) ett 401 vid laddningen visar inloggningsvyn och döljer månadsvyn', async (t) => {
  const { dom, anrop } = await starta(t, () => MIG_401);

  assert.equal(anrop.length, 1);
  assert.equal(anrop[0].method, 'GET');
  assert.equal(anrop[0].url, '/api/mig');

  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
  assert.equal(dom.falt('login-title').textContent, 'Logga in');
  assert.equal(dom.falt('login-password-field').hidden, false);
  assert.equal(dom.falt('login-error').textContent, '');
});

test('(38) ett 200 vid laddningen visar månadsvyn med månadens namn', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([])));

  assert.equal(anrop.length, 5);
  assert.equal(anrop[1].method, 'GET');
  assert.equal(anrop[1].url, MANADSVAG);

  assert.equal(dom.falt('login-view').hidden, true);
  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(dom.falt('month-label').textContent, MANAD_RUBRIK);
  // Kategoriernas listor fylls ur kontots lista (del 13, paket 5): taklistan
  // efter hämtningen, postens lista först när ett formulär öppnas.
  assert.deepEqual(dom.falt('item-category').children, []);
  const grupper = dom.falt('budget-category').children;
  assert.deepEqual(grupper.map((grupp) => grupp.label), [CATEGORY_TYPE_LABELS.fixed, CATEGORY_TYPE_LABELS.variable]);
  assert.deepEqual(
    grupper.flatMap((grupp) => grupp.children.map((option) => [option.value, option.textContent])),
    KATEGORIER.filter((kategori) => kategori.type === 'fixed' || kategori.type === 'variable').map((kategori) => [kategori.key, kategori.name])
  );
  assert.equal(dom.falt('item-form-card').hidden, true);
});

test('(39) månadsvyn öppnar den aktuella månaden, räknad ur den frysta dagen', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([])), FRYST_IDAG_DECEMBER);

  assert.equal(anrop[1].url, `/api/manad/${DECEMBER}`);
  assert.equal(dom.falt('month-label').textContent, 'December 2026');
});

test('(40) bakåtknappen hämtar föregående månad och byter rubrik', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([])));

  assert.equal(dom.falt('month-prev').utlos('click'), true);
  await flush();

  assert.equal(anrop.length, 7);
  assert.equal(anrop[5].method, 'GET');
  assert.equal(anrop[5].url, `/api/manad/${FOREGAENDE_MANAD}`);
  assert.equal(dom.falt('month-label').textContent, FOREGAENDE_RUBRIK);
  assert.equal(dom.falt('empty-income').textContent, 'Inga inkomster i augusti ännu - lägg till din första.');
});

test('(41) framåtknappen hämtar nästa månad, också över ett årsskifte', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([])), FRYST_IDAG_DECEMBER);

  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();

  assert.equal(anrop.length, 7);
  assert.equal(anrop[5].url, `/api/manad/${JANUARI_NASTA_AR}`);
  assert.equal(dom.falt('month-label').textContent, JANUARI_RUBRIK);

  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();
  assert.equal(anrop[7].url, '/api/manad/2027-02');
  assert.equal(dom.falt('month-label').textContent, 'Februari 2027');
});

test('(42) summeringens fyra rader kommer ur svarets totals', async (t) => {
  const totals = { incomeOre: 3000000, expenseOre: 1850000, savingOre: 500000, leftOre: 650000 };
  const { dom } = await starta(t, planInloggad(() => manadssvar([], totals)));

  assert.equal(dom.falt('total-income').textContent, formatSek(3000000));
  assert.equal(dom.falt('total-expense').textContent, formatSek(1850000));
  assert.equal(dom.falt('total-saving').textContent, formatSek(500000));
  assert.equal(dom.falt('total-left').textContent, formatSek(650000));
});

test('(43) ett negativt leftOre ger left-negative och noll ger left-positive', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(
      ikoordning([
        manadssvar([], { incomeOre: 1000000, expenseOre: 1500000, savingOre: 0, leftOre: -500000 }),
        manadssvar([], NOLLOR)
      ])
    )
  );

  assert.equal(dom.falt('total-left').textContent, formatSek(-500000));
  assert.equal(dom.falt('total-left').className.includes('left-negative'), true, dom.falt('total-left').className);
  assert.equal(dom.falt('total-left').className.includes('left-positive'), false);
  assert.equal(dom.falt('total-left-state').textContent, 'Du ligger på minus.');

  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();

  assert.equal(dom.falt('total-left').textContent, formatSek(0));
  assert.equal(dom.falt('total-left').className.includes('left-positive'), true, dom.falt('total-left').className);
  assert.equal(dom.falt('total-left').className.includes('left-negative'), false);
  assert.equal(dom.falt('total-left-state').textContent, 'Det går jämnt ut.');
});

test('(43), (E2-12) texten under Kvar att leva på följer beloppet på öret och töms medan en ny månad hämtas', async (t) => {
  const kvar = (leftOre) => manadssvar([], { ...NOLLOR, leftOre });
  const svar = ikoordning([kvar(1), kvar(-1), kvar(0), null]);
  const { dom } = await starta(t, planInloggad(svar));
  const lage = () => dom.falt('total-left-state').textContent;
  const texter = [lage()];
  for (let i = 0; i < 3; i += 1) {
    dom.falt('month-next').utlos('click');
    await flush();
    texter.push(lage());
  }
  assert.deepEqual(texter, ['Du ligger på plus.', 'Du ligger på minus.', 'Det går jämnt ut.', '']);
});

test('(44) varje tom lista visar sin egen text med månadens namn i gemener', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([])));

  assert.equal(dom.falt('empty-income').textContent, TOM_INKOMSTLISTA);
  assert.equal(dom.falt('empty-fixed').textContent, TOMMA_FASTA);
  assert.equal(dom.falt('empty-variable').textContent, TOMMA_RORLIGA);
  assert.equal(dom.falt('empty-savings').textContent, TOMT_SPARANDE);
  assert.equal(dom.poster('income').length, 0);
  assert.equal(dom.poster('expense').length, 0);
  assert.equal(dom.poster('saving').length, 0);
});

test('(45) summeringen visas med fyra nollor också när alla tre listorna är tomma', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([])));

  const noll = formatSek(0);
  assert.equal(dom.falt('total-income').textContent, noll);
  assert.equal(dom.falt('total-expense').textContent, noll);
  assert.equal(dom.falt('total-saving').textContent, noll);
  assert.equal(dom.falt('total-left').textContent, noll);
});

function treSlagsposter() {
  return [
    post('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'income', 'Lön', 3000000, 'other_income'),
    post('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'expense', 'Hyra', 1200000, 'housing', {
      recurring: true,
      seriesId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      dueDate: '2026-09-28'
    }),
    post('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'expense', 'Bio', 25000, 'other_variable'),
    post('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'saving', 'Buffert', 500000, 'other_savings')
  ];
}

test('(46) en mallpost märks med tecknet och titeln, en engångspost saknar dem', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar(treSlagsposter())));

  assert.deepEqual(namnen(dom, 'income'), ['Lön']);
  assert.deepEqual(namnen(dom, 'expense'), ['Hyra', 'Bio']);
  assert.deepEqual(namnen(dom, 'saving'), ['Buffert']);
  assert.equal(dom.falt('empty-income').textContent, '');

  const [hyra, bio] = dom.poster('expense');
  assert.equal(celltext(hyra, 'item-category'), kategorinamn('housing'));
  assert.equal(celltext(hyra, 'item-amount'), formatSek(1200000));

  const marke = hyra.children.find((barn) => barn.className === 'item-recurring');
  assert.equal(hyra.children.indexOf(marke), hyra.children.findIndex((barn) => barn.className === 'item-amount') + 1, 'märket står inte direkt efter beloppet');
  assert.notEqual(marke, undefined, 'mallposten saknar märket');
  assert.equal(marke.textContent, RECURRING_MARK);
  assert.equal(marke.title, RECURRING_TITLE);

  assert.equal(bio.children.find((barn) => barn.className === 'item-recurring'), undefined);

  assert.equal(knapp(bio, 'edit').textContent, 'Ändra');
  assert.equal(knapp(bio, 'remove').textContent, 'Ta bort');
});

function svgen(dom) {
  const barn = dom.falt('chart').children;
  assert.equal(barn.length, 1, 'diagrammet har inte exakt ett barn');
  return barn[0];
}

function elementen(svg, tagName) {
  return svg.children.filter((barn) => barn.tagName === tagName);
}

function medKlass(svg, className) {
  return elementen(svg, 'text').filter((barn) => barn.getAttribute('class') === className);
}

test('(47) diagrammet har en stapel per kategori med utgift och ingen för en kategori utan', async (t) => {
  const poster = [
    post('11111111-1111-4111-8111-111111111111', 'income', 'Lön', 3000000, 'other_income'),
    post('22222222-2222-4222-8222-222222222222', 'expense', 'Hyra', 1500000, 'housing'),
    post('33333333-3333-4333-8333-333333333333', 'expense', 'Hemförsäkring', 500000, 'insurance'),
    post('44444444-4444-4444-8444-444444444444', 'expense', 'Buss', 200000, 'transport'),
    post('55555555-5555-4555-8555-555555555555', 'expense', 'Bensin', 100000, 'transport')
  ];
  const { dom } = await starta(t, planInloggad(() => manadssvar(poster)));

  const svg = svgen(dom);
  assert.equal(svg.tagName, 'svg');
  assert.equal(svg.namespace, 'http://www.w3.org/2000/svg');
  assert.equal(svg.getAttribute('role'), 'img');
  const titlar = elementen(svg, 'title');
  assert.equal(titlar.length, 1);
  assert.equal(titlar[0].textContent, CHART_TITLE);

  const staplar = elementen(svg, 'rect');
  assert.equal(staplar.length, 3);

  const etiketter = medKlass(svg, 'chart-label');
  assert.deepEqual(etiketter.map((barn) => barn.textContent), [
    kategorinamn('housing'),
    kategorinamn('insurance'),
    kategorinamn('transport')
  ]);
  assert.equal(etiketter.some((barn) => barn.textContent === kategorinamn('other_income')), false);

  assert.deepEqual(medKlass(svg, 'chart-amount').map((barn) => barn.textContent), [
    formatSek(1500000),
    formatSek(500000),
    formatSek(300000)
  ]);

  assert.deepEqual(staplar.map((barn) => barn.getAttribute('width')), ['100', '33', '20']);
});

test('(48) inga utgifter i månaden döljer diagrammet och visar texten i stället', async (t) => {
  const poster = [post('11111111-1111-4111-8111-111111111111', 'income', 'Lön', 3000000, 'other_income')];
  const { dom } = await starta(t, planInloggad(() => manadssvar(poster)));

  assert.equal(dom.falt('chart').children.length, 0);
  assert.equal(dom.falt('chart-empty').textContent, CHART_EMPTY_TEXT);
});

test('diagrammet och listorna byter innehåll i båda riktningarna när månaden hämtas om', async (t) => {
  const inkomstmanad = () => manadssvar([post('11111111-1111-4111-8111-111111111111', 'income', 'Lön', 3000000, 'other_income')]);
  const utgiftsmanad = () => manadssvar([post('22222222-2222-4222-8222-222222222222', 'expense', 'Hyra', 1500000, 'housing')]);
  const { dom } = await starta(
    t,
    planInloggad(ikoordning([inkomstmanad(), utgiftsmanad(), inkomstmanad()]))
  );

  assert.equal(dom.falt('chart').children.length, 0);
  assert.equal(dom.falt('chart-empty').textContent, CHART_EMPTY_TEXT);
  assert.equal(dom.poster('expense').length, 0);
  assert.deepEqual(namnen(dom, 'income'), ['Lön']);

  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();
  assert.equal(dom.falt('chart').children.length, 1);
  assert.equal(dom.falt('chart-empty').textContent, '');
  assert.deepEqual(namnen(dom, 'expense'), ['Hyra']);
  assert.equal(dom.falt('empty-fixed').textContent, '');
  assert.equal(dom.falt('empty-variable').textContent, 'Inga rörliga utgifter i oktober ännu - lägg till din första.');
  assert.equal(dom.poster('income').length, 0);
  assert.equal(dom.falt('empty-income').textContent, 'Inga inkomster i oktober ännu - lägg till din första.');

  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();
  assert.equal(dom.falt('chart').children.length, 0);
  assert.equal(dom.falt('chart-empty').textContent, CHART_EMPTY_TEXT);
  assert.equal(dom.poster('expense').length, 0);
  assert.equal(dom.falt('empty-fixed').textContent, 'Inga fasta kostnader i november ännu - lägg till din första.');
  assert.equal(dom.falt('empty-variable').textContent, 'Inga rörliga utgifter i november ännu - lägg till din första.');
  assert.deepEqual(namnen(dom, 'income'), ['Lön']);
});

test('(49) en ny utgift skickas som POST och hämtar om månaden', async (t) => {
  const nyPost = post('66666666-6666-4666-8666-666666666666', 'expense', 'Hyra', 123450, 'housing');
  const { dom, anrop } = await starta(
    t,
    planInloggad(
      ikoordning([
        manadssvar([]),
        manadssvar([nyPost], { incomeOre: 0, expenseOre: 123450, savingOre: 0, leftOre: -123450 })
      ]),
      () => ({ status: 201, json: { item: nyPost } })
    )
  );

  assert.equal(dom.falt('item-form-card').hidden, true);
  assert.equal(dom.falt('add-fixed').utlos('click'), true);
  assert.equal(dom.falt('item-form-card').hidden, false);
  assert.equal(dom.falt('item-submit').textContent, 'Spara');

  fyllFormularet(dom);
  assert.equal(skickaFormularet(dom), true, 'app.js kallade inte preventDefault');
  await flush();

  assert.equal(anrop.length, 9);
  assert.equal(anrop[5].method, 'POST');
  assert.equal(anrop[5].url, MANADSVAG);
  assert.deepEqual(kropp(anrop[5]), {
    kind: 'expense',
    name: 'Hyra',
    amountSek: '1234,50',
    category: 'housing',
    occurredOn: '',
    note: '',
    isBill: false,
    remindDays: '3',
    billReference: ''
  });

  assert.equal(anrop[6].method, 'GET');
  assert.equal(anrop[6].url, MANADSVAG);
  assert.equal(anrop[7].url, `/api/rapport/${MANAD}/12`);
  assert.deepEqual(namnen(dom, 'expense'), ['Hyra']);
  assert.equal(dom.falt('total-expense').textContent, formatSek(123450));
  assert.equal(dom.falt('item-form-card').hidden, true);
  assert.equal(dom.falt('item-name').value, '');
  assert.equal(dom.falt('item-amount').value, '');
});

test('en ny inkomst och ett nytt sparande skickar sitt eget slag', async (t) => {
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => ({ status: 201, json: { item: null } }))
  );

  for (const [knappId, slag] of [['add-income', 'income'], ['add-savings', 'saving']]) {
    assert.equal(dom.falt(knappId).utlos('click'), true);
    fyllFormularet(dom, { name: 'Post', amountSek: '100', category: slag === 'income' ? 'other_income' : 'other_savings' });
    skickaFormularet(dom);
    await flush();
    assert.equal(kropp(anrop.at(-4)).kind, slag, knappId);
  }
});

test('(50) knappen är låst medan anropet pågår och ett andra försök ger inget andra anrop', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([]), () => null));

  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom);
  skickaFormularet(dom);
  await flush();

  assert.equal(anrop.length, 6);
  assert.equal(anrop[5].method, 'POST');
  assert.equal(dom.falt('item-submit').disabled, true, 'knappen släpptes innan svaret kom');

  skickaFormularet(dom);
  await flush();
  assert.equal(anrop.length, 6, 'ett andra försök gav ett andra POST');

  anrop[5].svara({ status: 201, json: { item: null } });
  await flush();
  assert.equal(dom.falt('item-submit').disabled, false);
  assert.equal(anrop.length, 9);
  assert.equal(anrop[6].method, 'GET');
});

test('ett andra klick på samma Ta bort-knapp medan anropet är i luften ger inget andra DELETE', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar(treSlagsposter()), () => null));

  const taBort = bekrafta(dom.poster('saving')[0]);
  assert.equal(taBort.utlos('click'), true);
  await flush();

  assert.equal(anrop.length, 6);
  assert.equal(anrop[5].method, 'DELETE');
  assert.equal(taBort.disabled, true);
  assert.equal(taBort.utlos('click'), false);
  await flush();
  assert.equal(anrop.length, 6);
});

test('(51) Ta bort hämtar om månaden, listan krymper och summorna ändras', async (t) => {
  const kvar = [post('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'income', 'Lön', 3000000, 'other_income')];
  const { dom, anrop } = await starta(
    t,
    planInloggad(
      ikoordning([
        manadssvar(
          [...kvar, post('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'expense', 'Bio', 25000, 'other_variable')],
          { incomeOre: 3000000, expenseOre: 25000, savingOre: 0, leftOre: 2975000 }
        ),
        manadssvar(kvar, { incomeOre: 3000000, expenseOre: 0, savingOre: 0, leftOre: 3000000 })
      ]),
      () => ({ status: 204 })
    )
  );

  assert.equal(dom.poster('expense').length, 1);
  assert.equal(dom.falt('total-expense').textContent, formatSek(25000));

  bekrafta(dom.poster('expense')[0]).utlos('click');
  await flush();

  assert.equal(anrop[5].method, 'DELETE');
  assert.equal(anrop[5].url, '/api/poster/dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  assert.equal(anrop[6].method, 'GET');
  assert.equal(anrop[6].url, MANADSVAG);

  assert.equal(dom.poster('expense').length, 0);
  assert.equal(dom.falt('empty-fixed').textContent, TOMMA_FASTA);
  assert.equal(dom.falt('empty-variable').textContent, TOMMA_RORLIGA);
  assert.equal(dom.falt('total-expense').textContent, formatSek(0));
  assert.equal(dom.falt('total-left').textContent, formatSek(3000000));
});

test('(52) Ändra fyller formuläret och sparar posten med PUT', async (t) => {
  const bio = post('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'expense', 'Bio', 19950, 'subscription');
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([bio]), () => ({ status: 200, json: { item: bio } }))
  );

  knapp(dom.poster('expense')[0], 'edit').utlos('click');

  assert.equal(dom.falt('item-form-card').hidden, false);
  assert.equal(dom.falt('item-name').value, 'Bio');
  assert.equal(dom.falt('item-amount').value, '199.5');
  assert.equal(dom.falt('item-category').value, 'subscription');
  assert.equal(dom.falt('item-submit').textContent, 'Spara ändring');

  skickaFormularet(dom);
  await flush();

  assert.equal(anrop[5].method, 'PUT');
  assert.equal(anrop[5].url, '/api/poster/dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  assert.deepEqual(kropp(anrop[5]), {
    kind: 'expense',
    name: 'Bio',
    amountSek: '199.5',
    category: 'subscription',
    occurredOn: '',
    note: '',
    isBill: false,
    remindDays: '3',
    billReference: ''
  });
  assert.equal(anrop[6].method, 'GET');
  assert.equal(anrop[6].url, MANADSVAG);
});

test('en ny post efter en ändring skickas som POST med tomma fält', async (t) => {
  const bio = post('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'expense', 'Bio', 19950, 'subscription');
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([bio]), () => ({ status: 201, json: { item: null } }))
  );

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  assert.equal(dom.falt('item-name').value, 'Bio');

  dom.falt('add-income').utlos('click');
  assert.equal(dom.falt('item-name').value, '');
  assert.equal(dom.falt('item-amount').value, '');
  assert.equal(dom.falt('item-submit').textContent, 'Spara');

  fyllFormularet(dom, { name: 'Lön', amountSek: '30000', category: 'other_income' });
  skickaFormularet(dom);
  await flush();

  assert.equal(anrop[5].method, 'POST');
  assert.equal(anrop[5].url, MANADSVAG);
  assert.equal(kropp(anrop[5]).kind, 'income');
});

test('(53) ett 400 visar fältfelen vid sina fält och skapar ingen post', async (t) => {
  const svar = {
    status: 400,
    json: {
      error: 'Namnet får inte vara tomt.',
      fieldErrors: [
        { field: 'name', message: 'Namnet får inte vara tomt.' },
        { field: 'amountSek', message: 'Beloppet måste vara större än 0 kr.' }
      ]
    }
  };
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([]), () => svar));

  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom, { name: '', amountSek: '0' });
  skickaFormularet(dom);
  await flush();

  assert.equal(dom.faltfel('name'), 'Namnet får inte vara tomt.');
  assert.equal(dom.faltfel('amountSek'), 'Beloppet måste vara större än 0 kr.');
  assert.equal(dom.faltfel('category'), '');
  assert.equal(dom.falt('item-form-error').textContent, '');
  assert.equal(anrop.length, 6);
  assert.equal(dom.falt('item-form-card').hidden, false);
  assert.equal(dom.poster('expense').length, 0);
});

test('ett fel utan fältfel visar serverns text i formulärets allmänna ruta', async (t) => {
  const svar = { status: 500, json: { error: 'Det gick inte att spara. Försök igen.' } };
  const { dom } = await starta(t, planInloggad(() => manadssvar([]), () => svar));

  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom);
  skickaFormularet(dom);
  await flush();

  assert.equal(dom.falt('item-form-error').textContent, 'Det gick inte att spara. Försök igen.');
  assert.equal(dom.faltfel('name'), '');
});

test('ett avvisat fetch vid sparningen visar den allmänna texten och släpper knappen', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([]), () => new Error('nätet nere')));

  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom);
  skickaFormularet(dom);
  await flush();

  assert.equal(dom.falt('item-form-error').textContent, GENERAL_ERROR);
  assert.equal(dom.falt('item-submit').disabled, false);
});

test('ett 404 vid Ta bort betyder att posten redan är borta: månaden hämtas om och inget fel visas', async (t) => {
  const { dom, anrop } = await starta(
    t,
    planInloggad(ikoordning([manadssvar(treSlagsposter()), manadssvar([])]), () => ({ status: 404, json: { error: 'Posten finns inte.' } }))
  );

  bekrafta(dom.poster('saving')[0]).utlos('click');
  await flush();

  assert.equal(dom.falt('month-error').textContent, '');
  assert.deepEqual([anrop[5].method, anrop[6].url], ['DELETE', MANADSVAG]);
  assert.equal(dom.poster('saving').length, 0);
  assert.equal(dom.document.activeElement?.id, 'add-savings');
});

test('(54) ett 401 vid en omhämtning visar inloggningsvyn och döljer månadsvyn', async (t) => {
  const { dom } = await starta(t, planInloggad(ikoordning([manadssvar([]), MIG_401])));

  assert.equal(dom.falt('month-view').hidden, false);

  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();

  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
  assert.equal(dom.falt('login-title').textContent, 'Logga in');
  assert.equal(dom.falt('login-password').value, '');
  assert.equal(dom.falt('month-error').textContent, '');
});

test('ett 401 på en sparning visar inloggningsvyn', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([]), () => MIG_401));

  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom);
  skickaFormularet(dom);
  await flush();

  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
  assert.equal(anrop.length, 6);
  assert.equal(dom.falt('item-form-error').textContent, '');
});

test('ett 401 på en borttagning visar inloggningsvyn', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar(treSlagsposter()), () => MIG_401));

  bekrafta(dom.poster('saving')[0]).utlos('click');
  await flush();

  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
  assert.equal(anrop.length, 6);
  assert.equal(dom.falt('month-error').textContent, '');
});

test('ett avvisat fetch vid laddningen visar den allmänna texten i inloggningsvyn', async (t) => {
  const { dom } = await starta(t, () => new Error('nätet nere'));

  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
  assert.equal(dom.falt('login-error').textContent, GENERAL_ERROR);
});

test('ett 500 vid laddningen visar serverns text i inloggningsvyn', async (t) => {
  const serverns = 'Det gick inte att läsa dina uppgifter. Försök igen.';
  const { dom } = await starta(t, () => ({ status: 500, json: { error: serverns } }));

  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('login-error').textContent, serverns);
});

test('ett 500 på månadens väg visar serverns text i månadsvyn', async (t) => {
  const serverns = 'Det gick inte att läsa dina uppgifter. Försök igen.';
  const { dom } = await starta(t, planInloggad(() => ({ status: 500, json: { error: serverns } })));

  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(dom.falt('month-error').textContent, serverns);
  assert.equal(dom.falt('month-label').textContent, MANAD_RUBRIK);
});

test('ett avvisat fetch vid en omhämtning visar den allmänna texten', async (t) => {
  const { dom } = await starta(t, planInloggad(ikoordning([manadssvar([]), new Error('nätet nere')])));

  dom.falt('month-next').utlos('click');
  await flush();

  assert.equal(dom.falt('month-error').textContent, GENERAL_ERROR);
  assert.equal(dom.falt('month-view').hidden, false);
});

test('ett 200 utan läsbar JSON-kropp ger nollor och tomma listor och kastar inte', async (t) => {
  const { dom } = await starta(t, planInloggad(() => ({ status: 200 })));

  assert.equal(dom.falt('total-income').textContent, formatSek(0));
  assert.equal(dom.falt('total-left').textContent, formatSek(0));
  assert.equal(dom.poster('expense').length, 0);
  assert.equal(dom.falt('chart-empty').textContent, CHART_EMPTY_TEXT);
});

test('(57) Logga ut anropar utloggningsvägen och visar inloggningsvyn', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar(treSlagsposter()), () => null));

  assert.equal(dom.falt('month-view').hidden, false);

  assert.equal(dom.falt('log-out').utlos('click'), true);
  await flush();

  assert.equal(anrop.length, 6);
  assert.equal(anrop[5].method, 'POST');
  assert.equal(anrop[5].url, '/api/auth/logga-ut');
  assert.equal(dom.falt('log-out').disabled, true, 'knappen släpptes innan svaret kom');
  assert.equal(dom.falt('month-view').hidden, false, 'vyn byttes innan svaret kom');
  assert.equal(dom.falt('log-out').utlos('click'), false);
  assert.equal(anrop.length, 6);

  anrop[5].svara({ status: 204 });
  await flush();

  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
  assert.equal(dom.falt('login-title').textContent, 'Logga in');
  assert.equal(dom.falt('login-password').value, '');
  assert.equal(dom.falt('log-out').disabled, false);
});

test('ett avvisat fetch vid Logga ut lämnar användaren i månadsvyn med den allmänna texten', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar(treSlagsposter()), () => new Error('nätet nere'))
  );

  dom.falt('log-out').utlos('click');
  await flush();

  assert.equal(dom.falt('month-error').textContent, GENERAL_ERROR);
  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(dom.falt('login-view').hidden, true);
  assert.deepEqual(namnen(dom, 'saving'), ['Buffert']);
});

test('(58) den inloggade adressen står i månadsvyn', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([])));

  assert.equal(dom.falt('user-email').textContent, 'nils@example.se');
});

test('ett 200 från /api/mig utan läsbar kropp visar ingen adress', async (t) => {
  const { dom } = await starta(t, (anropet) => (anropet.url === '/api/mig' ? { status: 200 } : manadssvar([])));

  assert.equal(dom.falt('user-email').textContent, '');
  assert.equal(dom.falt('month-view').hidden, false);
});

test('(59) Avbryt stänger formuläret, tömmer fälten och skickar inget anrop', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([])));

  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom);
  assert.equal(dom.falt('item-form-card').hidden, false);

  assert.equal(dom.falt('item-cancel').utlos('click'), true);

  assert.equal(dom.falt('item-form-card').hidden, true);
  assert.equal(dom.falt('item-name').value, '');
  assert.equal(dom.falt('item-amount').value, '');
  assert.equal(anrop.length, 5);
});

test('(60) Avbryt rensar fältfelen, så att formuläret öppnas rent nästa gång', async (t) => {
  const svar = {
    status: 400,
    json: {
      error: 'Namnet får inte vara tomt.',
      fieldErrors: [{ field: 'name', message: 'Namnet får inte vara tomt.' }]
    }
  };
  const { dom } = await starta(t, planInloggad(() => manadssvar([]), () => svar));

  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom, { name: '' });
  skickaFormularet(dom);
  await flush();
  assert.equal(dom.faltfel('name'), 'Namnet får inte vara tomt.');

  dom.falt('item-cancel').utlos('click');
  assert.equal(dom.faltfel('name'), '');

  dom.falt('add-income').utlos('click');
  assert.equal(dom.faltfel('name'), '');
});

const STAENDE_TOTALER = Object.freeze({
  incomeOre: 3000000,
  expenseOre: 1225000,
  savingOre: 500000,
  leftOre: 1275000
});

function kravVynStaende(dom) {
  assert.deepEqual(namnen(dom, 'income'), ['Lön']);
  assert.deepEqual(namnen(dom, 'expense'), ['Hyra', 'Bio']);
  assert.deepEqual(namnen(dom, 'saving'), ['Buffert']);
  assert.equal(dom.falt('total-income').textContent, formatSek(3000000));
  assert.equal(dom.falt('total-expense').textContent, formatSek(1225000));
  assert.equal(dom.falt('total-saving').textContent, formatSek(500000));
  assert.equal(dom.falt('total-left').textContent, formatSek(1275000));
  assert.equal(dom.falt('chart').children.length, 1);
  assert.equal(dom.falt('chart-empty').textContent, '');
}

test('(61) ett misslyckat GET efter ett månadsbyte lämnar vyn tom med felet', async (t) => {
  const serverns = 'Det gick inte att läsa dina uppgifter. Försök igen.';
  const { dom } = await starta(
    t,
    planInloggad(
      ikoordning([manadssvar(treSlagsposter(), STAENDE_TOTALER), { status: 500, json: { error: serverns } }])
    )
  );

  kravVynStaende(dom);

  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();

  assert.equal(dom.falt('month-error').textContent, serverns);
  assert.deepEqual(['income', 'expense', 'saving'].flatMap((slag) => namnen(dom, slag)), []);
  assert.deepEqual(['total-income', 'total-expense', 'total-saving', 'total-left'].map((id) => dom.falt(id).textContent), ['', '', '', '']);
  assert.equal(dom.falt('chart').children.length, 0);
  assert.equal(dom.falt('chart-empty').textContent, '');
  assert.equal(dom.falt('month-view').hidden, false);
});

test('(62) en misslyckad omhämtning efter en ändring lämnar vyn stående', async (t) => {
  const serverns = 'Det gick inte att läsa dina uppgifter. Försök igen.';
  const { dom, anrop } = await starta(
    t,
    planInloggad(
      ikoordning([manadssvar(treSlagsposter(), STAENDE_TOTALER), { status: 500, json: { error: serverns } }]),
      () => ({ status: 204 })
    )
  );

  kravVynStaende(dom);

  bekrafta(dom.poster('saving')[0]).utlos('click');
  await flush();

  assert.equal(anrop[5].method, 'DELETE');
  assert.equal(anrop[6].method, 'GET');
  assert.equal(dom.falt('month-error').textContent, serverns);
  kravVynStaende(dom);
});

test('en pågående hämtning lämnar den gamla feltexten kvar tills svaret kommit', async (t) => {
  const serverns = 'Det gick inte att läsa dina uppgifter. Försök igen.';
  const { dom, anrop } = await starta(
    t,
    planInloggad(ikoordning([{ status: 500, json: { error: serverns } }, null]))
  );

  assert.equal(dom.falt('month-error').textContent, serverns);

  dom.falt('month-next').utlos('click');
  await flush();

  assert.equal(anrop.length, 6);
  assert.equal(dom.falt('month-error').textContent, serverns, 'texten försvann innan svaret kom');

  anrop[5].svara(manadssvar(treSlagsposter(), STAENDE_TOTALER));
  await flush();

  assert.equal(dom.falt('month-error').textContent, '');
  kravVynStaende(dom);
});

test('(63) #month-error töms vid en lyckad hämtning', async (t) => {
  const serverns = 'Det gick inte att läsa dina uppgifter. Försök igen.';
  const { dom } = await starta(
    t,
    planInloggad(
      ikoordning([{ status: 500, json: { error: serverns } }, manadssvar(treSlagsposter(), STAENDE_TOTALER)])
    )
  );

  assert.equal(dom.falt('month-error').textContent, serverns);

  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();

  assert.equal(dom.falt('month-error').textContent, '');
  kravVynStaende(dom);
});

const EDIT_QUESTION = 'Vad ska ändras?';
const REMOVE_QUESTION = 'Vad ska tas bort?';
const BARA_MANADEN = 'Bara september 2026';
const FRAN_OCH_MED_MANADEN = 'Från och med september 2026';

const MALL_ID = '11111111-1111-4111-8111-111111111111';
const SERIE_ID = '22222222-2222-4222-8222-222222222222';

function mallpost(extra = {}) {
  return post(MALL_ID, 'expense', 'Hyra', 1200000, 'housing', {
    dueDate: '2026-09-01',
    recurring: true,
    seriesId: SERIE_ID,
    interval: 'quarterly',
    toMonth: '2027-06',
    ...extra
  });
}

function fragan(rad) {
  return rad.children.find((barn) => barn.className === 'item-question');
}

// Klickar på Ta bort på en engångspost och svarar med knappen som bekräftar.
function bekrafta(rad, className = 'remove') {
  knapp(className === 'remove' ? rad : varningen(rad), className).utlos('click');
  return knapp(fragan(rad), 'danger confirm-remove');
}

function fragetext(rad) {
  const ruta = fragan(rad);
  assert.notEqual(ruta, undefined, 'raden saknar frågans ruta');
  return celltext(ruta, 'question-text');
}

function valen(rad) {
  const ruta = fragan(rad);
  assert.notEqual(ruta, undefined, 'raden saknar frågans ruta');
  return ruta.children.filter((barn) => barn.tagName === 'button');
}

function kryssaAterkommande(dom, kryssad) {
  dom.falt('item-recurring').checked = kryssad;
  assert.equal(dom.falt('item-recurring').utlos('change'), true);
}

test('(64) kryssrutan Återkommande öppnar de två fälten, som är dolda tills den kryssas', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([])));

  assert.equal(dom.falt('add-variable').utlos('click'), true);
  assert.equal(dom.falt('item-recurring').checked, false);
  assert.equal(dom.falt('recurring-fields').hidden, true);

  kryssaAterkommande(dom, true);
  assert.equal(dom.falt('recurring-fields').hidden, false);

  kryssaAterkommande(dom, false);
  assert.equal(dom.falt('recurring-fields').hidden, true);

  kryssaAterkommande(dom, true);
  assert.equal(dom.falt('item-cancel').utlos('click'), true);
  assert.equal(dom.falt('item-recurring').checked, false);
  assert.equal(dom.falt('recurring-fields').hidden, true);

  assert.deepEqual(
    dom.falt('item-interval').children.map((barn) => [barn.value, barn.textContent]),
    Object.entries(INTERVAL_LABELS)
  );
  assert.equal(anrop.length, 5);
});

test('(64) en ny post med kryssrutan kryssad skapas som en mall med sina sex fält', async (t) => {
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => ({ status: 201, json: { template: null } }))
  );

  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom);
  kryssaAterkommande(dom, true);
  dom.falt('item-interval').value = 'quarterly';
  dom.falt('item-to-month').value = '';
  skickaFormularet(dom);
  await flush();

  assert.equal(anrop[5].method, 'POST');
  assert.equal(anrop[5].url, `/api/mallar/${MANAD}`);
  assert.deepEqual(kropp(anrop[5]), {
    kind: 'expense',
    name: 'Hyra',
    amountSek: '1234,50',
    category: 'housing',
    interval: 'quarterly',
    toMonth: '',
    bindingUntil: '',
    isBill: false,
    remindDays: '3',
    billReference: '',
    dueDate: ''
  });
  assert.equal(anrop[6].url, MANADSVAG);
  assert.equal(dom.falt('item-form-card').hidden, true);
  assert.equal(dom.falt('item-recurring').checked, false);
  assert.equal(dom.falt('recurring-fields').hidden, true);
});

// (BT6) ARKITEKTUR.md, "5.4 Bindningstid och prishistorik". I dag är FRYST_IDAG.
test('(BT6) bindningstiden visas bara för en återkommande utgift, skickas ordagrant och är null för andra slag', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([]), () => ({ status: 201, json: { template: null } })));
  const spara = async (knappen, värde) => {
    dom.falt(knappen).utlos('click');
    assert.equal(dom.falt('item-binding-until').value, '', 'förra värdet står kvar');
    assert.equal(dom.falt('binding-field').hidden, !['add-fixed', 'add-variable'].includes(knappen), knappen);
    fyllFormularet(dom, { category: dom.falt('item-category').children[0].value });
    kryssaAterkommande(dom, true);
    dom.falt('item-binding-until').value = värde;
    skickaFormularet(dom);
    await flush();
    return kropp(anrop.filter(({ method }) => method === 'POST').at(-1)).bindingUntil;
  };
  assert.equal(await spara('add-fixed', '2027-12-31'), '2027-12-31');
  assert.equal(await spara('add-variable', ''), '');
  assert.equal(await spara('add-income', '2027-12-31'), null);
  assert.equal(await spara('add-savings', '2027-12-31'), null);
});

test('(BT6) Från och med fyller i bindningstiden, ett tömt fält skickas tomt och serverns fel visas vid fältet', async (t) => {
  const FEL = 'Bindningstiden måste anges som ÅÅÅÅ-MM-DD.';
  const { dom, anrop } = await starta(t, planInloggad(
    () => manadssvar([mallpost({ bindingUntil: '2027-05-31' })]),
    () => ({ status: 400, json: { error: FEL, fieldErrors: [{ field: 'bindingUntil', message: FEL }] } })
  ));
  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  valen(dom.poster('expense')[0])[1].utlos('click');
  assert.equal(dom.falt('item-binding-until').value, '2027-05-31');
  dom.falt('item-binding-until').value = '';
  skickaFormularet(dom);
  await flush();
  assert.equal(kropp(anrop[5]).bindingUntil, '');
  assert.equal(dom.faltfel('bindingUntil'), FEL);
  assert.equal(dom.falt('item-form-error').textContent, '');
});

test('(BT6) raden visar om bindningen gäller eller har gått ut, med i dag som sista dagen', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([
    ['2026-09-17'], ['2026-09-16'], ['2026-09-15'], [null], [undefined]
  ].map(([bindingUntil], i) => mallpost({ id: `${i}${MALL_ID.slice(1)}`, bindingUntil })))));
  assert.deepEqual(
    dom.poster('expense').map((rad) => rad.attlingar().filter(({ className }) => className === 'item-binding').map(({ textContent }) => textContent)),
    [['Bunden till 2026-09-17'], ['Bunden till 2026-09-16'], ['Bindningstiden gick ut 2026-09-15'], [], []]
  );
});

test('ett 400 från mallvägen visar fältfelen vid interval och toMonth', async (t) => {
  const intervalltext = 'Välj ett giltigt betalningsintervall: månadsvis, kvartalsvis, halvårsvis eller årsvis.';
  const slutmanadstext = 'Till och med måste anges som ÅÅÅÅ-MM, eller lämnas tomt.';
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => ({
      status: 400,
      json: {
        error: intervalltext,
        fieldErrors: [
          { field: 'interval', message: intervalltext },
          { field: 'toMonth', message: slutmanadstext }
        ]
      }
    }))
  );

  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom);
  kryssaAterkommande(dom, true);
  dom.falt('item-to-month').value = 'oktober';
  skickaFormularet(dom);
  await flush();

  assert.equal(dom.faltfel('interval'), intervalltext);
  assert.equal(dom.faltfel('toMonth'), slutmanadstext);
  assert.equal(dom.falt('item-form-error').textContent, '');
  assert.equal(dom.falt('item-form-card').hidden, false);
  assert.equal(anrop.length, 6);
});

test('(65) en mallrads Ändra visar två val med månadens namn i och öppnar inget formulär', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([mallpost()])));

  const rad = dom.poster('expense')[0];
  assert.equal(fragan(rad).hidden, true);
  assert.equal(fragan(rad).children.length, 0);

  assert.equal(knapp(rad, 'edit').utlos('click'), true);

  assert.equal(fragan(rad).hidden, false);
  assert.equal(fragetext(rad), EDIT_QUESTION);
  assert.deepEqual(valen(rad).map((val) => val.textContent), [BARA_MANADEN, FRAN_OCH_MED_MANADEN]);
  assert.equal(dom.falt('item-form-card').hidden, true);
  assert.equal(anrop.length, 5);
});

test('(65) en mallrads Ta bort visar sin egen fråga med samma två val', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([mallpost()])));

  const rad = dom.poster('expense')[0];
  assert.equal(knapp(rad, 'remove').utlos('click'), true);

  assert.equal(fragetext(rad), REMOVE_QUESTION);
  assert.deepEqual(valen(rad).map((val) => val.textContent), [BARA_MANADEN, FRAN_OCH_MED_MANADEN]);
  assert.equal(anrop.length, 5);

  knapp(rad, 'edit').utlos('click');
  assert.equal(fragetext(rad), EDIT_QUESTION);
});

test('en andra frågas öppning stänger den första, så att två rader aldrig frågar samtidigt', async (t) => {
  const andra = mallpost({
    id: '33333333-3333-4333-8333-333333333333',
    name: 'El',
    seriesId: '44444444-4444-4444-8444-444444444444'
  });
  const { dom } = await starta(t, planInloggad(() => manadssvar([mallpost(), andra])));

  const [hyra, el] = dom.poster('expense');
  knapp(hyra, 'remove').utlos('click');
  assert.equal(fragan(hyra).hidden, false);

  knapp(el, 'edit').utlos('click');
  assert.equal(fragan(el).hidden, false);
  assert.equal(fragan(hyra).hidden, true, 'den första frågan står kvar öppen');
});

test('(66) en engångsposts Ändra öppnar formuläret direkt, utan fråga', async (t) => {
  const bio = post('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'expense', 'Bio', 19950, 'subscription');
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([bio]), () => ({ status: 200, json: { item: bio } }))
  );

  const rad = dom.poster('expense')[0];
  assert.equal(fragan(rad).hidden, true);

  assert.equal(knapp(rad, 'edit').utlos('click'), true);
  assert.equal(dom.falt('item-form-card').hidden, false);
  assert.equal(dom.falt('item-name').value, 'Bio');
  assert.equal(dom.falt('item-submit').textContent, 'Spara ändring');
  assert.equal(dom.falt('item-recurring').checked, false);
  assert.equal(dom.falt('recurring-fields').hidden, true);

  skickaFormularet(dom);
  await flush();

  assert.equal(anrop[5].method, 'PUT');
  assert.equal(anrop[5].url, `/api/poster/${bio.id}`);
  assert.deepEqual(kropp(anrop[5]), {
    kind: 'expense',
    name: 'Bio',
    amountSek: '199.5',
    category: 'subscription',
    occurredOn: '',
    note: '',
    isBill: false,
    remindDays: '3',
    billReference: ''
  });
});

test('(67) Ändra: Bara månaden går till postens månadsväg, Från och med månaden till mallvägen', async (t) => {
  const mall = mallpost();
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([mall]), () => ({ status: 200, json: { items: [mall], totals: NOLLOR } }))
  );

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  assert.equal(valen(dom.poster('expense')[0])[0].utlos('click'), true);

  assert.equal(dom.falt('item-form-card').hidden, false);
  assert.equal(dom.falt('item-amount').value, '12000');
  assert.equal(dom.falt('item-recurring').checked, false);
  assert.equal(dom.falt('recurring-fields').hidden, true);
  assert.equal(dom.falt('item-submit').textContent, 'Spara ändring');

  dom.falt('item-amount').value = '13000';
  skickaFormularet(dom);
  await flush();

  assert.equal(anrop[5].method, 'PUT');
  assert.equal(anrop[5].url, `/api/poster/${MALL_ID}/manad/${MANAD}`);
  assert.deepEqual(kropp(anrop[5]), { amountSek: '13000' });
  assert.equal(anrop[6].method, 'GET');
  assert.equal(anrop[6].url, MANADSVAG);

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  assert.equal(valen(dom.poster('expense')[0])[1].utlos('click'), true);
  assert.equal(dom.falt('item-recurring').checked, true);
  assert.equal(dom.falt('recurring-fields').hidden, false);

  dom.falt('item-interval').value = 'quarterly';
  dom.falt('item-to-month').value = '2027-03';
  skickaFormularet(dom);
  await flush();

  assert.equal(anrop[9].method, 'PUT');
  assert.equal(anrop[9].url, `/api/mallar/${SERIE_ID}/${MANAD}`);
  assert.deepEqual(kropp(anrop[9]), {
    kind: 'expense',
    name: 'Hyra',
    amountSek: '12000',
    category: 'housing',
    interval: 'quarterly',
    toMonth: '2027-03',
    bindingUntil: '',
    isBill: false,
    remindDays: '3',
    billReference: '',
    dueDate: '2026-09-01'
  });
  assert.equal(anrop[10].url, MANADSVAG);
});

test('(67) Ta bort: Bara månaden hoppar över månaden, Från och med månaden avslutar serien', async (t) => {
  const mall = mallpost();
  const { dom, anrop } = await starta(
    t,
    planInloggad(
      () => manadssvar([mall]),
      ikoordning([{ status: 200, json: { items: [], totals: NOLLOR } }, { status: 204 }])
    )
  );

  knapp(dom.poster('expense')[0], 'remove').utlos('click');
  assert.equal(valen(dom.poster('expense')[0])[0].utlos('click'), true);
  await flush();

  assert.equal(anrop[5].method, 'PUT');
  assert.equal(anrop[5].url, `/api/poster/${MALL_ID}/manad/${MANAD}`);
  assert.deepEqual(kropp(anrop[5]), { skipped: true });
  assert.equal(anrop[6].method, 'GET');
  assert.equal(anrop[6].url, MANADSVAG);

  knapp(dom.poster('expense')[0], 'remove').utlos('click');
  assert.equal(valen(dom.poster('expense')[0])[1].utlos('click'), true);
  await flush();

  assert.equal(anrop[9].method, 'DELETE');
  assert.equal(anrop[9].url, `/api/mallar/${SERIE_ID}/${MANAD}`);
  assert.equal(anrop[9].body, undefined);
  assert.equal(anrop[10].method, 'GET');
  assert.equal(anrop[10].url, MANADSVAG);
});

test('(70) Från och med förifyller Intervall och Till och med ur posten', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([mallpost()])));

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  assert.equal(valen(dom.poster('expense')[0])[1].utlos('click'), true);

  assert.equal(dom.falt('item-interval').value, 'quarterly');
  assert.equal(dom.falt('item-to-month').value, '2027-06');
});

test('(70) en mall utan slutmånad ger ett tomt Till och med, inte strängen null', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([mallpost({ toMonth: null })])));

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  valen(dom.poster('expense')[0])[1].utlos('click');

  assert.equal(dom.falt('item-to-month').value, '');
  assert.equal(dom.falt('item-interval').value, 'quarterly');
});

test('(71) en beloppsändring från och med månaden behåller intervallet', async (t) => {
  const mall = mallpost();
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([mall]), () => ({ status: 200, json: { template: null } }))
  );

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  valen(dom.poster('expense')[0])[1].utlos('click');

  dom.falt('item-amount').value = '13000';
  skickaFormularet(dom);
  await flush();

  assert.equal(anrop[5].method, 'PUT');
  assert.equal(anrop[5].url, `/api/mallar/${SERIE_ID}/${MANAD}`);
  assert.deepEqual(kropp(anrop[5]), {
    kind: 'expense',
    name: 'Hyra',
    amountSek: '13000',
    category: 'housing',
    interval: 'quarterly',
    toMonth: '2027-06',
    bindingUntil: '',
    isBill: false,
    remindDays: '3',
    billReference: '',
    dueDate: '2026-09-01'
  });
});

test('(72) Bara månaden döljer de fält som inte går att ändra och visar sin rad', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([mallpost()])));

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  valen(dom.poster('expense')[0])[1].utlos('click');
  assert.equal(dom.falt('name-field').hidden, false);
  assert.equal(dom.falt('category-field').hidden, false);
  assert.equal(dom.falt('recurring-field').hidden, false);
  assert.equal(dom.falt('recurring-fields').hidden, false);
  assert.equal(dom.falt('month-only-note').hidden, true);
  assert.equal(dom.falt('month-only-note').textContent, '');

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  valen(dom.poster('expense')[0])[0].utlos('click');
  assert.equal(dom.falt('name-field').hidden, true);
  assert.equal(dom.falt('category-field').hidden, true);
  assert.equal(dom.falt('recurring-field').hidden, true);
  assert.equal(dom.falt('recurring-fields').hidden, true);
  assert.equal(dom.falt('item-amount').value, '12000');
  assert.equal(dom.falt('month-only-note').hidden, false);
  assert.equal(dom.falt('month-only-note').textContent, 'Ändrar bara beloppet för september 2026.');

  assert.equal(dom.falt('item-cancel').utlos('click'), true);
  assert.equal(dom.falt('name-field').hidden, false);
  assert.equal(dom.falt('category-field').hidden, false);
  assert.equal(dom.falt('recurring-field').hidden, false);
  assert.equal(dom.falt('month-only-note').hidden, true);
  assert.equal(dom.falt('month-only-note').textContent, '');
});

test('(72) en engångsposts Ändra och en ny post visar alla fält', async (t) => {
  const bio = post('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'expense', 'Bio', 19950, 'subscription');
  const { dom } = await starta(t, planInloggad(() => manadssvar([bio, mallpost()])));

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  valen(dom.poster('expense')[0])[0].utlos('click');
  assert.equal(dom.falt('name-field').hidden, true);

  knapp(dom.poster('expense')[1], 'edit').utlos('click');
  assert.equal(dom.falt('name-field').hidden, false);
  assert.equal(dom.falt('category-field').hidden, false);
  assert.equal(dom.falt('recurring-field').hidden, false);
  assert.equal(dom.falt('month-only-note').hidden, true);

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  valen(dom.poster('expense')[0])[0].utlos('click');
  assert.equal(dom.falt('name-field').hidden, true);
  assert.equal(dom.falt('add-income').utlos('click'), true);
  assert.equal(dom.falt('name-field').hidden, false);
  assert.equal(dom.falt('month-only-note').hidden, true);
});

test('valet som utlöser ett anrop är låst tills svaret kommit', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([mallpost()]), () => null));

  knapp(dom.poster('expense')[0], 'remove').utlos('click');
  const bara = valen(dom.poster('expense')[0])[0];
  assert.equal(bara.utlos('click'), true);
  await flush();

  assert.equal(anrop.length, 6);
  assert.equal(bara.disabled, true, 'valet släpptes innan svaret kom');
  assert.equal(bara.utlos('click'), false, 'ett låst val tog emot ett klick');
  await flush();
  assert.equal(anrop.length, 6, 'ett andra klick gav ett andra anrop');

  anrop[5].svara({ status: 200, json: { items: [], totals: NOLLOR } });
  await flush();
  assert.equal(anrop.length, 9);
  assert.equal(anrop[6].url, MANADSVAG);
});

test('ett 404 på Bara månaden och på Från och med betyder att posten redan är borta', async (t) => {
  for (const [index, anropet] of [[0, `PUT /api/poster/${MALL_ID}/manad/${MANAD}`], [1, `DELETE /api/mallar/${SERIE_ID}/${MANAD}`]]) {
    await t.test(anropet, async (t2) => {
      const { dom, anrop } = await starta(
        t2,
        planInloggad(ikoordning([manadssvar([mallpost()]), manadssvar([])]), () => ({ status: 404, json: { error: 'Posten finns inte.' } }))
      );
      knapp(dom.poster('expense')[0], 'remove').utlos('click');
      valen(dom.poster('expense')[0])[index].utlos('click');
      await flush();
      assert.equal(`${anrop[5].method} ${anrop[5].url}`, anropet);
      assert.equal(anrop[6].url, MANADSVAG);
      assert.deepEqual([dom.poster('expense').length, dom.falt('month-error').textContent], [0, '']);
    });
  }
});

test('ett 500 på en avslutad serie visar serverns text och lämnar valet släppt', async (t) => {
  const serverns = 'Databasen svarar inte.';
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([mallpost()]), () => ({ status: 500, json: { error: serverns } }))
  );

  knapp(dom.poster('expense')[0], 'remove').utlos('click');
  const franOchMed = valen(dom.poster('expense')[0])[1];
  franOchMed.utlos('click');
  await flush();

  assert.equal(dom.falt('month-error').textContent, `Hyra togs inte bort från och med september: ${serverns}`);
  assert.equal(franOchMed.disabled, false);
  assert.equal(fragan(dom.poster('expense')[0]).hidden, false);
});

const APP_KALLA_PATH = fileURLToPath(new URL('../src/web/app.js', import.meta.url));
const INDEX_PATH = fileURLToPath(new URL('../src/web/index.html', import.meta.url));
const SUMMAELEMENT = Object.freeze(['TOTAL_INCOME', 'TOTAL_EXPENSE', 'TOTAL_SAVING', 'TOTAL_LEFT']);

test('(55) app.js räknar aldrig fram summeringen själv', async () => {
  const kalla = await fs.readFile(APP_KALLA_PATH, 'utf8');

  assert.equal(
    kalla.includes('.reduce('),
    false,
    'app.js innehåller .reduce( — summeringens tal kommer ur svaret, de summeras inte här'
  );

  for (const sats of kalla.split(';')) {
    const traffar = SUMMAELEMENT.filter((namn) => sats.includes(namn));
    if (traffar.length === 0) {
      continue;
    }
    for (const forbjudet of ['reduce', 'for (', 'for(']) {
      assert.equal(
        sats.includes(forbjudet),
        false,
        `satsen med ${traffar.join(', ')} innehåller ${forbjudet}: ${sats.trim()}`
      );
    }
  }

  for (const falt of ['incomeOre', 'expenseOre', 'savingOre', 'leftOre']) {
    assert.equal(kalla.includes(`totals.${falt}`), true, `app.js läser inte totals.${falt} ur svaret`);
  }
});

test('(56) attrappen har exakt de id:n index.html har', async () => {
  assert.deepEqual(createDom().ids, await idsFranIndexHtml());
});

test('(32) laddarens byte av dag avvisar en dag som inte finns i kalendern', async (t) => {
  const { bytDag } = await starta(t, () => MIG_401);

  for (const dag of ['imorgon', '2026-02-30']) {
    assert.throws(
      () => bytDag(dag),
      {
        name: 'Error',
        message: `frozen-dates kräver ett datum som finns i kalendern på formen ÅÅÅÅ-MM-DD, fick "${dag}".`
      },
      `bytDag godtog ${dag}`
    );
  }
});

const ANDRA_INSTANSEN_AVVISAS =
  'loadApp har redan en levande instans av src/web/app.js: ett andra anrop ger två instanser som delar globalThis och laddarens dag. Ett underordnat test har en egen testkontext men samma process.';

test('(33) ett andra loadApp i samma testfall avvisas', async (t) => {
  await starta(t, () => MIG_401);

  await assert.rejects(
    () => starta(t, () => MIG_401),
    {
      name: 'Error',
      message: ANDRA_INSTANSEN_AVVISAS
    }
  );
});

test('(33) ett loadApp i ett underordnat test avvisas', async (t) => {
  await starta(t, () => MIG_401);

  await t.test('barnet har en egen testkontext men samma process', async (barn) => {
    await assert.rejects(
      () => starta(barn, () => MIG_401),
      {
        name: 'Error',
        message: ANDRA_INSTANSEN_AVVISAS
      }
    );
  });
});

test('(33) laddarens after-hook lämnar tillbaka globalThis efter ett avvisat andra anrop', () => {
  assert.equal(globalThis.document, undefined, 'globalThis.document står kvar satt efter förra fallet');
  assert.equal(
    globalThis.fetch,
    FETCH_FORE_TESTERNA,
    'globalThis.fetch är inte värdet från före testfallen: attrappen står kvar'
  );
  assert.equal(
    URL.createObjectURL,
    CREATE_OBJECT_URL_FORE_TESTERNA,
    'URL.createObjectURL är inte värdet från före testfallen: attrappen står kvar'
  );
  assert.deepEqual(
    Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage'),
    SESSION_STORAGE_FORE_TESTERNA,
    'sessionStorage är inte värdet från före testfallen: attrappen står kvar'
  );
});

test('(33) laddarens förval för URL.createObjectURL kastar sin text', async (t) => {
  await starta(t, () => MIG_401);
  assert.throws(
    () => URL.createObjectURL(new Blob(['a'])),
    (error) => error instanceof Error && error.message === 'createObjectURL anropades utan attrapp'
  );
});

const OVERSIKTSELEMENT = Object.freeze(['OVERVIEW_SAVED', 'OVERVIEW_AVERAGE', 'OVERVIEW_BEST']);

function ikoordningFor(vag, svar) {
  const nasta = ikoordning(svar);
  return (anropet) => {
    if (anropet.url === '/api/mig') {
      return MIG_200;
    }
    if (anropet.url === vag) {
      return nasta();
    }
    if (anropet.method === 'GET') {
      return manadssvar([]);
    }
    return null;
  };
}

const OVERSIKTSMANADER = Object.freeze([
  Object.freeze({ month: '2025-10', incomeOre: 3000000, expenseOre: 1000000, savingOre: 200000, leftOre: 1800000 }),
  Object.freeze({ month: '2025-11', incomeOre: 3000000, expenseOre: 1100000, savingOre: 200000, leftOre: 1700000 }),
  Object.freeze({ month: '2025-12', incomeOre: 3000000, expenseOre: 4000000, savingOre: 200000, leftOre: -1200000 }),
  Object.freeze({ month: '2026-01', incomeOre: 3000000, expenseOre: 900000, savingOre: 300000, leftOre: 1800000 }),
  Object.freeze({ month: '2026-02', incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 }),
  Object.freeze({ month: '2026-03', incomeOre: 3000000, expenseOre: 1000000, savingOre: 100000, leftOre: 1900000 }),
  Object.freeze({ month: '2026-04', incomeOre: 3000000, expenseOre: 1000000, savingOre: 100000, leftOre: 1900000 }),
  Object.freeze({ month: '2026-05', incomeOre: 3000000, expenseOre: 1200000, savingOre: 100000, leftOre: 1700000 }),
  Object.freeze({ month: '2026-06', incomeOre: 3000000, expenseOre: 1000000, savingOre: 100000, leftOre: 1900000 }),
  Object.freeze({ month: '2026-07', incomeOre: 3000000, expenseOre: 1000000, savingOre: 100000, leftOre: 1900000 }),
  Object.freeze({ month: '2026-08', incomeOre: 3000000, expenseOre: 1000000, savingOre: 100000, leftOre: 1900000 }),
  Object.freeze({ month: '2026-09', incomeOre: 3500007, expenseOre: 1000000, savingOre: 100000, leftOre: 2400007 })
]);

const SPARAT_I_AR = 900000;
const SUMMA_LEFT = 17700007;
// Februari är tom, så snittet delas på elva månader.
const SNITT_LEFT = 1609092;

const OVERSIKTSVAG = `/api/oversikt/${MANAD}`;
const OVERSIKTSVAG_FOREGAENDE = `/api/oversikt/${FOREGAENDE_MANAD}`;
const OVERSIKTSRUBRIK = 'Översikt till och med september 2026';
const OVERSIKT_DIAGRAMTITEL = 'Kvar att leva på per månad';
const OVERSIKTSSVAR = Object.freeze({
  status: 200,
  json: { months: OVERSIKTSMANADER, savedThisYear: SPARAT_I_AR }
});

function planOversikt(svar = OVERSIKTSSVAR) {
  return (anropet) => {
    if (anropet.url === '/api/mig') {
      return MIG_200;
    }
    if (anropet.url === OVERSIKTSVAG || anropet.url === OVERSIKTSVAG_FOREGAENDE) {
      return svar;
    }
    if (anropet.method === 'GET') {
      return manadssvar([]);
    }
    return null;
  };
}

async function oppnaOversikten(dom) {
  await flush();
  dom.falt('show-overview').utlos('click');
  await flush();
}

function diagrammet(dom) {
  const barn = dom.falt('overview-chart').children;
  assert.equal(barn.length, 1, 'översiktens diagram har ingen SVG');
  const svg = barn[0];
  return {
    svg,
    titel: svg.children.find((element) => element.tagName === 'title'),
    staplar: svg.children.filter((element) => element.tagName === 'rect'),
    linjer: svg.children.filter((element) => element.tagName === 'line')
  };
}

function kvarcell(rad) {
  const cell = rad.children.find((barn) => barn.className.startsWith('overview-left'));
  assert.notEqual(cell, undefined, 'raden saknar cellen Kvar');
  return cell;
}

test('(73) knappen Översikt hämtar översikten och byter vy', async (t) => {
  const { dom, anrop } = await starta(t, planOversikt());
  await flush();

  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(dom.falt('overview-view').hidden, true);
  assert.equal(anrop.filter((anropet) => anropet.url === OVERSIKTSVAG).length, 0);

  dom.falt('show-overview').utlos('click');
  await flush();

  const oversikt = anrop.filter((anropet) => anropet.url === OVERSIKTSVAG);
  assert.equal(oversikt.length, 1);
  assert.equal(oversikt[0].method, 'GET');

  assert.equal(dom.falt('month-view').hidden, true);
  assert.equal(dom.falt('overview-view').hidden, false);
  assert.equal(dom.falt('login-view').hidden, true);
  assert.equal(dom.falt('overview-label').textContent, OVERSIKTSRUBRIK);
  assert.equal(dom.falt('show-overview').disabled, false);
});

test('(73) ett misslyckat anrop lämnar användaren i månadsvyn med en feltext', async (t) => {
  const { dom } = await starta(t, (anropet) => {
    if (anropet.url === '/api/mig') {
      return MIG_200;
    }
    if (anropet.url === OVERSIKTSVAG) {
      return new Error('nätverket föll');
    }
    return manadssvar([]);
  });
  await flush();

  dom.falt('show-overview').utlos('click');
  await flush();

  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(dom.falt('overview-view').hidden, true);
  assert.equal(dom.falt('month-error').textContent, GENERAL_ERROR);
  assert.equal(dom.falt('overview-saved').textContent, '');
  assert.equal(dom.rader('overview-rows').length, 0);
  assert.equal(dom.falt('show-overview').disabled, false);
});

test('(73) ett 401 från översikten visar inloggningsvyn och ingen av de två andra', async (t) => {
  const { dom } = await starta(t, planOversikt({ status: 401, json: { error: 'Du är inte inloggad.' } }));
  await flush();

  dom.falt('show-overview').utlos('click');
  await flush();

  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
  assert.equal(dom.falt('overview-view').hidden, true);
});

test('(74) Tillbaka till månaden byter tillbaka till samma månad som innan', async (t) => {
  const { dom, anrop } = await starta(t, planOversikt());
  await flush();

  dom.falt('month-prev').utlos('click');
  await flush();
  assert.equal(dom.falt('month-label').textContent, FOREGAENDE_RUBRIK);

  dom.falt('show-overview').utlos('click');
  await flush();
  assert.equal(anrop.filter((anropet) => anropet.url === OVERSIKTSVAG_FOREGAENDE).length, 1);
  assert.equal(anrop.filter((anropet) => anropet.url === OVERSIKTSVAG).length, 0);
  assert.equal(dom.falt('overview-view').hidden, false);

  const foreTillbaka = anrop.length;
  dom.falt('back-to-month').utlos('click');
  await flush();

  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(dom.falt('overview-view').hidden, true);
  assert.equal(dom.falt('login-view').hidden, true);
  assert.equal(dom.falt('month-label').textContent, FOREGAENDE_RUBRIK);
  assert.equal(anrop.length, foreTillbaka);
});

test('(75) de tre talen kommer ur svaret, och snittet avrundas av money.js', async (t) => {
  const { dom } = await starta(t, planOversikt());
  await oppnaOversikten(dom);

  assert.equal(dom.falt('overview-saved').textContent, formatSek(SPARAT_I_AR));
  assert.notEqual(formatSek(SPARAT_I_AR), formatSek(1600000));

  assert.equal(dom.falt('overview-average').textContent, formatSek(divideRoundHalfUp(SUMMA_LEFT, 11)));
  assert.equal(dom.falt('overview-average').textContent, formatSek(SNITT_LEFT));
  // (E2-23)
  assert.deepEqual(['overview-saved', 'overview-average'].map((id) => dom.falt(id).getAttribute('data-long')), ['false', 'false']);
  assert.equal(dom.falt('overview-average-note').textContent, 'Snittet räknas på 11 månader med inkomster eller utgifter.');
  assert.notEqual(formatSek(SNITT_LEFT), formatSek(Math.floor(SUMMA_LEFT / 11)));

  assert.equal(dom.falt('overview-best').textContent, monthLabel('2026-09'));
});

test('(75) app.js räknar aldrig fram översiktens tal själv', async () => {
  const kalla = await fs.readFile(APP_KALLA_PATH, 'utf8');

  for (const sats of kalla.split(';')) {
    const traffar = OVERSIKTSELEMENT.filter((namn) => sats.includes(namn));
    if (traffar.length === 0) {
      continue;
    }
    for (const forbjudet of ['reduce', 'for (', 'for(']) {
      assert.equal(
        sats.includes(forbjudet),
        false,
        `satsen med ${traffar.join(', ')} innehåller ${forbjudet}: ${sats.trim()}`
      );
    }
  }

  assert.equal(kalla.includes('savedThisYear'), true, 'app.js läser inte savedThisYear ur svaret');
  assert.equal(kalla.includes('leftSummary('), true, 'app.js räknar inte snittet med leftSummary');
  assert.equal(kalla.includes('Math.round(sum'), false, 'app.js avrundar snittet med Math.round');
});

test('(76) en negativ månad ritas nedåt från nollinjen och i --negativ', async (t) => {
  const { dom } = await starta(t, planOversikt());
  await oppnaOversikten(dom);

  const { svg, titel, staplar, linjer } = diagrammet(dom);
  assert.equal(svg.namespace, 'http://www.w3.org/2000/svg');
  assert.equal(svg.getAttribute('role'), 'img');
  assert.equal(titel.textContent, OVERSIKT_DIAGRAMTITEL);
  assert.equal(staplar.length, OVERSIKTSMANADER.length);

  assert.equal(linjer.length, 1);
  assert.equal(linjer[0].getAttribute('class'), 'overview-zero-line');
  const nollinje = Number(linjer[0].getAttribute('y1'));
  assert.equal(Number(linjer[0].getAttribute('y2')), nollinje);
  assert.equal(nollinje > 0, true, 'nollinjen ligger i överkanten, så ingen stapel kan ritas nedåt');

  const negativ = staplar[2];
  assert.equal(negativ.getAttribute('class'), 'overview-bar overview-bar-negative');
  assert.equal(Number(negativ.getAttribute('y')), nollinje);
  assert.equal(Number(negativ.getAttribute('height')) > 0, true);

  const positiv = staplar[11];
  assert.equal(positiv.getAttribute('class'), 'overview-bar overview-bar-positive');
  assert.equal(Number(positiv.getAttribute('y')) < nollinje, true);
  assert.equal(
    Number(positiv.getAttribute('y')) + Number(positiv.getAttribute('height')),
    nollinje
  );
  assert.equal(Number(positiv.getAttribute('height')), nollinje);

  for (const [index, stapel] of staplar.entries()) {
    const forvantad = index === 2 ? 'overview-bar overview-bar-negative' : 'overview-bar overview-bar-positive';
    assert.equal(stapel.getAttribute('class'), forvantad, OVERSIKTSMANADER[index].month);
  }
  assert.equal(Number(staplar[4].getAttribute('height')), 0);
});

test('(77) tabellen har en rad per månad, i samma ordning som diagrammet', async (t) => {
  const { dom } = await starta(t, planOversikt());
  await oppnaOversikten(dom);

  const rader = dom.rader('overview-rows');
  assert.equal(rader.length, OVERSIKTSMANADER.length);

  const { staplar } = diagrammet(dom);
  for (const [index, rad] of rader.entries()) {
    const manaden = OVERSIKTSMANADER[index];
    const skrivet = (ore) => (manaden.month === '2026-02' ? '\u2013' : formatSek(ore));
    assert.equal(celltext(rad, 'overview-month'), monthLabel(manaden.month), manaden.month);
    assert.deepEqual([rad, ...rad.children].map((cell) => cell.getAttribute('role')), ['row', 'rowheader', 'cell', 'cell', 'cell', 'cell']);
    assert.deepEqual(rad.children.map((cell) => [cell.tagName, cell.getAttribute('data-label')]), [['th', null], ['td', 'Inkomst'], ['td', 'Utgift'], ['td', 'Sparande'], ['td', 'Kvar']]);
    assert.equal(
      staplar[index].children[0].textContent,
      `${monthLabel(manaden.month)}: ${formatSek(manaden.leftOre)}`,
      manaden.month
    );
    assert.equal(celltext(rad, 'overview-income'), skrivet(manaden.incomeOre), manaden.month);
    assert.equal(celltext(rad, 'overview-expense'), skrivet(manaden.expenseOre), manaden.month);
    assert.equal(celltext(rad, 'overview-saving'), skrivet(manaden.savingOre), manaden.month);
    assert.equal(kvarcell(rad).textContent, skrivet(manaden.leftOre), manaden.month);
  }

  assert.equal(celltext(rader[4], 'overview-month'), monthLabel('2026-02'));
  assert.deepEqual(
    [
      celltext(rader[4], 'overview-income'),
      celltext(rader[4], 'overview-expense'),
      celltext(rader[4], 'overview-saving'),
      kvarcell(rader[4]).textContent
    ],
    ['\u2013', '\u2013', '\u2013', '\u2013']
  );

  assert.equal(kvarcell(rader[2]).className, 'overview-left left-negative');
  assert.equal(kvarcell(rader[4]).className, 'overview-left');
  assert.equal(kvarcell(rader[11]).className, 'overview-left left-positive');
});

test('(77) en andra hämtning ersätter tabellen och diagrammet i stället för att bygga på', async (t) => {
  const kortSerie = Object.freeze({
    status: 200,
    json: {
      months: [
        { month: '2026-08', incomeOre: 1000000, expenseOre: 0, savingOre: 0, leftOre: 1000000 },
        { month: '2026-09', incomeOre: 2000000, expenseOre: 0, savingOre: 0, leftOre: 2000000 }
      ],
      savedThisYear: 0
    }
  });
  const { dom } = await starta(t, ikoordningFor(OVERSIKTSVAG, [OVERSIKTSSVAR, kortSerie]));

  await oppnaOversikten(dom);
  assert.equal(dom.rader('overview-rows').length, 12);
  assert.equal(diagrammet(dom).staplar.length, 12);

  dom.falt('back-to-month').utlos('click');
  dom.falt('show-overview').utlos('click');
  await flush();

  assert.equal(dom.rader('overview-rows').length, 2);
  assert.equal(diagrammet(dom).staplar.length, 2);
  assert.equal(celltext(dom.rader('overview-rows')[0], 'overview-month'), monthLabel('2026-08'));
  assert.equal(dom.falt('overview-saved').textContent, formatSek(0));
});

test('(PU2) översiktens tabell har sina roller i index.html, så att den läses som en tabell också som block', async () => {
  const html = await fs.readFile(INDEX_PATH, 'utf8');
  const tabellen = html.slice(html.indexOf('id="overview-table-card"'), html.indexOf('id="comparison-card"'));
  assert.deepEqual([...tabellen.matchAll(/<(table|thead|tbody|tr|th)\b[^>]*role="([a-z]+)"/g)].map(([, tagg, roll]) => `${tagg} ${roll}`), [
    'table table', 'thead rowgroup', 'tr row', ...Array(5).fill('th columnheader'), 'tbody rowgroup'
  ]);
});

// (PU2): ARKITEKTUR.md, "Etapp 2: putsning efter bildgenomgången".
test('(PU2) snittet kvar räknas på månader med inkomster eller utgifter, och utan sådana visas ett streck', async (t) => {
  const manad = (month, incomeOre, expenseOre, savingOre) => ({ month, incomeOre, expenseOre, savingOre, leftOre: incomeOre - expenseOre - savingOre });
  const en = [manad('2026-07', 0, 0, 0), manad('2026-08', 0, 0, 50000), manad('2026-09', 0, 10001, 0)];
  const { dom } = await starta(t, ikoordningFor(OVERSIKTSVAG, [oversiktMed(en), oversiktMed(en.slice(0, 2))]));
  const lage = () => ['overview-average', 'overview-average-note', 'overview-best'].map((id) => dom.falt(id).textContent);
  await oppnaOversikten(dom);
  assert.deepEqual(lage(), ['\u2212100,01\u00a0kr', 'Snittet räknas på 1 månad med inkomster eller utgifter.', 'September 2026']);
  // En månad med bara sparande är inte tom.
  assert.deepEqual(dom.rader('overview-rows').map((rad) => kvarcell(rad).textContent), ['\u2013', '\u2212500,00\u00a0kr', '\u2212100,01\u00a0kr']);
  await oppnaOversikten(dom);
  assert.deepEqual(lage(), ['\u2013', '', '\u2013']);
});

// (TV2) och (TV3): Översikts diagram över inkomster, utgifter och sparande (ARKITEKTUR.md, "Etapp 6.1").
const FLODEN = Object.freeze([
  ['incomeOre', 'flow-bar-income', 'inkomster'], ['expenseOre', 'flow-bar-expense', 'utgifter'], ['savingOre', 'flow-bar-saving', 'sparande']
]);
const FLODESTEXT = 'Inget att visa än. Lägg till inkomster och utgifter så visas de här.';
const oversiktMed = (months) => Object.freeze({ status: 200, json: { months, savedThisYear: 0 } });

test('(TV2) diagrammet har tre staplar per månad med rätt klass, höjd och titel', async (t) => {
  // Olika belopp i alla fält. Höjderna är räknade för hand mot det största, 10 000 000,00 kr.
  const manader = OVERSIKTSMANADER.map(({ month }, i) => ({ month, incomeOre: 100000000 * (i + 1), expenseOre: 1000000 + i, savingOre: 200000000 + i, leftOre: 0 }));
  Object.assign(manader[11], { incomeOre: 1000000000, expenseOre: 1, savingOre: 0 });
  Object.assign(manader[10], { incomeOre: 250000000, expenseOre: 500000000, savingOre: 987500000 });
  const { dom } = await starta(t, planOversikt(oversiktMed(manader)));
  await oppnaOversikten(dom);

  const [svg, ...fler] = dom.falt('overview-flows').children;
  // Bilden har bara staplar, så den får bli lägre än sina mått utan att bli smalare.
  assert.equal(svg.getAttribute('preserveAspectRatio'), 'none');
  assert.deepEqual(fler.map(({ tagName, className }) => [tagName, className]), [['div', 'month-ticks']]);
  assert.equal(fler[0].getAttribute('aria-hidden'), 'true');
  assert.deepEqual([svg.namespace, svg.getAttribute('role'), svg.children[0].tagName, svg.children[0].textContent], ['http://www.w3.org/2000/svg', 'img', 'title', 'Inkomster, utgifter och sparande per månad']);
  assert.equal(dom.falt('overview-flows-key').hidden, false);
  const staplar = svg.children.filter(({ tagName }) => tagName === 'rect');
  assert.deepEqual(
    staplar.map((stapel) => [stapel.getAttribute('class'), stapel.children[0].textContent]),
    manader.flatMap((manad) => FLODEN.map(([falt, klass, ord]) => [klass, `${monthLabel(manad.month)}, ${ord}: ${formatSek(manad[falt])}`]))
  );
  const hojder = staplar.map((stapel) => Number(stapel.getAttribute('height')));
  assert.deepEqual([hojder.slice(0, 3), hojder.slice(30, 33), hojder.slice(33)], [[4, 1, 8], [10, 20, 40], [40, 1, 0]]);
  for (const [index, stapel] of staplar.entries()) {
    assert.equal(Number(stapel.getAttribute('y')) + hojder[index], 40, 'staplarna har inte en gemensam nollinje');
    if (index > 0) {
      const forra = staplar[index - 1];
      assert.ok(Number(stapel.getAttribute('x')) >= Number(forra.getAttribute('x')) + Number(forra.getAttribute('width')) - 1e-9, 'staplarna ligger över varandra');
    }
  }
  assert.ok(Number(staplar[35].getAttribute('x')) + Number(staplar[35].getAttribute('width')) <= 120);
  // Varje månad har sitt namn under båda diagrammen, och varannat döljs på en telefon.
  for (const rad of [fler[0], dom.falt('overview-chart-ticks')]) {
    assert.equal(rad.children.map(({ textContent }) => textContent).join(' '), 'Okt Nov Dec Jan Feb Mar Apr Maj Jun Jul Aug Sep');
    assert.deepEqual(rad.children.filter(({ className }) => className === 'month-tick').map(({ textContent }) => textContent), ['Nov', 'Jan', 'Mar', 'Maj', 'Jul', 'Sep']);
    assert.equal(rad.children.filter(({ className }) => className === 'month-tick month-tick-extra').length, 6);
  }
});

test('(TV3) utan belopp visas texten i stället för diagrammet och förklaringen, och den försvinner när det finns tal', async (t) => {
  const tomma = OVERSIKTSMANADER.map(({ month }) => ({ month, incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 }));
  const bara = tomma.with(3, { ...tomma[3], savingOre: 1 });
  const { dom } = await starta(t, ikoordningFor(OVERSIKTSVAG, [oversiktMed(tomma), oversiktMed(bara), oversiktMed([])]));
  const lage = () => [dom.falt('overview-flows').children.map(({ tagName, className, textContent }) => [tagName, className, textContent]), dom.falt('overview-flows-key').hidden];
  const TOMT = [[['p', 'empty-state', FLODESTEXT]], true];
  await oppnaOversikten(dom);
  assert.deepEqual(lage(), TOMT);
  await oppnaOversikten(dom);
  assert.deepEqual(lage(), [[['svg', '', ''], ['div', 'month-ticks', '']], false]);
  await oppnaOversikten(dom);
  assert.deepEqual(lage(), TOMT);
});

// (IN6): sidan som visas utan internet (ARKITEKTUR.md, "Etapp 6.2").
function medServiceWorker(t, serviceWorker) {
  const tidigare = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => Object.defineProperty(globalThis, 'navigator', tidigare));
  Object.defineProperty(globalThis, 'navigator', { value: { serviceWorker }, configurable: true });
}

test('(IN6) appen registrerar sw.js en gång, efter starten, och startar lika bra när det inte går', async (t) => {
  const registrerat = [];
  for (const [namn, serviceWorker, antal] of [
    ['det går', { register: async (...args) => { registrerat.push(args); } }, 1],
    ['det avvisas', { register: (...args) => { registrerat.push(args); return Promise.reject(new Error('nekad')); } }, 1],
    ['webbläsaren saknar det', undefined, 0]
  ]) {
    await t.test(namn, async (t2) => {
      registrerat.length = 0;
      medServiceWorker(t2, serviceWorker);
      const { dom } = await starta(t2, planOversikt());
      await flush();
      await ettMakrovarv();
      assert.deepEqual(registrerat, Array(antal).fill(['/sw.js']));
      assert.deepEqual([dom.falt('month-view').hidden, dom.falt('month-label').textContent, dom.falt('month-error').textContent], [false, 'September 2026', '']);
    });
  }
});

const BUDGETRADER = Object.freeze([
  Object.freeze({ category: 'housing', amountOre: 900000, spentOre: 930000, leftOre: -30000 }),
  Object.freeze({ category: 'transport', amountOre: 150000, spentOre: 42000, leftOre: 108000 }),
  Object.freeze({ category: 'subscription', amountOre: 40000, spentOre: 0, leftOre: 40000 })
]);

const BUDGETVAG = `/api/budget/${MANAD}`;

const BUDGET_LEFT_PREFIX = 'kvar ';

function budgetrader(dom) {
  return dom.rader('budget-list');
}

function budgetKvarcell(rad) {
  const cell = rad.children.find((barn) => barn.className.startsWith('budget-left'));
  assert.notEqual(cell, undefined, 'budgetraden saknar cellen Kvar');
  return cell;
}

function skickaBudgetformularet(dom) {
  let forhindrad = false;
  dom.falt('budget-form').utlos('submit', {
    preventDefault() {
      forhindrad = true;
    }
  });
  return forhindrad;
}

test('(78) budgetkortet visar kategorin, taket och vad som är kvar, en rad per satt tak', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([], NOLLOR, BUDGETRADER)));

  const rader = budgetrader(dom);
  assert.equal(rader.length, 3);

  assert.deepEqual(
    rader.map((rad) => celltext(rad, 'budget-category')),
    [kategorinamn('housing'), kategorinamn('transport'), kategorinamn('subscription')]
  );

  assert.deepEqual(
    rader.map((rad) => celltext(rad, 'budget-amount')),
    [formatSek(900000), formatSek(150000), formatSek(40000)]
  );

  assert.deepEqual(
    rader.map((rad) => budgetKvarcell(rad).textContent),
    [
      `${BUDGET_LEFT_PREFIX}${formatSek(-30000)}`,
      `${BUDGET_LEFT_PREFIX}${formatSek(108000)}`,
      `${BUDGET_LEFT_PREFIX}${formatSek(40000)}`
    ]
  );
});

test('(78) en kategori utan tak har ingen rad, och en månad utan tak visar inga rader', async (t) => {
  const svar = ikoordning([
    manadssvar([], NOLLOR, BUDGETRADER),
    manadssvar([], NOLLOR, [])
  ]);
  const { dom } = await starta(t, planInloggad(svar));

  assert.equal(budgetrader(dom).length, 3);
  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();
  assert.equal(budgetrader(dom).length, 0);
});

const BUDGETCELLER = Object.freeze(['budget-amount', 'budget-left']);

test('(78) app.js räknar aldrig fram budgetkortets tal själv', async () => {
  const kalla = await fs.readFile(APP_KALLA_PATH, 'utf8');

  for (const sats of kalla.split(';')) {
    const traffar = BUDGETCELLER.filter((namn) => sats.includes(namn));
    if (traffar.length === 0) {
      continue;
    }
    for (const forbjudet of ['reduce', 'for (', 'for(', '.map(']) {
      assert.equal(
        sats.includes(forbjudet),
        false,
        `satsen med ${traffar.join(', ')} innehåller ${forbjudet}: ${sats.trim()}`
      );
    }
  }

  for (const falt of ['amountOre', 'leftOre']) {
    assert.equal(
      kalla.includes(`line.${falt}`),
      true,
      `app.js läser inte line.${falt} ur svaret`
    );
  }
});

test('(79) ett överdraget tak får left-negative, ett med pengar kvar left-positive', async (t) => {
  const tak = (spentOre, leftOre) => [{ category: 'housing', amountOre: 900000, spentOre, leftOre }];
  const svar = ikoordning([
    manadssvar([], NOLLOR, tak(930000, -30000)),
    manadssvar([], NOLLOR, tak(100000, 800000)),
    manadssvar([], NOLLOR, tak(900000, 0))
  ]);
  const { dom } = await starta(t, planInloggad(svar));

  assert.equal(budgetKvarcell(budgetrader(dom)[0]).className, 'budget-left left-negative');
  assert.equal(
    budgetKvarcell(budgetrader(dom)[0]).textContent,
    `${BUDGET_LEFT_PREFIX}${formatSek(-30000)}`
  );

  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();
  assert.equal(budgetKvarcell(budgetrader(dom)[0]).className, 'budget-left left-positive');

  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();
  assert.equal(budgetKvarcell(budgetrader(dom)[0]).className, 'budget-left left-positive');
  assert.equal(
    budgetKvarcell(budgetrader(dom)[0]).textContent,
    `${BUDGET_LEFT_PREFIX}${formatSek(0)}`
  );
});

test('+ Nytt budgettak sparar taket med PUT och ritar om kortet ur en hämtning', async (t) => {
  const svar = ikoordning([
    manadssvar([], NOLLOR, []),
    manadssvar([], NOLLOR, BUDGETRADER)
  ]);
  const { dom, anrop } = await starta(
    t,
    planInloggad(svar, () => ({ status: 200, json: { budgets: BUDGETRADER } }))
  );

  assert.equal(dom.falt('budget-form').hidden, true);
  assert.equal(budgetrader(dom).length, 0);
  assert.equal(dom.falt('add-budget').utlos('click'), true);
  assert.equal(dom.falt('budget-form').hidden, false);

  dom.falt('budget-category').value = 'housing';
  dom.falt('budget-amount').value = '9000';
  assert.equal(skickaBudgetformularet(dom), true);
  await flush();

  assert.equal(anrop.length, 8);
  assert.equal(anrop[5].method, 'PUT');
  assert.equal(anrop[5].url, BUDGETVAG);
  assert.deepEqual(kropp(anrop[5]), { category: 'housing', amountSek: '9000' });

  assert.equal(anrop[6].method, 'GET');
  assert.equal(anrop[6].url, MANADSVAG);
  assert.equal(budgetrader(dom).length, 3);

  assert.equal(dom.falt('budget-form').hidden, true);
  assert.equal(dom.falt('budget-amount').value, '');
});

test('ett 400 från budgetvägen visar serverns text och lämnar formuläret öppet', async (t) => {
  const beloppstext = 'Beloppet måste vara större än 0 kr.';
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => ({
      status: 400,
      json: { error: beloppstext, fieldErrors: [{ field: 'amountSek', message: beloppstext }] }
    }))
  );

  dom.falt('add-budget').utlos('click');
  dom.falt('budget-category').value = 'housing';
  dom.falt('budget-amount').value = '0';
  skickaBudgetformularet(dom);
  await flush();

  assert.equal(dom.falt('budget-form-error').textContent, beloppstext);
  assert.equal(dom.falt('budget-form').hidden, false);
  assert.equal(dom.falt('budget-amount').value, '0');
  assert.equal(anrop.length, 6);
});

test('ett avvisat fetch vid en sparning av ett tak visar den allmänna texten', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => new Error('nätverket svarar inte'))
  );

  dom.falt('add-budget').utlos('click');
  dom.falt('budget-amount').value = '9000';
  skickaBudgetformularet(dom);
  await flush();

  assert.equal(dom.falt('budget-form-error').textContent, GENERAL_ERROR);
  assert.equal(dom.falt('budget-form').hidden, false);
});

test('Avbryt i budgetformuläret stänger det utan att skicka något anrop', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([])));

  dom.falt('add-budget').utlos('click');
  dom.falt('budget-amount').value = '9000';
  assert.equal(dom.falt('budget-cancel').utlos('click'), true);

  assert.equal(dom.falt('budget-form').hidden, true);
  assert.equal(dom.falt('budget-amount').value, '');
  assert.equal(anrop.length, 5);
});

test('budgetknappen är låst tills svaret kommit, så att två snabba klick inte ger två tak', async (t) => {
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null)
  );

  dom.falt('add-budget').utlos('click');
  dom.falt('budget-category').value = 'housing';
  dom.falt('budget-amount').value = '9000';
  skickaBudgetformularet(dom);
  await flush();

  assert.equal(anrop.length, 6);
  assert.equal(dom.falt('budget-submit').disabled, true);
  skickaBudgetformularet(dom);
  await flush();
  assert.equal(anrop.length, 6);

  anrop[5].svara({ status: 200, json: { budgets: [] } });
  await flush();
  assert.equal(dom.falt('budget-submit').disabled, false);
});

test('(80) kryssrutan Återkommande döljer Datum och Kommentar och visar dem igen', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([])));

  assert.equal(dom.falt('add-variable').utlos('click'), true);
  assert.equal(dom.falt('single-fields').hidden, false);
  assert.equal(dom.falt('recurring-fields').hidden, true);

  kryssaAterkommande(dom, true);
  assert.equal(dom.falt('single-fields').hidden, true);
  assert.equal(dom.falt('recurring-fields').hidden, false);

  kryssaAterkommande(dom, false);
  assert.equal(dom.falt('single-fields').hidden, false);
  assert.equal(dom.falt('recurring-fields').hidden, true);
});

test('(80) läget Bara månaden döljer också Datum och Kommentar', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([mallpost()])));

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  valen(dom.poster('expense')[0])[1].utlos('click');
  assert.equal(dom.falt('single-fields').hidden, true);

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  valen(dom.poster('expense')[0])[0].utlos('click');
  assert.equal(dom.falt('item-recurring').checked, false);
  assert.equal(dom.falt('single-fields').hidden, true);

  assert.equal(dom.falt('item-cancel').utlos('click'), true);
  assert.equal(dom.falt('single-fields').hidden, false);
});

test('Datum och Kommentar fylls i av Ändra och skickas med posten', async (t) => {
  const kvitto = post('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'expense', 'Bio', 19950, 'subscription', {
    occurredOn: '2026-09-04',
    note: 'Kvittot ligger i lådan'
  });
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([kvitto]), () => ({ status: 200, json: { item: kvitto } }))
  );

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  assert.equal(dom.falt('item-occurred-on').value, '2026-09-04');
  assert.equal(dom.falt('item-note').value, 'Kvittot ligger i lådan');

  dom.falt('item-note').value = 'Kvittot är bortkastat';
  skickaFormularet(dom);
  await flush();

  assert.equal(anrop[5].method, 'PUT');
  assert.deepEqual(kropp(anrop[5]), {
    kind: 'expense',
    name: 'Bio',
    amountSek: '199.5',
    category: 'subscription',
    occurredOn: '2026-09-04',
    note: 'Kvittot är bortkastat',
    isBill: false,
    remindDays: '3',
    billReference: ''
  });
});

test('en post utan de två fälten ger tomma fält, aldrig strängen null eller undefined', async (t) => {
  const utan = post('ffffffff-ffff-4fff-8fff-ffffffffffff', 'expense', 'Bio', 19950, 'subscription', {
    occurredOn: null,
    note: null
  });
  const { dom } = await starta(t, planInloggad(() => manadssvar([utan])));

  dom.falt('item-occurred-on').value = '2026-09-04';
  dom.falt('item-note').value = 'står kvar';
  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  assert.equal(dom.falt('item-occurred-on').value, '');
  assert.equal(dom.falt('item-note').value, '');
});

test('ett 400 med fältfel på Datum och Kommentar visas vid de två fälten', async (t) => {
  const datumtext = 'Datum måste vara ett giltigt datum på formen ÅÅÅÅ-MM-DD, eller lämnas tomt.';
  const kommentarstext = 'Kommentaren får vara högst 200 tecken.';
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => ({
      status: 400,
      json: {
        error: datumtext,
        fieldErrors: [
          { field: 'occurredOn', message: datumtext },
          { field: 'note', message: kommentarstext }
        ]
      }
    }))
  );

  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom);
  dom.falt('item-occurred-on').value = '2026-02-30';
  skickaFormularet(dom);
  await flush();

  assert.equal(dom.faltfel('occurredOn'), datumtext);
  assert.equal(dom.faltfel('note'), kommentarstext);
  assert.equal(dom.falt('item-form-error').textContent, '');
  assert.equal(dom.falt('item-form-card').hidden, false);
});

test('en mall skickas utan Datum och Kommentar, också när fälten har värden', async (t) => {
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => ({ status: 201, json: { template: {} } }))
  );

  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom);
  dom.falt('item-occurred-on').value = '2026-09-04';
  dom.falt('item-note').value = 'ska inte med';
  kryssaAterkommande(dom, true);
  dom.falt('item-interval').value = 'monthly';
  skickaFormularet(dom);
  await flush();

  assert.equal(anrop[5].url, `/api/mallar/${MANAD}`);
  assert.deepEqual(kropp(anrop[5]), {
    kind: 'expense',
    name: 'Hyra',
    amountSek: '1234,50',
    category: 'housing',
    interval: 'monthly',
    toMonth: '',
    bindingUntil: '',
    isBill: false,
    remindDays: '3',
    billReference: '',
    dueDate: ''
  });
});

// En förekomst i svaret från GET /api/rakningar/<dag>, i formen ur upcomingBills
// regel 3 (ARKITEKTUR.md del 13, spec 9). id är förekomstens nyckel:
// series:<seriesId>:<månad> eller item:<id>.
function rakning(id, name, amountOre, dueDate, daysUntil, status, extra = {}) {
  const [sort, nyckel, manad] = id.split(':');
  return {
    id,
    seriesId: sort === 'series' ? nyckel : null,
    itemId: sort === 'item' ? nyckel : null,
    month: manad ?? dueDate.slice(0, 7),
    name,
    amountOre,
    category: 'other_fixed',
    dueDate,
    originalDueOn: null,
    remindDays: 3,
    billReference: null,
    paidAt: null,
    daysUntil,
    status,
    ...extra
  };
}

function rakningssvar(bills, reminders = []) {
  return { status: 200, json: { bills, reminders } };
}

function rakningsrader(dom) {
  return dom.rader('bill-list');
}

function statusklass(rad) {
  const klasser = rad.className.split(' ');
  assert.deepEqual(klasser.slice(0, 2), ['item', 'bill'], 'raden saknar layoutklasserna');
  return klasser[2];
}

const EL_SERIE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const HYRA_SERIE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TAND_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const FORFALLEN_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const HYRA_NYCKEL = `series:${HYRA_SERIE}:${MANAD}`;
const TAND_NYCKEL = `item:${TAND_ID}`;
const INGA_OBETALDA = 'Inga obetalda räkningar.';
const RAKNINGSKORTETS_CELLER = Object.freeze(['bill-category', 'bill-name', 'bill-amount', 'bill-due-date', 'bill-days']);

// En plan för testerna av räkningarna: vägarna för in- och utloggning svarar 204,
// översikten svarar med OVERSIKTSSVAR, och listan och månaden besvaras av sina
// egna funktioner.
function planRakningar({ manad = () => manadssvar([]), rakningar = () => RAKNINGAR_TOM, ovrigt = () => null } = {}) {
  return (anropet, index) => {
    if (anropet.url === '/api/mig') {
      return MIG_200;
    }
    if (anropet.url === '/api/auth/logga-ut' || anropet.url === '/api/auth/logga-in') {
      return { status: 204 };
    }
    if (anropet.method === 'GET' && anropet.url.startsWith(RAKNINGSVAG_PREFIX)) {
      return rakningar(anropet, index);
    }
    if (anropet.method === 'GET' && anropet.url.startsWith(SPARMALSVAG_PREFIX)) {
      return SPARMAL_TOM;
    }
    if (anropet.method === 'GET' && anropet.url.startsWith(RAPPORTVAG_PREFIX)) {
      return RAPPORT_TOM;
    }
    if (anropet.method === 'GET' && anropet.url.startsWith('/api/oversikt/')) {
      return OVERSIKTSSVAR;
    }
    if (anropet.method === 'GET') {
      return manad(anropet, index);
    }
    return ovrigt(anropet, index);
  };
}

async function loggaUtOchIn(dom) {
  dom.falt('log-out').utlos('click');
  await flush();
  dom.falt('login-email').value = 'berit@example.se';
  dom.falt('login-password').value = 'ett-langt-losenord';
  dom.falt('login-form').utlos('submit', { preventDefault() {} });
  await flush();
}

function rakningsanrop(anrop) {
  return anrop.filter((anropet) => anropet.method === 'GET' && anropet.url.startsWith(RAKNINGSVAG_PREFIX));
}

const INDEX_KALLA_PATH = fileURLToPath(new URL('../src/web/index.html', import.meta.url));

async function indexrader() {
  const html = await fs.readFile(INDEX_KALLA_PATH, 'utf8');
  return html.split(/\r?\n/).map((rad) => rad.trim());
}

// Kräver att blockets rader står i följd i index.html och ger raden där det börjar.
function blocketStar(rader, blocket) {
  const forsta = blocket[0];
  for (let i = 0; i < rader.length; i += 1) {
    if (rader[i] === forsta && blocket.every((rad, j) => rader[i + j] === rad)) {
      return i;
    }
  }
  assert.fail(`index.html saknar blocket som börjar med ${forsta}`);
}

const RAKNINGSFALTEN_HTML = Object.freeze([
  '<div class="field field-checkbox" id="bill-field" hidden>',
  '<label for="item-is-bill">',
  '<input id="item-is-bill" name="isBill" type="checkbox" />',
  'Räkning',
  '</label>',
  '<p class="field-error" id="error-isBill" role="alert"></p>',
  '</div>',
  '',
  '<div id="bill-fields" hidden>',
  '<div class="field" id="due-date-field" hidden>',
  '<label for="item-due-date">Första förfallodag</label>',
  '<input id="item-due-date" name="dueDate" type="date" autocomplete="off" />',
  '<p class="field-error" id="error-dueDate" role="alert"></p>',
  '</div>',
  '<div class="field">',
  '<label for="item-remind-days">Påminn mig</label>',
  '<input id="item-remind-days" name="remindDays" type="number" step="1" autocomplete="off" />',
  '<span class="field-unit">dagar innan</span>',
  '<p class="field-error" id="error-remindDays" role="alert"></p>',
  '</div>',
  '<div class="field">',
  '<label for="item-bill-reference">OCR-nummer eller bankgiro (valfritt)</label>',
  '<input id="item-bill-reference" name="billReference" type="text" autocomplete="off" />',
  '<p class="field-error" id="error-billReference" role="alert"></p>',
  '</div>',
  '</div>'
]);

const RAKNINGSKORTET_HTML = Object.freeze([
  '<section class="card" id="bill-card">',
  '<h3>Kommande räkningar</h3>',
  '<button type="button" class="add" id="add-bill">+ Ny räkning</button>',
  '<ul id="bill-list" class="item-list"></ul>',
  '<p class="empty-state" id="bill-empty"></p>',
  '</section>'
]);

const PAMINNELSEN_HTML = Object.freeze([
  '<div class="card reminder" id="reminder-card" role="status" hidden>',
  '<p class="reminder-text" id="reminder-text"></p>',
  '<button type="button" class="secondary" id="reminder-close">Stäng</button>',
  '</div>'
]);

const MARKERINGEN_HTML = Object.freeze([
  '<div class="card overview-bills" id="overview-bills" role="status" hidden>',
  '<p class="overview-bills-text" id="overview-bills-text"></p>',
  '</div>'
]);

test('(RG1) uppmärkningen för räkningsfälten, kortet, påminnelsen och etiketten står ordagrant i index.html', async () => {
  const rader = await indexrader();
  const falten = blocketStar(rader, RAKNINGSFALTEN_HTML);
  const aterkommande = rader.indexOf('<div id="recurring-fields" hidden>');
  const formularfel = rader.indexOf('<p class="form-error" id="item-form-error" role="alert"></p>');
  assert.equal(aterkommande !== -1 && aterkommande < falten, true, 'räkningsfälten står inte efter #recurring-fields');
  assert.equal(falten < formularfel, true, 'räkningsfälten står inte före #item-form-error');
  blocketStar(rader, RAKNINGSKORTET_HTML);
  const notiskortet = rader.indexOf('<div class="card notice" id="notice-card" role="status" hidden>');
  const paminnelsen = blocketStar(rader, PAMINNELSEN_HTML);
  assert.equal(rader[notiskortet + 4], '', 'notiskortet slutar inte där testet väntar');
  assert.equal(paminnelsen, notiskortet + 5, 'påminnelsen står inte direkt efter #notice-card');
  assert.equal(
    rader.includes('<label for="item-occurred-on" id="item-occurred-on-label">Datum (valfritt)</label>'),
    true
  );

  const html = await fs.readFile(INDEX_KALLA_PATH, 'utf8');
  const kalla = await fs.readFile(APP_KALLA_PATH, 'utf8');
  assert.equal(html.includes('bill-form'), false);
  assert.equal(kalla.includes('bill-form'), false);
});

test('(RG2) räkningsfälten syns bara för en utgift utanför Bara månaden, och etiketten följer växeln', async (t) => {
  const engangsutgift = post(TAND_ID, 'expense', 'Tandläkare', 95000, 'health', { occurredOn: '2026-09-20', note: null });
  const engangsinkomst = post(FORFALLEN_ID, 'income', 'Lön', 3000000, 'salary', { occurredOn: '2026-09-25', note: null });
  const mall = mallpost({ isBill: true, remindDays: 5, billReference: null, startDate: '2026-09-01', paidAt: null, originalDueOn: null });
  const { dom } = await starta(t, planRakningar({ manad: () => manadssvar([engangsinkomst, engangsutgift, mall]) }));

  const synligt = () => [
    dom.falt('bill-field').hidden,
    dom.falt('bill-fields').hidden,
    dom.falt('due-date-field').hidden,
    dom.falt('item-occurred-on-label').textContent
  ];

  for (const typ of ['income', 'savings']) {
    dom.falt(`add-${typ}`).utlos('click');
    assert.deepEqual(synligt(), [true, true, true, 'Datum (valfritt)'], `ny ${typ}`);
  }

  dom.falt('add-variable').utlos('click');
  assert.deepEqual(synligt(), [false, true, true, 'Datum (valfritt)'], 'ny utgift');
  dom.falt('item-is-bill').checked = true;
  assert.equal(dom.falt('item-is-bill').utlos('change'), true);
  assert.deepEqual(synligt(), [false, false, true, 'Förfallodag'], 'växeln på');
  kryssaAterkommande(dom, true);
  assert.deepEqual(synligt(), [false, false, false, 'Datum (valfritt)'], 'växeln på och Återkommande');
  kryssaAterkommande(dom, false);
  assert.deepEqual(synligt(), [false, false, true, 'Förfallodag'], 'Återkommande av igen');
  dom.falt('item-is-bill').checked = false;
  dom.falt('item-is-bill').utlos('change');
  assert.deepEqual(synligt(), [false, true, true, 'Datum (valfritt)'], 'växeln av igen');
  kryssaAterkommande(dom, true);
  assert.deepEqual(synligt(), [false, true, true, 'Datum (valfritt)'], 'Återkommande utan växeln');
  kryssaAterkommande(dom, false);

  knapp(dom.poster('income')[0], 'edit').utlos('click');
  assert.deepEqual(synligt(), [true, true, true, 'Datum (valfritt)'], 'Ändra på en inkomst');
  knapp(dom.poster('expense')[1], 'edit').utlos('click');
  assert.deepEqual(synligt(), [false, true, true, 'Datum (valfritt)'], 'Ändra på en engångsutgift');

  const mallrad = dom.poster('expense')[0];
  knapp(mallrad, 'edit').utlos('click');
  valen(mallrad)[0].utlos('click');
  assert.deepEqual(synligt(), [true, true, true, 'Datum (valfritt)'], 'Bara månaden');
  knapp(mallrad, 'edit').utlos('click');
  valen(mallrad)[1].utlos('click');
  assert.deepEqual(synligt(), [false, false, false, 'Datum (valfritt)'], 'Från och med månaden på en mall som är räkning');
});

test('(RG3) en ny engångsräkning sparas i den månad den förfaller, och bara med växeln på och ett giltigt datum', async (t) => {
  const { dom, anrop } = await starta(t, planRakningar({ ovrigt: () => null }));

  const skicka = (isBill, occurredOn) => {
    const fore = anrop.length;
    dom.falt('add-variable').utlos('click');
    fyllFormularet(dom, { name: 'Tandläkare', amountSek: '950', category: 'health' });
    dom.falt('item-occurred-on').value = occurredOn;
    dom.falt('item-is-bill').checked = isBill;
    dom.falt('item-is-bill').utlos('change');
    dom.falt('item-remind-days').value = '7';
    dom.falt('item-bill-reference').value = 'OCR 9';
    skickaFormularet(dom);
    assert.equal(anrop.length, fore + 1, 'formuläret skickade inget anrop');
    const anropet = anrop.at(-1);
    anropet.svara({ status: 400, json: { error: 'x' } });
    return anropet;
  };

  const rakningen = skicka(true, '2026-10-05');
  assert.equal(rakningen.method, 'POST');
  assert.equal(rakningen.url, '/api/manad/2026-10');
  assert.deepEqual(kropp(rakningen), {
    kind: 'expense',
    name: 'Tandläkare',
    amountSek: '950',
    category: 'health',
    occurredOn: '2026-10-05',
    note: '',
    isBill: true,
    remindDays: '7',
    billReference: 'OCR 9'
  });
  await flush();
  assert.equal(skicka(false, '2026-10-05').url, MANADSVAG, 'utan växeln sparas posten i månaden i vyn');
  await flush();
  assert.equal(skicka(true, '2026-10-32').url, MANADSVAG, 'ett ogiltigt datum ger månaden i vyn');
  await flush();
});

test('(RG3) en ny mall med växeln på skickar dueDate', async (t) => {
  const { dom, anrop } = await starta(t, planRakningar());

  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom, { name: 'Bredband', amountSek: '399', category: 'internet' });
  dom.falt('item-is-bill').checked = true;
  dom.falt('item-is-bill').utlos('change');
  kryssaAterkommande(dom, true);
  dom.falt('item-interval').value = 'monthly';
  dom.falt('item-due-date').value = '2026-10-31';
  skickaFormularet(dom);
  await flush();

  assert.equal(anrop[5].method, 'POST');
  assert.equal(anrop[5].url, `/api/mallar/${MANAD}`);
  assert.deepEqual(kropp(anrop[5]), {
    kind: 'expense',
    name: 'Bredband',
    amountSek: '399',
    category: 'internet',
    interval: 'monthly',
    toMonth: '',
    bindingUntil: '',
    isBill: true,
    remindDays: '3',
    billReference: '',
    dueDate: '2026-10-31'
  });
});

test('(RG3) Ändra på en räkning fyller fälten ur posten, med startDate för en räkning med dagen 31 i februari', async (t) => {
  const februari = '2027-02';
  const mall = mallpost({
    dueDate: '2027-02-28',
    startDate: '2027-01-31',
    isBill: true,
    remindDays: 10,
    billReference: 'OCR 9',
    paidAt: null,
    originalDueOn: null
  });
  const { dom, anrop } = await starta(t, planRakningar({ manad: () => manadssvar([mall]) }), '2027-02-10');

  const rad = dom.poster('expense')[0];
  knapp(rad, 'edit').utlos('click');
  valen(rad)[1].utlos('click');

  assert.equal(dom.falt('item-is-bill').checked, true);
  assert.equal(dom.falt('bill-fields').hidden, false);
  assert.equal(dom.falt('due-date-field').hidden, false);
  assert.equal(dom.falt('item-due-date').value, '2027-01-31');
  assert.equal(dom.falt('item-remind-days').value, '10');
  assert.equal(dom.falt('item-bill-reference').value, 'OCR 9');

  skickaFormularet(dom);
  await flush();
  assert.equal(anrop[5].url, `/api/mallar/${SERIE_ID}/${februari}`);
  assert.deepEqual(
    [kropp(anrop[5]).isBill, kropp(anrop[5]).remindDays, kropp(anrop[5]).billReference, kropp(anrop[5]).dueDate],
    [true, '10', 'OCR 9', '2027-01-31']
  );
});

// Postens rad i månadsvyn för en räkning (spec 9, "Postens rad i månadsvyn").
function rakningspost(id, name, dueDate, extra = {}) {
  return post(id, 'expense', name, 50000, 'electricity', {
    dueDate,
    occurredOn: dueDate,
    note: null,
    isBill: true,
    remindDays: 3,
    billReference: null,
    paidAt: null,
    originalDueOn: null,
    startDate: null,
    ...extra
  });
}

const RADENS_RAKNINGAR = Object.freeze([
  rakningspost('11111111-0000-4000-8000-000000000001', 'Betald mall', '2026-09-05', {
    recurring: true,
    seriesId: EL_SERIE,
    interval: 'monthly',
    startDate: '2026-01-05',
    paidAt: '2026-09-04T10:00:00.000Z'
  }),
  rakningspost('11111111-0000-4000-8000-000000000002', 'Förfallen post', '2026-09-10'),
  rakningspost('11111111-0000-4000-8000-000000000003', 'Påminnelse', '2026-09-18'),
  rakningspost('11111111-0000-4000-8000-000000000004', 'Kommande mall', '2026-09-28', {
    recurring: true,
    seriesId: HYRA_SERIE,
    interval: 'monthly',
    startDate: '2026-01-28'
  }),
  rakningspost(FORFALLEN_ID, 'Hoppad månad', '2026-08-12', { originalDueOn: '2026-08-12', occurredOn: '2026-09-01' })
]);

test('(RG4) postens rad har statusen med hela taggen och knappen bara när posten inte är betald', async (t) => {
  const { dom } = await starta(t, planRakningar({ manad: () => manadssvar(RADENS_RAKNINGAR) }));

  const rader = dom.poster('expense');
  const status = (rad) => rad.children.find((barn) => barn.className.startsWith('bill-status'));
  const forvantat = [
    ['<span class="bill-status bill-status-betald">', 'Betald', false],
    ['<span class="bill-status bill-status-forfallen">', overdueSinceText('2026-09-10', FRYST_IDAG), true],
    ['<span class="bill-status bill-status-obetald">', 'Obetald', true],
    ['<span class="bill-status bill-status-obetald">', 'Obetald', true],
    ['<span class="bill-status bill-status-forfallen">', overdueSinceText('2026-08-12', FRYST_IDAG), true]
  ];
  assert.equal(rader.length, forvantat.length);
  for (const [index, [tagg, text, harKnapp]] of forvantat.entries()) {
    const rad = rader[index];
    assert.equal(oppningstagg(status(rad)), tagg, `rad ${index}`);
    assert.equal(status(rad).textContent, text, `rad ${index}`);
    // Märket för en återkommande post hör till beloppet och står före statusen.
    const klasser = rad.children.map((barn) => barn.className).filter((klass) => klass !== 'item-recurring');
    const belopp = klasser.indexOf('item-amount');
    assert.equal(klasser[belopp + 1], status(rad).className, `statusen står direkt efter beloppet, rad ${index}`);
    const betala = rad.children.find((barn) => barn.className === 'bill-mark-paid');
    assert.equal(betala !== undefined, harKnapp, `rad ${index}`);
    if (harKnapp) {
      assert.equal(klasser[belopp + 2], 'bill-mark-paid');
      assert.equal(oppningstagg(betala), `<button type="button" class="bill-mark-paid" aria-label="Markera som betald: ${celltext(rad, 'item-name')}">`);
      assert.equal(betala.textContent, BILL_PAID_LABEL);
    }
  }
  assert.equal(overdueSinceText('2026-08-12', FRYST_IDAG), 'Förföll 12 aug');

  const forfallen = rader[4].children.map((barn) => barn.className);
  assert.equal(forfallen.includes('edit'), false, 'en förfallen förekomst har ingen knapp Ändra');
  assert.equal(forfallen.includes('remove'), true);
  assert.equal(rader[1].children.some((barn) => barn.className === 'edit'), true, 'en vanlig engångspost har Ändra');
});

test('(RG4) Markera som betald på postens rad skickar förekomstens nyckel och hämtar om månaden och listan', async (t) => {
  const oktober = '2026-10';
  const { dom, anrop } = await starta(
    t,
    planRakningar({ manad: () => manadssvar(RADENS_RAKNINGAR), ovrigt: () => ({ status: 204 }) })
  );

  dom.falt('month-next').utlos('click');
  await flush();
  const forst = anrop.length;
  knapp(dom.poster('expense')[3], 'bill-mark-paid').utlos('click');
  await flush();
  assert.equal(anrop[forst].method, 'POST');
  assert.equal(anrop[forst].url, `/api/rakningar/series:${HYRA_SERIE}:${oktober}/betald`);
  assert.equal(anrop[forst + 1].method, 'GET');
  assert.equal(anrop[forst + 1].url, `/api/manad/${oktober}`);
  assert.equal(anrop[forst + 2].url, RAKNINGSVAG);

  knapp(dom.poster('expense')[1], 'bill-mark-paid').utlos('click');
  await flush();
  assert.equal(anrop[forst + 3].url, '/api/rakningar/item:11111111-0000-4000-8000-000000000002/betald');
  assert.equal(anrop[forst + 4].url, `/api/manad/${oktober}`);
  assert.equal(anrop[forst + 5].url, RAKNINGSVAG);
});

// Kortets testdata: olika förfallodagar, en förfallen obetald, en förfallen
// förekomst för en hoppad månad med electricity och ett original_due_on som
// skiljer sig från månadens förfallodag (2026-09-28), och en framtida.
const KORTETS_RAKNINGAR = Object.freeze([
  rakning(`item:${FORFALLEN_ID}`, 'El', 52000, '2026-07-14', -64, 'forfallen', {
    month: MANAD,
    category: 'electricity',
    originalDueOn: '2026-07-14'
  }),
  rakning(HYRA_NYCKEL, 'Hyra', 1250000, '2026-09-01', -15, 'forfallen', { category: 'housing', billReference: 'OCR 123' }),
  rakning(TAND_NYCKEL, 'Tandläkare', 95000, '2026-09-18', 2, 'paminnelse', { category: 'health', remindDays: 5, billReference: '5050-1055' }),
  rakning(`series:${EL_SERIE}:2026-10`, 'Bredband', 39900, '2026-10-28', 42, 'kommande', { category: 'internet' })
]);

test('(RG5) kortet har en rad per förekomst med cellerna i ordning och hela taggar', async (t) => {
  const { dom } = await starta(t, planRakningar({ rakningar: () => rakningssvar(KORTETS_RAKNINGAR) }));

  const rader = rakningsrader(dom);
  assert.equal(rader.length, 4);
  const forvantat = [
    ['forfallen', 'El', '2026-07-14', overdueSinceText('2026-07-14', FRYST_IDAG), null],
    ['forfallen', 'Hyra', '2026-09-01', overdueSinceText('2026-09-01', FRYST_IDAG), 'OCR-nummer eller bankgiro: OCR 123'],
    ['paminnelse', 'Tandläkare', '2026-09-18', 'Förfaller om 2 dagar', 'OCR-nummer eller bankgiro: 5050-1055'],
    ['kommande', 'Bredband', '2026-10-28', 'Förfaller om 42 dagar', null]
  ];
  for (const [index, [status, name, dueDate, dagar, referens]] of forvantat.entries()) {
    const rad = rader[index];
    const bill = KORTETS_RAKNINGAR[index];
    assert.equal(oppningstagg(rad), `<li class="item bill bill-${status}">`);
    const klasser = rad.children.map((barn) => barn.className);
    const celler = referens === null ? [...RAKNINGSKORTETS_CELLER, 'bill-paid'] : [...RAKNINGSKORTETS_CELLER, 'bill-reference', 'bill-paid'];
    assert.deepEqual(klasser, celler, `rad ${index}`);
    assert.equal(oppningstagg(rad.children[0]), '<span class="bill-category">');
    assert.equal(celltext(rad, 'bill-category'), kategorinamn(bill.category));
    assert.equal(celltext(rad, 'bill-name'), name);
    assert.equal(oppningstagg(rad.children[1]), '<span class="bill-name">');
    assert.equal(celltext(rad, 'bill-amount'), formatSek(bill.amountOre));
    assert.equal(celltext(rad, 'bill-due-date'), dueDate);
    assert.equal(celltext(rad, 'bill-days'), dagar);
    assert.equal(oppningstagg(rad.children[4]), '<span class="bill-days">');
    if (referens !== null) {
      assert.equal(celltext(rad, 'bill-reference'), referens);
      assert.equal(oppningstagg(rad.children[5]), '<span class="bill-reference">');
      // (PU7): numret står för sig, så att det flyttas helt till nästa rad.
      assert.deepEqual(rad.children[5].children.map((del) => [del.className, del.textContent]), [['bill-reference-label', 'OCR-nummer eller bankgiro: '], ['bill-reference-number', bill.billReference]]);
    }
    const betala = knapp(rad, 'bill-paid');
    assert.equal(oppningstagg(betala), `<button type="button" class="bill-paid" aria-label="Markera som betald: ${celltext(rad, 'bill-name')}, ${celltext(rad, 'bill-due-date')}">`);
    assert.equal(betala.textContent, BILL_PAID_LABEL);
  }
  assert.equal(overdueSinceText('2026-07-14', FRYST_IDAG), 'Förföll 14 jul');
  assert.equal(dom.falt('bill-empty').textContent, '');
});


test('(RG5) kortets tillstånd: en lista, en tom lista, en pågående hämtning, ett avvisat fetch och ett 500', async (t) => {
  const SERVERTEXT = 'Det gick inte att läsa dina uppgifter. Försök igen.';
  const [el, hyra, tand, bredband] = KORTETS_RAKNINGAR;
  const svar = [
    rakningssvar(KORTETS_RAKNINGAR),
    rakningssvar([bredband]),
    rakningssvar([]),
    rakningssvar([hyra, tand]),
    null,
    new Error('nätverket svarar inte'),
    rakningssvar([]),
    new Error('nätverket svarar inte'),
    rakningssvar([hyra]),
    { status: 500, json: { error: SERVERTEXT } },
    rakningssvar([]),
    { status: 500, json: { error: SERVERTEXT } }
  ];
  let nasta = 0;
  const radpost = rakningspost(TAND_ID, 'Påminnelse', '2026-09-18');
  const { dom, anrop } = await starta(
    t,
    planRakningar({
      manad: () => manadssvar([radpost]),
      rakningar: () => svar[nasta++],
      ovrigt: () => ({ status: 204 })
    })
  );
  const namn = () => rakningsrader(dom).map((rad) => celltext(rad, 'bill-name'));
  const tom = () => dom.falt('bill-empty').textContent;
  const omhamta = async () => {
    knapp(dom.poster('expense')[0], 'bill-mark-paid').utlos('click');
    await flush();
  };

  assert.deepEqual([namn(), tom()], [[el.name, hyra.name, tand.name, bredband.name], '']);
  await omhamta();
  assert.deepEqual([namn(), tom()], [[bredband.name], ''], 'en kortare lista ersätter den längre');
  await omhamta();
  assert.deepEqual([namn(), tom()], [[], INGA_OBETALDA], '200 utan förekomster');
  await omhamta();
  assert.deepEqual([namn(), tom()], [[hyra.name, tand.name], ''], 'en lista efter en tom lista tömmer tomtexten');

  dom.falt('month-error').textContent = 'TIDIGARE';
  await omhamta();
  const pagaende = rakningsanrop(anrop).at(-1);
  assert.deepEqual([namn(), tom()], [[hyra.name, tand.name], ''], 'hämtningen pågår');
  pagaende.svara(rakningssvar([tand]));
  await flush();
  assert.deepEqual([namn(), tom()], [[tand.name], '']);

  await omhamta();
  assert.deepEqual([namn(), tom()], [[], ''], 'fetch avvisas efter en lista');
  assert.equal(dom.falt('month-error').textContent, GENERAL_ERROR);
  await omhamta();
  assert.deepEqual([namn(), tom()], [[], INGA_OBETALDA]);
  await omhamta();
  assert.deepEqual([namn(), tom()], [[], ''], 'fetch avvisas efter en tom lista');

  await omhamta();
  assert.deepEqual([namn(), tom()], [[hyra.name], '']);
  await omhamta();
  assert.deepEqual([namn(), tom()], [[], ''], '500 efter en lista');
  assert.equal(dom.falt('month-error').textContent, SERVERTEXT);
  await omhamta();
  assert.deepEqual([namn(), tom()], [[], INGA_OBETALDA]);
  await omhamta();
  assert.deepEqual([namn(), tom()], [[], ''], '500 efter en tom lista');
  assert.equal(nasta, svar.length);
});

test('(RG5) ett 401 när listan hämtas om visar inloggningsvyn', async (t) => {
  const svar = [rakningssvar(KORTETS_RAKNINGAR), MIG_401];
  let nasta = 0;
  const { dom } = await starta(
    t,
    planRakningar({ rakningar: () => svar[nasta++], ovrigt: () => ({ status: 204 }) })
  );
  knapp(rakningsrader(dom)[0], 'bill-paid').utlos('click');
  await flush();
  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
});

test('(RG5) kontobytet tömmer kortets lista och tomtext', async (t) => {
  for (const [namn, svaret, rader, tomtext] of [
    ['en lista', rakningssvar(KORTETS_RAKNINGAR), 4, ''],
    ['en tom lista', rakningssvar([]), 0, INGA_OBETALDA]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom } = await starta(t2, planRakningar({ rakningar: (_anropet, index) => (index === 2 ? svaret : null) }));
      assert.deepEqual([rakningsrader(dom).length, dom.falt('bill-empty').textContent], [rader, tomtext]);
      dom.falt('log-out').utlos('click');
      await flush();
      assert.equal(dom.falt('login-view').hidden, false);
      assert.deepEqual([rakningsrader(dom).length, dom.falt('bill-empty').textContent], [0, '']);
    });
  }
});

test('(RG3) växeln skickas som false när #bill-field är dold, också om posten säger isBill', async (t) => {
  const inkomst = post(FORFALLEN_ID, 'income', 'Lön', 3000000, 'salary', {
    occurredOn: '2026-09-25',
    note: null,
    dueDate: '2026-09-25',
    isBill: true,
    remindDays: 4,
    billReference: null,
    paidAt: null
  });
  const { dom, anrop } = await starta(t, planRakningar({ manad: () => manadssvar([inkomst]) }));
  knapp(dom.poster('income')[0], 'edit').utlos('click');
  assert.equal(dom.falt('bill-field').hidden, true);
  assert.equal(dom.falt('item-is-bill').checked, true);
  skickaFormularet(dom);
  await flush();
  assert.equal(anrop[5].method, 'PUT');
  assert.equal(kropp(anrop[5]).isBill, false);
  assert.equal(kropp(anrop[5]).remindDays, '4');
});

test('(RG6) + Ny räkning öppnar formuläret för en utgift med växeln på', async (t) => {
  const { dom, anrop } = await starta(t, planRakningar());

  assert.equal(dom.falt('add-bill').textContent, '+ Ny räkning');
  assert.equal(dom.falt('add-bill').utlos('click'), true);
  assert.equal(dom.falt('item-form-card').hidden, false);
  assert.equal(dom.falt('item-is-bill').checked, true);
  assert.equal(dom.falt('bill-field').hidden, false);
  assert.equal(dom.falt('bill-fields').hidden, false);
  assert.equal(dom.falt('item-occurred-on-label').textContent, 'Förfallodag');

  fyllFormularet(dom, { name: 'Tandläkare', amountSek: '950', category: 'health' });
  dom.falt('item-occurred-on').value = '2026-09-30';
  skickaFormularet(dom);
  await flush();
  assert.equal(anrop[5].url, MANADSVAG);
  assert.equal(kropp(anrop[5]).kind, 'expense');
  assert.equal(kropp(anrop[5]).isBill, true);
});

const PAMINNELSER = Object.freeze([KORTETS_RAKNINGAR[1], KORTETS_RAKNINGAR[2]]);
const PAMINNELSETEXT = '1 räkning har förfallit. 1 räkning förfaller snart.';

test('(RG7) påminnelsen visar texten, Stäng döljer den tills nästa inloggning, och kontobytet döljer den', async (t) => {
  const svar = [
    rakningssvar(KORTETS_RAKNINGAR, PAMINNELSER),
    rakningssvar(KORTETS_RAKNINGAR, PAMINNELSER),
    rakningssvar(KORTETS_RAKNINGAR, PAMINNELSER)
  ];
  let nasta = 0;
  const { dom, anrop } = await starta(
    t,
    planRakningar({
      manad: () => manadssvar([rakningspost(TAND_ID, 'Påminnelse', '2026-09-18')]),
      rakningar: () => svar[nasta++],
      ovrigt: () => ({ status: 204 })
    })
  );

  assert.equal(reminderNoticeText(PAMINNELSER), PAMINNELSETEXT);
  assert.equal(dom.falt('reminder-card').hidden, false);
  assert.equal(dom.falt('reminder-text').textContent, PAMINNELSETEXT);

  const fore = anrop.length;
  assert.equal(dom.falt('reminder-close').utlos('click'), true);
  assert.equal(dom.falt('reminder-card').hidden, true);
  assert.equal(anrop.length, fore, 'Stäng skickar inget anrop');

  knapp(dom.poster('expense')[0], 'bill-mark-paid').utlos('click');
  await flush();
  assert.equal(nasta, 2);
  assert.equal(dom.falt('reminder-card').hidden, true, 'kortet visas inte igen efter Stäng');

  await loggaUtOchIn(dom);
  assert.equal(nasta, 3);
  assert.equal(dom.falt('reminder-card').hidden, false, 'en ny inloggning visar kortet igen');

  dom.falt('log-out').utlos('click');
  await flush();
  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('reminder-card').hidden, true, 'kontobytet döljer kortet');
});

test('(RG7) en hämtning utan påminnelser döljer kortet', async (t) => {
  const svar = [rakningssvar(KORTETS_RAKNINGAR, PAMINNELSER), rakningssvar(KORTETS_RAKNINGAR, [])];
  let nasta = 0;
  const { dom } = await starta(
    t,
    planRakningar({ rakningar: () => svar[nasta++], ovrigt: () => ({ status: 204 }) })
  );
  assert.equal(dom.falt('reminder-card').hidden, false);
  knapp(rakningsrader(dom)[0], 'bill-paid').utlos('click');
  await flush();
  assert.equal(nasta, 2);
  assert.equal(dom.falt('reminder-card').hidden, true);
});

test('(RG7) en omhämtning som ger 500 eller avvisas döljer kortet och tömmer texten', async (t) => {
  for (const [namn, misslyckat] of [
    ['500', { status: 500, json: { error: 'Det gick inte att läsa dina uppgifter. Försök igen.' } }],
    ['avvisat fetch', new Error('nätverket svarar inte')]
  ]) {
    await t.test(namn, async (t2) => {
      const svar = [rakningssvar(KORTETS_RAKNINGAR, PAMINNELSER), misslyckat];
      let nasta = 0;
      const { dom } = await starta(
        t2,
        planRakningar({ rakningar: () => svar[nasta++], ovrigt: () => ({ status: 204 }) })
      );
      assert.equal(dom.falt('reminder-card').hidden, false);
      assert.equal(dom.falt('reminder-text').textContent, PAMINNELSETEXT);
      knapp(rakningsrader(dom)[0], 'bill-paid').utlos('click');
      await flush();
      assert.equal(nasta, 2);
      assert.equal(dom.falt('reminder-card').hidden, true);
      assert.equal(dom.falt('reminder-text').textContent, '');
    });
  }
});

test('(RG8) engångsnotisen om räkningarna visas med sin text för ett konto med notisen och inte annars', async (t) => {
  const NOTISTEXT = 'Dina räkningar räknas nu in i månadens budget från och med december.';
  for (const [namn, notiser, synlig] of [
    ['med notisen', [{ kind: 'bills_counted', text: NOTISTEXT }], true],
    ['utan notis', [], false]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom } = await starta(t2, planRakningar(), FRYST_IDAG, {
        notiser: (anropet) => (anropet.method === 'GET' ? { status: 200, json: { notices: notiser } } : { status: 204 })
      });
      await flush();
      assert.equal(dom.falt('notice-card').hidden, !synlig);
      assert.deepEqual(
        dom.rader('notice-list').map((rad) => rad.textContent),
        synlig ? [NOTISTEXT] : []
      );
    });
  }
});

test('(RG9) markeringen står ordagrant i vyn Översikt, efter rubrikens kort och före summeringen', async () => {
  const rader = await indexrader();
  const markeringen = blocketStar(rader, MARKERINGEN_HTML);
  const oversikten = rader.indexOf('<section id="overview-view" hidden>');
  const rubriken = rader.indexOf('<button type="button" id="back-to-month">Tillbaka till månaden</button>');
  assert.equal(oversikten !== -1 && oversikten < rubriken, true);
  assert.deepEqual(rader.slice(rubriken + 1, markeringen), ['</div>', ''], 'markeringen står inte direkt efter rubrikens kort');
  assert.deepEqual(rader.slice(markeringen + MARKERINGEN_HTML.length, markeringen + MARKERINGEN_HTML.length + 2), [
    '',
    '<div class="summary-cards">'
  ]);

  const manadsvyn = rader.indexOf('<section id="month-view" hidden>');
  assert.equal(manadsvyn !== -1 && manadsvyn < oversikten, true);
  const iManadsvyn = rader.slice(manadsvyn, oversikten);
  assert.equal(iManadsvyn.some((rad) => rad.includes('overview-bills')), false, 'markeringen står i månadsvyn');
});

const summeringskort = (etikett, id) => [
  '<p class="card summary-card">',
  `<span class="summary-label">${etikett}</span>`,
  `<span class="summary-amount" id="${id}"></span>`,
  '</p>'
];
const MANADENS_KORT_HTML = Object.freeze([
  '<div class="summary-cards">',
  '<p class="card summary-card summary-main">',
  '<span class="summary-label">Kvar att leva på</span>',
  '<span class="summary-amount" id="total-left"></span>',
  '<span class="summary-state" id="total-left-state"></span>',
  '</p>',
  ...summeringskort('Inkomster', 'total-income'),
  ...summeringskort('Utgifter', 'total-expense'),
  ...summeringskort('Sparande', 'total-saving'),
  '</div>'
]);
const OVERSIKTENS_KORT_HTML = Object.freeze([
  '<div class="summary-cards">',
  ...summeringskort('Sparat hittills i år', 'overview-saved'),
  ...summeringskort('Snitt kvar per månad', 'overview-average').toSpliced(3, 0, '<span class="summary-state" id="overview-average-note"></span>'),
  ...summeringskort('Bästa månaden', 'overview-best'),
  '</div>'
]);

test('(E2-12) summeringskorten står ordagrant i månadsvyn och i Översikt', async () => {
  const rader = await indexrader();
  const oversikten = rader.indexOf('<section id="overview-view" hidden>');
  const manadens = blocketStar(rader, MANADENS_KORT_HTML);
  assert.equal(manadens > rader.indexOf('<section id="month-view" hidden>') && manadens < oversikten, true);
  assert.equal(blocketStar(rader, OVERSIKTENS_KORT_HTML) > oversikten, true);
  assert.equal(rader.filter((rad) => rad === '<div class="summary-cards">').length, 3, 'den tredje är partnerns summor');
});

test('(RG9) markeringen följer den senaste hämtningen och visningen av Översikt hämtar ingenting', async (t) => {
  const { dom, anrop } = await starta(t, planRakningar({ rakningar: () => null }));
  const markering = () => [dom.falt('overview-bills').hidden, dom.falt('overview-bills-text').textContent];

  await oppnaOversikten(dom);
  assert.equal(dom.falt('overview-view').hidden, false);
  assert.deepEqual(markering(), [true, ''], 'listan har inte hämtats ännu');
  assert.equal(rakningsanrop(anrop).length, 1, 'visningen av Översikt hämtar inte listan');

  rakningsanrop(anrop)[0].svara(rakningssvar(KORTETS_RAKNINGAR, PAMINNELSER));
  await flush();
  assert.deepEqual(markering(), [false, PAMINNELSETEXT], 'hämtningen medan vyn visas');
  assert.equal(oppningstagg(dom.falt('overview-bills')), '<div class="card overview-bills" role="status">');

  dom.falt('back-to-month').utlos('click');
  await oppnaOversikten(dom);
  assert.equal(rakningsanrop(anrop).length, 1);
  assert.deepEqual(markering(), [false, PAMINNELSETEXT]);
});

test('(RG9) markeringen döljs vid 200 utan påminnelser, vid en misslyckad hämtning och vid kontobyte, men inte av Stäng', async (t) => {
  for (const [namn, efter, forvantat] of [
    ['200 utan påminnelser', rakningssvar(KORTETS_RAKNINGAR, []), [true, '']],
    ['500', { status: 500, json: { error: 'Det gick inte att läsa dina uppgifter. Försök igen.' } }, [true, '']],
    ['avvisat fetch', new Error('nätverket svarar inte'), [true, '']],
    ['Stäng i månadsvyn', 'stäng', [false, PAMINNELSETEXT]],
    ['kontobyte', 'kontobyte', [true, '']]
  ]) {
    await t.test(namn, async (t2) => {
      const svar = [rakningssvar(KORTETS_RAKNINGAR, PAMINNELSER)];
      if (typeof efter !== 'string') {
        svar.push(efter);
      }
      let nasta = 0;
      const { dom } = await starta(
        t2,
        planRakningar({
          rakningar: () => (nasta < svar.length ? svar[nasta++] : null),
          ovrigt: () => ({ status: 204 })
        })
      );
      if (efter === 'stäng') {
        dom.falt('reminder-close').utlos('click');
        assert.equal(dom.falt('reminder-card').hidden, true);
      } else if (efter === 'kontobyte') {
        await loggaUtOchIn(dom);
      } else {
        knapp(rakningsrader(dom)[0], 'bill-paid').utlos('click');
        await flush();
        assert.equal(nasta, 2);
      }
      await oppnaOversikten(dom);
      assert.equal(dom.falt('overview-view').hidden, false);
      assert.deepEqual([dom.falt('overview-bills').hidden, dom.falt('overview-bills-text').textContent], forvantat);
    });
  }
});

test('(RG10) knappen heter Markera som betald i kortet och på postens rad, och ingen knapp heter Betald', async (t) => {
  const { dom } = await starta(
    t,
    planRakningar({ manad: () => manadssvar(RADENS_RAKNINGAR), rakningar: () => rakningssvar(KORTETS_RAKNINGAR) })
  );
  const knappar = (rader) => rader.flatMap((rad) => rad.children.filter((barn) => barn.tagName === 'button'));
  const kortets = knappar(rakningsrader(dom));
  const radernas = knappar(dom.poster('expense'));
  assert.deepEqual(
    kortets.map((element) => element.textContent),
    KORTETS_RAKNINGAR.map(() => BILL_PAID_LABEL)
  );
  assert.deepEqual(
    radernas.filter((element) => element.className === 'bill-mark-paid').map((element) => element.textContent),
    [BILL_PAID_LABEL, BILL_PAID_LABEL, BILL_PAID_LABEL, BILL_PAID_LABEL]
  );
  assert.equal([...kortets, ...radernas].some((element) => element.textContent === 'Betald'), false);
  const kalla = await fs.readFile(APP_KALLA_PATH, 'utf8');
  assert.equal(kalla.includes("const BILL_PAID_LABEL = 'Markera som betald';"), true);
});

test('(RG12) kortets knapp skickar förekomstens nyckel, är låst under anropet och hämtar om månaden och listan', async (t) => {
  const [, hyra, tand] = KORTETS_RAKNINGAR;
  const svar = [rakningssvar([hyra, tand]), rakningssvar([tand]), rakningssvar([])];
  let nasta = 0;
  const { dom, anrop } = await starta(
    t,
    planRakningar({ rakningar: () => svar[nasta++], ovrigt: () => null })
  );

  const betala = knapp(rakningsrader(dom)[0], 'bill-paid');
  assert.equal(betala.utlos('click'), true);
  await flush();
  assert.equal(anrop.length, 6);
  assert.equal(anrop[5].method, 'POST');
  assert.equal(anrop[5].url, `/api/rakningar/${HYRA_NYCKEL}/betald`);
  assert.equal(betala.disabled, true);
  assert.equal(betala.utlos('click'), false);
  assert.equal(anrop.length, 6, 'ett andra klick skickar inget anrop');

  anrop[5].svara({ status: 204 });
  await flush();
  assert.equal(anrop[6].method, 'GET');
  assert.equal(anrop[6].url, MANADSVAG);
  assert.equal(anrop[7].url, RAKNINGSVAG);
  assert.deepEqual(rakningsrader(dom).map((rad) => celltext(rad, 'bill-name')), [tand.name], 'den betalda saknas i svaret och har ingen rad');

  knapp(rakningsrader(dom)[0], 'bill-paid').utlos('click');
  await flush();
  assert.equal(anrop[8].url, `/api/rakningar/${TAND_NYCKEL}/betald`);
});

test('(RG12) en förekomst med paidAt satt i svaret har ändå en rad', async (t) => {
  const betald = { ...KORTETS_RAKNINGAR[2], paidAt: '2026-09-15T08:00:00.000Z' };
  const { dom } = await starta(t, planRakningar({ rakningar: () => rakningssvar([betald, KORTETS_RAKNINGAR[3]]) }));
  assert.deepEqual(rakningsrader(dom).map((rad) => celltext(rad, 'bill-name')), ['Tandläkare', 'Bredband']);
});

// (RG13): varje lyckad ändring av en post hämtar om månaden, rapporten och listan
// över räkningar, i den ordningen (spec 9, "Omhämtningen efter en ändring av en post").
function sistaTre(anrop, fore) {
  return anrop.slice(fore).slice(-3).map((anropet) => `${anropet.method} ${anropet.url}`);
}
const OMHAMTNINGEN = Object.freeze([`GET ${MANADSVAG}`, `GET /api/rapport/${MANAD}/12`, `GET ${RAKNINGSVAG}`]);

test('(RG13) en ny räkning genom + Ny räkning hämtar om månaden, rapporten och listan, och kortet visar raden', async (t) => {
  const ny = rakning(`item:${TAND_ID}`, 'Tandläkare', 95000, '2026-09-20', 4, 'kommande', { category: 'health' });
  const svar = [RAKNINGAR_TOM, rakningssvar([ny])];
  let nasta = 0;
  const { dom, anrop } = await starta(
    t,
    planRakningar({ rakningar: () => svar[nasta++], ovrigt: () => ({ status: 201, json: { item: null } }) })
  );
  assert.deepEqual(rakningsrader(dom), []);
  dom.falt('add-bill').utlos('click');
  fyllFormularet(dom, { name: 'Tandläkare', amountSek: '950', category: 'health' });
  dom.falt('item-occurred-on').value = '2026-09-20';
  const fore = anrop.length;
  skickaFormularet(dom);
  await flush();
  assert.equal(anrop[fore].method, 'POST');
  assert.equal(anrop.length, fore + 4);
  assert.deepEqual(sistaTre(anrop, fore), OMHAMTNINGEN);
  assert.deepEqual(rakningsrader(dom).map((rad) => celltext(rad, 'bill-name')), ['Tandläkare']);
});

test('(RG13) Ändra på en post hämtar om månaden, rapporten och listan', async (t) => {
  const engang = post(TAND_ID, 'expense', 'Tandläkare', 95000, 'health', { occurredOn: '2026-09-20', note: null });
  const { dom, anrop } = await starta(
    t,
    planRakningar({ manad: () => manadssvar([engang]), ovrigt: () => ({ status: 200, json: { item: null } }) })
  );
  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  const fore = anrop.length;
  skickaFormularet(dom);
  await flush();
  assert.equal(anrop[fore].method, 'PUT');
  assert.equal(anrop.length, fore + 4);
  assert.deepEqual(sistaTre(anrop, fore), OMHAMTNINGEN);
});

test('(RG13) Ta bort på en post som är räkning hämtar om månaden, rapporten och listan, och kortet saknar raden', async (t) => {
  const rakningsposten = rakningspost(TAND_ID, 'Tandläkare', '2026-09-20');
  const iKortet = rakning(`item:${TAND_ID}`, 'Tandläkare', 50000, '2026-09-20', 4, 'kommande', { category: 'electricity' });
  const svar = [rakningssvar([iKortet]), RAKNINGAR_TOM];
  let nasta = 0;
  const { dom, anrop } = await starta(
    t,
    planRakningar({
      manad: () => manadssvar([rakningsposten]),
      rakningar: () => svar[nasta++],
      ovrigt: () => ({ status: 204 })
    })
  );
  assert.deepEqual(rakningsrader(dom).map((rad) => celltext(rad, 'bill-name')), ['Tandläkare']);
  const fore = anrop.length;
  bekrafta(dom.poster('expense')[0]).utlos('click');
  await flush();
  assert.equal(anrop[fore].method, 'DELETE');
  assert.equal(anrop.length, fore + 4);
  assert.deepEqual(sistaTre(anrop, fore), OMHAMTNINGEN);
  assert.deepEqual(rakningsrader(dom), []);
});

test('(RG13) ett månadsbyte hämtar inte listan över räkningar', async (t) => {
  const { dom, anrop } = await starta(t, planRakningar());
  const fore = rakningsanrop(anrop).length;
  dom.falt('month-next').utlos('click');
  await flush();
  dom.falt('month-prev').utlos('click');
  await flush();
  assert.equal(rakningsanrop(anrop).length, fore);
});

// (RG14): ett svar för ett tidigare konto skrivs inte (spec 9, "Svar för ett
// tidigare konto skrivs inte"). Konto A:s första anrop på vägen hålls kvar,
// A loggar ut, konto B loggar in och får tomma svar, och därefter kommer A:s svar.
const NOTISER_TOMMA_SVAR = Object.freeze({ status: 200, json: { notices: [] } });

function planTvaKonton(vag, nummer = 1, { manad = () => manadssvar([]), sparmal = () => SPARMAL_TOM } = {}) {
  let traffar = 0;
  return (anropet) => {
    if (anropet.url === '/api/mig' && anropet.method === 'GET') {
      return MIG_200;
    }
    if (anropet.url === '/api/auth/logga-ut' || anropet.url === '/api/auth/logga-in') {
      return { status: 204 };
    }
    if (anropet.method !== 'GET') {
      return null;
    }
    if (vag !== null && anropet.url.startsWith(vag)) {
      traffar += 1;
      if (traffar === nummer) {
        return null;
      }
    }
    if (anropet.url.startsWith(RAKNINGSVAG_PREFIX)) {
      return RAKNINGAR_TOM;
    }
    if (anropet.url.startsWith(SPARMALSVAG_PREFIX)) {
      return sparmal();
    }
    if (anropet.url.startsWith(RAPPORTVAG_PREFIX)) {
      return RAPPORT_TOM;
    }
    if (anropet.url.startsWith('/api/oversikt/')) {
      return OVERSIKTSSVAR;
    }
    return manad();
  };
}

function kravOrordVy(dom) {
  assert.equal(dom.falt('month-view').hidden, false, 'månadsvyn visas inte');
  assert.equal(dom.falt('login-view').hidden, true, 'inloggningsvyn visas');
  assert.equal(dom.falt('overview-view').hidden, true, 'vyn Översikt visas');
  assert.equal(dom.falt('month-error').textContent, '');
  assert.equal(dom.falt('report-error').textContent, '');
  assert.equal(dom.falt('reminder-card').hidden, true);
  assert.equal(dom.falt('notice-card').hidden, true);
  assert.deepEqual(rakningsrader(dom), []);
  assert.deepEqual(dom.poster('expense'), []);
  assert.deepEqual(dom.rader('goal-list'), []);
  assert.deepEqual(rapportrader(dom), []);
}

const KONTO_A_POST = post('99999999-9999-4999-8999-999999999999', 'expense', 'Konto A:s hyra', 1200000, 'housing');

test('(RG14) ett sent svar för konto A skrivs inte i konto B:s session, en väg i taget', async (t) => {
  for (const [namn, vag, svaret] of [
    ['loadBills', RAKNINGSVAG_PREFIX, rakningssvar(KORTETS_RAKNINGAR, PAMINNELSER)],
    ['loadGoals', SPARMALSVAG_PREFIX, sparmalssvar([BUFFERT])],
    ['loadReport', RAPPORTVAG_PREFIX, rapportsvar(KORT_RAPPORT)],
    ['loadMonth', '/api/manad/', manadssvar([KONTO_A_POST])],
    ['showOverview', '/api/oversikt/', OVERSIKTSSVAR]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop } = await starta(t2, planTvaKonton(vag, namn === 'loadMonth' ? 2 : 1));
      if (namn === 'showOverview') {
        dom.falt('show-overview').utlos('click');
        await flush();
      }
      if (namn === 'loadMonth') {
        dom.falt('month-next').utlos('click');
        await flush();
      }
      const hallet = anrop.find((anropet) => anropet.url.startsWith(vag) && anropet.svara !== null);
      assert.notEqual(hallet, undefined, 'konto A:s anrop hölls inte kvar');
      await loggaUtOchIn(dom);
      hallet.svara(svaret);
      await flush();
      kravOrordVy(dom);
    });
  }
});

test('(RG14) ett sent svar på kategorierna för konto A skrivs inte i konto B:s session', async (t) => {
  const { dom, kategorianrop } = await starta(t, planTvaKonton(null), FRYST_IDAG, {
    kategorier: (_anropet, index) => (index === 1 ? null : KATEGORIER_200)
  });
  dom.falt('show-settings').utlos('click');
  await flush();
  dom.falt('back-from-settings').utlos('click');
  await flush();
  assert.equal(kategorianrop.length, 2);
  await loggaUtOchIn(dom);
  kategorianrop[1].svara(kategorisvar([], [EGEN_GYM]));
  await flush();
  kravOrordVy(dom);
  const takval = dom.falt('budget-category').children.flatMap((grupp) => grupp.children.map((option) => option.value));
  assert.equal(takval.includes('egen-gym'), false, 'konto A:s kategori erbjuds i konto B:s formulär');
  assert.equal(takval.includes('housing'), true);
  dom.falt('add-fixed').utlos('click');
  const postval = dom.falt('item-category').children.map((option) => option.value);
  assert.equal(postval.includes('housing'), true);
  dom.falt('add-variable').utlos('click');
  const rorliga = dom.falt('item-category').children.map((option) => option.value);
  assert.equal(rorliga.includes('egen-gym'), false, 'konto A:s kategori erbjuds för en ny post i konto B:s session');
});

test('(RG14) ett sent svar på kategorierna i vyn Inställningar skrivs inte i konto B:s vy Inställningar', async (t) => {
  const { dom, kategorianrop } = await starta(t, planTvaKonton(null), FRYST_IDAG, {
    kategorier: (_anropet, index) => (index === 1 ? null : KATEGORIER_200)
  });
  dom.falt('show-settings').utlos('click');
  await flush();
  dom.falt('back-from-settings').utlos('click');
  await flush();
  assert.equal(kategorianrop.length, 2);
  await loggaUtOchIn(dom);
  dom.falt('show-settings').utlos('click');
  await flush();
  const bGrupper = dom.rader('category-groups');
  assert.notEqual(bGrupper.length, 0, 'konto B:s rader ritades inte');
  const dialogen = dom.falt('category-dialog').hidden;
  kategorianrop[1].svara(kategorisvar([], [EGEN_GYM]));
  await flush();
  assert.equal(dom.falt('category-settings-error').textContent, '');
  assert.equal(dom.rader('category-groups'), bGrupper, 'konto B:s rader ersattes');
  assert.equal(dom.falt('category-dialog').hidden, dialogen);
  assert.equal(dom.falt('settings-view').hidden, false);
});

test('(RG14) ett sent svar på notiserna för konto A visas inte och markeras inte som visat', async (t) => {
  const NOTIS = { kind: 'bills_counted', text: 'Dina räkningar räknas nu in i månadens budget från och med december.' };
  const { dom, notisanrop } = await starta(t, planTvaKonton(null), FRYST_IDAG, {
    notiser: (anropet, index) => (index === 0 ? null : anropet.method === 'GET' ? NOTISER_TOMMA_SVAR : { status: 204 })
  });
  await loggaUtOchIn(dom);
  notisanrop[0].svara({ status: 200, json: { notices: [NOTIS] } });
  await flush();
  kravOrordVy(dom);
  assert.deepEqual(notisanrop.filter((anropet) => anropet.method === 'POST'), [], 'konto A:s notis markerades som visad');
});

test('(RG14) en notis som markeras som visad när kontot byts stoppar slingan', async (t) => {
  const notiser = [
    { kind: 'bills_counted', text: 'Dina räkningar räknas nu in i månadens budget från och med december.' },
    { kind: 'categories_split', text: 'Övrigt har delats upp.' }
  ];
  const { dom, notisanrop } = await starta(t, planTvaKonton(null), FRYST_IDAG, {
    notiser: (anropet, index) => {
      if (index === 0) {
        return { status: 200, json: { notices: notiser } };
      }
      if (index === 1) {
        return null;
      }
      return anropet.method === 'GET' ? NOTISER_TOMMA_SVAR : { status: 204 };
    }
  });
  await flush();
  assert.equal(notisanrop[1].method, 'POST');
  await loggaUtOchIn(dom);
  notisanrop[1].svara({ status: 204 });
  await flush();
  assert.deepEqual(
    notisanrop.filter((anropet) => anropet.method === 'POST').map((anropet) => anropet.url),
    [`/api/notiser/${notiser[0].kind}/visad`],
    'slingan fortsatte efter kontobytet'
  );
  assert.equal(dom.falt('notice-card').hidden, true);
});

test('(RG14) ett sent 401 för konto A loggar inte ut konto B', async (t) => {
  for (const [namn, vag] of [
    ['loadBills', RAKNINGSVAG_PREFIX],
    ['loadGoals', SPARMALSVAG_PREFIX],
    ['loadReport', RAPPORTVAG_PREFIX],
    ['loadMonth', '/api/manad/'],
    ['showOverview', '/api/oversikt/']
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop } = await starta(t2, planTvaKonton(vag, namn === 'loadMonth' ? 2 : 1));
      if (namn === 'showOverview') {
        dom.falt('show-overview').utlos('click');
        await flush();
      }
      if (namn === 'loadMonth') {
        dom.falt('month-next').utlos('click');
        await flush();
      }
      const hallet = anrop.find((anropet) => anropet.url.startsWith(vag) && anropet.svara !== null);
      await loggaUtOchIn(dom);
      hallet.svara(MIG_401);
      await flush();
      kravOrordVy(dom);
    });
  }
});

// (RG14), omgång 2: funktionerna som skickar en ändring eller laddar ned en fil.
// Konto A:s anrop hålls kvar (planTvaKonton håller varje anrop som inte är GET),
// A loggar ut, B loggar in, och därefter kommer A:s svar.
function halletAnrop(anrop, metod, url) {
  const hittat = anrop.find((anropet) => anropet.method === metod && anropet.url.startsWith(url) && anropet.svara !== null);
  assert.notEqual(hittat, undefined, `konto A:s ${metod} ${url} skickades inte`);
  return hittat;
}

test('(RG14) en sen nedladdning för konto A laddas inte ned i konto B:s session, och ett sent 500 skrivs inte', async (t) => {
  for (const [namn, svaret] of [
    ['200 med en fil', { status: 200, blob: new Blob(['konto A:s rapport'], { type: 'text/csv' }) }],
    ['500', { status: 500, json: { error: 'Konto A:s fel.' } }]
  ]) {
    await t.test(namn, async (t2) => {
      const { fatt, createObjectURL } = objektUrl();
      const { dom, anrop } = await starta(t2, planTvaKonton(RAPPORTVAG_PREFIX, 2), FRYST_IDAG, { createObjectURL });
      dom.falt('report-download').utlos('click');
      await flush();
      const csv = halletAnrop(anrop, 'GET', `${RAPPORTVAG_PREFIX}${MANAD}/12/csv`);
      await loggaUtOchIn(dom);
      csv.svara(svaret);
      await flush();
      assert.equal(fatt.length, 0, 'konto A:s fil gav en adress i konto B:s session');
      assert.deepEqual(dom.klick, [], 'konto A:s fil laddades ned');
      assert.equal(dom.falt('report-error').textContent, '');
      assert.equal(dom.falt('month-view').hidden, false);
    });
  }
});

test('(RG14) ett sent svar på formuläret för konto A skriver inga fel och stänger inte formuläret', async (t) => {
  for (const [namn, svaret] of [
    ['400', { status: 400, json: { error: 'Namnet saknas.', fieldErrors: [{ field: 'name', message: 'Namnet saknas.' }] } }],
    ['201', { status: 201, json: { item: null } }]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop } = await starta(t2, planTvaKonton(null));
      dom.falt('add-fixed').utlos('click');
      fyllFormularet(dom);
      skickaFormularet(dom);
      await flush();
      const posten = halletAnrop(anrop, 'POST', MANADSVAG);
      await loggaUtOchIn(dom);
      dom.falt('add-fixed').utlos('click');
      const fore = anrop.length;
      posten.svara(svaret);
      await flush();
      assert.equal(dom.faltfel('name'), '');
      assert.equal(dom.falt('item-form-error').textContent, '');
      assert.equal(dom.falt('item-form-card').hidden, false, 'konto B:s formulär stängdes');
      assert.equal(anrop.length, fore, 'konto A:s svar hämtade om i konto B:s session');
    });
  }
});

test('(RG14) ett sent svar på budgettaket, sparmålet och insättningen för konto A skrivs inte', async (t) => {
  const FELTEXT = { status: 400, json: { error: 'Konto A:s fel.' } };
  await t.test('submitBudget', async (t2) => {
    const { dom, anrop } = await starta(t2, planTvaKonton(null));
    dom.falt('add-budget').utlos('click');
    dom.falt('budget-category').value = 'housing';
    dom.falt('budget-amount').value = '9000';
    skickaBudgetformularet(dom);
    await flush();
    const taket = halletAnrop(anrop, 'PUT', `/api/budget/${MANAD}`);
    await loggaUtOchIn(dom);
    taket.svara(FELTEXT);
    await flush();
    assert.equal(dom.falt('budget-form-error').textContent, '');
  });
  await t.test('submitGoal', async (t2) => {
    const { dom, anrop } = await starta(t2, planTvaKonton(null));
    dom.falt('add-goal').utlos('click');
    dom.falt('goal-name').value = 'Pension';
    dom.falt('goal-target').value = '100000';
    dom.falt('goal-form').utlos('submit', { preventDefault: () => undefined });
    await flush();
    const malet = halletAnrop(anrop, 'POST', '/api/sparmal');
    await loggaUtOchIn(dom);
    malet.svara(FELTEXT);
    await flush();
    assert.equal(dom.falt('goal-form-error').textContent, '');
  });
  await t.test('submitDeposit', async (t2) => {
    let forsta = true;
    const { dom, anrop } = await starta(
      t2,
      planTvaKonton(null, 1, {
        sparmal: () => {
          const svar = forsta ? sparmalssvar([BUFFERT]) : SPARMAL_TOM;
          forsta = false;
          return svar;
        }
      })
    );
    knapp(sparmalsrader(dom)[0], 'goal-deposit').utlos('click');
    dom.falt('deposit-amount').value = '2500';
    dom.falt('deposit-date').value = FRYST_IDAG;
    dom.falt('deposit-form').utlos('submit', { preventDefault: () => undefined });
    await flush();
    const insattningen = halletAnrop(anrop, 'POST', '/api/sparmal/');
    await loggaUtOchIn(dom);
    insattningen.svara(FELTEXT);
    await flush();
    assert.equal(dom.falt('deposit-form-error').textContent, '');
  });
});

test('(RG14) ett sent svar på Ta bort för konto A skrivs inte i #month-error', async (t) => {
  const engang = post(TAND_ID, 'expense', 'Tandläkare', 95000, 'health', { occurredOn: '2026-09-20', note: null });
  let forsta = true;
  const { dom, anrop } = await starta(
    t,
    planTvaKonton(null, 1, {
      manad: () => {
        const svar = forsta ? manadssvar([engang]) : manadssvar([]);
        forsta = false;
        return svar;
      }
    })
  );
  bekrafta(dom.poster('expense')[0]).utlos('click');
  await flush();
  const borttagningen = halletAnrop(anrop, 'DELETE', `/api/poster/${TAND_ID}`);
  await loggaUtOchIn(dom);
  const fore = anrop.length;
  borttagningen.svara({ status: 404, json: { error: 'Posten finns inte.' } });
  await flush();
  assert.equal(dom.falt('month-error').textContent, '');
  assert.equal(anrop.length, fore);
});

// Till och med det andra steget i Ta bort kontot, vars anrop hålls.
async function skickaBorttagningen(dom, anrop) {
  const skicka = () => dom.falt('delete-form').utlos('submit', { preventDefault: () => undefined });
  dom.falt('show-account').utlos('click');
  dom.falt('delete-password').value = 'ett-langt-losenord';
  skicka();
  await flush();
  halletAnrop(anrop, 'POST', '/api/mig/radera-kod').svara({ status: 202, json: { token: 'token-a' } });
  await flush();
  dom.falt('delete-code').value = '123456';
  skicka();
  await flush();
}

// Logga ut är avslagen under anropen i Mitt konto, så kontot byts genom bakåtcachen.
async function bytSidan() {
  globalThis.window.utlos('pageshow', { persisted: true });
  await flush();
}

test('(RG14) ett sent 204 på Ta bort kontot för konto A loggar inte ut konto B', async (t) => {
  const { dom, anrop } = await starta(t, planTvaKonton(null));
  await skickaBorttagningen(dom, anrop);
  const borttagningen = halletAnrop(anrop, 'DELETE', '/api/mig');
  await bytSidan();
  borttagningen.svara({ status: 204 });
  await flush();
  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(dom.falt('login-view').hidden, true);
  assert.equal(dom.falt('login-note').textContent, '');
});

test('(RG14) ett sent svar i vyn Inställningar för konto A skrivs inte', async (t) => {
  const FEL500 = { status: 500, json: { error: 'Konto A:s fel.' } };
  const listor = () => listsvar([], [EGEN_GYM]);
  await t.test('submitCategoryForm', async (t2) => {
    const { dom, anrop } = await starta(t2, planTvaKonton(null), FRYST_IDAG, { kategorier: listor });
    dom.falt('show-settings').utlos('click');
    await flush();
    grupperna(dom)[1].children[2].utlos('click');
    const form = grupperna(dom)[1].children[2];
    faltet(form, 'name').control.value = 'Parkering';
    skicka(form);
    await flush();
    const svaret = halletAnrop(anrop, 'POST', '/api/kategorier');
    await loggaUtOchIn(dom);
    svaret.svara(FEL500);
    await flush();
    assert.equal(dom.falt('category-settings-error').textContent, '');
  });
  await t.test('sendHidden', async (t2) => {
    const { dom, anrop } = await starta(t2, planTvaKonton(null), FRYST_IDAG, { kategorier: listor });
    dom.falt('show-settings').utlos('click');
    await flush();
    knappIRaden(radenFor(dom, 'Gym'), 'category-toggle').utlos('click');
    await flush();
    const svaret = halletAnrop(anrop, 'PUT', '/api/kategorier/egen-gym');
    await loggaUtOchIn(dom);
    svaret.svara(FEL500);
    await flush();
    assert.equal(dom.falt('category-settings-error').textContent, '');
  });
  await t.test('sendRemoval', async (t2) => {
    const { dom, anrop } = await starta(t2, planTvaKonton(null), FRYST_IDAG, { kategorier: listor });
    dom.falt('show-settings').utlos('click');
    await flush();
    knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
    dom.falt('category-dialog-confirm').utlos('click');
    await flush();
    const svaret = halletAnrop(anrop, 'DELETE', '/api/kategorier/egen-gym');
    await loggaUtOchIn(dom);
    svaret.svara(FEL500);
    await flush();
    assert.equal(dom.falt('category-settings-error').textContent, '');
  });
  await t.test('sendRemoval efter omhämtningen', async (t2) => {
    const { dom, anrop, kategorianrop } = await starta(t2, planTvaKonton(null), FRYST_IDAG, {
      kategorier: (_anropet, index) => (index === 2 ? null : listsvar([], [EGEN_GYM]))
    });
    dom.falt('show-settings').utlos('click');
    await flush();
    knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
    dom.falt('category-dialog-confirm').utlos('click');
    await flush();
    halletAnrop(anrop, 'DELETE', '/api/kategorier/egen-gym').svara({ status: 200, json: { budgetNotice: null } });
    await flush();
    assert.equal(kategorianrop.length, 3, 'omhämtningen efter borttagningen skickades inte');
    await loggaUtOchIn(dom);
    kategorianrop[2].svara(listsvar());
    await flush();
    assert.equal(dom.falt('category-settings-status').textContent, '');
  });
});

// loadMe väntar på kategorierna och månaden innan importen av app.js är klar, så
// testet startar laddningen utan att vänta på den och loggar ut medan den väntar.
async function startaUtanAttVanta(t, plan, kategorier) {
  const dom = createDom();
  const { fetch, anrop, kategorianrop } = createFetch(plan, { kategorier });
  const laddningen = loadApp(t, { document: dom.document, fetch, idag: FRYST_IDAG });
  return { dom, anrop, kategorianrop, laddningen };
}

async function tills(villkor) {
  for (let varv = 0; varv < 100000 && !villkor(); varv += 1) {
    await ettMakrovarv();
  }
  assert.equal(villkor(), true, 'villkoret uppfylldes aldrig');
}

test('(RG14) loadMe för konto A fortsätter inte efter kategorierna eller månaden i konto B:s session', async (t) => {
  await t.test('efter kategorierna', async (t2) => {
    const { dom, anrop, kategorianrop, laddningen } = await startaUtanAttVanta(
      t2,
      planTvaKonton(null),
      (_anropet, index) => (index === 0 ? null : KATEGORIER_200)
    );
    await tills(() => kategorianrop.length === 1);
    await loggaUtOchIn(dom);
    await flush();
    const fore = anrop.length;
    kategorianrop[0].svara(kategorisvar([], [EGEN_GYM]));
    await laddningen;
    await flush();
    assert.equal(anrop.length, fore, 'konto A:s laddning hämtade vidare i konto B:s session');
  });
  await t.test('efter månaden', async (t2) => {
    const { dom, anrop, laddningen } = await startaUtanAttVanta(t2, planTvaKonton('/api/manad/', 1), () => KATEGORIER_200);
    await tills(() => anrop.some((anropet) => anropet.url.startsWith('/api/manad/')));
    await loggaUtOchIn(dom);
    await flush();
    const fore = anrop.length;
    halletAnrop(anrop, 'GET', '/api/manad/').svara(manadssvar([KONTO_A_POST]));
    await laddningen;
    await flush();
    assert.equal(anrop.length, fore, 'konto A:s laddning hämtade vidare i konto B:s session');
    assert.deepEqual(dom.poster('expense'), []);
  });
});

// (RG14), omgång 3: ett avvisat fetch för konto A som kommer efter kontobytet.
// Kontrollen av kontot står före grenen för avvisat fetch, så inget av det grenen
// skriver syns i konto B:s session (spec 9, (RG14)).
const AVVISAT = () => new TypeError('Failed to fetch');

test('(RG14) ett sent avvisat fetch för konto A skriver inget i konto B:s session', async (t) => {
  const MED_MAL = { sparmal: () => sparmalssvar([BUFFERT]) };
  const ENGANGSPOST = post(TAND_ID, 'expense', 'Tandläkare', 95000, 'health', { occurredOn: '2026-09-20', note: null });
  const fall = [
    {
      namn: 'loadBills',
      plan: () => {
        let nasta = 0;
        return planRakningar({
          rakningar: () => (nasta++ === 0 ? null : rakningssvar(KORTETS_RAKNINGAR, PAMINNELSER)),
          ovrigt: () => ({ status: 204 })
        });
      },
      halla: (anrop) => halletAnrop(anrop, 'GET', RAKNINGSVAG_PREFIX),
      krav: (dom) => {
        assert.equal(rakningsrader(dom).length, 4, 'konto B:s rader tömdes');
        assert.equal(dom.falt('reminder-card').hidden, false, 'konto B:s påminnelse doldes');
        assert.equal(dom.falt('month-error').textContent, '');
      }
    },
    {
      namn: 'loadGoals',
      plan: () => planTvaKonton(SPARMALSVAG_PREFIX, 1, MED_MAL),
      halla: (anrop) => halletAnrop(anrop, 'GET', SPARMALSVAG_PREFIX),
      krav: (dom) => assert.equal(dom.falt('month-error').textContent, '')
    },
    {
      namn: 'loadReport',
      plan: () => planTvaKonton(RAPPORTVAG_PREFIX, 1),
      halla: (anrop) => halletAnrop(anrop, 'GET', RAPPORTVAG_PREFIX),
      krav: (dom) => assert.equal(dom.falt('report-error').textContent, '')
    },
    {
      namn: 'loadMonth',
      plan: () => planTvaKonton('/api/manad/', 2),
      atgard: (dom) => dom.falt('month-next').utlos('click'),
      halla: (anrop) => halletAnrop(anrop, 'GET', '/api/manad/2026-10'),
      krav: (dom) => assert.equal(dom.falt('month-error').textContent, '')
    },
    {
      namn: 'showOverview',
      plan: () => planTvaKonton('/api/oversikt/', 1),
      atgard: (dom) => dom.falt('show-overview').utlos('click'),
      halla: (anrop) => halletAnrop(anrop, 'GET', '/api/oversikt/'),
      krav: (dom) => assert.equal(dom.falt('month-error').textContent, '')
    },
    {
      namn: 'loadCategories',
      plan: () => planTvaKonton(null),
      kategorier: (_anropet, index) => (index === 1 ? null : KATEGORIER_200),
      atgard: async (dom) => {
        dom.falt('show-settings').utlos('click');
        await flush();
        dom.falt('back-from-settings').utlos('click');
      },
      halla: (_anrop, kategorianrop) => kategorianrop[1],
      krav: (dom) => {
        assert.equal(dom.falt('categories-error').textContent, '');
        dom.falt('add-fixed').utlos('click');
        const val = dom.falt('item-category').children.map((option) => option.value);
        assert.equal(val.includes('housing'), true, 'konto B:s kategorier tömdes');
      }
    },
    {
      namn: 'downloadReport',
      plan: () => planTvaKonton(RAPPORTVAG_PREFIX, 2),
      atgard: (dom) => dom.falt('report-download').utlos('click'),
      halla: (anrop) => halletAnrop(anrop, 'GET', `${RAPPORTVAG_PREFIX}${MANAD}/12/csv`),
      krav: (dom) => assert.equal(dom.falt('report-error').textContent, '')
    },
    {
      namn: 'submitForm',
      plan: () => planTvaKonton(null),
      atgard: (dom) => {
        dom.falt('add-fixed').utlos('click');
        fyllFormularet(dom);
        skickaFormularet(dom);
      },
      halla: (anrop) => halletAnrop(anrop, 'POST', MANADSVAG),
      krav: (dom) => assert.equal(dom.falt('item-form-error').textContent, '')
    },
    {
      namn: 'submitBudget',
      plan: () => planTvaKonton(null),
      atgard: (dom) => {
        dom.falt('add-budget').utlos('click');
        dom.falt('budget-category').value = 'housing';
        dom.falt('budget-amount').value = '9000';
        skickaBudgetformularet(dom);
      },
      halla: (anrop) => halletAnrop(anrop, 'PUT', `/api/budget/${MANAD}`),
      krav: (dom) => assert.equal(dom.falt('budget-form-error').textContent, '')
    },
    {
      namn: 'submitGoal',
      plan: () => planTvaKonton(null),
      atgard: (dom) => {
        dom.falt('add-goal').utlos('click');
        dom.falt('goal-name').value = 'Pension';
        dom.falt('goal-target').value = '100000';
        dom.falt('goal-form').utlos('submit', { preventDefault: () => undefined });
      },
      halla: (anrop) => halletAnrop(anrop, 'POST', '/api/sparmal'),
      krav: (dom) => assert.equal(dom.falt('goal-form-error').textContent, '')
    },
    {
      namn: 'submitDeposit',
      plan: () => planTvaKonton(null, 1, MED_MAL),
      atgard: (dom) => {
        knapp(sparmalsrader(dom)[0], 'goal-deposit').utlos('click');
        dom.falt('deposit-amount').value = '2500';
        dom.falt('deposit-date').value = FRYST_IDAG;
        dom.falt('deposit-form').utlos('submit', { preventDefault: () => undefined });
      },
      halla: (anrop) => halletAnrop(anrop, 'POST', '/api/sparmal/'),
      krav: (dom) => assert.equal(dom.falt('deposit-form-error').textContent, '')
    },
    {
      namn: 'sendChange',
      plan: () => planTvaKonton(null, 1, { manad: () => manadssvar([ENGANGSPOST]) }),
      atgard: (dom) => bekrafta(dom.poster('expense')[0]).utlos('click'),
      halla: (anrop) => halletAnrop(anrop, 'DELETE', `/api/poster/${TAND_ID}`),
      krav: (dom) => assert.equal(dom.falt('month-error').textContent, '')
    },
    {
      namn: 'deleteAccountRequest',
      plan: () => planTvaKonton(null),
      atgard: skickaBorttagningen,
      byt: bytSidan,
      halla: (anrop) => halletAnrop(anrop, 'DELETE', '/api/mig'),
      krav: (dom) => assert.equal(dom.falt('delete-error').textContent, '')
    },
    {
      namn: 'submitCategoryForm',
      plan: () => planTvaKonton(null),
      kategorier: () => listsvar([], [EGEN_GYM]),
      atgard: async (dom) => {
        dom.falt('show-settings').utlos('click');
        await flush();
        grupperna(dom)[1].children[2].utlos('click');
        const form = grupperna(dom)[1].children[2];
        faltet(form, 'name').control.value = 'Parkering';
        skicka(form);
      },
      halla: (anrop) => halletAnrop(anrop, 'POST', '/api/kategorier'),
      krav: (dom) => assert.equal(dom.falt('category-settings-error').textContent, '')
    },
    {
      namn: 'sendHidden',
      plan: () => planTvaKonton(null),
      kategorier: () => listsvar([], [EGEN_GYM]),
      atgard: async (dom) => {
        dom.falt('show-settings').utlos('click');
        await flush();
        knappIRaden(radenFor(dom, 'Gym'), 'category-toggle').utlos('click');
      },
      halla: (anrop) => halletAnrop(anrop, 'PUT', '/api/kategorier/egen-gym'),
      krav: (dom) => assert.equal(dom.falt('category-settings-error').textContent, '')
    },
    {
      namn: 'sendRemoval',
      plan: () => planTvaKonton(null),
      kategorier: () => listsvar([], [EGEN_GYM]),
      atgard: async (dom) => {
        dom.falt('show-settings').utlos('click');
        await flush();
        knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
        dom.falt('category-dialog-confirm').utlos('click');
      },
      halla: (anrop) => halletAnrop(anrop, 'DELETE', '/api/kategorier/egen-gym'),
      krav: (dom) => assert.equal(dom.falt('category-settings-error').textContent, '')
    }
  ];

  for (const { namn, plan, kategorier, atgard, byt = loggaUtOchIn, halla, krav } of fall) {
    await t.test(namn, async (t2) => {
      const valfria = kategorier === undefined ? {} : { kategorier };
      const { dom, anrop, kategorianrop } = await starta(t2, plan(), FRYST_IDAG, valfria);
      if (atgard !== undefined) {
        await atgard(dom, anrop);
      }
      await flush();
      const hallet = halla(anrop, kategorianrop);
      assert.notEqual(hallet, undefined, 'konto A:s anrop hölls inte kvar');
      await byt(dom);
      assert.equal(dom.falt('month-view').hidden, false, 'konto B är inte inloggat');
      hallet.kasta(AVVISAT());
      await flush();
      krav(dom);
    });
  }
});

const medBuffert = () => sparmalssvar([BUFFERT]);

// Varje formulär som sparar en post: knappen är på igen så snart svaret är läst och
// formuläret stängt, också medan vyn hämtas om (Etapp 1, "Byggt: rättelserna").
test('(SP1) nästa post går att spara medan omhämtningen efter den förra pågår, och ett dubbelklick ger ett anrop', async (t) => {
  const FORMULAR = [
    {
      namn: 'post', knapp: 'item-submit', kort: 'item-form-card', metod: 'POST', url: MANADSVAG, status: 201,
      oppna: (dom) => {
        dom.falt('add-fixed').utlos('click');
        fyllFormularet(dom);
      },
      skicka: skickaFormularet
    },
    {
      namn: 'budgettak', knapp: 'budget-submit', kort: 'budget-form', metod: 'PUT', url: `/api/budget/${MANAD}`, status: 200,
      oppna: (dom) => {
        dom.falt('add-budget').utlos('click');
        dom.falt('budget-category').value = 'housing';
        dom.falt('budget-amount').value = '9000';
      },
      skicka: skickaBudgetformularet
    },
    {
      namn: 'sparmål', knapp: 'goal-submit', kort: 'goal-form', metod: 'POST', url: '/api/sparmal', status: 201,
      oppna: (dom) => {
        dom.falt('add-goal').utlos('click');
        dom.falt('goal-name').value = 'Pension';
        dom.falt('goal-target').value = '100000';
      },
      skicka: (dom) => dom.falt('goal-form').utlos('submit', { preventDefault: () => undefined })
    },
    {
      namn: 'insättning', knapp: 'deposit-submit', kort: 'deposit-form', metod: 'POST', url: '/api/sparmal/', status: 201,
      oppna: (dom) => {
        knapp(sparmalsrader(dom)[0], 'goal-deposit').utlos('click');
        dom.falt('deposit-amount').value = '2500';
        dom.falt('deposit-date').value = FRYST_IDAG;
      },
      skicka: (dom) => dom.falt('deposit-form').utlos('submit', { preventDefault: () => undefined })
    }
  ];

  for (const { namn, knapp: knappId, kort, metod, url, status, oppna, skicka } of FORMULAR) {
    await t.test(namn, async (t2) => {
      const lage = { sparat: false };
      const start = planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, medBuffert);
      const { dom, anrop } = await starta(t2, (anropet, index) => (lage.sparat ? null : start(anropet, index)));
      const sparningar = () => anrop.filter((anropet) => anropet.method === metod && anropet.url.startsWith(url));

      oppna(dom);
      skicka(dom);
      skicka(dom);
      await flush();
      assert.equal(sparningar().length, 1, 'ett dubbelklick gav två anrop');
      assert.equal(dom.falt(knappId).disabled, true, 'knappen var på medan sparningen väntade');

      lage.sparat = true;
      sparningar()[0].svara({ status, json: {} });
      await flush();
      assert.equal(dom.falt(kort).hidden, true);
      const omhamtning = anrop.at(-1);
      assert.deepEqual([omhamtning.method, omhamtning.svara !== null], ['GET', true], 'omhämtningen hölls inte');
      assert.equal(dom.falt(knappId).disabled, false, 'knappen är avslagen under omhämtningen');

      oppna(dom);
      skicka(dom);
      await flush();
      assert.equal(sparningar().length, 2, 'nästa post sparades inte under omhämtningen');

      // Den förra omhämtningen blir klar medan den andra sparningen väntar.
      lage.sparat = false;
      omhamtning.svara(omhamtning.url.startsWith(SPARMALSVAG_PREFIX) ? medBuffert() : manadssvar([]));
      await flush();
      assert.equal(dom.falt(knappId).disabled, true, 'den förra sparningen slog på knappen för den andra');
      skicka(dom);
      await flush();
      assert.equal(sparningar().length, 2, 'ett dubbelklick på nästa post gav två anrop');
    });
  }
});

test('(SP2) ett äldre svar på räkningarna eller sparmålen skriver inte över ett nyare', async (t) => {
  const FALL = [
    {
      namn: 'räkningar', prefix: RAKNINGSVAG_PREFIX,
      spara: (dom) => {
        dom.falt('add-fixed').utlos('click');
        fyllFormularet(dom);
        skickaFormularet(dom);
      },
      nytt: rakningssvar(KORTETS_RAKNINGAR, PAMINNELSER), gammalt: RAKNINGAR_TOM, rader: (dom) => dom.falt('bill-list').children.length
    },
    {
      namn: 'sparmål', prefix: SPARMALSVAG_PREFIX,
      spara: (dom) => {
        dom.falt('add-goal').utlos('click');
        dom.falt('goal-name').value = 'Pension';
        dom.falt('goal-target').value = '100000';
        dom.falt('goal-form').utlos('submit', { preventDefault: () => undefined });
      },
      nytt: medBuffert(), gammalt: SPARMAL_TOM, rader: (dom) => sparmalsrader(dom).length
    }
  ];
  for (const { namn, prefix, spara, nytt, gammalt, rader } of FALL) {
    await t.test(namn, async (t2) => {
      const lage = { hall: false };
      const start = planInloggad(() => manadssvar([]), () => ({ status: 201, json: {} }));
      const { dom, anrop } = await starta(t2, (anropet, index) => (
        lage.hall && anropet.method === 'GET' && anropet.url.startsWith(prefix) ? null : start(anropet, index)
      ));
      lage.hall = true;
      for (let i = 0; i < 2; i += 1) {
        spara(dom);
        await flush();
      }
      const hallna = anrop.filter((anropet) => anropet.svara !== null);
      assert.equal(hallna.length, 2);
      hallna[1].svara(nytt);
      await flush();
      const antal = rader(dom);
      assert.equal(antal > 0, true);
      hallna[0].svara(gammalt);
      await flush();
      assert.equal(rader(dom), antal);
    });
  }
});

test('knappen Markera som betald är låst tills svaret kommit, så att två snabba klick inte ger två betalningar', async (t) => {
  const bill = rakning(HYRA_NYCKEL, 'Hyra', 1250000, '2026-09-18', 2, 'paminnelse', { interval: 'monthly' });
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => rakningssvar([bill]))
  );

  const betald = knapp(rakningsrader(dom)[0], 'bill-paid');
  assert.equal(betald.utlos('click'), true);
  await flush();

  assert.equal(anrop.length, 6);
  assert.equal(betald.disabled, true);
  assert.equal(betald.utlos('click'), false);
  assert.equal(anrop.length, 6);

  anrop[5].svara({ status: 204 });
  await flush();
  assert.equal(betald.disabled, false);
});

test('Påminn mig får sitt förval och sina gränser ur src/core/bill.js', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([])));

  const falt = dom.falt('item-remind-days');
  assert.equal(falt.getAttribute('min'), String(REMIND_DAYS_MIN));
  assert.equal(falt.getAttribute('max'), String(REMIND_DAYS_MAX));
  assert.equal(falt.value, '');
  dom.falt('add-bill').utlos('click');
  assert.equal(falt.value, String(REMIND_DAYS_DEFAULT));
});

test('räkningarna hämtas en gång och inte vid ett månadsbyte', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([])));

  assert.equal(anrop.filter((anropet) => anropet.url === RAKNINGSVAG).length, 1);

  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();
  assert.equal(dom.falt('month-prev').utlos('click'), true);
  await flush();

  assert.equal(anrop.length, 9);
  assert.equal(anrop.filter((anropet) => anropet.url === RAKNINGSVAG).length, 1);
});

test('ett 500 på räkningarnas väg visar serverns text i månadsvyn och lämnar kortet tomt', async (t) => {
  const serverns = 'Det gick inte att läsa dina uppgifter. Försök igen.';
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => ({ status: 500, json: { error: serverns } }))
  );

  assert.equal(dom.falt('month-error').textContent, serverns);
  assert.equal(rakningsrader(dom).length, 0);
  assert.equal(dom.falt('bill-empty').textContent, '');
  assert.equal(dom.falt('month-view').hidden, false);
});

test('ett avvisat fetch vid hämtningen av räkningarna visar den allmänna texten', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => new Error('nätverket svarar inte'))
  );

  assert.equal(dom.falt('month-error').textContent, GENERAL_ERROR);
  assert.equal(rakningsrader(dom).length, 0);
  assert.equal(dom.falt('bill-empty').textContent, '');
  assert.equal(dom.falt('month-view').hidden, false);
});

test('ett 401 på räkningarnas väg visar inloggningsvyn', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => MIG_401)
  );

  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
});

test('ett 200 utan läsbar lista ger ett tomt kort, och en okänd status ingen statusklass', async (t) => {
  const bills = [
    { ...rakning(`series:${EL_SERIE}:${MANAD}`, 'Utan dagar', 85000, '2026-09-13', -3, 'forfallen'), daysUntil: undefined },
    rakning(HYRA_NYCKEL, 'Okänd status', 1250000, '2026-09-18', 2, 'ingenting'),
    { ...rakning(TAND_NYCKEL, 'Utan belopp', 180000, '2026-09-30', 14, 'kommande'), amountOre: null }
  ];
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => rakningssvar(bills))
  );

  const rader = rakningsrader(dom);
  assert.equal(rader.length, 3);
  assert.equal(celltext(rader[0], 'bill-days'), overdueSinceText('2026-09-13', FRYST_IDAG));
  assert.deepEqual(rader[1].className.split(' '), ['item', 'bill']);
  assert.equal(celltext(rader[2], 'bill-amount'), formatSek(0));
});

function sparmal(id, name, fields) {
  return { id, name, ...fields };
}

function sparmalssvar(goals) {
  return { status: 200, json: { goals } };
}

function sparmalsrader(dom) {
  return dom.rader('goal-list');
}

function malstatusklass(rad) {
  const klasser = rad.className.split(' ');
  assert.deepEqual(klasser.slice(0, 2), ['item', 'goal'], 'raden saknar layoutklasserna');
  return klasser[2];
}

function stapeln(rad) {
  const svg = rad.children.find((barn) => barn.tagName === 'svg');
  assert.notEqual(svg, undefined, 'raden saknar stapeln');
  return svg;
}

function stapelfyllning(rad) {
  const rektanglar = stapeln(rad).children.filter((barn) => barn.tagName === 'rect');
  assert.equal(rektanglar.length, 2, 'stapeln ska ha ett spår och en fyllning');
  return rektanglar[1];
}

function stapelsparet(rad) {
  return stapeln(rad).children.filter((barn) => barn.tagName === 'rect')[0];
}

const BUFFERT = Object.freeze(
  sparmal('11111111-1111-4111-8111-aaaaaaaaaaaa', 'Buffert', {
    targetOre: 5000000,
    targetDate: '2027-06-30',
    savedOre: 2840000,
    leftOre: 2160000,
    percent: 57,
    monthsLeft: 8,
    perMonthOre: 270000,
    status: 'pagaende'
  })
);

const RESA = Object.freeze(
  sparmal('22222222-2222-4222-8222-bbbbbbbbbbbb', 'Resa', {
    targetOre: 1200000,
    targetDate: '2026-08-31',
    savedOre: 300000,
    leftOre: 900000,
    percent: 25,
    monthsLeft: 0,
    perMonthOre: 900000,
    status: 'forsenat'
  })
);

const CYKEL = Object.freeze(
  sparmal('33333333-3333-4333-8333-cccccccccccc', 'Cykel', {
    targetOre: 800000,
    targetDate: '2026-11-30',
    savedOre: 950000,
    leftOre: 0,
    percent: 100,
    monthsLeft: 2,
    perMonthOre: 0,
    status: 'klart'
  })
);

const PENSION = Object.freeze(
  sparmal('44444444-4444-4444-8444-dddddddddddd', 'Pension', {
    targetOre: 10000000,
    targetDate: null,
    savedOre: 1500000,
    leftOre: 8500000,
    percent: 15,
    monthsLeft: null,
    perMonthOre: null,
    status: 'pagaende'
  })
);

test('laddningen hämtar sparmålen med dagens datum i sökvägen, efter räkningarna', async (t) => {
  const { anrop } = await starta(t, planInloggad(() => manadssvar([])));

  assert.deepEqual(
    anrop.map((anropet) => `${anropet.method} ${anropet.url}`),
    ['GET /api/mig', `GET ${MANADSVAG}`, `GET ${RAKNINGSVAG}`, `GET ${SPARMALSVAG}`, `GET /api/rapport/${MANAD}/12`]
  );
});

test('(84) kortet visar namn, sparat av mål, stapel, procent och Kvar-raden', async (t) => {
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () =>
      sparmalssvar([BUFFERT, RESA, CYKEL])
    )
  );

  assert.equal(dom.falt('goal-card').hidden, false);

  const rader = sparmalsrader(dom);
  assert.equal(rader.length, 3);

  assert.equal(rader[0].tagName, 'li');
  assert.equal(rader[0].className, 'item goal goal-pagaende');
  assert.equal(malstatusklass(rader[0]), 'goal-pagaende');

  assert.equal(celltext(rader[0], 'goal-name'), 'Buffert');
  assert.equal(
    celltext(rader[0], 'goal-saved'),
    `${formatSek(2840000)} av ${formatSek(5000000)}`
  );
  assert.equal(celltext(rader[0], 'goal-percent'), '57 %');
  assert.equal(
    celltext(rader[0], 'goal-left'),
    `Kvar ${formatSek(2160000)} - spara ${formatSek(270000)} i månaden till juni 2027`
  );
  assert.equal(celltext(rader[0], 'goal-note'), '');

  const fyllning = stapelfyllning(rader[0]);
  assert.equal(stapeln(rader[0]).namespace, 'http://www.w3.org/2000/svg');
  assert.equal(fyllning.getAttribute('width'), '114');
  assert.equal(fyllning.getAttribute('class'), 'goal-bar goal-bar-pagaende');
  assert.equal(stapelsparet(rader[0]).getAttribute('width'), '200');
  assert.equal(stapelsparet(rader[0]).getAttribute('class'), 'goal-bar-track');
  assert.equal(fyllning.getAttribute('style'), null);

  assert.equal(malstatusklass(rader[1]), 'goal-forsenat');
  assert.equal(celltext(rader[1], 'goal-percent'), '25 %');
  assert.equal(celltext(rader[1], 'goal-note'), 'Slutdatumet har passerat');
  assert.equal(stapelfyllning(rader[1]).getAttribute('width'), '50');

  assert.equal(anrop.length, 5);
});

test('ett slutdatum utan månadstakt ger den korta Kvar-raden i stället för ett kast', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () =>
      sparmalssvar([sparmal(BUFFERT.id, 'Buffert', { ...BUFFERT, perMonthOre: null })])
    )
  );

  const rader = sparmalsrader(dom);
  assert.equal(rader.length, 1, 'raden ska ritas och inte falla bort');
  assert.equal(celltext(rader[0], 'goal-left'), `Kvar ${formatSek(2160000)}`);
});

test('(86) ett nått mål visas som klart med guldstapel och sin egen text', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () =>
      sparmalssvar([CYKEL])
    )
  );

  const rad = sparmalsrader(dom)[0];

  assert.equal(malstatusklass(rad), 'goal-klart');
  assert.equal(celltext(rad, 'goal-note'), 'Målet är nått');
  assert.equal(stapelfyllning(rad).getAttribute('class'), 'goal-bar goal-bar-klart');
  assert.equal(celltext(rad, 'goal-percent'), '100 %');
  assert.equal(stapelfyllning(rad).getAttribute('width'), '200');
  assert.equal(celltext(rad, 'goal-saved'), `${formatSek(950000)} av ${formatSek(800000)}`);
});

test('ett mål utan slutdatum visar Kvar-raden utan månadstakt', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () =>
      sparmalssvar([PENSION])
    )
  );

  const rad = sparmalsrader(dom)[0];

  assert.equal(celltext(rad, 'goal-left'), `Kvar ${formatSek(8500000)}`);
  assert.equal(celltext(rad, 'goal-percent'), '15 %');
  assert.equal(stapelfyllning(rad).getAttribute('width'), '30');
  assert.equal(malstatusklass(rad), 'goal-pagaende');
});

test('kortet ritas om i båda riktningarna när sparmålen hämtas om', async (t) => {
  const svar = ikoordning([
    sparmalssvar([BUFFERT, RESA, CYKEL]),
    sparmalssvar([PENSION]),
    sparmalssvar([])
  ]);
  const { dom } = await starta(
    t,
    planInloggad(
      () => manadssvar([]),
      () => ({ status: 201, json: { goal: { id: PENSION.id } } }),
      () => RAKNINGAR_TOM,
      svar
    )
  );

  const namn = () => sparmalsrader(dom).map((rad) => celltext(rad, 'goal-name'));
  assert.deepEqual(namn(), ['Buffert', 'Resa', 'Cykel']);

  const sparaMal = () => {
    dom.falt('add-goal').utlos('click');
    dom.falt('goal-name').value = 'Pension';
    dom.falt('goal-target').value = '100000';
    dom.falt('goal-target-date').value = '';
    dom.falt('goal-form').utlos('submit', { preventDefault: () => undefined });
  };

  sparaMal();
  await flush();
  assert.deepEqual(namn(), ['Pension']);

  sparaMal();
  await flush();
  assert.deepEqual(namn(), []);
  assert.equal(dom.falt('goal-card').hidden, false);
});

test('GOAL_NOTES nycklar står i GOAL_STATUSES, och pagaende har med flit ingen', async (t) => {
  const alla = GOAL_STATUSES.map((status, index) =>
    sparmal(`5${index}555555-5555-4555-8555-eeeeeeeeeeee`, `Mål ${status}`, {
      targetOre: 1000000,
      targetDate: '2027-01-31',
      savedOre: 250000,
      leftOre: 750000,
      percent: 25,
      monthsLeft: 4,
      perMonthOre: 187500,
      status
    })
  );
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () =>
      sparmalssvar(alla)
    )
  );

  const texter = new Map(
    sparmalsrader(dom).map((rad) => [malstatusklass(rad), celltext(rad, 'goal-note')])
  );

  assert.deepEqual(
    [...texter.keys()],
    GOAL_STATUSES.map((status) => `goal-${status}`)
  );
  assert.equal(texter.get('goal-klart'), 'Målet är nått');
  assert.equal(texter.get('goal-forsenat'), 'Slutdatumet har passerat');
  assert.equal(texter.get('goal-pagaende'), '');
});

test('en okänd status ger ingen statusklass och ingen text', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () =>
      sparmalssvar([sparmal(BUFFERT.id, 'Buffert', { ...BUFFERT, status: 'okand' })])
    )
  );

  const rad = sparmalsrader(dom)[0];
  assert.equal(rad.className, 'item goal');
  assert.equal(celltext(rad, 'goal-note'), '');
  assert.equal(stapelfyllning(rad).getAttribute('class'), 'goal-bar');
});

test('ett 200 utan läsbar lista ger ett tomt kort, och en kropp utan tal ger nollor', async (t) => {
  const svar = ikoordning([
    { status: 200 },
    sparmalssvar([sparmal(BUFFERT.id, 'Buffert', { status: 'pagaende' })])
  ]);
  const { dom } = await starta(
    t,
    planInloggad(
      () => manadssvar([]),
      () => ({ status: 201, json: { goal: { id: BUFFERT.id } } }),
      () => RAKNINGAR_TOM,
      svar
    )
  );

  assert.equal(dom.falt('goal-card').hidden, false);
  assert.equal(sparmalsrader(dom).length, 0);

  dom.falt('add-goal').utlos('click');
  dom.falt('goal-name').value = 'Buffert';
  dom.falt('goal-target').value = '50000';
  dom.falt('goal-form').utlos('submit', { preventDefault: () => undefined });
  await flush();

  const rad = sparmalsrader(dom)[0];
  assert.equal(celltext(rad, 'goal-saved'), `${formatSek(0)} av ${formatSek(0)}`);
  assert.equal(celltext(rad, 'goal-percent'), '0 %');
  assert.equal(celltext(rad, 'goal-left'), `Kvar ${formatSek(0)}`);
  assert.equal(stapelfyllning(rad).getAttribute('width'), '0');
});

test('+ Nytt sparmål sparar målet med POST och ritar om kortet ur en hämtning', async (t) => {
  const svar = ikoordning([sparmalssvar([]), sparmalssvar([BUFFERT])]);
  const { dom, anrop } = await starta(
    t,
    planInloggad(
      () => manadssvar([]),
      () => ({ status: 201, json: { goal: { id: BUFFERT.id } } }),
      () => RAKNINGAR_TOM,
      svar
    )
  );

  assert.equal(dom.falt('goal-form').hidden, true);
  dom.falt('add-goal').utlos('click');
  assert.equal(dom.falt('goal-form').hidden, false);

  dom.falt('goal-name').value = 'Buffert';
  dom.falt('goal-target').value = '50000';
  dom.falt('goal-target-date').value = '2027-06-30';

  let forhindrad = false;
  dom.falt('goal-form').utlos('submit', {
    preventDefault() {
      forhindrad = true;
    }
  });
  assert.equal(forhindrad, true, 'formuläret ska inte skickas av webbläsaren');
  await flush();

  assert.equal(anrop[5].method, 'POST');
  assert.equal(anrop[5].url, '/api/sparmal');
  assert.deepEqual(kropp(anrop[5]), {
    name: 'Buffert',
    targetSek: '50000',
    targetDate: '2027-06-30'
  });

  assert.equal(anrop[6].method, 'GET');
  assert.equal(anrop[6].url, SPARMALSVAG);
  assert.deepEqual(
    sparmalsrader(dom).map((rad) => celltext(rad, 'goal-name')),
    ['Buffert']
  );

  assert.equal(dom.falt('goal-form').hidden, true);
  assert.equal(dom.falt('goal-name').value, '');
});

test('(87) + Sätt in ökar savedOre och ritar om raden, med stapeln och procenten', async (t) => {
  const malId = '66666666-6666-4666-8666-ffffffffffff';
  const fore = sparmal(malId, 'Resefond', {
    targetOre: 5000000,
    targetDate: '2027-04-30',
    savedOre: 1150000,
    leftOre: 3850000,
    percent: 23,
    monthsLeft: 7,
    perMonthOre: 550000,
    status: 'pagaende'
  });
  const efter = sparmal(malId, 'Resefond', {
    ...fore,
    savedOre: 1400000,
    leftOre: 3600000,
    percent: 28,
    perMonthOre: 514286
  });

  const { dom, anrop } = await starta(
    t,
    planInloggad(
      () => manadssvar([]),
      () => ({ status: 201, json: { deposit: { id: '77777777-7777-4777-8777-999999999999' } } }),
      () => RAKNINGAR_TOM,
      ikoordning([sparmalssvar([fore]), sparmalssvar([efter])])
    )
  );

  const raden = () => sparmalsrader(dom)[0];

  assert.equal(celltext(raden(), 'goal-saved'), `${formatSek(1150000)} av ${formatSek(5000000)}`);
  assert.equal(celltext(raden(), 'goal-percent'), '23 %');
  assert.equal(stapelfyllning(raden()).getAttribute('width'), '46');
  assert.equal(
    celltext(raden(), 'goal-left'),
    `Kvar ${formatSek(3850000)} - spara ${formatSek(550000)} i månaden till april 2027`
  );

  assert.equal(dom.falt('deposit-form').hidden, true);
  assert.equal(knapp(raden(), 'goal-deposit').textContent, '+ Sätt in');
  assert.equal(knapp(raden(), 'goal-deposit').utlos('click'), true);
  assert.equal(dom.falt('deposit-form').hidden, false);
  assert.equal(anrop.length, 5);

  dom.falt('deposit-amount').value = '2500';
  dom.falt('deposit-date').value = FRYST_IDAG;

  let forhindrad = false;
  dom.falt('deposit-form').utlos('submit', {
    preventDefault() {
      forhindrad = true;
    }
  });
  assert.equal(forhindrad, true, 'formuläret ska inte skickas av webbläsaren');
  await flush();

  assert.equal(anrop[5].method, 'POST');
  assert.equal(anrop[5].url, `${SPARMALSVAG_PREFIX}${malId}/insattning`);
  assert.deepEqual(kropp(anrop[5]), { amountSek: '2500', madeOn: FRYST_IDAG });

  assert.equal(anrop[8].method, 'GET');
  assert.equal(anrop[8].url, SPARMALSVAG);

  assert.equal(sparmalsrader(dom).length, 1);
  assert.equal(celltext(raden(), 'goal-saved'), `${formatSek(1400000)} av ${formatSek(5000000)}`);
  assert.equal(celltext(raden(), 'goal-percent'), '28 %');
  assert.equal(stapelfyllning(raden()).getAttribute('width'), '56');
  assert.equal(
    celltext(raden(), 'goal-left'),
    `Kvar ${formatSek(3600000)} - spara ${formatSek(514286)} i månaden till april 2027`
  );
  assert.equal(malstatusklass(raden()), 'goal-pagaende');

  assert.equal(dom.falt('deposit-form').hidden, true);
  assert.equal(dom.falt('deposit-amount').value, '');
});

// (SM13): en insättning ändrar månadens siffror (ARKITEKTUR.md, spec 9,
// "Omhämtningen efter en insättning på ett sparmål").
const INSATTNINGSMAL = sparmal('66666666-6666-4666-8666-ffffffffffff', 'Resefond', {
  targetOre: 5000000, targetDate: null, savedOre: 1150000, leftOre: 3850000, percent: 23, monthsLeft: null, perMonthOre: null, status: 'pagaende'
});

async function sattIn(dom) {
  knapp(sparmalsrader(dom)[0], 'goal-deposit').utlos('click');
  dom.falt('deposit-amount').value = '300';
  dom.falt('deposit-date').value = FRYST_IDAG;
  dom.falt('deposit-form').utlos('submit', { preventDefault() {} });
  await flush();
}

const insattningsplan = (manader, mal, rapporter) => planInloggad(
  ikoordning(manader),
  () => ({ status: 201, json: { deposit: { id: '77777777-7777-4777-8777-999999999999' } } }),
  () => RAKNINGAR_TOM,
  ikoordning(mal),
  ikoordning(rapporter)
);

test('(SM13) en insättning hämtar om månaden, rapporten och målen i ordning, och vyn visar de nya svaren', async (t) => {
  const forsta = procentsvar(
    { incomeOre: 100000, expenseOre: 20000, savingOre: 10000, leftOre: 70000 },
    { incomeOre: 100000, expenseOre: 10000, savingOre: 0, leftOre: 90000 }
  );
  const andra = procentsvar(
    { incomeOre: 200000, expenseOre: 50000, savingOre: 40000, leftOre: 110000 },
    { incomeOre: 100000, expenseOre: 40000, savingOre: 0, leftOre: 60000 },
    [post('77777777-7777-4777-8777-999999999999', 'saving', 'Resefond', 30000, 'goals', { goalId: INSATTNINGSMAL.id })]
  );
  const { dom, anrop } = await starta(t, insattningsplan(
    [forsta, andra],
    [sparmalssvar([INSATTNINGSMAL])],
    [rapportsvar(KORT_RAPPORT), rapportsvar(LANG_RAPPORT)]
  ));
  const vyn = () => {
    const { spenderat, spenderatBelopp, sparat, sparatBelopp, planerat, jamforelse } = procentkortet(dom);
    return {
      inkomster: dom.falt('total-income').textContent,
      utgifter: dom.falt('total-expense').textContent,
      sparande: dom.falt('total-saving').textContent,
      kvar: dom.falt('total-left').textContent,
      spenderat,
      spenderatBelopp,
      sparat,
      sparatBelopp,
      planerat,
      jamforelse,
      sparposter: namnen(dom, 'saving').join(),
      rapport: rapportrader(dom).map((rad) => celltext(rad, 'report-total')).join()
    };
  };
  const fore = vyn();
  const antal = anrop.length;

  await sattIn(dom);

  assert.deepEqual(anrop.slice(antal).map((anropet) => `${anropet.method} ${anropet.url}`), [
    `POST ${SPARMALSVAG_PREFIX}${INSATTNINGSMAL.id}/insattning`,
    `GET ${MANADSVAG}`,
    `GET ${rapportvag(MANAD, 12)}`,
    `GET ${SPARMALSVAG}`
  ]);
  const efter = vyn();
  assert.deepEqual(efter, {
    inkomster: '2\u00a0000,00\u00a0kr',
    utgifter: '500,00\u00a0kr',
    sparande: '400,00\u00a0kr',
    kvar: '1\u00a0100,00\u00a0kr',
    spenderat: '25,0\u00a0%',
    spenderatBelopp: '500,00\u00a0kr',
    sparat: '75,0\u00a0%',
    sparatBelopp: '1\u00a0500,00\u00a0kr',
    planerat: 'varav planerat sparande 400,00\u00a0kr (20,0\u00a0%)',
    jamforelse: '\u2193 15,0 procentenheter mindre spenderat än i augusti',
    sparposter: 'Resefond',
    rapport: LANG_RAPPORT.map((rad) => formatSek(rad.totalOre)).join()
  });
  for (const [namn, varde] of Object.entries(efter)) {
    assert.notEqual(fore[namn], varde, `testdatan skiljer inte ${namn} åt`);
  }
});

test('(SM13) ett fel när målen hämtas om efter en insättning står kvar i #month-error', async (t) => {
  const { dom } = await starta(t, insattningsplan(
    [manadssvar([])],
    [sparmalssvar([INSATTNINGSMAL]), { status: 500, json: { error: 'Målen gick inte att läsa.' } }],
    [RAPPORT_TOM]
  ));
  assert.equal(dom.falt('month-error').textContent, '');
  await sattIn(dom);
  assert.equal(dom.falt('month-error').textContent, 'Målen gick inte att läsa.');
});

test('ett 400 från sparmålsvägen visar serverns text och lämnar formuläret öppet', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => ({
      status: 400,
      json: {
        error: 'Målbeloppet måste vara ett tal.',
        fieldErrors: [{ field: 'targetSek', message: 'Målbeloppet måste vara ett tal.' }]
      }
    }))
  );

  dom.falt('add-goal').utlos('click');
  dom.falt('goal-name').value = 'Buffert';
  dom.falt('goal-target').value = 'abc';
  dom.falt('goal-form').utlos('submit', { preventDefault: () => undefined });
  await flush();

  assert.equal(dom.falt('goal-form-error').textContent, 'Målbeloppet måste vara ett tal.');
  assert.equal(dom.falt('goal-form').hidden, false);
  assert.equal(dom.falt('goal-name').value, 'Buffert', 'fälten ska inte tömmas av ett fel');
});

test('knappen Spara i sparmålsformuläret är låst tills svaret kommit', async (t) => {
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null)
  );

  dom.falt('add-goal').utlos('click');
  dom.falt('goal-name').value = 'Buffert';
  dom.falt('goal-target').value = '50000';
  dom.falt('goal-form').utlos('submit', { preventDefault: () => undefined });
  await flush();

  assert.equal(anrop.length, 6);
  assert.equal(dom.falt('goal-submit').disabled, true);

  dom.falt('goal-form').utlos('submit', { preventDefault: () => undefined });
  await flush();
  assert.equal(anrop.length, 6);

  anrop[5].svara({ status: 201, json: { goal: { id: BUFFERT.id } } });
  await flush();
  assert.equal(dom.falt('goal-submit').disabled, false);
});

test('ett avvisat fetch vid en sparning av ett sparmål visar den allmänna texten', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => new Error('nätverket nere'))
  );

  dom.falt('add-goal').utlos('click');
  dom.falt('goal-name').value = 'Buffert';
  dom.falt('goal-target').value = '50000';
  dom.falt('goal-form').utlos('submit', { preventDefault: () => undefined });
  await flush();

  assert.equal(dom.falt('goal-form-error').textContent, GENERAL_ERROR);
  assert.equal(dom.falt('goal-submit').disabled, false);
});

test('Avbryt i sparmålsformuläret stänger det utan att skicka något anrop', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([])));

  dom.falt('add-goal').utlos('click');
  dom.falt('goal-name').value = 'Buffert';
  assert.equal(dom.falt('goal-cancel').utlos('click'), true);

  assert.equal(dom.falt('goal-form').hidden, true);
  assert.equal(dom.falt('goal-name').value, '');
  assert.equal(anrop.length, 5);
});

test('ett 500 på sparmålens väg visar serverns text och lämnar kortet dolt', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () => ({
      status: 500,
      json: { error: 'Databasen kunde inte läsas.' }
    }))
  );

  assert.equal(dom.falt('month-error').textContent, 'Databasen kunde inte läsas.');
  assert.equal(dom.falt('goal-card').hidden, true);
});

test('ett avvisat fetch vid hämtningen av sparmålen visar den allmänna texten', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(
      () => manadssvar([]),
      () => null,
      () => RAKNINGAR_TOM,
      () => new Error('nätverket nere')
    )
  );

  assert.equal(dom.falt('month-error').textContent, GENERAL_ERROR);
  assert.equal(dom.falt('goal-card').hidden, true);
});

test('ett 401 på sparmålens väg visar inloggningsvyn', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () => MIG_401)
  );

  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
});

const MALCELLER = Object.freeze(['goal-saved', 'goal-percent', 'goal-left']);

function kallanUtanKommentarer(kalla) {
  return kalla
    .split('\n')
    .filter((rad) => !rad.trimStart().startsWith('//'))
    .join('\n');
}

test('app.js räknar aldrig fram sparmålskortets tal själv', async () => {
  const kalla = await fs.readFile(APP_KALLA_PATH, 'utf8');

  for (const sats of kalla.split(';')) {
    const traffar = MALCELLER.filter((namn) => sats.includes(namn));
    if (traffar.length === 0) {
      continue;
    }
    for (const forbjudet of ['reduce', 'for (', 'for(', '.map(']) {
      assert.equal(
        sats.includes(forbjudet),
        false,
        `satsen med ${traffar.join(', ')} innehåller ${forbjudet}: ${sats.trim()}`
      );
    }
  }

  for (const falt of ['savedOre', 'targetOre', 'leftOre', 'perMonthOre', 'percent']) {
    assert.equal(kalla.includes(`goal.${falt}`), true, `app.js läser inte goal.${falt} ur svaret`);
  }

  for (const namn of ['PERCENT_MIN', 'PERCENT_FULL', 'GOAL_STATUSES']) {
    assert.equal(kalla.includes(namn), true, `app.js läser inte ${namn} ur src/core/goal.js`);
  }

  assert.equal(kalla.includes('GOAL_STATUSES.includes(status)'), true);

  const koden = kallanUtanKommentarer(kalla);
  assert.deepEqual(
    GOAL_STATUSES.filter((status) => koden.includes(status)),
    ['klart', 'forsenat'],
    'bara de statusvärden som har ett utseende får stå skrivna i app.js'
  );
});

const REPORT_EMPTY_TEXT = 'Inget att visa för perioden.';

const RAPPORTKOLUMNER = Object.freeze([
  ['Slag', 'report-kind'],
  ['Kategori', 'report-category'],
  ['Snitt per månad', 'report-average'],
  ['Summa', 'report-total'],
  ['Tak', 'report-budget'],
  ['Över taket', 'report-over']
]);

const RAPPORT_UPPMARKNING = [
  '<section class="card" id="report-card" hidden>',
  '<h3>Rapport</h3>',
  '<div class="report-periods">',
  '<button type="button" class="secondary" id="report-period-3" aria-pressed="false">3 mån</button>',
  '<button type="button" class="secondary" id="report-period-6" aria-pressed="false">6 mån</button>',
  '<button type="button" class="secondary" id="report-period-12" aria-pressed="false">12 mån</button></div>',
  '<div id="report-chart" class="chart"></div>',
  '<p class="empty-state" id="report-chart-empty"></p>',
  '<p class="lead" id="report-average-note"></p>',
  '<table class="report-table" role="table">',
  '<thead role="rowgroup"><tr role="row">',
  ...['Slag', 'Kategori', 'Snitt per månad', 'Summa', 'Tak', 'Över taket'].map((rubrik) => `<th scope="col" role="columnheader">${rubrik}</th>`),
  '</tr></thead>',
  '<tbody id="report-rows" role="rowgroup"></tbody></table>',
  '<p class="empty-state" id="report-empty"></p>',
  '<button type="button" class="secondary" id="report-download">Hämta som CSV</button></section>',
  '<p class="form-error" id="report-error" role="alert"></p>'
].join('');

const rapportvag = (manad, antal) => `${RAPPORTVAG_PREFIX}${manad}/${antal}`;

function rapportrad(kind, category, perMonthOre, budgetPerMonthOre, overBudgetMonths) {
  const totalOre = perMonthOre.reduce((summa, belopp) => summa + belopp, 0);
  return {
    kind,
    category,
    perMonthOre,
    totalOre,
    averageOre: divideRoundHalfUp(totalOre, perMonthOre.length),
    budgetPerMonthOre,
    overBudgetMonths,
    budgetOre: budgetPerMonthOre.at(-1),
    budgetMonths: budgetPerMonthOre.filter((tak) => Number.isSafeInteger(tak)).length
  };
}

function rapportsvar(rows, months = ['2026-07', '2026-08', MANAD], countedMonths = months.length) {
  return { status: 200, json: { months, countedMonths, rows, largest: null } };
}

const LANG_RAPPORT = Object.freeze([
  rapportrad('income', 'other_income', [3000000, 3000000, 3000000], [null, null, null], 0),
  rapportrad('expense', 'housing', [1200000, 1200000, 1200000], [1000000, null, 1250000], 1),
  rapportrad('expense', 'transport', [150000, 150000, 150000], [null, null, null], 0),
  rapportrad('expense', 'other_variable', [0, 0, 0], [undefined, 50000, 50000], 0)
]);
const KORT_RAPPORT = Object.freeze([
  rapportrad('expense', 'loan', [10000, 20000, 30000], [null, null, null], 0)
]);

function rapportrader(dom) {
  return dom.rader('report-rows');
}

function rapportsvgen(dom) {
  const barn = dom.falt('report-chart').children;
  assert.equal(barn.length, 1, 'rapportens diagram har inte exakt ett barn');
  return barn[0];
}

function markeringen(dom) {
  return [3, 6, 12].map((antal) => dom.falt(`report-period-${antal}`).getAttribute('aria-pressed'));
}

function utanKommentarer(kalla) {
  return kalla.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

test('(90) rapportens uppmärkning står i index.html, och perioderna ligger inom serverns tak', async () => {
  const html = await fs.readFile(INDEX_PATH, 'utf8');
  for (const id of ['report-card']) {
    const taggen = new RegExp(`<section[^>]*id="${id}"[^>]*>`).exec(html);
    assert.notEqual(taggen, null, `${id} saknas i index.html`);
    assert.equal(taggen[0].includes(' hidden'), true, `${id} bär inte hidden från början`);
  }
  assert.equal(html.includes('id="report-download">Hämta som CSV<'), true);
  assert.deepEqual(RAPPORTKOLUMNER.map(([rubrik]) => rubrik), ['Slag', 'Kategori', 'Snitt per månad', 'Summa', 'Tak', 'Över taket']);
  assert.equal(/<div class="report-periods">/.test(html), true, 'div.report-periods saknas');
  assert.equal(/<table class="report-table" role="table">/.test(html), true, 'table.report-table saknas');

  const forsta = '<section class="card" id="report-card" hidden>';
  const sista = '<p class="form-error" id="report-error" role="alert"></p>';
  const fran = html.indexOf(forsta);
  const till = html.indexOf(sista);
  assert.notEqual(fran, -1, 'rapportkortets öppnande tagg saknas i index.html');
  assert.notEqual(till, -1, 'rapportens felrad saknas i index.html');
  const utdraget = html
    .slice(fran, till + sista.length)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><')
    .trim();
  assert.equal(utdraget, RAPPORT_UPPMARKNING);

  const kod = utanKommentarer(await fs.readFile(APP_KALLA_PATH, 'utf8'));
  const traff = /const REPORT_PERIODS = Object\.freeze\(\[([0-9, ]+)\]\);/.exec(kod);
  assert.notEqual(traff, null, 'REPORT_PERIODS saknas i app.js');
  const perioder = traff[1].split(',').map((tal) => Number(tal.trim()));
  assert.equal(perioder.length > 0, true);
  for (const antal of perioder) {
    assert.equal(Number.isInteger(antal), true, String(antal));
    assert.equal(antal >= OVERVIEW_MIN_MONTHS && antal <= OVERVIEW_MAX_MONTHS, true, `${antal} ligger utanför taket`);
    assert.equal(html.includes(`id="report-period-${antal}" aria-pressed="false">${antal} mån<`), true, `knappen för ${antal} saknas`);
  }
});

test('(91) rapportens diagram ritas med renderChart: bara utgifter, totalOre, ingen stapel på noll', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () => SPARMAL_TOM, () => rapportsvar(LANG_RAPPORT))
  );
  const svg = rapportsvgen(dom);
  const staplar = svg.children.filter((barn) => barn.tagName === 'rect' && barn.getAttribute('class').split(' ')[0] === 'chart-bar');
  assert.equal(staplar.length, 2);
  assert.equal(staplar[0].getAttribute('width'), '100');
  assert.equal(staplar[1].getAttribute('width'), String(Math.round((450000 * 100) / 3600000)));
  assert.deepEqual(
    medKlass(svg, 'chart-amount').map((text) => text.textContent),
    [formatSek(3600000), formatSek(450000)]
  );
  assert.deepEqual(
    medKlass(svg, 'chart-label').map((text) => text.textContent),
    [kategorinamn('housing'), kategorinamn('transport')]
  );
  assert.equal(dom.falt('report-chart-empty').textContent, '');

  const kod = utanKommentarer(await fs.readFile(APP_KALLA_PATH, 'utf8'));
  assert.equal(kod.split("'chart-bar'").length - 1, 1);
});

test('(91) staplarna står i fallande belopp också när rapportens rader inte gör det', async (t) => {
  const rader = [
    rapportrad('expense', 'transport', [100000, 100000, 100000], [null, null, null], 0),
    rapportrad('expense', 'loan', [400000, 400000, 400000], [null, null, null], 0)
  ];
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () => SPARMAL_TOM, () => rapportsvar(rader))
  );
  const svg = rapportsvgen(dom);
  assert.deepEqual(
    medKlass(svg, 'chart-label').map((text) => text.textContent),
    [kategorinamn('loan'), kategorinamn('transport')]
  );
  const staplar = svg.children.filter((barn) => barn.tagName === 'rect');
  assert.deepEqual(staplar.map((stapel) => stapel.getAttribute('width')), ['100', '25']);
});

test('(92) en tabellrad per slag och kategori, med tak och Över taket enligt F1 och F2', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(
      () => manadssvar([]),
      () => null,
      () => RAKNINGAR_TOM,
      () => SPARMAL_TOM,
      (anropet) => (anropet.url.endsWith('/12') ? rapportsvar(LANG_RAPPORT) : rapportsvar(KORT_RAPPORT))
    )
  );
  const rader = rapportrader(dom);
  assert.equal(rader.length, 4);
  const klasser = RAPPORTKOLUMNER.map(([, klass]) => klass);
  for (const rad of rader) {
    assert.equal(rad.tagName, 'tr');
    assert.equal(rad.className, 'report-row');
    assert.deepEqual(rad.children.map((barn) => barn.className), klasser);
    assert.deepEqual(rad.children.map((barn) => barn.tagName), klasser.map(() => 'td'));
    // (PU7): etiketterna i blocken på en smal skärm är kolumnernas rubriker, utom för slaget och kategorin.
    assert.equal(rad.getAttribute('role'), 'row');
    assert.deepEqual(rad.children.map((barn) => barn.getAttribute('role')), klasser.map(() => 'cell'));
    assert.deepEqual(rad.children.map((barn) => barn.getAttribute('data-label') ?? null), [null, null, ...RAPPORTKOLUMNER.slice(2).map(([rubrik]) => rubrik)]);
  }
  const celler = (rad) => klasser.map((klass) => celltext(rad, klass));
  assert.deepEqual(celler(rader[0]), [
    ITEM_KIND_LABELS.income, kategorinamn('other_income'), formatSek(3000000), formatSek(9000000), '', ''
  ]);
  assert.deepEqual(celler(rader[1]), [
    ITEM_KIND_LABELS.expense, kategorinamn('housing'), formatSek(1200000), formatSek(3600000), formatSek(1250000), '1 av 2'
  ]);
  assert.deepEqual(celler(rader[2]).slice(4), ['', '']);
  assert.deepEqual(celler(rader[3]).slice(4), [formatSek(50000), '0 av 2']);

  assert.equal(dom.falt('report-period-3').utlos('click'), true);
  await flush();
  assert.equal(rapportrader(dom).length, 1);
  assert.equal(celltext(rapportrader(dom)[0], 'report-category'), kategorinamn('loan'));
});

test('(PU7) rapporten säger hur många månader snittet räknas på, och cellerna är serverns tal', async (t) => {
  const rad = { ...rapportrad('expense', 'housing', [0, 200000, 400000], [50000, 60000, 70000], 2), averageOre: 300001, budgetOre: 60000, budgetMonths: 2 };
  const utanSnitt = { ...rapportrad('saving', 'investments', [0, 0, 500], [null, null, null], 0), averageOre: null };
  const { dom } = await starta(t, planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () => SPARMAL_TOM, ikoordning([
    rapportsvar([rad], undefined, 2), rapportsvar([rad], undefined, 1), rapportsvar([utanSnitt], undefined, 0), rapportsvar([rad], undefined, 3)
  ])));
  const mening = () => dom.falt('report-average-note').textContent;
  assert.equal(mening(), 'Snittet räknas på 2 månader med inkomster eller utgifter.');
  const [enda] = rapportrader(dom);
  assert.deepEqual(['report-average', 'report-total', 'report-budget', 'report-over'].map((klass) => celltext(enda, klass)), [formatSek(300001), formatSek(600000), formatSek(60000), '2 av 2']);
  dom.falt('report-period-3').utlos('click');
  await flush();
  assert.equal(mening(), 'Snittet räknas på 1 månad med inkomster eller utgifter.');
  dom.falt('report-period-6').utlos('click');
  await flush();
  assert.equal(mening(), '');
  assert.equal(celltext(rapportrader(dom)[0], 'report-average'), '');
  dom.falt('report-period-12').utlos('click');
  await flush();
  assert.equal(mening(), 'Snittet räknas på 3 månader med inkomster eller utgifter.');
});

test('(92) ett slutmånadstak som inte är ett säkert heltal ger en tom cell och aldrig texten NaN', async (t) => {
  const rader = [
    rapportrad('expense', 'housing', [100, 100, 100], [50000, 50000, undefined], 0),
    rapportrad('expense', 'loan', [100, 100, 100], [50000, 50000, NaN], 0)
  ];
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () => SPARMAL_TOM, () => rapportsvar(rader))
  );
  assert.equal(rapportrader(dom).length, 2);
  for (const rad of rapportrader(dom)) {
    assert.equal(celltext(rad, 'report-budget'), '');
    assert.equal(celltext(rad, 'report-over'), '0 av 2');
  }
});

test('(93) en tom rapport ger båda tomtexterna, och en rapport med rader därefter tömmer tomtexten', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(
      () => manadssvar([]),
      () => null,
      () => RAKNINGAR_TOM,
      () => SPARMAL_TOM,
      ikoordning([rapportsvar([]), rapportsvar(KORT_RAPPORT)])
    )
  );
  assert.equal(dom.falt('report-chart-empty').textContent, CHART_EMPTY_TEXT);
  assert.equal(dom.falt('report-empty').textContent, REPORT_EMPTY_TEXT);
  assert.equal(rapportrader(dom).length, 0);

  assert.equal(dom.falt('report-period-6').utlos('click'), true);
  await flush();
  assert.equal(dom.falt('report-empty').textContent, '');
  assert.equal(dom.falt('report-chart-empty').textContent, '');
  assert.equal(rapportrader(dom).length, 1);
});

test('(94) perioden: 12 från start, 3 efter ett klick, och ett 500 på 6 lämnar 3 kvar', async (t) => {
  const serverns = 'Det gick inte att läsa dina uppgifter. Försök igen.';
  const { dom, anrop } = await starta(
    t,
    planInloggad(
      () => manadssvar([]),
      () => null,
      () => RAKNINGAR_TOM,
      () => SPARMAL_TOM,
      (anropet) => {
        if (anropet.url.endsWith('/12')) {
          return rapportsvar(LANG_RAPPORT);
        }
        if (anropet.url.endsWith('/3')) {
          return null;
        }
        return { status: 500, json: { error: serverns } };
      }
    )
  );
  assert.equal(anrop[4].method, 'GET');
  assert.equal(anrop[4].url, rapportvag(MANAD, 12));
  assert.deepEqual(markeringen(dom), ['false', 'false', 'true']);

  assert.equal(dom.falt('report-period-3').utlos('click'), true);
  await flush();
  assert.equal(anrop.length, 6);
  assert.equal(anrop[5].url, rapportvag(MANAD, 3));
  assert.equal(dom.falt('report-period-3').disabled, true);
  assert.deepEqual(markeringen(dom), ['false', 'false', 'true']);
  assert.equal(dom.falt('report-period-3').utlos('click'), false);
  assert.equal(anrop.length, 6);
  anrop[5].svara(rapportsvar(KORT_RAPPORT));
  await flush();
  assert.equal(dom.falt('report-period-3').disabled, false);
  assert.deepEqual(markeringen(dom), ['true', 'false', 'false']);
  assert.equal(rapportrader(dom).length, 1);

  assert.equal(dom.falt('report-period-6').utlos('click'), true);
  await flush();
  assert.equal(anrop[6].url, rapportvag(MANAD, 6));
  assert.deepEqual(markeringen(dom), ['true', 'false', 'false']);
  assert.equal(rapportrader(dom).length, 1);
  assert.equal(dom.falt('report-error').textContent, serverns);
  assert.equal(dom.falt('month-error').textContent, '');
  assert.equal(dom.falt('report-period-6').disabled, false);
  assert.equal(dom.falt('report-card').hidden, false);

  assert.equal(dom.falt('month-prev').utlos('click'), true);
  await flush();
  assert.equal(anrop.at(-1).url, rapportvag(FOREGAENDE_MANAD, 3));
});

test('(95) rapporten följer månaden vid månadsbyte och efter en lyckad ändring', async (t) => {
  const { dom, anrop } = await starta(
    t,
    planInloggad(
      () => manadssvar(treSlagsposter()),
      (anropet) => {
        if (anropet.method === 'DELETE') {
          return { status: 204 };
        }
        if (anropet.method === 'PUT') {
          return { status: 200, json: { budgets: [] } };
        }
        return { status: 201, json: { item: null } };
      },
      () => RAKNINGAR_TOM,
      () => SPARMAL_TOM,
      () => rapportsvar(KORT_RAPPORT)
    )
  );
  dom.falt('report-period-3').utlos('click');
  await flush();
  assert.equal(anrop[5].url, rapportvag(MANAD, 3));

  assert.equal(dom.falt('month-prev').utlos('click'), true);
  await flush();
  assert.equal(anrop.length, 8, 'månadsbytet hämtade inte rapporten');
  assert.equal(anrop[6].url, `/api/manad/${FOREGAENDE_MANAD}`);
  assert.equal(anrop[7].url, rapportvag(FOREGAENDE_MANAD, 3));

  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom);
  skickaFormularet(dom);
  await flush();
  assert.equal(anrop.length, 12, 'sparningen hämtade inte rapporten');
  assert.equal(anrop[8].method, 'POST');
  assert.equal(anrop[9].url, `/api/manad/${FOREGAENDE_MANAD}`);
  assert.equal(anrop[10].url, rapportvag(FOREGAENDE_MANAD, 3));

  bekrafta(dom.poster('saving')[0]).utlos('click');
  await flush();
  assert.equal(anrop.length, 16, 'borttagningen hämtade inte rapporten');
  assert.equal(anrop[12].method, 'DELETE');
  assert.equal(anrop[13].url, `/api/manad/${FOREGAENDE_MANAD}`);
  assert.equal(anrop[14].url, rapportvag(FOREGAENDE_MANAD, 3));

  dom.falt('add-budget').utlos('click');
  dom.falt('budget-category').value = 'housing';
  dom.falt('budget-amount').value = '9000';
  skickaBudgetformularet(dom);
  await flush();
  assert.equal(anrop.length, 19, 'taket hämtade inte rapporten');
  assert.equal(anrop[16].method, 'PUT');
  assert.equal(anrop[17].url, '/api/manad/' + FOREGAENDE_MANAD);
  assert.equal(anrop[18].url, rapportvag(FOREGAENDE_MANAD, 3));
});

test('(96) hämtningens felvägar vid sidladdning: avvisat fetch, 500 och 401', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () => SPARMAL_TOM, () => new Error('nätet nere'))
  );
  assert.equal(dom.falt('report-error').textContent, GENERAL_ERROR);
  assert.equal(dom.falt('month-error').textContent, '');
  assert.equal(dom.falt('report-card').hidden, true);
});

test('(96) ett 500 vid sidladdning ger serverns text och båda sektionerna dolda', async (t) => {
  const serverns = 'Det gick inte att läsa dina uppgifter. Försök igen.';
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () => SPARMAL_TOM, () => ({ status: 500, json: { error: serverns } }))
  );
  assert.equal(dom.falt('report-error').textContent, serverns);
  assert.equal(dom.falt('month-error').textContent, '');
  assert.equal(dom.falt('report-card').hidden, true);
});

test('(96) ett 401 vid sidladdning visar inloggningsvyn', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_TOM, () => SPARMAL_TOM, () => MIG_401)
  );
  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);
  assert.equal(dom.falt('month-error').textContent, '');
  assert.equal(dom.falt('report-error').textContent, '');
});

function objektUrl() {
  const fatt = [];
  const createObjectURL = (blob) => {
    fatt.push(blob);
    return `blob:attrapp/${fatt.length}`;
  };
  return { fatt, createObjectURL };
}

test('(97) nedladdningen hämtar den rapport som syns och sparar Bloben under reportFileName', async (t) => {
  const fil = new Blob(['csv'], { type: 'text/csv; charset=utf-8' });
  const { fatt, createObjectURL } = objektUrl();
  const { dom, anrop } = await starta(
    t,
    planInloggad(
      ikoordning([manadssvar([]), { status: 500, json: { error: 'fel' } }]),
      () => null,
      () => RAKNINGAR_TOM,
      () => SPARMAL_TOM,
      (anropet) => {
        if (anropet.url.endsWith('/csv')) {
          return { status: 200, blob: fil };
        }
        return anropet.url.startsWith(rapportvag(MANAD, '')) ? rapportsvar(KORT_RAPPORT) : { status: 500, json: { error: 'fel' } };
      }
    ),
    FRYST_IDAG,
    { createObjectURL }
  );

  assert.equal(dom.falt('report-period-3').utlos('click'), true);
  await flush();

  dom.falt('month-next').utlos('click');
  await flush();

  assert.equal(dom.falt('report-download').utlos('click'), true);
  await flush();
  const nedladdning = anrop.at(-1);
  assert.equal(nedladdning.method, 'GET');
  assert.equal(nedladdning.url, `${rapportvag(MANAD, 3)}/csv`);
  assert.equal(fatt.length, 1);
  assert.equal(fatt[0] === fil, true, 'createObjectURL fick inte attrappens Blob');
  assert.deepEqual(dom.klick, [{ href: 'blob:attrapp/1', download: reportFileName(MANAD) }]);
  assert.equal(dom.klick[0].download, 'hemochekonomi-2026-09.csv');
  assert.equal(dom.falt('report-download').disabled, false);
});

for (const [namn, svar, kontroll] of [
  ['ett avvisat fetch ger den allmänna texten', () => new Error('nätet nere'), (dom) => {
    assert.equal(dom.falt('report-error').textContent, GENERAL_ERROR);
    assert.equal(dom.falt('month-error').textContent, '');
  }],
  ['ett 500 ger serverns text', () => ({ status: 500, json: { error: 'Serverns text.' } }), (dom) => {
    assert.equal(dom.falt('report-error').textContent, 'Serverns text.');
    assert.equal(dom.falt('month-error').textContent, '');
  }],
  ['ett 200 utan läsbar kropp ger den allmänna texten', () => ({ status: 200 }), (dom) => {
    assert.equal(dom.falt('report-error').textContent, GENERAL_ERROR);
    assert.equal(dom.falt('month-error').textContent, '');
  }],
  ['ett 401 visar inloggningsvyn', () => MIG_401, (dom) => {
    assert.equal(dom.falt('login-view').hidden, false);
    assert.equal(dom.falt('month-view').hidden, true);
  }]
]) {
  test(`(98) vid nedladdning: ${namn}, och createObjectURL anropas inte`, async (t) => {
    const { fatt, createObjectURL } = objektUrl();
    let csvSvar = null;
    const { dom, anrop } = await starta(
      t,
      planInloggad(
        () => manadssvar([]),
        () => null,
        () => RAKNINGAR_TOM,
        () => SPARMAL_TOM,
        (anropet) => (anropet.url.endsWith('/csv') ? csvSvar : rapportsvar(KORT_RAPPORT))
      ),
      FRYST_IDAG,
      { createObjectURL }
    );
    assert.equal(dom.falt('report-download').utlos('click'), true);
    await flush();
    assert.equal(dom.falt('report-download').disabled, true);
    assert.equal(dom.falt('report-download').utlos('click'), false);
    const forsta = anrop.at(-1);
    forsta.svara({ status: 200, blob: new Blob(['a']) });
    await flush();
    assert.equal(dom.falt('report-download').disabled, false);
    assert.equal(fatt.length, 1);

    csvSvar = svar();
    assert.equal(dom.falt('report-download').utlos('click'), true);
    await flush();
    kontroll(dom);
    assert.equal(fatt.length, 1, 'createObjectURL anropades efter ett fel');
    assert.equal(dom.klick.length, 1);
    assert.equal(dom.falt('report-download').disabled, false);
  });
}

const RAKNINGARNAS_FEL = 'Räkningarnas fel.';
const RAKNINGAR_500 = Object.freeze({ status: 500, json: { error: RAKNINGARNAS_FEL } });

for (const [namn, svaraRapporten] of [
  ['200', (anropet) => anropet.svara(rapportsvar(KORT_RAPPORT))],
  ['500', (anropet) => anropet.svara({ status: 500, json: { error: 'Serverns text.' } })],
  ['avvisade fetch', (anropet) => anropet.kasta(new Error('nätet nere'))]
]) {
  test(`(100) vid sidladdning: rapportens ${namn} rör inte räkningarnas fel i #month-error`, async (t) => {
    const { dom, anrop } = await starta(
      t,
      planInloggad(() => manadssvar([]), () => null, () => RAKNINGAR_500, () => SPARMAL_TOM, () => null)
    );
    await flush();
    assert.equal(anrop[4].url, rapportvag(MANAD, 12));
    assert.equal(dom.falt('month-error').textContent, RAKNINGARNAS_FEL);
    assert.equal(dom.falt('report-error').textContent, '');

    svaraRapporten(anrop[4]);
    await flush();
    assert.equal(dom.falt('month-error').textContent, RAKNINGARNAS_FEL);
  });
}

for (const [namn, csvSvar] of [
  ['200 med en Blob', () => ({ status: 200, blob: new Blob(['csv']) })],
  ['500', () => ({ status: 500, json: { error: 'Serverns text.' } })],
  ['ett avvisat fetch', () => new Error('nätet nere')],
  ['200 där blob() avvisar', () => ({ status: 200 })]
]) {
  test(`(100) vid nedladdning: ${namn} rör inte räkningarnas fel i #month-error`, async (t) => {
    const { createObjectURL } = objektUrl();
    const { dom } = await starta(
      t,
      planInloggad(
        () => manadssvar([]),
        () => null,
        () => RAKNINGAR_500,
        () => SPARMAL_TOM,
        (anropet) => (anropet.url.endsWith('/csv') ? csvSvar() : rapportsvar(KORT_RAPPORT))
      ),
      FRYST_IDAG,
      { createObjectURL }
    );
    await flush();
    assert.equal(dom.falt('month-error').textContent, RAKNINGARNAS_FEL);
    assert.equal(dom.falt('report-error').textContent, '');
    assert.equal(dom.falt('report-card').hidden, false);

    assert.equal(dom.falt('report-download').utlos('click'), true);
    await flush();
    assert.equal(dom.falt('month-error').textContent, RAKNINGARNAS_FEL);
  });
}

test('(100) en pågående hämtning tömmer inte #report-error vid periodbyte', async (t) => {
  const { dom, anrop } = await starta(
    t,
    planInloggad(
      () => manadssvar([]),
      () => null,
      () => RAKNINGAR_TOM,
      () => SPARMAL_TOM,
      ikoordning([rapportsvar(LANG_RAPPORT), { status: 500, json: { error: 'Serverns text.' } }, null])
    )
  );
  dom.falt('report-period-6').utlos('click');
  await flush();
  assert.equal(dom.falt('report-error').textContent, 'Serverns text.');

  dom.falt('report-period-3').utlos('click');
  await flush();
  const hangande = anrop.at(-1);
  assert.equal(hangande.url, rapportvag(MANAD, 3));
  assert.equal(dom.falt('report-error').textContent, 'Serverns text.', 'texten försvann innan svaret kom');

  hangande.svara(rapportsvar(KORT_RAPPORT));
  await flush();
  assert.equal(dom.falt('report-error').textContent, '');
});

test('(100) en pågående hämtning tömmer inte #report-error vid nedladdning', async (t) => {
  const { createObjectURL } = objektUrl();
  const csvSvar = ikoordning([{ status: 500, json: { error: 'Serverns text.' } }, null]);
  const { dom, anrop } = await starta(
    t,
    planInloggad(
      () => manadssvar([]),
      () => null,
      () => RAKNINGAR_TOM,
      () => SPARMAL_TOM,
      (anropet) => (anropet.url.endsWith('/csv') ? csvSvar() : rapportsvar(KORT_RAPPORT))
    ),
    FRYST_IDAG,
    { createObjectURL }
  );
  dom.falt('report-download').utlos('click');
  await flush();
  assert.equal(dom.falt('report-error').textContent, 'Serverns text.');

  dom.falt('report-download').utlos('click');
  await flush();
  const hangande = anrop.at(-1);
  assert.equal(hangande.url, `${rapportvag(MANAD, 12)}/csv`);
  assert.equal(dom.falt('report-error').textContent, 'Serverns text.', 'texten försvann innan svaret kom');

  hangande.svara({ status: 200, blob: new Blob(['csv']) });
  await flush();
  assert.equal(dom.falt('report-error').textContent, '');
});

// (KA8), ARKITEKTUR.md del 13, spec delsteg 1: kategorierna som text (paket 5).

const KATEGORIFEL_TAGG = '<p class="form-error" id="categories-error" role="alert"></p>';
const EGEN_GYM = Object.freeze({ id: 'egen-gym', type: 'variable', name: 'Gym', icon: 'ticket', color: 'teal', hidden: false });
const DOLD_EL = Object.freeze({ key: 'electricity', hidden: true, name: null, icon: null, color: null });
const DOLD_GYM = Object.freeze({ ...EGEN_GYM, id: 'egen-dold', name: 'Bastu', hidden: true });

function kategorisvar(settings = [], custom = []) {
  return { status: 200, json: { categories: resolveCategories(settings, custom) } };
}

function alternativ(select) {
  return select.children.map((barn) => [barn.tagName, barn.value, barn.textContent]);
}

function grupper(select) {
  return select.children.map((grupp) => [grupp.tagName, grupp.label, grupp.children.map((option) => option.value)]);
}

function synligaNycklar(lista, type) {
  return lista.filter((kategori) => kategori.type === type && !kategori.hidden && kategori.key !== 'goals').map((kategori) => kategori.key);
}

test('(KA8) index.html har felraden för kategorierna direkt efter #month-error', async () => {
  const html = await fs.readFile(INDEX_PATH, 'utf8');
  assert.equal(html.split(KATEGORIFEL_TAGG).length - 1, 1);
  assert.match(html, /<p class="form-error" id="month-error" role="alert"><\/p>\r?\n\s*<p class="form-error" id="categories-error" role="alert"><\/p>/);
});

test('(KA8) kategorilistan hämtas en gång, före månaden, och en post visar namnet ur listan', async (t) => {
  const ordning = [];
  const plan = planInloggad(() => manadssvar([
    post('11111111-1111-4111-8111-111111111111', 'expense', 'Gymkort', 45000, 'egen-gym'),
    post('22222222-2222-4222-8222-222222222222', 'expense', 'Elräkning', 90000, 'electricity'),
    post('33333333-3333-4333-8333-333333333333', 'expense', 'Gammal', 1000, 'other')
  ]));
  const { dom, kategorianrop } = await starta(
    t,
    (anropet, index) => {
      ordning.push(anropet.url);
      return plan(anropet, index);
    },
    FRYST_IDAG,
    {
      kategorier: () => {
        ordning.push('/api/kategorier');
        return kategorisvar([{ key: 'electricity', hidden: false, name: 'Elavtal', icon: null, color: null }], [EGEN_GYM]);
      }
    }
  );
  assert.equal(kategorianrop.length, 1);
  assert.deepEqual(ordning.slice(0, 3), ['/api/mig', '/api/kategorier', MANADSVAG]);
  const rader = dom.poster('expense');
  assert.deepEqual(rader.map((rad) => [celltext(rad, 'item-name'), celltext(rad, 'item-category')]), [
    ['Elräkning', 'Elavtal'],
    ['Gymkort', 'Gym'],
    ['Gammal', 'Okänd kategori']
  ]);
  assert.equal(dom.falt('categories-error').textContent, '');
});

test('(KA8) ett misslyckat GET /api/kategorier följt av en lyckad månad ger Okänd kategori och texten kvar', async (t) => {
  const SERVERTEXT = 'Det gick inte att läsa dina uppgifter. Försök igen.';
  for (const [svar, text] of [[new Error('nätet är nere'), GENERAL_ERROR], [{ status: 500, json: { error: SERVERTEXT } }, SERVERTEXT]]) {
    await t.test(text, async (t2) => {
      const { dom, anrop } = await starta(
        t2,
        planInloggad(() => manadssvar([post('22222222-2222-4222-8222-222222222222', 'expense', 'Hyra', 1200000, 'housing')])),
        FRYST_IDAG,
        { kategorier: () => svar }
      );
      assert.equal(anrop[1].url, MANADSVAG, 'månaden hämtas ändå');
      assert.equal(celltext(dom.poster('expense')[0], 'item-category'), 'Okänd kategori');
      assert.equal(dom.falt('categories-error').textContent, text);
      assert.equal(dom.falt('month-error').textContent, '');
      assert.deepEqual(dom.falt('budget-category').children.map((grupp) => grupp.children.length), [0, 0]);
    });
  }
});

test('(KA8) formulären erbjuder kategorierna för sitt slag, utan dolda och utan Sparmål', async (t) => {
  const lista = resolveCategories([DOLD_EL], [EGEN_GYM, DOLD_GYM]);
  const { dom } = await starta(t, planInloggad(() => manadssvar([])), FRYST_IDAG, { kategorier: () => kategorisvar([DOLD_EL], [EGEN_GYM, DOLD_GYM]) });
  const select = dom.falt('item-category');

  dom.falt('add-income').utlos('click');
  assert.deepEqual(alternativ(select), synligaNycklar(lista, 'income').map((key) => ['option', key, findCategory(lista, key).name]));
  assert.deepEqual(alternativ(select).map(([, key]) => key), ['salary', 'child_benefit', 'maintenance', 'housing_allowance', 'other_income']);

  dom.falt('add-fixed').utlos('click');
  assert.deepEqual(alternativ(select), synligaNycklar(lista, 'fixed').map((key) => ['option', key, findCategory(lista, key).name]));
  assert.equal(alternativ(select).some(([, key]) => key === 'electricity'), false, 'en dold kategori erbjuds inte');
  dom.falt('add-variable').utlos('click');
  assert.deepEqual(alternativ(select), synligaNycklar(lista, 'variable').map((key) => ['option', key, findCategory(lista, key).name]));
  assert.equal(alternativ(select).some(([, key]) => key === 'egen-gym'), true);
  assert.equal(alternativ(select).some(([, key]) => key === 'egen-dold'), false);

  dom.falt('add-savings').utlos('click');
  assert.deepEqual(alternativ(select).map(([, key]) => key), ['buffer', 'investments', 'other_savings']);
  assert.equal(alternativ(select).some(([, key]) => key === 'goals'), false);

  // Formuläret fylls om vid varje öppning, så att listan för förra slaget inte står kvar.
  dom.falt('add-income').utlos('click');
  assert.equal(select.children.length, 5);
});

test('(KA8) en post i en dold kategori som ändras har sin kategori vald, sist i sin grupp', async (t) => {
  const elpost = post('44444444-4444-4444-8444-444444444444', 'expense', 'Elräkning', 90000, 'electricity');
  const bastupost = post('55555555-5555-4555-8555-555555555555', 'expense', 'Bastu', 15000, 'egen-dold');
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar([elpost, bastupost])),
    FRYST_IDAG,
    { kategorier: () => kategorisvar([DOLD_EL], [EGEN_GYM, DOLD_GYM]) }
  );
  const lista = resolveCategories([DOLD_EL], [EGEN_GYM, DOLD_GYM]);
  const select = dom.falt('item-category');

  const [el, bastu] = dom.poster('expense');
  knapp(el, 'edit').utlos('click');
  assert.equal(select.value, 'electricity');
  assert.deepEqual(grupper(select), [
    ['optgroup', 'Fast kostnad', [...synligaNycklar(lista, 'fixed'), 'electricity']],
    ['optgroup', 'Rörlig utgift', synligaNycklar(lista, 'variable')]
  ]);

  knapp(bastu, 'edit').utlos('click');
  assert.equal(select.value, 'egen-dold');
  assert.deepEqual(grupper(select), [
    ['optgroup', 'Fast kostnad', synligaNycklar(lista, 'fixed')],
    ['optgroup', 'Rörlig utgift', [...synligaNycklar(lista, 'variable'), 'egen-dold']]
  ]);
});

test('(KA8) en insättning visas med Insättning på sparmålet och utan knappar', async (t) => {
  const insattning = post('d-1', 'saving', 'Resa', 133000, 'goals', { goalId: 'g-resa', occurredOn: '2026-09-03' });
  const sparpost = post('66666666-6666-4666-8666-666666666666', 'saving', 'Buffert', 50000, 'buffer');
  const { dom } = await starta(t, planInloggad(() => manadssvar([sparpost, insattning])));
  const [buffert, resa] = dom.poster('saving');
  assert.deepEqual(resa.children.map((barn) => [barn.tagName, barn.className, texten(barn)]), [
    ['span', 'item-name', 'Resa'],
    ['span', 'item-category', 'Sparmål'],
    ['span', 'item-amount', formatSek(133000)],
    ['span', 'item-goal', 'Insättning på sparmålet']
  ]);
  assert.equal(resa.children.some((barn) => barn.tagName === 'button'), false);
  assert.equal(buffert.children.some((barn) => barn.className === 'edit'), true, 'en vanlig sparpost har kvar sina knappar');
  assert.equal(buffert.children.some((barn) => barn.className === 'item-goal'), false);
});

test('(KA8) taklistan har bara synliga utgiftskategorier, i två grupper', async (t) => {
  const lista = resolveCategories([DOLD_EL], [EGEN_GYM, DOLD_GYM]);
  const { dom } = await starta(t, planInloggad(() => manadssvar([])), FRYST_IDAG, { kategorier: () => kategorisvar([DOLD_EL], [EGEN_GYM, DOLD_GYM]) });
  assert.deepEqual(grupper(dom.falt('budget-category')), [
    ['optgroup', 'Fast kostnad', synligaNycklar(lista, 'fixed')],
    ['optgroup', 'Rörlig utgift', synligaNycklar(lista, 'variable')]
  ]);
  const alla = grupper(dom.falt('budget-category')).flatMap(([, , nycklar]) => nycklar);
  assert.equal(alla.includes('electricity'), false);
  assert.equal(alla.includes('egen-dold'), false);
  assert.equal(alla.includes('egen-gym'), true);
  assert.deepEqual(KATEGORIER_200.json.categories, resolveCategories([], []));
});

test('(KA8) #categories-error töms av nästa lyckade hämtning av kategorierna, inte av månaden', async (t) => {
  const SERVERTEXT = 'Det gick inte att läsa dina uppgifter. Försök igen.';
  const plan = planInloggad(() => manadssvar([post('22222222-2222-4222-8222-222222222222', 'expense', 'Hyra', 1200000, 'housing')]), (anropet) => {
    if (anropet.url === '/api/auth/logga-ut' || anropet.url === '/api/auth/logga-in') {
      return { status: 204 };
    }
    return null;
  });
  const { dom, kategorianrop } = await starta(t, plan, FRYST_IDAG, {
    kategorier: (_anropet, index) => (index === 0 ? { status: 500, json: { error: SERVERTEXT } } : KATEGORIER_200)
  });
  assert.equal(dom.falt('categories-error').textContent, SERVERTEXT);

  dom.falt('show-settings').utlos('click');
  await flush();
  dom.falt('back-from-settings').utlos('click');
  await flush();

  assert.equal(kategorianrop.length, 2);
  assert.equal(dom.falt('month-view').hidden, false);
  assert.equal(dom.falt('categories-error').textContent, '');
  assert.equal(celltext(dom.poster('expense')[0], 'item-category'), 'Boende');
});

test('(KA8) när kategorierna inte går att hämta om är listan tom, inte den förra', async (t) => {
  // LARDOMAR.md 2026-11-25. Kontobytet prövas i (KB1).
  const SERVERTEXT = 'Det gick inte att läsa dina uppgifter. Försök igen.';
  for (const [namn, misslyckat] of [['500', { status: 500, json: { error: SERVERTEXT } }], ['avvisat fetch', new Error('nätet är nere')]]) {
    await t.test(namn, async (t2) => {
      const plan = planInloggad(() => manadssvar([post('11111111-1111-4111-8111-111111111111', 'expense', 'Gymkort', 45000, 'egen-gym')]), (anropet) => {
        if (anropet.url === '/api/auth/logga-ut' || anropet.url === '/api/auth/logga-in') {
          return { status: 204 };
        }
        return null;
      });
      const { dom, kategorianrop } = await starta(t2, plan, FRYST_IDAG, {
        kategorier: (_anropet, index) => (index === 0 ? kategorisvar([], [EGEN_GYM]) : misslyckat)
      });
      assert.equal(celltext(dom.poster('expense')[0], 'item-category'), 'Gym', 'den egna kategorin syns inte');

      dom.falt('show-settings').utlos('click');
      await flush();
      dom.falt('back-from-settings').utlos('click');
      await flush();

      assert.equal(kategorianrop.length, 2);
      assert.equal(dom.falt('month-view').hidden, false);
      assert.equal(celltext(dom.poster('expense')[0], 'item-category'), 'Okänd kategori');
      const takval = dom.falt('budget-category').children.flatMap((grupp) => grupp.children.map((option) => option.value));
      assert.equal(takval.includes('egen-gym'), false, 'den förra listans nyckel erbjuds');
    });
  }
});

test('(KA8) ett 401 på kategorierna skriver serverns text, och månaden avgör vyn', async (t) => {
  for (const [namn, manaden, texten, inloggad] of [
    ['månaden ger 200', manadssvar([]), 'Du är inte inloggad.', true],
    ['månaden ger 401', MIG_401, '', false]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop } = await starta(t2, planInloggad(() => manaden), FRYST_IDAG, { kategorier: () => MIG_401 });
      assert.equal(anrop[1].url, MANADSVAG, 'månaden hämtas ändå');
      assert.equal(dom.falt('categories-error').textContent, texten);
      assert.deepEqual([dom.falt('month-view').hidden, dom.falt('login-view').hidden], [!inloggad, inloggad]);
    });
  }
});

test('(KA8) en post i en synlig kategori som ändras får inte sin kategori två gånger', async (t) => {
  const hyra = post('77777777-7777-4777-8777-777777777777', 'expense', 'Hyra', 1200000, 'housing');
  const lon = post('88888888-8888-4888-8888-888888888888', 'income', 'Lön', 3000000, 'salary');
  const { dom } = await starta(t, planInloggad(() => manadssvar([lon, hyra])));
  const select = dom.falt('item-category');

  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  assert.equal(select.value, 'housing');
  assert.deepEqual(grupper(select), [
    ['optgroup', 'Fast kostnad', synligaNycklar(KATEGORIER, 'fixed')],
    ['optgroup', 'Rörlig utgift', synligaNycklar(KATEGORIER, 'variable')]
  ]);

  knapp(dom.poster('income')[0], 'edit').utlos('click');
  assert.equal(select.value, 'salary');
  assert.deepEqual(alternativ(select).map(([, key]) => key), synligaNycklar(KATEGORIER, 'income'));
});

// ---------------------------------------------------------------------------
// Del 13, paket 6: märket, notiskortet och varningen om samma pengar
// (ARKITEKTUR.md del 13, spec delsteg 1, "Gränssnittet, paket 6", (KG6), (KG7)
// och (KG9)).

const IKONTAGG = '<svg class="category-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">';
// Ikonerna i staplarna är en svg i en svg och har därför storleken som attribut.
const STAPELIKONTAGG = '<svg class="category-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" width="5" height="5">';

// Två kategorier med olika ikon, färg och namn, och en omdöpt standardkategori,
// så att varje fält i märket skiljer sig mellan dem (lärdomen 2026-09-16).
const OMDOPT_BOENDE = Object.freeze({ key: 'housing', hidden: false, name: 'Hyresrätt', icon: null, color: null });
const MARKESKATEGORIER = resolveCategories([OMDOPT_BOENDE], [EGEN_GYM]);
const MARKEN = Object.freeze({
  housing: { klass: 'category category-color-blue', ikon: 'house', namn: 'Hyresrätt', farg: 'blue' },
  'egen-gym': { klass: 'category category-color-teal', ikon: 'ticket', namn: 'Gym', farg: 'teal' },
  transport: { klass: 'category category-color-orange', ikon: 'car', namn: 'Bil/Transport', farg: 'orange' }
});

function markeskategorier() {
  return { status: 200, json: { categories: MARKESKATEGORIER } };
}

function kravMarke(marke, key, etikett) {
  if (!Object.hasOwn(MARKEN, key)) {
    assert.equal(oppningstagg(marke), '<span class="category category-unknown">', etikett);
    assert.deepEqual(marke.children.map((barn) => [oppningstagg(barn), barn.textContent]), [
      ['<span class="category-name">', 'Okänd kategori']
    ], etikett);
    return;
  }
  const facit = MARKEN[key];
  assert.equal(oppningstagg(marke), `<span class="${facit.klass}">`, etikett);
  assert.equal(marke.children.length, 2, etikett);
  const [ikon, namn] = marke.children;
  kravIkon(ikon, facit.ikon, etikett);
  assert.equal(oppningstagg(namn), '<span class="category-name">', etikett);
  assert.equal(namn.textContent, facit.namn, etikett);
}

function kravIkon(ikon, nyckel, etikett, tagg = IKONTAGG) {
  assert.equal(oppningstagg(ikon), tagg, etikett);
  assert.deepEqual(
    ikon.children.map((barn) => [barn.tagName, Object.fromEntries(barn.attributes)]),
    ICON_DRAWINGS[nyckel].map(([namn, attribut]) => [
      namn,
      Object.fromEntries(Object.entries(attribut).map(([a, v]) => [a, String(v)]))
    ]),
    `${etikett}: ikonen är inte ${nyckel}`
  );
}

function markeIcell(rad, className, key, etikett) {
  const cell = rad.children.find((barn) => barn.className === className);
  assert.notEqual(cell, undefined, `${etikett}: raden saknar cellen ${className}`);
  assert.equal(cell.children.length, 1, `${etikett}: cellen ${className} har inte exakt ett märke`);
  kravMarke(cell.children[0], key, `${etikett} ${className}`);
}

function kravDiagram(svg, nycklar, etikett) {
  const radAv = nycklar.map((key) => {
    const facit = MARKEN[key];
    return facit === undefined ? null : facit;
  });
  const grupper = elementen(svg, 'g');
  assert.deepEqual(
    grupper.map((grupp) => oppningstagg(grupp)),
    radAv
      .map((facit, index) => (facit === null ? null : `<g class="chart-icon category-color-${facit.farg}" transform="translate(0 ${index * 14})">`))
      .filter((tagg) => tagg !== null),
    `${etikett}: ikonernas grupper`
  );
  const medIkon = radAv.filter((facit) => facit !== null);
  grupper.forEach((grupp, index) => {
    assert.equal(grupp.children.length, 1, etikett);
    kravIkon(grupp.children[0], medIkon[index].ikon, `${etikett} grupp ${index}`, STAPELIKONTAGG);
  });
  assert.deepEqual(
    elementen(svg, 'rect').map((stapel) => stapel.getAttribute('class')),
    radAv.map((facit) => (facit === null ? 'chart-bar' : `chart-bar category-color-${facit.farg}`)),
    `${etikett}: staplarnas klasser`
  );
  assert.deepEqual(
    medKlass(svg, 'chart-label').map((text) => [text.getAttribute('x'), text.textContent]),
    radAv.map((facit) => ['6', facit === null ? 'Okänd kategori' : facit.namn]),
    `${etikett}: etiketterna`
  );
}

test('(KG6) märket i posternas rad, budgetraden och diagrammet, med två olika månader', async (t) => {
  const forsta = {
    items: [
      post('a1111111-1111-4111-8111-111111111111', 'expense', 'Hyra', 1200000, 'housing'),
      post('a2222222-2222-4222-8222-222222222222', 'expense', 'Gymkort', 50000, 'egen-gym'),
      post('a3333333-3333-4333-8333-333333333333', 'expense', 'Något', 30000, 'finns-inte')
    ],
    totals: NOLLOR,
    budgets: [
      { category: 'housing', amountOre: 1300000, spentOre: 1200000, leftOre: 100000 },
      { category: 'egen-gym', amountOre: 60000, spentOre: 50000, leftOre: 10000 }
    ]
  };
  const andra = {
    items: [
      post('b1111111-1111-4111-8111-111111111111', 'expense', 'Bensin', 90000, 'transport'),
      post('b2222222-2222-4222-8222-222222222222', 'expense', 'Gymkort', 50000, 'egen-gym')
    ],
    totals: NOLLOR,
    budgets: [{ category: 'transport', amountOre: 100000, spentOre: 90000, leftOre: 10000 }]
  };
  const { dom } = await starta(
    t,
    planInloggad((url) => ({ status: 200, json: url === MANADSVAG ? forsta : andra })),
    FRYST_IDAG,
    { kategorier: markeskategorier }
  );

  const kontroll = (svar, etikett) => {
    const rader = dom.poster('expense');
    assert.equal(rader.length, svar.items.length, etikett);
    svar.items.forEach((item, index) => {
      markeIcell(rader[index], 'item-category', item.category, `${etikett} post ${index}`);
    });
    const tak = budgetrader(dom);
    assert.equal(tak.length, svar.budgets.length, etikett);
    svar.budgets.forEach((line, index) => {
      markeIcell(tak[index], 'budget-category', line.category, `${etikett} tak ${index}`);
    });
    const ordning = [...svar.items].sort((a, b) => b.amountOre - a.amountOre).map((item) => item.category);
    kravDiagram(svgen(dom), ordning, `${etikett} diagrammet`);
  };

  kontroll(forsta, 'september');
  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();
  kontroll(andra, 'oktober');
});

test('(KG6) märket i rapportens rad och rapportens diagram, renderat två gånger med olika data', async (t) => {
  const forsta = [
    rapportrad('expense', 'housing', [1200000, 1200000, 1200000], [null, null, null], 0),
    rapportrad('expense', 'egen-gym', [50000, 50000, 50000], [null, null, null], 0),
    rapportrad('expense', 'finns-inte', [1000, 1000, 1000], [null, null, null], 0)
  ];
  const andra = [
    rapportrad('expense', 'transport', [90000, 90000, 90000], [null, null, null], 0),
    rapportrad('expense', 'housing', [10000, 10000, 10000], [null, null, null], 0)
  ];
  const { dom } = await starta(
    t,
    planInloggad(
      () => manadssvar([]),
      () => null,
      () => RAKNINGAR_TOM,
      () => SPARMAL_TOM,
      (anropet) => rapportsvar(anropet.url.endsWith('/3') ? andra : forsta)
    ),
    FRYST_IDAG,
    { kategorier: markeskategorier }
  );

  const kontroll = (rader, etikett) => {
    const tabell = rapportrader(dom);
    assert.equal(tabell.length, rader.length, etikett);
    rader.forEach((rad, index) => {
      markeIcell(tabell[index], 'report-category', rad.category, `${etikett} rad ${index}`);
      assert.equal(tabell[index].children.find((barn) => barn.className === 'report-category').tagName, 'td', etikett);
    });
    kravDiagram(rapportsvgen(dom), rader.map((rad) => rad.category), `${etikett} diagrammet`);
  };

  kontroll(forsta, '12 månader');
  assert.equal(dom.falt('report-period-3').utlos('click'), true);
  await flush();
  kontroll(andra, '3 månader');
});

test('(KG6) förhandsvisningen i formuläret visar märket för den valda kategorin och skrivs om vid varje change', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([])), FRYST_IDAG, { kategorier: markeskategorier });
  const forhandsvisning = dom.falt('item-category-preview');
  const select = dom.falt('item-category');

  assert.equal(dom.falt('add-variable').utlos('click'), true);
  assert.deepEqual(forhandsvisning.children, [], 'inget är valt i attrappens select');

  for (const key of ['egen-gym', 'housing', 'finns-inte', 'transport']) {
    select.value = key;
    assert.equal(select.utlos('change'), true);
    assert.equal(forhandsvisning.children.length, 1, key);
    kravMarke(forhandsvisning.children[0], key, `förhandsvisningen ${key}`);
  }

  select.value = '';
  select.utlos('change');
  assert.deepEqual(forhandsvisning.children, [], 'ett tomt val tömmer förhandsvisningen');
});

test('(KG6) ett formulär för en befintlig post visar postens märke när det öppnas', async (t) => {
  const gym = post('c1111111-1111-4111-8111-111111111111', 'expense', 'Gymkort', 50000, 'egen-gym');
  const hyra = post('c2222222-2222-4222-8222-222222222222', 'expense', 'Hyra', 900000, 'housing');
  const { dom } = await starta(t, planInloggad(() => manadssvar([hyra, gym])), FRYST_IDAG, { kategorier: markeskategorier });
  const forhandsvisning = dom.falt('item-category-preview');
  const [forsta, andra] = dom.poster('expense');

  knapp(forsta, 'edit').utlos('click');
  kravMarke(forhandsvisning.children[0], 'housing', 'Hyra öppnad');
  knapp(andra, 'edit').utlos('click');
  assert.equal(forhandsvisning.children.length, 1);
  kravMarke(forhandsvisning.children[0], 'egen-gym', 'Gymkort öppnad');
});

test('(KG6) index.html har förhandsvisningen direkt efter #item-category', async () => {
  const html = await fs.readFile(new URL('../src/web/index.html', import.meta.url), 'utf8');
  assert.match(
    html,
    /<select id="item-category" name="category"><\/select>\s*<span class="category-preview" id="item-category-preview"><\/span>/
  );
});

const OVRIGT_NOTIS = 'Övrigt har delats upp i Övrig fast kostnad och Övrigt. Ditt budgettak gäller nu Övrigt (rörliga utgifter).';
const NOTIS_ANNAN = Object.freeze({ kind: 'bills_counted', text: 'En annan notis.' });

function notissvar(notices) {
  return { status: 200, json: { notices } };
}

function kravNotiskortDolt(dom, etikett) {
  assert.equal(dom.falt('notice-card').hidden, true, etikett);
  assert.deepEqual(dom.falt('notice-list').children, [], etikett);
}

test('(KG7) index.html har notiskortet ordagrant direkt efter #categories-error', async () => {
  const html = (await fs.readFile(new URL('../src/web/index.html', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  const kort = [
    '<div class="card notice" id="notice-card" role="status" hidden>',
    '            <ul class="notice-list" id="notice-list"></ul>',
    '            <button type="button" class="secondary" id="notice-close">Stäng</button>',
    '          </div>'
  ].join('\n');
  const valjare = html.indexOf('<div class="card month-picker">');
  const kortet = html.indexOf(kort);
  assert.notEqual(kortet, -1, 'notiskortet står inte ordagrant i index.html');
  assert.equal(html.split(kort).length - 1, 1);
  const felraden = html.indexOf(KATEGORIFEL_TAGG);
  assert.ok(valjare < felraden, 'felraderna står inte efter .month-picker');
  assert.equal(html.slice(felraden + KATEGORIFEL_TAGG.length, kortet).trim(), '', 'notiskortet står inte direkt efter #categories-error');
});

test('(KG7) en notis visas med texten ordagrant, och /visad skickas en gång per notis i ordning', async (t) => {
  const { dom, notisanrop, anrop } = await starta(t, planInloggad(() => manadssvar([])), FRYST_IDAG, {
    notiser: (anropet) => (anropet.method === 'GET' ? notissvar([{ kind: 'other_budget_moved', text: OVRIGT_NOTIS }, NOTIS_ANNAN]) : { status: 204 })
  });
  assert.equal(dom.falt('notice-card').hidden, false);
  assert.deepEqual(dom.falt('notice-list').children.map((li) => [oppningstagg(li), li.textContent]), [
    ['<li class="notice-text">', OVRIGT_NOTIS],
    ['<li class="notice-text">', NOTIS_ANNAN.text]
  ]);
  assert.deepEqual(notisanrop.map((anropet) => [anropet.method, anropet.url]), [
    ['GET', '/api/notiser'],
    ['POST', '/api/notiser/other_budget_moved/visad'],
    ['POST', '/api/notiser/bills_counted/visad']
  ]);
  assert.equal(anrop.some((anropet) => anropet.url.startsWith('/api/notiser')), false);
  assert.equal(dom.falt('month-error').textContent, '');
  await ettMakrovarv();
});

test('(KG7) notiserna hämtas efter månaden, och kortet är dolt och tomt medan hämtningen pågår', async (t) => {
  let hangande = null;
  const ordning = [];
  const { dom, notisanrop } = await starta(
    t,
    (anropet, index) => {
      ordning.push(anropet.url);
      return planInloggad(() => manadssvar([]))(anropet, index);
    },
    FRYST_IDAG,
    {
      notiser: (anropet) => {
        ordning.push(anropet.url);
        if (anropet.method === 'GET') {
          hangande = anropet;
          return null;
        }
        return { status: 204 };
      }
    }
  );
  assert.ok(ordning.indexOf('/api/notiser') > ordning.indexOf(MANADSVAG), 'notiserna hämtas före månaden');
  kravNotiskortDolt(dom, 'medan hämtningen pågår');
  assert.equal(notisanrop.length, 1);
  hangande.svara(notissvar([{ kind: 'other_budget_moved', text: OVRIGT_NOTIS }]));
  await flush();
  assert.equal(dom.falt('notice-card').hidden, false);
  assert.equal(notisanrop.length, 2);
  await ettMakrovarv();
});

test('(KG7) ett konto utan notiser, ett fel och ett avvisat fetch ger inget kort, inga anrop och ingen feltext', async (t) => {
  for (const [namn, svar] of [
    ['inga notiser', notissvar([])],
    ['500', { status: 500, json: { error: 'Uppgifterna kunde inte läsas.' } }],
    // Bara statuskoden skiljer det här svaret från ett med notiser.
    ['500 med notiser i kroppen', { status: 500, json: { notices: [{ kind: 'other_budget_moved', text: OVRIGT_NOTIS }] } }],
    ['403 med notiser i kroppen', { status: 403, json: { notices: [{ kind: 'other_budget_moved', text: OVRIGT_NOTIS }] } }],
    ['201 med notiser i kroppen', { status: 201, json: { notices: [{ kind: 'other_budget_moved', text: OVRIGT_NOTIS }] } }],
    ['401', { status: 401, json: { error: 'Du är inte inloggad.' } }],
    ['200 utan listan', { status: 200, json: {} }],
    ['avvisat fetch', new TypeError('Failed to fetch')]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, notisanrop } = await starta(t2, planInloggad(() => manadssvar([])), FRYST_IDAG, { notiser: () => svar });
      kravNotiskortDolt(dom, namn);
      assert.deepEqual(notisanrop.map((anropet) => anropet.method), ['GET'], namn);
      assert.equal(dom.falt('month-error').textContent, '', namn);
      assert.equal(dom.falt('categories-error').textContent, '', namn);
      assert.equal(dom.falt('month-view').hidden, false, namn);
      await ettMakrovarv();
    });
  }
  await ettMakrovarv();
});

test('(KG7) ett misslyckat /visad ändrar ingenting i vyn, och Stäng döljer kortet utan anrop', async (t) => {
  for (const [namn, visad] of [['500', { status: 500, json: { error: 'fel' } }], ['avvisat fetch', new TypeError('Failed to fetch')]]) {
    await t.test(namn, async (t2) => {
      const { dom, notisanrop, anrop } = await starta(t2, planInloggad(() => manadssvar([])), FRYST_IDAG, {
        notiser: (anropet) => (anropet.method === 'GET' ? notissvar([{ kind: 'other_budget_moved', text: OVRIGT_NOTIS }, NOTIS_ANNAN]) : visad)
      });
      assert.equal(dom.falt('notice-card').hidden, false, namn);
      assert.deepEqual(dom.falt('notice-list').children.map((li) => li.textContent), [OVRIGT_NOTIS, NOTIS_ANNAN.text], namn);
      assert.equal(notisanrop.length, 3, `${namn}: båda notiserna markeras trots felet`);
      assert.equal(dom.falt('month-error').textContent, '', namn);

      const fore = [notisanrop.length, anrop.length];
      assert.equal(dom.falt('notice-close').utlos('click'), true);
      await flush();
      kravNotiskortDolt(dom, `${namn}: efter Stäng`);
      assert.deepEqual([notisanrop.length, anrop.length], fore, `${namn}: Stäng skickar inget anrop`);
      await ettMakrovarv();
    });
  }
  await ettMakrovarv();
});

test('(KG7) texten om Övrigt visas en gång och inte vid nästa start, när svaret då saknar notiser', async (t) => {
  let visad = false;
  const notiser = (anropet) => {
    if (anropet.method === 'POST') {
      visad = true;
      return { status: 204 };
    }
    return notissvar(visad ? [] : [{ kind: 'other_budget_moved', text: OVRIGT_NOTIS }]);
  };
  await t.test('första starten', async (t2) => {
    const { dom } = await starta(t2, planInloggad(() => manadssvar([])), FRYST_IDAG, { notiser });
    assert.deepEqual(dom.falt('notice-list').children.map((li) => li.textContent), [OVRIGT_NOTIS]);
    await ettMakrovarv();
  });
  await t.test('nästa start', async (t2) => {
    const { dom, notisanrop } = await starta(t2, planInloggad(() => manadssvar([])), FRYST_IDAG, { notiser });
    kravNotiskortDolt(dom, 'nästa start');
    assert.equal(notisanrop.length, 1);
    await ettMakrovarv();
  });
  await ettMakrovarv();
});

test('(KG7) efter ett kontobyte ser konto B aldrig konto A:s notis, varken medan svaret väntar eller efteråt', async (t) => {
  // ARKITEKTUR.md del 13, spec delsteg 1, "Kontobytet i (KG7)".
  for (const [namn, svaret, efter] of [
    ['200 utan notiser', notissvar([]), [true, []]],
    ['200 med en annan notis', notissvar([NOTIS_ANNAN]), [false, [NOTIS_ANNAN.text]]],
    ['500', { status: 500, json: { error: 'Uppgifterna kunde inte läsas.' } }, [true, []]],
    ['403 med notiser i kroppen', { status: 403, json: { notices: [{ kind: 'other_budget_moved', text: OVRIGT_NOTIS }] } }, [true, []]],
    ['avvisat fetch', new TypeError('Failed to fetch'), [true, []]]
  ]) {
    await t.test(namn, async (t2) => {
      const plan = planInloggad(() => manadssvar([]), (anropet) => {
        if (anropet.url === '/api/auth/logga-ut' || anropet.url === '/api/auth/logga-in') {
          return { status: 204 };
        }
        return null;
      });
      let antalHamtningar = 0;
      let kontoB = null;
      const { dom } = await starta(t2, plan, FRYST_IDAG, {
        notiser: (anropet) => {
          if (anropet.method !== 'GET') {
            return { status: 204 };
          }
          antalHamtningar += 1;
          if (antalHamtningar === 1) {
            return notissvar([{ kind: 'other_budget_moved', text: OVRIGT_NOTIS }]);
          }
          kontoB = anropet;
          return null;
        }
      });
      const kortet = () => [dom.falt('notice-card').hidden, dom.falt('notice-list').children.map((li) => li.textContent)];
      assert.deepEqual(kortet(), [false, [OVRIGT_NOTIS]], `${namn}: konto A ser sin notis`);

      dom.falt('log-out').utlos('click');
      await flush();
      dom.falt('login-email').value = 'berit@example.se';
      dom.falt('login-password').value = 'ett-langt-losenord';
      dom.falt('login-form').utlos('submit', { preventDefault() {} });
      await flush();

      assert.deepEqual(kortet(), [true, []], `${namn}, medan svaret väntar: konto A:s notis syns`);
      if (svaret instanceof Error) {
        kontoB.kasta(svaret);
      } else {
        kontoB.svara(svaret);
      }
      await flush();
      assert.deepEqual(kortet(), efter, `${namn}, efter svaret: fel läge på kortet`);
      await ettMakrovarv();
    });
  }
  await ettMakrovarv();
});

const SPARMALL_POST = post('d1111111-1111-4111-8111-111111111111', 'saving', 'Spara till resan', 50000, 'buffer', {
  recurring: true,
  seriesId: 's-resan',
  interval: 'monthly'
});
const SPARRAD_POST = post('d2222222-2222-4222-8222-222222222222', 'saving', 'Extra', 30000, 'other_savings');
const INSATTNING_POST = post('d-1', 'saving', 'Resa', 50000, 'goals', { goalId: 'g-resa', occurredOn: '2026-09-03' });

function overlapsvar(overlaps, items = [SPARMALL_POST, SPARRAD_POST, INSATTNING_POST]) {
  return { status: 200, json: { items, totals: NOLLOR, budgets: [], overlaps } };
}

const PAR_MALL = Object.freeze({ postKey: 'series:s-resan', itemId: SPARMALL_POST.id, goalId: 'g-resa', goalName: 'Resa' });
const PAR_RAD = Object.freeze({ postKey: `item:${SPARRAD_POST.id}`, itemId: SPARRAD_POST.id, goalId: 'g-bil', goalName: 'Bil' });

function varningen(rad) {
  const sista = rad.children[rad.children.length - 1];
  return sista.className === 'overlap' ? sista : null;
}

function kravVarning(rad, malnamn, etikett) {
  const varning = varningen(rad);
  assert.notEqual(varning, null, `${etikett}: raden har ingen varning som sista barn`);
  assert.equal(oppningstagg(varning), '<div class="overlap" role="status">', etikett);
  assert.deepEqual(varning.children.map((barn) => [oppningstagg(barn), barn.textContent]), [
    ['<p class="overlap-text">', `Gäller det här samma pengar som insättningen på sparmålet ${malnamn}? Då räknas de två gånger.`],
    ['<button type="button" class="secondary overlap-different" aria-label="Det är olika pengar: ' + celltext(rad, 'item-name') + '">', 'Det är olika pengar'],
    ['<button type="button" class="danger overlap-remove" aria-label="Ta bort sparposten ' + celltext(rad, 'item-name') + '">', 'Ta bort sparposten']
  ], etikett);
  return varning;
}

test('(KG9) varningen visas vid sparpostens rad utan att någon knapp tryckts och utan något anrop', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(() => overlapsvar([PAR_MALL, PAR_RAD])));
  const [mall, insattning, rad] = dom.poster('saving');
  kravVarning(mall, 'Resa', 'mallposten');
  kravVarning(rad, 'Bil', 'engångsposten');
  assert.equal(varningen(insattning), null, 'insättningen har ingen varning');
  assert.equal(anrop.some((anropet) => anropet.method !== 'GET'), false, 'inget anrop utöver hämtningarna');
  assert.equal(anrop.some((anropet) => anropet.url === '/api/sparvarning'), false);
});

test('(KG9) utan par i svaret har ingen rad en varning', async (t) => {
  for (const [namn, json] of [
    ['tom lista', overlapsvar([]).json],
    ['fältet saknas', { items: [SPARMALL_POST, SPARRAD_POST], totals: NOLLOR, budgets: [] }]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom } = await starta(t2, planInloggad(() => ({ status: 200, json })));
      for (const rad of dom.poster('saving')) {
        assert.equal(varningen(rad), null, namn);
      }
    });
  }
});

test('(KG9) Det är olika pengar skickar exakt ett anrop, spärras under det, tar inte bort något och hämtar om månaden', async (t) => {
  let avfardat = false;
  let hangande = null;
  const { dom, anrop } = await starta(
    t,
    planInloggad(
      () => overlapsvar(avfardat ? [PAR_RAD] : [PAR_MALL, PAR_RAD]),
      (anropet) => {
        hangande = anropet;
        return null;
      }
    )
  );
  const knappen = knapp(varningen(dom.poster('saving')[0]), 'secondary overlap-different');
  const antalFore = anrop.length;
  assert.equal(knappen.utlos('click'), true);
  assert.equal(knappen.disabled, true, 'knappen spärras under anropet');
  assert.equal(knappen.utlos('click'), false, 'ett andra klick under anropet skickar inget');

  const skickade = anrop.slice(antalFore);
  assert.deepEqual(skickade.map((anropet) => [anropet.method, anropet.url, JSON.parse(anropet.body)]), [
    ['POST', '/api/sparvarning', { postKey: 'series:s-resan', goalId: 'g-resa' }]
  ]);

  avfardat = true;
  hangande.svara({ status: 204 });
  await flush();
  const efter = anrop.slice(antalFore);
  assert.deepEqual(efter.map((anropet) => [anropet.method, anropet.url]), [
    ['POST', '/api/sparvarning'],
    ['GET', MANADSVAG]
  ]);
  assert.equal(efter.some((anropet) => anropet.method === 'DELETE' || anropet.method === 'PUT'), false);
  const [mall, , rad] = dom.poster('saving');
  assert.equal(varningen(mall), null, 'det avfärdade paret visas inte efter omhämtningen');
  kravVarning(rad, 'Bil', 'det andra paret står kvar');
  assert.equal(knappen.disabled, false);
});

test('(KG9) ett annat svar än 204 på Det är olika pengar visar texten i #month-error och hämtar inte om', async (t) => {
  for (const [namn, svar, text] of [
    ['404', { status: 404, json: { error: 'Sparposten eller sparmålet finns inte.' } }, 'Sparposten eller sparmålet finns inte.'],
    ['avvisat fetch', new TypeError('Failed to fetch'), GENERAL_ERROR]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop } = await starta(t2, planInloggad(() => overlapsvar([PAR_MALL]), () => svar));
      const antalFore = anrop.length;
      knapp(varningen(dom.poster('saving')[0]), 'secondary overlap-different').utlos('click');
      await flush();
      assert.equal(dom.falt('month-error').textContent, `Svaret om Spara till resan i september sparades inte: ${text}`, namn);
      assert.deepEqual(anrop.slice(antalFore).map((anropet) => anropet.method), ['POST'], namn);
    });
  }
});

test('(KG9) Ta bort sparposten gör samma sak som radens Ta bort och rör aldrig insättningen', async (t) => {
  await t.test('engångsposten', async (t2) => {
    const sparat = [];
    for (const knappnamn of ['remove', 'danger overlap-remove']) {
      await t2.test(knappnamn, async (t3) => {
        const { dom, anrop } = await starta(t3, planInloggad(() => overlapsvar([PAR_RAD]), () => ({ status: 204 })));
        const rad = dom.poster('saving')[2];
        const antalFore = anrop.length;
        bekrafta(rad, knappnamn).utlos('click');
        await flush();
        const skickade = anrop.slice(antalFore).filter((anropet) => anropet.method !== 'GET');
        sparat.push(skickade.map((anropet) => [anropet.method, anropet.url, anropet.body]));
        assert.equal(anrop.some((anropet) => anropet.url.includes('insattning') || anropet.url.includes('d-1')), false);
      });
    }
    assert.deepEqual(sparat[1], sparat[0]);
    assert.deepEqual(sparat[0], [['DELETE', `/api/poster/${SPARRAD_POST.id}`, undefined]]);
  });

  await t.test('mallförekomsten', async (t2) => {
    const sparat = [];
    for (const knappnamn of ['remove', 'danger overlap-remove']) {
      await t2.test(knappnamn, async (t3) => {
        const { dom, anrop } = await starta(t3, planInloggad(() => overlapsvar([PAR_MALL]), () => ({ status: 200, json: overlapsvar([]).json })));
        const rad = dom.poster('saving')[0];
        const element = knappnamn === 'remove' ? knapp(rad, 'remove') : knapp(varningen(rad), knappnamn);
        const antalFore = anrop.length;
        element.utlos('click');
        await flush();
        assert.deepEqual(anrop.slice(antalFore), [], 'frågan ställs först, inget anrop');
        const fragan = rad.children.find((barn) => barn.className === 'item-question');
        assert.equal(fragan.hidden, false);
        assert.equal(fragan.children[0].textContent, 'Vad ska tas bort?');
        knapp(fragan, 'scope-month').utlos('click');
        await flush();
        const skickade = anrop.slice(antalFore).filter((anropet) => anropet.method !== 'GET');
        sparat.push(skickade.map((anropet) => [anropet.method, anropet.url, anropet.body]));
        assert.equal(anrop.some((anropet) => anropet.url.includes('insattning') || anropet.url.includes('d-1')), false);
      });
    }
    assert.deepEqual(sparat[1], sparat[0]);
    assert.deepEqual(sparat[0], [['PUT', `/api/poster/${SPARMALL_POST.id}/manad/${MANAD}`, JSON.stringify({ skipped: true })]]);
  });
});

// Paket 8: vyn Inställningar med kortet Kategorier, (KV1)-(KV10) och
// (KV19)-(KV21) i ARKITEKTUR.md del 13, spec delsteg 1.

const STATUSTEXT = 'Budgettaket för Gym togs bort. Övrigt behåller sitt tak.';
const INSTALLNINGSFEL = 'Det gick inte att läsa dina uppgifter. Försök igen.';
const FINNS_INTE = 'Kategorin finns inte.';
const SPAR_KATEGORI = Object.freeze({ id: 'egen-spar', type: 'savings', name: 'Resekassa', icon: 'piggy-bank', color: 'blue', hidden: false });

function anvandning(lista, undantag = {}) {
  return Object.fromEntries(lista.map((kategori) => [kategori.key, undantag[kategori.key] ?? { posts: 0, budgetMonths: [] }]));
}

function listsvar(settings = [], custom = [], undantag = {}) {
  const categories = resolveCategories(settings, custom);
  return { status: 200, json: { categories, usage: anvandning(categories, undantag) } };
}

async function oppnaInstallningar(t, { listor, ovrigt = () => null, hamtaManad = () => manadssvar([]) } = {}) {
  const startad = await starta(t, planInloggad(hamtaManad, ovrigt), FRYST_IDAG, { kategorier: listor });
  assert.equal(startad.dom.falt('show-settings').utlos('click'), true);
  await flush();
  return startad;
}

function grupperna(dom) {
  return dom.falt('category-groups').children;
}

function listan(grupp) {
  return grupp.children.find((barn) => barn.tagName === 'ul');
}

function namnetPa(rad) {
  const marke = rad.children[0];
  const namn = marke.children.find((barn) => barn.className === 'category-name');
  return namn === undefined ? null : namn.textContent;
}

function radenFor(dom, namn) {
  for (const grupp of grupperna(dom)) {
    const rad = listan(grupp).children.find((kandidat) => namnetPa(kandidat) === namn);
    if (rad !== undefined) {
      return rad;
    }
  }
  assert.fail(`ingen rad för ${namn}`);
}

function knappIRaden(rad, className) {
  return rad.children.find((barn) => barn.className === className) ?? null;
}

function formularen(dom) {
  return dom.falt('category-groups').attlingar().filter((element) => element.tagName === 'form' && element.className === 'category-form');
}

function faltet(form, field) {
  const block = form.children.find(
    (barn) => barn.className === 'field' && barn.children[1].getAttribute('data-field') === field
  );
  assert.notEqual(block, undefined, `formuläret saknar fältet ${field}`);
  return { control: block.children[0].children[0], fel: block.children[1], etikett: block.children[0].textContent };
}

function skicka(form) {
  let forhindrad = false;
  form.utlos('submit', {
    preventDefault() {
      forhindrad = true;
    }
  });
  assert.equal(forhindrad, true, 'formulärets submit förhindrar inte standardbeteendet');
}

function fritt(dom) {
  return {
    status: dom.falt('category-settings-status').textContent,
    fel: dom.falt('category-settings-error').textContent,
    dialog: dom.falt('category-dialog').hidden
  };
}

test('(KV1) index.html har #show-settings efter #show-account och vyn ordagrant', async () => {
  const html = await fs.readFile(INDEX_PATH, 'utf8');
  assert.match(
    html,
    /<button type="button" class="secondary" id="show-account">Mitt konto<\/button>\r?\n\s*<button type="button" class="secondary" id="show-settings">Inställningar<\/button>/
  );
  for (const tagg of [
    '<section id="settings-view" hidden>',
    '<h2 id="settings-title" tabindex="-1">Inställningar</h2>',
    '<button type="button" id="back-from-settings">Tillbaka till månaden</button>',
    '<section class="card" id="category-settings">',
    '<h3>Kategorier</h3>',
    '<p class="lead" id="category-settings-status" role="status"></p>',
    '<p class="form-error" id="category-settings-error" role="alert"></p>',
    '<div class="card" id="category-dialog" hidden>',
    '<p id="category-dialog-text"></p>',
    '<div class="field" id="category-dialog-target-field" hidden>',
    '<label for="category-dialog-target">Flytta till</label>',
    '<select id="category-dialog-target"></select>',
    '<p class="field-error" id="error-target" role="alert"></p>',
    '<button type="button" class="danger" id="category-dialog-confirm"></button>',
    '<button type="button" class="secondary" id="category-dialog-cancel">Avbryt</button>',
    '<div id="category-groups"></div>'
  ]) {
    assert.equal(html.split(tagg).length - 1, 1, tagg);
  }
  const vyn = html.slice(html.indexOf('<section id="settings-view" hidden>'));
  assert.equal(vyn.indexOf('id="category-dialog"') < vyn.indexOf('id="category-groups"'), true);
  assert.equal(html.indexOf('id="account-view"') < html.indexOf('id="settings-view"'), true);
});

test('(KV2) vyn öppnas: medan hämtningen pågår är grupperna tomma, status och fel tomma och dialogen dold', async (t) => {
  // Vyn öppnas en första gång, så att grupperna är ritade, och därefter igen
  // med en hämtning som väntar.
  const { dom, kategorianrop } = await oppnaInstallningar(t, {
    listor: (anropet, index) => (index === 2 ? null : KATEGORIER_200)
  });
  assert.equal(grupperna(dom).length, 4);
  dom.falt('back-from-settings').utlos('click');
  await flush();
  dom.falt('category-settings-status').textContent = 'gammal status';
  dom.falt('category-settings-error').textContent = 'gammalt fel';
  dom.falt('error-target').textContent = 'gammalt målfel';
  dom.falt('category-dialog').hidden = false;
  assert.equal(dom.falt('show-settings').utlos('click'), true);
  await flush();
  const vantande = kategorianrop[2];
  assert.equal(kategorianrop.length, 3);
  assert.deepEqual(grupperna(dom), []);
  assert.deepEqual(fritt(dom), { status: '', fel: '', dialog: true });
  assert.equal(dom.falt('error-target').textContent, '');
  assert.equal(dom.falt('settings-view').hidden, false);
  vantande.svara(KATEGORIER_200);
  await flush();
  assert.equal(grupperna(dom).length, 4);
});

test('(KV2) (KV20) 200: fyra grupper, felet töms och statusen står kvar', async (t) => {
  const { dom, kategorianrop } = await starta(t, planInloggad(() => manadssvar([])), FRYST_IDAG, {
    kategorier: (anropet, index) => (index === 0 ? KATEGORIER_200 : null)
  });
  dom.falt('show-settings').utlos('click');
  await flush();
  dom.falt('category-settings-error').textContent = 'gammalt fel';
  dom.falt('category-settings-status').textContent = 'kvarstående status';
  dom.falt('category-dialog').hidden = false;
  kategorianrop[1].svara(KATEGORIER_200);
  await flush();
  assert.equal(grupperna(dom).length, 4);
  assert.deepEqual(fritt(dom), { status: 'kvarstående status', fel: '', dialog: true });
});

test('(KV2) ett avvisat fetch och ett 500 ger tomma grupper och texten i #category-settings-error', async (t) => {
  for (const [svar, text] of [[new Error('nätet är nere'), GENERAL_ERROR], [{ status: 500, json: { error: INSTALLNINGSFEL } }, INSTALLNINGSFEL]]) {
    await t.test(`(KV2) ${text}`, async (t2) => {
      const { dom } = await oppnaInstallningar(t2, { listor: (anropet, index) => (index === 0 ? KATEGORIER_200 : svar) });
      assert.deepEqual(grupperna(dom), []);
      assert.deepEqual(fritt(dom), { status: '', fel: text, dialog: true });
      assert.equal(dom.falt('categories-error').textContent, text);
    });
  }
});

test('(KV2) (KV21) ett 401 på hämtningen i vyn visar inloggningsvyn', async (t) => {
  const { dom } = await oppnaInstallningar(t, {
    listor: (anropet, index) => (index === 0 ? KATEGORIER_200 : { status: 401, json: { error: 'Du är inte inloggad.' } })
  });
  assert.equal(dom.falt('login-view').hidden, false);
  assert.equal(dom.falt('settings-view').hidden, true);
  assert.equal(dom.falt('category-settings-error').textContent, '');
});

test('(KV2) en öppen dialog tömmer felet och lämnar statusen, och Avbryt döljer den utan anrop', async (t) => {
  const { dom, anrop, kategorianrop } = await oppnaInstallningar(t, { listor: () => listsvar([], [EGEN_GYM]) });
  dom.falt('category-settings-error').textContent = 'gammalt fel';
  dom.falt('category-settings-status').textContent = 'en status';
  knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
  assert.deepEqual(fritt(dom), { status: 'en status', fel: '', dialog: false });
  const antal = [anrop.length, kategorianrop.length];
  dom.falt('category-settings-error').textContent = 'fel under dialogen';
  dom.falt('category-dialog-cancel').utlos('click');
  await flush();
  assert.deepEqual(fritt(dom), { status: 'en status', fel: 'fel under dialogen', dialog: true });
  assert.deepEqual([anrop.length, kategorianrop.length], antal);
});

test('(KV3) grupperna: rubrik per typ, en rad per kategori, Dold, och knapparna efter slag', async (t) => {
  const lista = resolveCategories([DOLD_EL], [EGEN_GYM, DOLD_GYM]);
  const { dom } = await oppnaInstallningar(t, { listor: () => listsvar([DOLD_EL], [EGEN_GYM, DOLD_GYM]) });
  const sektioner = grupperna(dom);
  assert.deepEqual(sektioner.map((grupp) => oppningstagg(grupp)), CATEGORY_TYPES.map((typ) => `<section class="category-group" data-type="${typ}">`));
  sektioner.forEach((grupp, index) => {
    const typ = CATEGORY_TYPES[index];
    assert.deepEqual(grupp.children.map((barn) => barn.tagName), ['h4', 'ul', 'button'], typ);
    assert.equal(grupp.children[0].textContent, CATEGORY_TYPE_LABELS[typ]);
    assert.equal(oppningstagg(listan(grupp)), '<ul class="category-list">');
    const knapp = grupp.children[2];
    assert.deepEqual([oppningstagg(knapp), knapp.textContent], [`<button type="button" class="add category-add" aria-label="+ Ny kategori under ${CATEGORY_TYPE_LABELS[typ]}">`, '+ Ny kategori']);
    const rader = listan(grupp).children;
    assert.deepEqual(rader.map(namnetPa), lista.filter((kategori) => kategori.type === typ).map((kategori) => kategori.name), typ);
    for (const rad of rader) {
      assert.equal(oppningstagg(rad), '<li class="category-row">');
    }
  });
  const knappar = (namn) => radenFor(dom, namn).children.slice(1).map((barn) => [barn.className, barn.textContent]);
  assert.deepEqual(knappar('El'), [['category-hidden', 'Dold'], ['edit', 'Ändra'], ['category-toggle', 'Visa']]);
  assert.deepEqual(knappar('Mobil'), [['edit', 'Ändra'], ['category-toggle', 'Dölj']]);
  assert.deepEqual(knappar('Övrigt'), [['edit', 'Ändra']]);
  assert.deepEqual(knappar('Gym'), [['edit', 'Ändra'], ['category-toggle', 'Dölj'], ['remove', 'Ta bort']]);
  assert.deepEqual(knappar('Bastu'), [['category-hidden', 'Dold'], ['edit', 'Ändra'], ['category-toggle', 'Visa'], ['remove', 'Ta bort']]);
  kravMarke(radenFor(dom, 'Gym').children[0], 'egen-gym', 'märket i raden');
});

test('(KV4) Dölj för en kategori med poster visar varningen, Avbryt skickar inget och Dölj i dialogen skickar PUT', async (t) => {
  const { dom, anrop } = await oppnaInstallningar(t, {
    listor: () => listsvar([], [EGEN_GYM], { mobile: { posts: 2, budgetMonths: [] } }),
    ovrigt: () => ({ status: 200, json: {} })
  });
  const fore = anrop.length;
  knappIRaden(radenFor(dom, 'Mobil'), 'category-toggle').utlos('click');
  await flush();
  assert.equal(dom.falt('category-dialog').hidden, false);
  assert.equal(
    dom.falt('category-dialog-text').textContent,
    'Kategorin Mobil har poster. De finns kvar och räknas i summor, diagram och historik, men kategorin visas inte när du lägger till en ny post. Du kan visa den igen här.'
  );
  assert.equal(dom.falt('category-dialog-confirm').textContent, 'Dölj');
  assert.equal(dom.falt('category-dialog-target-field').hidden, true);
  assert.equal(anrop.length, fore);
  dom.falt('category-dialog-cancel').utlos('click');
  await flush();
  assert.equal(anrop.length, fore);
  assert.equal(dom.falt('category-dialog').hidden, true);

  knappIRaden(radenFor(dom, 'Mobil'), 'category-toggle').utlos('click');
  dom.falt('category-dialog-confirm').utlos('click');
  await flush();
  assert.deepEqual(anrop.slice(fore).map((a) => [a.method, a.url, a.body]), [['PUT', '/api/kategorier/mobile', '{"hidden":true}']]);
});

test('(KV4) Dölj utan poster skickar PUT direkt, och en egen kategori kan döljas och visas igen', async (t) => {
  const listor = ikoordning([listsvar([], [EGEN_GYM]), listsvar([], [EGEN_GYM]), listsvar([], [{ ...EGEN_GYM, hidden: true }])]);
  const { dom, anrop } = await oppnaInstallningar(t, { listor, ovrigt: () => ({ status: 200, json: {} }) });
  const fore = anrop.length;
  knappIRaden(radenFor(dom, 'Gym'), 'category-toggle').utlos('click');
  await flush();
  assert.equal(dom.falt('category-dialog').hidden, true);
  assert.deepEqual(anrop.slice(fore).map((a) => [a.method, a.url, a.body]), [['PUT', '/api/kategorier/egen-gym', '{"hidden":true}']]);
  const visa = knappIRaden(radenFor(dom, 'Gym'), 'category-toggle');
  assert.equal(visa.textContent, 'Visa');
  visa.utlos('click');
  await flush();
  assert.deepEqual(anrop.slice(fore + 1).map((a) => [a.method, a.url, a.body]), [['PUT', '/api/kategorier/egen-gym', '{"hidden":false}']]);
});

const BORTTAGNINGSANVANDNING = Object.freeze({
  'egen-gym': { posts: 3, budgetMonths: ['2026-09', '2026-10', '2026-11'] },
  other_variable: { posts: 0, budgetMonths: ['2026-10'] },
  groceries: { posts: 0, budgetMonths: ['2026-09', '2026-11'] },
  'egen-spar': { posts: 1, budgetMonths: [] }
});

test('(KV5) frågan vid borttagning utan poster och tak, och Ta bort skickar DELETE med {}', async (t) => {
  const { dom, anrop } = await oppnaInstallningar(t, { listor: () => listsvar([], [EGEN_GYM]), ovrigt: () => ({ status: 200, json: { budgetNotice: null } }) });
  const fore = anrop.length;
  knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
  assert.equal(dom.falt('category-dialog-text').textContent, 'Vill du ta bort kategorin Gym? Den används inte av någon post eller något budgettak.');
  assert.equal(dom.falt('category-dialog-confirm').textContent, 'Ta bort');
  assert.equal(dom.falt('category-dialog-target-field').hidden, true);
  assert.equal(anrop.length, fore);
  dom.falt('category-dialog-confirm').utlos('click');
  await flush();
  assert.deepEqual(anrop.slice(fore).map((a) => [a.method, a.url, a.body]), [['DELETE', '/api/kategorier/egen-gym', '{}']]);
});

test('(KV5) frågan med poster och tak räknar upp månaderna för det valda målet och skrivs om vid change', async (t) => {
  const lista = resolveCategories([], [EGEN_GYM, DOLD_GYM, SPAR_KATEGORI]);
  const { dom, anrop } = await oppnaInstallningar(t, {
    listor: () => listsvar([], [EGEN_GYM, DOLD_GYM, SPAR_KATEGORI], BORTTAGNINGSANVANDNING),
    ovrigt: () => ({ status: 200, json: { budgetNotice: null } })
  });
  const fore = anrop.length;
  knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
  assert.equal(dom.falt('category-dialog-target-field').hidden, false);
  const mal = dom.falt('category-dialog-target');
  const rorliga = lista.filter((k) => k.type === 'variable' && !k.reserve && !k.hidden && k.key !== 'egen-gym').map((k) => k.key);
  assert.deepEqual(mal.children.map((option) => option.value), ['other_variable', ...rorliga]);
  assert.equal(mal.children.some((option) => option.value === 'egen-dold'), false);
  assert.equal(mal.value, 'other_variable');
  assert.equal(
    dom.falt('category-dialog-text').textContent,
    'Vill du ta bort kategorin Gym? 3 poster flyttas till Övrigt. Budgettaket flyttas till Övrigt för september 2026 och november 2026. Budgettaket för Gym tas bort för oktober 2026, eftersom Övrigt redan har ett tak de månaderna.'
  );
  mal.value = 'groceries';
  mal.utlos('change');
  assert.equal(
    dom.falt('category-dialog-text').textContent,
    'Vill du ta bort kategorin Gym? 3 poster flyttas till Mat & dagligvaror. Budgettaket flyttas till Mat & dagligvaror för oktober 2026. Budgettaket för Gym tas bort för september 2026 och november 2026, eftersom Mat & dagligvaror redan har ett tak de månaderna.'
  );
  assert.equal(anrop.length, fore);
  dom.falt('category-dialog-cancel').utlos('click');
  await flush();
  assert.equal(anrop.length, fore);

  knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
  mal.value = 'groceries';
  mal.utlos('change');
  dom.falt('category-dialog-confirm').utlos('click');
  await flush();
  assert.deepEqual(anrop.slice(fore).map((a) => [a.method, a.url, a.body]), [['DELETE', '/api/kategorier/egen-gym', '{"target":"groceries"}']]);

  knappIRaden(radenFor(dom, 'Resekassa'), 'remove').utlos('click');
  assert.deepEqual(mal.children.map((option) => option.value), ['other_savings', 'buffer', 'investments']);
});

// (KV22) Målfältet i dialogen: varje väg in i dialogen anger fältet
// uttryckligen, och change skriver bara om texten vid en borttagning med mål.
const EGEN_TOM = Object.freeze({ id: 'egen-tom', type: 'variable', name: 'Tom', icon: 'ticket', color: 'teal', hidden: false });
const MALFALTSANVANDNING = Object.freeze({
  'egen-gym': { posts: 3, budgetMonths: ['2026-10'] },
  mobile: { posts: 2, budgetMonths: [] }
});
const MOBIL_VARNING =
  'Kategorin Mobil har poster. De finns kvar och räknas i summor, diagram och historik, men kategorin visas inte när du lägger till en ny post. Du kan visa den igen här.';

test('(KV22) fall 1: Dölj efter en avbruten borttagning döljer målfältet, och change skriver inte om varningen', async (t) => {
  const { dom, anrop } = await oppnaInstallningar(t, {
    listor: () => listsvar([], [EGEN_GYM, EGEN_TOM], MALFALTSANVANDNING),
    ovrigt: () => ({ status: 200, json: {} })
  });
  const fore = anrop.length;
  knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
  assert.equal(dom.falt('category-dialog-target-field').hidden, false, 'borttagningen av Gym');
  dom.falt('category-dialog-cancel').utlos('click');
  await flush();
  knappIRaden(radenFor(dom, 'Mobil'), 'category-toggle').utlos('click');
  await flush();
  assert.equal(dom.falt('category-dialog').hidden, false);
  assert.equal(dom.falt('category-dialog-confirm').textContent, 'Dölj');
  assert.equal(dom.falt('category-dialog-target-field').hidden, true, 'Dölj på Mobil');
  assert.equal(dom.falt('category-dialog-text').textContent, MOBIL_VARNING);
  const mal = dom.falt('category-dialog-target');
  mal.value = 'groceries';
  mal.utlos('change');
  assert.equal(dom.falt('category-dialog-text').textContent, MOBIL_VARNING, 'efter change');
  dom.falt('category-dialog-confirm').utlos('click');
  await flush();
  const skickade = anrop.slice(fore).filter((a) => a.method !== 'GET');
  assert.deepEqual(skickade.map((a) => [a.method, a.url, a.body]), [['PUT', '/api/kategorier/mobile', '{"hidden":true}']]);
});

test('(KV22) fall 2: en borttagning utan poster och tak efter en avbruten borttagning döljer målfältet', async (t) => {
  const { dom } = await oppnaInstallningar(t, {
    listor: () => listsvar([], [EGEN_GYM, EGEN_TOM], MALFALTSANVANDNING),
    ovrigt: () => ({ status: 200, json: {} })
  });
  knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
  assert.equal(dom.falt('category-dialog-target-field').hidden, false, 'borttagningen av Gym');
  dom.falt('category-dialog-cancel').utlos('click');
  await flush();
  knappIRaden(radenFor(dom, 'Tom'), 'remove').utlos('click');
  assert.equal(dom.falt('category-dialog-target-field').hidden, true, 'borttagningen av Tom');
  assert.equal(dom.falt('category-dialog-text').textContent, 'Vill du ta bort kategorin Tom? Den används inte av någon post eller något budgettak.');
});

test('(KV22) fall 3: Dölj efter en lyckad borttagning med mål döljer målfältet', async (t) => {
  const { dom } = await oppnaInstallningar(t, {
    listor: (anropet, index) =>
      index < 2 ? listsvar([], [EGEN_GYM, EGEN_TOM], MALFALTSANVANDNING) : listsvar([], [EGEN_TOM], { mobile: { posts: 2, budgetMonths: [] } }),
    ovrigt: () => ({ status: 200, json: { budgetNotice: null } })
  });
  knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
  assert.equal(dom.falt('category-dialog-target-field').hidden, false, 'borttagningen av Gym');
  dom.falt('category-dialog-confirm').utlos('click');
  await flush();
  assert.equal(dom.falt('category-dialog').hidden, true, 'dialogen efter borttagningen');
  assert.equal(grupperna(dom).some((grupp) => listan(grupp).children.some((rad) => namnetPa(rad) === 'Gym')), false, 'Gym efter omhämtningen');
  knappIRaden(radenFor(dom, 'Mobil'), 'category-toggle').utlos('click');
  await flush();
  assert.equal(dom.falt('category-dialog').hidden, false);
  assert.equal(dom.falt('category-dialog-target-field').hidden, true, 'Dölj på Mobil');
});

test('(KV6) efter en borttagning står budgetNotice eller Kategorin <kategori> togs bort. i statusen', async (t) => {
  for (const [notis, text] of [[STATUSTEXT, STATUSTEXT], [null, 'Kategorin Gym togs bort.']]) {
    await t.test(`(KV6) ${text}`, async (t2) => {
      const { dom } = await oppnaInstallningar(t2, {
        listor: () => listsvar([], [EGEN_GYM]),
        ovrigt: () => ({ status: 200, json: { budgetNotice: notis } })
      });
      knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
      dom.falt('category-dialog-confirm').utlos('click');
      await flush();
      assert.equal(dom.falt('category-settings-status').textContent, text);
    });
  }
});

test('(KV6) taket som flyttades syns på målkategorin i månaden efter Tillbaka till månaden', async (t) => {
  const tak = { category: 'other_variable', amountOre: 60000, spentOre: 0, leftOre: 60000 };
  let flyttat = false;
  const { dom } = await oppnaInstallningar(t, {
    listor: () => listsvar([], flyttat ? [] : [EGEN_GYM], flyttat ? {} : { 'egen-gym': { posts: 0, budgetMonths: ['2026-09'] } }),
    ovrigt: () => {
      flyttat = true;
      return { status: 200, json: { budgetNotice: null } };
    },
    hamtaManad: () => manadssvar([], NOLLOR, flyttat ? [tak] : [{ ...tak, category: 'egen-gym' }])
  });
  knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
  dom.falt('category-dialog-confirm').utlos('click');
  await flush();
  dom.falt('back-from-settings').utlos('click');
  await flush();
  const rader = budgetrader(dom);
  assert.equal(rader.length, 1);
  assert.equal(celltext(rader[0], 'budget-category'), 'Övrigt');
});

test('(KV7) 404 på DELETE hämtar om listan och visar texten', async (t) => {
  const { dom, kategorianrop } = await oppnaInstallningar(t, {
    listor: () => listsvar([], [EGEN_GYM]),
    ovrigt: () => ({ status: 404, json: { error: FINNS_INTE } })
  });
  const fore = kategorianrop.length;
  knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
  dom.falt('category-dialog-confirm').utlos('click');
  await flush();
  assert.equal(kategorianrop.length, fore + 1);
  assert.deepEqual(fritt(dom), { status: '', fel: `Gym togs inte bort: ${FINNS_INTE}`, dialog: true });
});

test('(KV8) + Ny kategori öppnar ett formulär med typens reservikon och nextFreeColor, och Spara skickar POST', async (t) => {
  const { dom, anrop } = await oppnaInstallningar(t, { listor: () => listsvar(), ovrigt: () => ({ status: 201, json: {} }) });
  const fast = grupperna(dom)[1];
  fast.children[2].utlos('click');
  const grupp = grupperna(dom)[1];
  assert.deepEqual(grupp.children.map((barn) => barn.tagName), ['h4', 'ul', 'form', 'button']);
  const form = grupp.children[2];
  assert.equal(oppningstagg(form), '<form class="category-form" novalidate="">');
  const namn = faltet(form, 'name');
  const ikon = faltet(form, 'icon');
  const farg = faltet(form, 'color');
  assert.deepEqual([namn.etikett, ikon.etikett, farg.etikett], ['Namn', 'Ikon', 'Färg']);
  assert.deepEqual([namn.control.tagName, namn.control.name, namn.control.value], ['input', 'name', '']);
  assert.deepEqual([ikon.control.tagName, ikon.control.name, ikon.control.value], ['select', 'icon', 'receipt']);
  assert.deepEqual([farg.control.tagName, farg.control.name, farg.control.value], ['select', 'color', 'green']);
  assert.deepEqual(ikon.control.children.map((o) => [o.value, o.textContent]), CATEGORY_ICONS.map((k) => [k, IKONETIKETTER_I_APPEN[k]]));
  assert.deepEqual(farg.control.children.map((o) => [o.value, o.textContent]), CATEGORY_COLORS.map((k) => [k, FARGETIKETTER_I_APPEN[k]]));
  for (const field of ['name', 'icon', 'color']) {
    assert.equal(oppningstagg(faltet(form, field).fel), `<p class="field-error" data-field="${field}">`);
  }
  assert.deepEqual(form.children.slice(3).map((barn) => [barn.type, barn.textContent]), [['submit', 'Spara'], ['button', 'Avbryt']]);
  namn.control.value = 'Parkering';
  ikon.control.value = 'car';
  const fore = anrop.length;
  skicka(form);
  await flush();
  assert.deepEqual(anrop.slice(fore).map((a) => [a.method, a.url, kropp(a)]), [
    ['POST', '/api/kategorier', { name: 'Parkering', icon: 'car', color: 'green', type: 'fixed' }]
  ]);
});

test('(KV8) Ändra öppnar formuläret med kategorins värden, Spara skickar PUT, och fältfelen står i sina felrader', async (t) => {
  const { dom, anrop } = await oppnaInstallningar(t, {
    listor: () => listsvar(),
    ovrigt: () => ({
      status: 400,
      json: {
        error: 'Kategorin måste ha ett namn.',
        fieldErrors: [
          { field: 'name', message: 'Kategorin måste ha ett namn.' },
          { field: 'icon', message: 'Välj en ikon i listan.' },
          { field: 'color', message: 'Välj en färg i listan.' }
        ]
      }
    })
  });
  knappIRaden(radenFor(dom, 'Mobil'), 'edit').utlos('click');
  const [form] = formularen(dom);
  assert.deepEqual(
    ['name', 'icon', 'color'].map((field) => faltet(form, field).control.value),
    ['Mobil', 'phone', 'purple']
  );
  faltet(form, 'name').control.value = 'Telefon';
  faltet(form, 'icon').control.value = 'wifi';
  faltet(form, 'color').control.value = 'teal';
  const fore = anrop.length;
  skicka(form);
  await flush();
  assert.deepEqual(anrop.slice(fore).map((a) => [a.method, a.url, kropp(a)]), [
    ['PUT', '/api/kategorier/mobile', { name: 'Telefon', icon: 'wifi', color: 'teal' }]
  ]);
  assert.deepEqual(
    ['name', 'icon', 'color'].map((field) => faltet(form, field).fel.textContent),
    ['Kategorin måste ha ett namn.', 'Välj en ikon i listan.', 'Välj en färg i listan.']
  );
  assert.equal(dom.falt('category-settings-error').textContent, '');
});

const IKONETIKETTER_I_APPEN = Object.freeze({
  briefcase: 'Portfölj', basket: 'Korg', stroller: 'Barnvagn', cup: 'Kopp', handshake: 'Handslag', shirt: 'Tröja',
  'house-coin': 'Hus med mynt', pill: 'Tablett', coins: 'Mynt', ticket: 'Biljett', house: 'Hus', sofa: 'Soffa',
  bolt: 'Blixt', teddy: 'Nalle', phone: 'Telefon', tag: 'Etikett', wifi: 'Wifi', umbrella: 'Paraply',
  car: 'Bil', target: 'Måltavla', shield: 'Sköld', 'chart-up': 'Stigande diagram', play: 'Spela',
  'piggy-bank': 'Spargris', bank: 'Bank', receipt: 'Kvitto'
});

const FARGETIKETTER_I_APPEN = Object.freeze({
  blue: 'Blå', green: 'Grön', teal: 'Blågrön', amber: 'Bärnsten', orange: 'Orange',
  raspberry: 'Hallon', purple: 'Lila', indigo: 'Indigo', brown: 'Brun', slate: 'Skiffer'
});

test('(KV9) visningsnamn, ikon och färg ur inställningarna syns i månaden efter en ändring och Tillbaka', async (t) => {
  const manaden = {
    items: [
      post('a1111111-1111-4111-8111-111111111111', 'expense', 'Hyra', 1200000, 'housing'),
      post('a2222222-2222-4222-8222-222222222222', 'expense', 'Gymkort', 50000, 'egen-gym')
    ],
    totals: NOLLOR,
    budgets: [{ category: 'housing', amountOre: 1300000, spentOre: 1200000, leftOre: 100000 }]
  };
  let andrat = false;
  const { dom } = await oppnaInstallningar(t, {
    listor: () => (andrat ? listsvar([OMDOPT_BOENDE], [EGEN_GYM]) : listsvar([], [EGEN_GYM])),
    ovrigt: () => {
      andrat = true;
      return { status: 200, json: {} };
    },
    hamtaManad: () => ({ status: 200, json: manaden })
  });
  assert.equal(celltext(dom.poster('expense')[0], 'item-category'), 'Boende');
  knappIRaden(radenFor(dom, 'Boende'), 'edit').utlos('click');
  const [form] = formularen(dom);
  faltet(form, 'name').control.value = 'Hyresrätt';
  skicka(form);
  await flush();
  dom.falt('back-from-settings').utlos('click');
  await flush();
  const rader = dom.poster('expense');
  markeIcell(rader[0], 'item-category', 'housing', 'posten');
  markeIcell(rader[1], 'item-category', 'egen-gym', 'posten');
  markeIcell(budgetrader(dom)[0], 'budget-category', 'housing', 'taket');
  kravDiagram(svgen(dom), ['housing', 'egen-gym'], 'diagrammet');
});

test('(KV10) vyn renderas två gånger med olika listor, och den andra har inga rader kvar från den första', async (t) => {
  const listor = ikoordning([listsvar([], [EGEN_GYM, DOLD_GYM]), listsvar([], [EGEN_GYM, DOLD_GYM]), listsvar()]);
  const { dom } = await oppnaInstallningar(t, { listor, ovrigt: () => ({ status: 200, json: {} }) });
  assert.equal(listan(grupperna(dom)[2]).children.length, resolveCategories([], [EGEN_GYM, DOLD_GYM]).filter((k) => k.type === 'variable').length);
  knappIRaden(radenFor(dom, 'Gym'), 'category-toggle').utlos('click');
  await flush();
  assert.equal(grupperna(dom).length, 4);
  assert.deepEqual(listan(grupperna(dom)[2]).children.map(namnetPa), KATEGORIER.filter((k) => k.type === 'variable').map((k) => k.name));
});

test('(KV19) raden för Sparmål har varken Dölj eller Visa, också omdöpt, men en vanlig standardkategori har Dölj', async (t) => {
  const { dom } = await oppnaInstallningar(t, {
    listor: () => listsvar([{ key: 'goals', hidden: false, name: 'Mål', icon: null, color: null }])
  });
  assert.equal(knappIRaden(radenFor(dom, 'Mål'), 'category-toggle'), null);
  assert.equal(knappIRaden(radenFor(dom, 'Buffert'), 'category-toggle').textContent, 'Dölj');
});

test('(KV19) ett upptaget namn står i formulärets felrad, formuläret står kvar och listan hämtas inte om', async (t) => {
  const UPPTAGET = 'Det finns redan en kategori som heter El.';
  const { dom, kategorianrop } = await oppnaInstallningar(t, {
    listor: () => listsvar(),
    ovrigt: () => ({ status: 400, json: { error: UPPTAGET, fieldErrors: [{ field: 'name', message: UPPTAGET }] } })
  });
  grupperna(dom)[1].children[2].utlos('click');
  const [form] = formularen(dom);
  faltet(form, 'name').control.value = 'el';
  const fore = kategorianrop.length;
  skicka(form);
  await flush();
  assert.equal(faltet(form, 'name').fel.textContent, UPPTAGET);
  assert.deepEqual(formularen(dom), [form]);
  assert.equal(faltet(form, 'name').control.value, 'el');
  assert.equal(dom.falt('category-settings-error').textContent, '');
  assert.equal(kategorianrop.length, fore);
});

test('(KV19) ett 400 med fieldErrors för hidden på Dölj skrivs i #category-settings-error', async (t) => {
  const TEXT = 'Den här kategorin visar dina sparmål och insättningar och kan inte döljas.';
  const { dom, kategorianrop } = await oppnaInstallningar(t, {
    listor: () => listsvar(),
    ovrigt: () => ({ status: 400, json: { error: TEXT, fieldErrors: [{ field: 'hidden', message: TEXT }] } })
  });
  const fore = kategorianrop.length;
  knappIRaden(radenFor(dom, 'Mobil'), 'category-toggle').utlos('click');
  await flush();
  assert.equal(dom.falt('category-settings-error').textContent, `Mobil doldes inte: ${TEXT}`);
  assert.equal(kategorianrop.length, fore);
});

test('(KV20) POST med 201 och PUT med 200 från formuläret stänger formuläret och hämtar om, och inget annat', async (t) => {
  for (const [rad, status] of [['ny', 201], ['ändra', 200]]) {
    await t.test(`(KV20) ${rad}`, async (t2) => {
      const { dom, anrop, kategorianrop } = await oppnaInstallningar(t2, {
        listor: (anropet, index) => (index === 2 ? null : listsvar()),
        ovrigt: () => ({ status, json: {} })
      });
      if (rad === 'ny') {
        grupperna(dom)[1].children[2].utlos('click');
      } else {
        knappIRaden(radenFor(dom, 'Mobil'), 'edit').utlos('click');
      }
      const [form] = formularen(dom);
      faltet(form, 'name').control.value = 'Parkering';
      const fore = [anrop.length, kategorianrop.length];
      skicka(form);
      await flush();
      assert.deepEqual(formularen(dom), [], 'formuläret stängs före omhämtningen');
      assert.deepEqual([anrop.length, kategorianrop.length], [fore[0] + 1, fore[1] + 1]);
      kategorianrop[2].svara(listsvar());
      await flush();
      assert.equal(grupperna(dom).length, 4);
      assert.deepEqual([anrop.length, kategorianrop.length], [fore[0] + 1, fore[1] + 1]);
    });
  }
});

test('(KV20) 404 på PUT: dialogen döljs och formuläret stängs, och texten följer omhämtningen', async (t) => {
  for (const [vag, omhamtning, text] of [
    ['formuläret', listsvar(), FINNS_INTE],
    ['formuläret, omhämtningen ger 500', { status: 500, json: { error: INSTALLNINGSFEL } }, INSTALLNINGSFEL],
    ['Visa', listsvar(), `El kunde inte visas: ${FINNS_INTE}`],
    ['Visa, omhämtningen ger 500', { status: 500, json: { error: INSTALLNINGSFEL } }, INSTALLNINGSFEL]
  ]) {
    await t.test(`(KV20) ${vag}`, async (t2) => {
      const { dom, kategorianrop } = await oppnaInstallningar(t2, {
        listor: (anropet, index) => (index === 2 ? omhamtning : listsvar([DOLD_EL])),
        ovrigt: () => ({ status: 404, json: { error: FINNS_INTE } })
      });
      if (vag.startsWith('formuläret')) {
        knappIRaden(radenFor(dom, 'Mobil'), 'edit').utlos('click');
        skicka(formularen(dom)[0]);
      } else {
        knappIRaden(radenFor(dom, 'El'), 'category-toggle').utlos('click');
      }
      await flush();
      assert.equal(kategorianrop.length, 3);
      assert.deepEqual(formularen(dom), []);
      assert.deepEqual(fritt(dom), { status: '', fel: text, dialog: true });
    });
  }
});

test('(KV20) 404 på PUT efter Dölj i dialogen döljer dialogen', async (t) => {
  const { dom } = await oppnaInstallningar(t, {
    listor: () => listsvar([], [], { mobile: { posts: 1, budgetMonths: [] } }),
    ovrigt: () => ({ status: 404, json: { error: FINNS_INTE } })
  });
  knappIRaden(radenFor(dom, 'Mobil'), 'category-toggle').utlos('click');
  dom.falt('category-dialog-confirm').utlos('click');
  await flush();
  assert.deepEqual(fritt(dom), { status: '', fel: `Mobil doldes inte: ${FINNS_INTE}`, dialog: true });
});

test('(KV20) 200 på Visa eller Dölj döljer dialogen och hämtar om; varje annat svar och ett avvisat fetch visar texten utan omhämtning', async (t) => {
  for (const [namn, svar, text] of [
    ['200', { status: 200, json: {} }, ''],
    ['500', { status: 500, json: { error: 'Det gick inte att spara. Försök igen.' } }, 'Det gick inte att spara. Försök igen.'],
    ['avvisat', new Error('nätet är nere'), GENERAL_ERROR]
  ]) {
    await t.test(`(KV20) ${namn}`, async (t2) => {
      const { dom, anrop, kategorianrop } = await oppnaInstallningar(t2, {
        listor: () => listsvar([], [], { mobile: { posts: 1, budgetMonths: [] } }),
        ovrigt: () => svar
      });
      knappIRaden(radenFor(dom, 'Mobil'), 'category-toggle').utlos('click');
      const fore = [anrop.length, kategorianrop.length];
      dom.falt('category-dialog-confirm').utlos('click');
      await flush();
      assert.deepEqual(fritt(dom), { status: '', fel: text === '' ? '' : `Mobil doldes inte: ${text}`, dialog: true });
      assert.deepEqual([anrop.length, kategorianrop.length], [fore[0] + 1, fore[1] + (namn === '200' ? 1 : 0)]);
    });
  }
});

test('(KV20) 400 utan fieldErrors, 500 och ett avvisat fetch på formuläret lämnar formuläret öppet utan omhämtning', async (t) => {
  for (const [namn, svar, text] of [
    ['400', { status: 400, json: { error: 'Kunde inte tolka anropet.' } }, 'Kunde inte tolka anropet.'],
    ['500', { status: 500, json: { error: 'Det gick inte att spara. Försök igen.' } }, 'Det gick inte att spara. Försök igen.'],
    ['avvisat', new Error('nätet är nere'), GENERAL_ERROR]
  ]) {
    await t.test(`(KV20) ${namn}`, async (t2) => {
      const { dom, kategorianrop } = await oppnaInstallningar(t2, { listor: () => listsvar(), ovrigt: () => svar });
      knappIRaden(radenFor(dom, 'Mobil'), 'edit').utlos('click');
      const [form] = formularen(dom);
      const fore = kategorianrop.length;
      skicka(form);
      await flush();
      assert.deepEqual(formularen(dom), [form]);
      assert.equal(dom.falt('category-settings-error').textContent, text);
      assert.equal(kategorianrop.length, fore);
    });
  }
});

test('(KV20) DELETE: 200 hämtar om före statusen, också när omhämtningen ger 500', async (t) => {
  const { dom, kategorianrop } = await oppnaInstallningar(t, {
    listor: (anropet, index) => (index === 2 ? null : listsvar([], [EGEN_GYM])),
    ovrigt: () => ({ status: 200, json: { budgetNotice: STATUSTEXT } })
  });
  knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
  dom.falt('category-dialog-confirm').utlos('click');
  await flush();
  assert.deepEqual(fritt(dom), { status: '', fel: '', dialog: true }, 'medan omhämtningen pågår');
  kategorianrop[2].svara({ status: 500, json: { error: INSTALLNINGSFEL } });
  await flush();
  assert.deepEqual(fritt(dom), { status: STATUSTEXT, fel: INSTALLNINGSFEL, dialog: true });
});

test('(KV20) DELETE: 400 för target lämnar dialogen öppen med texten i #error-target, 500 och avvisat fetch döljer den', async (t) => {
  const MALFEL = 'Välj vart posterna ska flyttas.';
  for (const [namn, svar] of [
    ['400', { status: 400, json: { error: MALFEL, fieldErrors: [{ field: 'target', message: MALFEL }] } }],
    ['500', { status: 500, json: { error: INSTALLNINGSFEL } }],
    ['avvisat', new Error('nätet är nere')]
  ]) {
    await t.test(`(KV20) ${namn}`, async (t2) => {
      const { dom, kategorianrop } = await oppnaInstallningar(t2, {
        listor: () => listsvar([], [EGEN_GYM], { 'egen-gym': { posts: 1, budgetMonths: [] } }),
        ovrigt: () => svar
      });
      knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
      const fore = kategorianrop.length;
      dom.falt('category-dialog-confirm').utlos('click');
      await flush();
      assert.equal(kategorianrop.length, fore);
      if (namn === '400') {
        assert.equal(dom.falt('error-target').textContent, MALFEL);
        assert.deepEqual(fritt(dom), { status: '', fel: '', dialog: false });
      } else {
        assert.equal(dom.falt('error-target').textContent, '');
        assert.deepEqual(fritt(dom), { status: '', fel: `Gym togs inte bort: ${namn === '500' ? INSTALLNINGSFEL : GENERAL_ERROR}`, dialog: true });
      }
    });
  }
});

test('(KV20) DELETE: 404 hämtar om och visar serverns text efter en lyckad omhämtning', async (t) => {
  for (const [namn, omhamtning, text] of [['lyckad', listsvar([], [EGEN_GYM]), `Gym togs inte bort: ${FINNS_INTE}`], ['500', { status: 500, json: { error: INSTALLNINGSFEL } }, INSTALLNINGSFEL]]) {
    await t.test(`(KV20) ${namn}`, async (t2) => {
      const { dom } = await oppnaInstallningar(t2, {
        listor: (anropet, index) => (index === 2 ? omhamtning : listsvar([], [EGEN_GYM])),
        ovrigt: () => ({ status: 404, json: { error: FINNS_INTE } })
      });
      knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
      dom.falt('category-dialog-confirm').utlos('click');
      await flush();
      assert.deepEqual(fritt(dom), { status: '', fel: text, dialog: true });
    });
  }
});

test('(KV20) Ändra lägger formuläret som enda barn i raden, och ett andra formulär ersätter det första', async (t) => {
  const { dom } = await oppnaInstallningar(t, { listor: () => listsvar() });
  knappIRaden(radenFor(dom, 'Mobil'), 'edit').utlos('click');
  const forsta = formularen(dom);
  assert.equal(forsta.length, 1);
  const rad = listan(grupperna(dom)[1]).children.find((kandidat) => kandidat.children[0] === forsta[0]);
  assert.notEqual(rad, undefined);
  assert.equal(rad.children.length, 1);
  assert.equal(listan(grupperna(dom)[1]).children.every((barn) => barn.tagName === 'li'), true);
  knappIRaden(radenFor(dom, 'Internet'), 'edit').utlos('click');
  assert.equal(formularen(dom).length, 1);
  assert.equal(faltet(formularen(dom)[0], 'name').control.value, 'Internet');
  grupperna(dom)[0].children[2].utlos('click');
  assert.equal(formularen(dom).length, 1);
  assert.equal(faltet(formularen(dom)[0], 'name').control.value, '');
  formularen(dom)[0].children[4].utlos('click');
  assert.equal(formularen(dom).length, 0);
});

test('(KV21) #show-settings tömmer #month-error, ger ett GET och skriver den globala listan', async (t) => {
  const { dom, anrop, kategorianrop } = await starta(t, planInloggad(() => manadssvar([])), FRYST_IDAG, {
    kategorier: (anropet, index) => (index === 0 ? KATEGORIER_200 : listsvar([OMDOPT_BOENDE]))
  });
  dom.falt('month-error').textContent = 'ett gammalt fel';
  assert.equal(dom.falt('show-settings').utlos('click'), true);
  await flush();
  assert.equal(dom.falt('month-error').textContent, '');
  assert.equal(kategorianrop.length, 2);
  assert.equal(dom.falt('settings-view').hidden, false);
  assert.equal(dom.falt('month-view').hidden, true);

  const fore = anrop.length;
  dom.falt('back-from-settings').utlos('click');
  await flush();
  assert.equal(kategorianrop.length, 2);
  assert.deepEqual(anrop.slice(fore).map((a) => [a.method, a.url]), [
    ['GET', MANADSVAG],
    ['GET', `${RAPPORTVAG_PREFIX}${MANAD}/12`]
  ]);
  assert.equal(dom.falt('settings-view').hidden, true);
  assert.equal(dom.falt('month-view').hidden, false);
  const namn = dom.falt('budget-category').children.flatMap((grupp) => grupp.children.map((option) => option.textContent));
  assert.equal(namn.includes('Hyresrätt'), true);
  assert.equal(namn.includes('Boende'), false);
});

test('(KV21) varje annan vy döljer #settings-view', async (t) => {
  for (const knapp of ['show-overview', 'show-account', 'show-calc', 'show-calendar', 'show-contracts', 'show-partner', 'back-from-settings', 'log-out']) {
    await t.test(`(KV21) ${knapp}`, async (t2) => {
      const { dom } = await oppnaInstallningar(t2, {
        listor: () => listsvar(),
        ovrigt: () => ({ status: 200, json: {} })
      });
      assert.equal(dom.falt('settings-view').hidden, false);
      dom.falt(knapp).utlos('click');
      await flush();
      assert.equal(dom.falt('settings-view').hidden, true);
    });
  }
});

test('(KV2) en omhämtning som misslyckas efter ett lyckat svar tömmer grupperna och döljer en öppen dialog', async (t) => {
  for (const [namn, svar, text] of [
    ['avvisat', new Error('nätet är nere'), GENERAL_ERROR],
    ['500', { status: 500, json: { error: INSTALLNINGSFEL } }, INSTALLNINGSFEL]
  ]) {
    await t.test(`(KV2) ${namn}`, async (t2) => {
      const { dom } = await oppnaInstallningar(t2, {
        listor: (anropet, index) => (index === 2 ? svar : listsvar([], [EGEN_GYM])),
        ovrigt: () => ({ status: 200, json: {} })
      });
      knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
      assert.equal(dom.falt('category-dialog').hidden, false);
      knappIRaden(radenFor(dom, 'Mobil'), 'edit').utlos('click');
      assert.equal(dom.falt('category-dialog').hidden, false);
      skicka(formularen(dom)[0]);
      await flush();
      assert.deepEqual(grupperna(dom), []);
      assert.deepEqual(fritt(dom), { status: '', fel: text, dialog: true });
    });
  }
});

test('(KV5) målfältet döljs för en kategori utan poster och tak, och ett tak utan poster kräver ett mål', async (t) => {
  const BARA_TAK = Object.freeze({ ...EGEN_GYM, id: 'egen-tak', name: 'Takkassa' });
  const { dom, anrop } = await oppnaInstallningar(t, {
    listor: () => listsvar([], [EGEN_GYM, BARA_TAK], { 'egen-tak': { posts: 0, budgetMonths: ['2026-09'] } }),
    ovrigt: () => ({ status: 200, json: { budgetNotice: null } })
  });
  knappIRaden(radenFor(dom, 'Takkassa'), 'remove').utlos('click');
  assert.equal(dom.falt('category-dialog-target-field').hidden, false);
  assert.equal(
    dom.falt('category-dialog-text').textContent,
    'Vill du ta bort kategorin Takkassa? Budgettaket flyttas till Övrigt för september 2026.'
  );
  dom.falt('category-dialog-cancel').utlos('click');
  knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
  assert.equal(dom.falt('category-dialog-target-field').hidden, true);
  dom.falt('category-dialog-cancel').utlos('click');
  knappIRaden(radenFor(dom, 'Takkassa'), 'remove').utlos('click');
  const fore = anrop.length;
  dom.falt('category-dialog-confirm').utlos('click');
  await flush();
  assert.deepEqual(anrop.slice(fore).map((a) => [a.method, a.url, a.body]), [['DELETE', '/api/kategorier/egen-tak', '{"target":"other_variable"}']]);
});

test('(KV20) en omhämtning rör aldrig #category-settings-status, varken vid 200 eller vid 500', async (t) => {
  for (const [namn, svar] of [['200', listsvar()], ['500', { status: 500, json: { error: INSTALLNINGSFEL } }]]) {
    await t.test(`(KV20) ${namn}`, async (t2) => {
      const { dom, kategorianrop } = await oppnaInstallningar(t2, {
        listor: (anropet, index) => (index === 2 ? null : listsvar()),
        ovrigt: () => ({ status: 200, json: {} })
      });
      knappIRaden(radenFor(dom, 'Mobil'), 'category-toggle').utlos('click');
      await flush();
      dom.falt('category-settings-status').textContent = 'en status';
      kategorianrop[2].svara(svar);
      await flush();
      assert.equal(dom.falt('category-settings-status').textContent, 'en status');
    });
  }
});

test('(KV20) medan omhämtningen pågår är formuläret stängt och dialogen dold, efter 404 i formuläret och 200 på Dölj', async (t) => {
  for (const vag of ['formuläret 404', 'Dölj 200']) {
    await t.test(`(KV20) ${vag}`, async (t2) => {
      const { dom } = await oppnaInstallningar(t2, {
        listor: (anropet, index) => (index === 2 ? null : listsvar([], [EGEN_GYM], { mobile: { posts: 1, budgetMonths: [] } })),
        ovrigt: () => (vag === 'formuläret 404' ? { status: 404, json: { error: FINNS_INTE } } : { status: 200, json: {} })
      });
      if (vag === 'formuläret 404') {
        knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
        knappIRaden(radenFor(dom, 'Internet'), 'edit').utlos('click');
        assert.equal(dom.falt('category-dialog').hidden, false);
        skicka(formularen(dom)[0]);
      } else {
        knappIRaden(radenFor(dom, 'Mobil'), 'category-toggle').utlos('click');
        dom.falt('category-dialog-confirm').utlos('click');
      }
      await flush();
      assert.deepEqual(formularen(dom), []);
      assert.equal(dom.falt('category-dialog').hidden, true);
      assert.equal(grupperna(dom).length, 4);
    });
  }
});

test('(KV20) DELETE: 400 utan fieldErrors och 500 med fieldErrors ger texten i #category-settings-error', async (t) => {
  for (const [namn, svar, text] of [
    ['400 utan fieldErrors', { status: 400, json: { error: 'Kunde inte tolka anropet.' } }, 'Kunde inte tolka anropet.'],
    ['500 med fieldErrors', { status: 500, json: { error: INSTALLNINGSFEL, fieldErrors: [{ field: 'target', message: 'fel' }] } }, INSTALLNINGSFEL]
  ]) {
    await t.test(`(KV20) ${namn}`, async (t2) => {
      const { dom } = await oppnaInstallningar(t2, {
        listor: () => listsvar([], [EGEN_GYM], { 'egen-gym': { posts: 1, budgetMonths: [] } }),
        ovrigt: () => svar
      });
      knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
      dom.falt('category-dialog-confirm').utlos('click');
      await flush();
      assert.equal(dom.falt('error-target').textContent, '');
      assert.deepEqual(fritt(dom), { status: '', fel: `Gym togs inte bort: ${text}`, dialog: true });
    });
  }
});

test('(KV20) formuläret: 500 med fieldErrors ger texten i #category-settings-error och inte i felraderna', async (t) => {
  const { dom } = await oppnaInstallningar(t, {
    listor: () => listsvar(),
    ovrigt: () => ({ status: 500, json: { error: INSTALLNINGSFEL, fieldErrors: [{ field: 'name', message: 'fel' }] } })
  });
  knappIRaden(radenFor(dom, 'Mobil'), 'edit').utlos('click');
  const [form] = formularen(dom);
  skicka(form);
  await flush();
  assert.equal(dom.falt('category-settings-error').textContent, INSTALLNINGSFEL);
  assert.equal(faltet(form, 'name').fel.textContent, '');
});

test('(KV20) varje anrop tömmer felet, #error-target, statusen och formulärets felrader när det skickas', async (t) => {
  const NAMNFEL = 'Kategorin måste ha ett namn.';
  const MALFEL = 'Välj vart posterna ska flyttas.';
  let svar = { status: 400, json: { error: NAMNFEL, fieldErrors: [{ field: 'name', message: NAMNFEL }] } };
  const { dom, anrop } = await oppnaInstallningar(t, {
    listor: () => listsvar([], [EGEN_GYM], { 'egen-gym': { posts: 1, budgetMonths: [] } }),
    ovrigt: () => svar
  });
  knappIRaden(radenFor(dom, 'Mobil'), 'edit').utlos('click');
  const [form] = formularen(dom);
  skicka(form);
  await flush();
  assert.equal(faltet(form, 'name').fel.textContent, NAMNFEL);
  dom.falt('category-settings-error').textContent = 'gammalt fel';
  dom.falt('category-settings-status').textContent = 'gammal status';
  dom.falt('error-target').textContent = 'gammalt målfel';
  svar = null;
  skicka(form);
  await flush();
  assert.equal(faltet(form, 'name').fel.textContent, '');
  assert.deepEqual(fritt(dom), { status: '', fel: '', dialog: true });
  assert.equal(dom.falt('error-target').textContent, '');
  anrop.at(-1).svara({ status: 400, json: { error: MALFEL } });
  await flush();

  svar = { status: 400, json: { error: MALFEL, fieldErrors: [{ field: 'target', message: MALFEL }] } };
  knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
  dom.falt('category-dialog-confirm').utlos('click');
  await flush();
  assert.equal(dom.falt('error-target').textContent, MALFEL);
  dom.falt('category-dialog-cancel').utlos('click');
  knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
  assert.equal(dom.falt('error-target').textContent, '', 'dialogen tömmer #error-target när den öppnas');
});

test('(KV20) knappen som skickade anropet är spärrad tills svaret och omhämtningen har kommit', async (t) => {
  for (const vag of ['formuläret', 'Dölj', 'Ta bort']) {
    await t.test(`(KV20) ${vag}`, async (t2) => {
      const { dom, anrop, kategorianrop } = await oppnaInstallningar(t2, {
        listor: (anropet, index) => (index === 2 ? null : listsvar([], [EGEN_GYM])),
        ovrigt: () => null
      });
      let knapp;
      if (vag === 'formuläret') {
        knappIRaden(radenFor(dom, 'Mobil'), 'edit').utlos('click');
        const [form] = formularen(dom);
        knapp = form.children[3];
        skicka(form);
      } else if (vag === 'Dölj') {
        knapp = knappIRaden(radenFor(dom, 'Mobil'), 'category-toggle');
        knapp.utlos('click');
      } else {
        knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
        knapp = dom.falt('category-dialog-confirm');
        knapp.utlos('click');
      }
      await flush();
      assert.equal(knapp.disabled, true, 'medan anropet pågår');
      anrop.at(-1).svara({ status: 200, json: { budgetNotice: null } });
      await flush();
      assert.equal(kategorianrop.length, 3);
      assert.equal(knapp.disabled, true, 'medan omhämtningen pågår');
      kategorianrop[2].svara(listsvar([], [EGEN_GYM]));
      await flush();
      assert.equal(knapp.disabled, false);
    });
  }
});

test('(KV20) ett 401 på formuläret, Dölj och Ta bort visar inloggningsvyn', async (t) => {
  for (const vag of ['formuläret', 'Dölj', 'Ta bort']) {
    await t.test(`(KV20) ${vag}`, async (t2) => {
      const { dom } = await oppnaInstallningar(t2, {
        listor: () => listsvar([], [EGEN_GYM]),
        ovrigt: () => ({ status: 401, json: { error: 'Du är inte inloggad.' } })
      });
      if (vag === 'formuläret') {
        knappIRaden(radenFor(dom, 'Mobil'), 'edit').utlos('click');
        skicka(formularen(dom)[0]);
      } else if (vag === 'Dölj') {
        knappIRaden(radenFor(dom, 'Mobil'), 'category-toggle').utlos('click');
      } else {
        knappIRaden(radenFor(dom, 'Gym'), 'remove').utlos('click');
        dom.falt('category-dialog-confirm').utlos('click');
      }
      await flush();
      assert.equal(dom.falt('login-view').hidden, false);
      assert.equal(dom.falt('settings-view').hidden, true);
      assert.equal(dom.falt('category-settings-error').textContent, '');
    });
  }
});

// Paket 16: sektionerna, korten och knapparna "+ Ny" (ARKITEKTUR.md del 13,
// spec 13, "Gränssnittet (paket 16)" och "Kravlista för paket 16").
const KIND_BY_TYPE = Object.freeze({ income: 'income', fixed: 'expense', variable: 'expense', savings: 'saving' });
const STYLE_PATH = fileURLToPath(new URL('../src/web/style.css', import.meta.url));
const TEST_PATH = fileURLToPath(import.meta.url);
const BORTTAGNA_ID = Object.freeze([
  'add-expense', 'add-saving', 'income-list', 'expense-list', 'saving-list', 'income-empty', 'expense-empty', 'saving-empty'
]);
const GAMLA_KNAPPTEXTER = Object.freeze(['+ Lägg till annan', '+ Sätt tak']);
const KNAPPTEXTER = Object.freeze({
  income: '+ Ny inkomst', fixed: '+ Ny fast kostnad', variable: '+ Ny utgift', savings: '+ Nytt sparande'
});

function sektionsblock(typ) {
  return `<section class="card type-section" id="section-${typ}">`
    + `<h3>${CATEGORY_TYPE_LABELS[typ]}</h3>`
    + `<button type="button" class="add" id="add-${typ}">${KNAPPTEXTER[typ]}</button>`
    + `<div class="section-cards" id="cards-${typ}"></div>`
    + `<p class="empty-state" id="empty-${typ}"></p>`
    + '</section>';
}

// Korten i sektionen som [kortets klass och tagg, titelns tagg och klass, kategorinamnet, postnamnen].
function kortenI(dom, typ) {
  return dom.falt(`cards-${typ}`).children.map((kort) => {
    const titel = kort.children.find((barn) => barn.className === 'section-card-title');
    const lista = kort.children.find((barn) => barn.className === 'item-list');
    const namn = titel.children[0].children.find((barn) => barn.className === 'category-name').textContent;
    return [
      oppningstagg(kort),
      oppningstagg(titel),
      namn,
      oppningstagg(lista),
      lista.children.map((rad) => celltext(rad, 'item-name'))
    ];
  });
}

const KORTFARGER = Object.freeze({ salary: 'green', housing: 'blue', electricity: 'amber', groceries: 'green', goals: 'amber', okand: 'slate' });

function kortfacit(key, namn) {
  return [`<article class="section-card category-color-${KORTFARGER[key]}">`, '<h4 class="section-card-title">', key === 'okand' ? 'Okänd kategori' : kategorinamn(key), '<ul class="item-list">', namn];
}

test('(RV1) index.html har en sektion per typ i CATEGORY_TYPES-ordning och inget av de gamla id:na eller knapptexterna', async () => {
  const html = (await fs.readFile(INDEX_PATH, 'utf8')).replace(/>\s+</g, '><');
  let forra = -1;
  for (const typ of CATEGORY_TYPES) {
    const plats = html.indexOf(sektionsblock(typ));
    assert.notEqual(plats, -1, `sektionen ${typ} står inte ordagrant i index.html`);
    assert.equal(html.split(sektionsblock(typ)).length - 1, 1, typ);
    assert.equal(plats > forra, true, `sektionen ${typ} står inte i CATEGORY_TYPES-ordning`);
    forra = plats;
  }
  const kalla = await fs.readFile(APP_KALLA_PATH, 'utf8');
  for (const id of BORTTAGNA_ID) {
    assert.equal(html.includes(`id="${id}"`), false, `index.html har kvar id="${id}"`);
    assert.equal(new RegExp(`${id}(?![\\w-])`).test(kalla), false, `app.js har kvar ${id}`);
  }
  for (const text of GAMLA_KNAPPTEXTER) {
    assert.equal(html.includes(text), false, `index.html har kvar ${text}`);
    assert.equal(kalla.includes(text), false, `app.js har kvar ${text}`);
  }
});

test('(RV2) + Ny-knappen erbjuder bara sektionens synliga kategorier utan Sparmål och skickar sektionens slag', async (t) => {
  const installningar = [
    { key: 'maintenance', hidden: true, name: null, icon: null, color: null },
    { key: 'electricity', hidden: true, name: null, icon: null, color: null },
    { key: 'clothing', hidden: true, name: null, icon: null, color: null },
    { key: 'investments', hidden: true, name: null, icon: null, color: null }
  ];
  const lista = resolveCategories(installningar, [EGEN_GYM, DOLD_GYM]);
  for (const typ of CATEGORY_TYPES) {
    assert.equal(lista.some((kategori) => kategori.type === typ && kategori.hidden), true, `testdatan saknar en dold kategori av typen ${typ}`);
  }
  const { dom, anrop } = await starta(
    t,
    planInloggad(() => manadssvar([]), () => ({ status: 201, json: { item: null } })),
    FRYST_IDAG,
    { kategorier: () => kategorisvar(installningar, [EGEN_GYM, DOLD_GYM]) }
  );
  const select = dom.falt('item-category');
  for (const typ of CATEGORY_TYPES) {
    assert.equal(dom.falt(`add-${typ}`).utlos('click'), true);
    assert.deepEqual(alternativ(select), synligaNycklar(lista, typ).map((key) => ['option', key, findCategory(lista, key).name]), typ);
    const fore = anrop.length;
    fyllFormularet(dom, { name: 'Post', amountSek: '100', category: select.children[0].value });
    skickaFormularet(dom);
    await flush();
    const posten = anrop.slice(fore).find((anropet) => anropet.method === 'POST');
    assert.notEqual(posten, undefined, `${typ}: inget POST`);
    assert.equal(kropp(posten).kind, KIND_BY_TYPE[typ], typ);
    assert.equal(kropp(posten).category, select.children[0].value, typ);
  }
});

const SEKTIONSPOSTER = Object.freeze([
  post('a0000000-0000-4000-8000-00000000000h', 'expense', 'H', 1000, 'electricity'),
  post('a0000000-0000-4000-8000-00000000000a', 'expense', 'A', 1000, 'groceries'),
  post('a0000000-0000-4000-8000-00000000000b', 'expense', 'B', 1000, 'housing'),
  post('a0000000-0000-4000-8000-00000000000c', 'expense', 'C', 1000, 'groceries'),
  post('a0000000-0000-4000-8000-00000000000d', 'income', 'D', 1000, 'salary'),
  post('a0000000-0000-4000-8000-00000000000e', 'saving', 'E', 1000, 'goals'),
  post('a0000000-0000-4000-8000-00000000000f', 'expense', 'F', 1000, 'okand'),
  post('a0000000-0000-4000-8000-00000000000g', 'income', 'G', 1000, 'housing')
]);

test('(FD4) kortets klass bär kategorins färg, och slate för en okänd kategori', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(() => manadssvar(SEKTIONSPOSTER.filter(({ name }) => ['A', 'B', 'F'].includes(name)))),
    FRYST_IDAG,
    { kategorier: () => kategorisvar([{ key: 'housing', hidden: false, name: null, icon: null, color: 'purple' }]) }
  );
  assert.deepEqual(['fixed', 'variable'].flatMap((typ) => dom.falt(`cards-${typ}`).children.map(oppningstagg)), [
    '<article class="section-card category-color-purple">',
    '<article class="section-card category-color-green">',
    '<article class="section-card category-color-slate">'
  ]);
});

test('(RV3) ett lyckat svar ger sektionernas kort i facitordning med kategorins namn som titel och posterna i kortet', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar(SEKTIONSPOSTER)));
  assert.deepEqual(kortenI(dom, 'income'), [kortfacit('salary', ['D']), kortfacit('housing', ['G'])]);
  assert.deepEqual(kortenI(dom, 'fixed'), [kortfacit('housing', ['B']), kortfacit('electricity', ['H'])]);
  assert.deepEqual(kortenI(dom, 'variable'), [kortfacit('groceries', ['A', 'C']), kortfacit('okand', ['F'])]);
  assert.deepEqual(kortenI(dom, 'savings'), [kortfacit('goals', ['E'])]);
  for (const typ of CATEGORY_TYPES) {
    assert.equal(dom.falt(`empty-${typ}`).textContent, '', typ);
  }
});

test('(RV4) sektionerna skrivs om vid varje rendering: kort och tomtext följer det senaste svaret', async (t) => {
  const alla = manadssvar(SEKTIONSPOSTER);
  const utanFasta = manadssvar(SEKTIONSPOSTER.filter((p) => !['housing', 'electricity', 'okand'].includes(p.category) || p.kind === 'income'));
  const { dom } = await starta(t, planInloggad(ikoordning([alla, utanFasta, alla])));

  assert.equal(dom.falt('cards-fixed').children.length, 2);
  assert.equal(dom.falt('cards-variable').children.length, 2);
  assert.equal(dom.falt('empty-fixed').textContent, '');

  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();
  assert.deepEqual(kortenI(dom, 'income'), [kortfacit('salary', ['D']), kortfacit('housing', ['G'])]);
  assert.deepEqual(kortenI(dom, 'fixed'), []);
  assert.deepEqual(kortenI(dom, 'variable'), [kortfacit('groceries', ['A', 'C'])]);
  assert.deepEqual(kortenI(dom, 'savings'), [kortfacit('goals', ['E'])]);
  assert.equal(dom.falt('empty-fixed').textContent, 'Inga fasta kostnader i oktober ännu - lägg till din första.');
  assert.equal(dom.falt('empty-variable').textContent, '');
  assert.equal(dom.falt('empty-income').textContent, '');
  assert.equal(dom.falt('empty-savings').textContent, '');

  // Tredje svaret har åter poster i Fast kostnad: tomtexten töms och korten kommer tillbaka.
  assert.equal(dom.falt('month-next').utlos('click'), true);
  await flush();
  assert.deepEqual(kortenI(dom, 'fixed'), [kortfacit('housing', ['B']), kortfacit('electricity', ['H'])]);
  assert.deepEqual(kortenI(dom, 'variable'), [kortfacit('groceries', ['A', 'C']), kortfacit('okand', ['F'])]);
  assert.equal(dom.falt('empty-fixed').textContent, '');
});

test('(RV5) tomtexterna står ordagrant för varje typ efter ett svar utan poster', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([])));
  assert.deepEqual(CATEGORY_TYPES.map((typ) => [typ, dom.falt(`empty-${typ}`).textContent, dom.falt(`cards-${typ}`).children.length]), [
    ['income', 'Inga inkomster i september ännu - lägg till din första.', 0],
    ['fixed', 'Inga fasta kostnader i september ännu - lägg till din första.', 0],
    ['variable', 'Inga rörliga utgifter i september ännu - lägg till din första.', 0],
    ['savings', 'Inget sparande i september ännu - lägg till ditt första.', 0]
  ]);
});

test('(RV6) en kvartalsmall har det ungefärliga månadsbeloppet direkt efter beloppet, en månadsmall och en engångspost har det inte', async (t) => {
  const kvartal = mallpost({ id: 'b1111111-1111-4111-8111-111111111111', seriesId: 's-kvartal', name: 'Kvartal', amountOre: 40000 });
  const manad = mallpost({ id: 'b2222222-2222-4222-8222-222222222222', seriesId: 's-manad', name: 'Månad', amountOre: 40000, interval: 'monthly' });
  const engang = post('b3333333-3333-4333-8333-333333333333', 'expense', 'Engång', 40000, 'housing');
  const { dom } = await starta(t, planInloggad(() => manadssvar([kvartal, manad, engang])));
  const rader = dom.poster('expense');
  assert.deepEqual(rader.map((rad) => celltext(rad, 'item-name')), ['Kvartal', 'Månad', 'Engång']);
  const klasser = rader[0].children.map((barn) => barn.className);
  assert.deepEqual(klasser.slice(klasser.indexOf('item-amount'), klasser.indexOf('item-approx') + 1), ['item-amount', 'item-recurring', 'item-approx']);
  assert.equal(celltext(rader[0], 'item-approx'), '\u2248 133,33\u00a0kr/mån');
  assert.equal(rader[1].children.some((barn) => barn.className === 'item-approx'), false, 'månadsmallen');
  assert.equal(rader[2].children.some((barn) => barn.className === 'item-approx'), false, 'engångsposten');
});

test('(RV7) varje klass i paket 16:s regler i style.css finns i app.js eller index.html och i den här testfilen', async () => {
  const stil = await fs.readFile(STYLE_PATH, 'utf8');
  const kalla = await fs.readFile(APP_KALLA_PATH, 'utf8');
  const html = await fs.readFile(INDEX_PATH, 'utf8');
  const testet = await fs.readFile(TEST_PATH, 'utf8');
  for (const klass of ['section-cards', 'section-card', 'section-card-title', 'item-approx']) {
    assert.match(stil, new RegExp(`(^|\\n)\\.${klass}\\s*\\{`), `style.css saknar regeln .${klass}`);
    const ord = new RegExp(`(^|[^\\w-])${klass}([^\\w-]|$)`);
    assert.equal(ord.test(kalla) || ord.test(html), true, `.${klass} används varken i app.js eller index.html`);
    assert.equal(ord.test(testet), true, `.${klass} prövas inte i tests/app.test.js`);
  }
});

// Paket 25: kortet Spenderat och sparat och procenten på korten (ARKITEKTUR.md
// del 13, spec delsteg 4, "Gränssnittet (paket 25)" och "Kravlista för paket 25").
const PROCENTKORTET_HTML = Object.freeze([
  '<section class="card" id="percent-card" hidden>',
  '<h3>Spenderat och sparat</h3>',
  '<div class="percent-figures">',
  '<p class="percent-figure">',
  '<span class="category-color-raspberry" id="percent-spent-icon"></span>',
  '<span class="percent-label">Spenderat</span>',
  '<span class="percent-value" id="percent-spent"></span>',
  '<span class="percent-amount" id="percent-spent-amount"></span>',
  '</p>',
  '<p class="percent-figure">',
  '<span class="category-color-teal" id="percent-saved-icon"></span>',
  '<span class="percent-label">Sparat</span>',
  '<span class="percent-value" id="percent-saved"></span>',
  '<span class="percent-amount" id="percent-saved-amount"></span>',
  '</p>',
  '</div>',
  '<p class="percent-planned" id="percent-planned"></p>',
  '<div id="percent-bar"></div>',
  '<p class="percent-change" id="percent-change"></p>',
  '<p id="percent-note"></p>',
  '</section>'
]);

const TOTALER_E = Object.freeze({ incomeOre: 100000, expenseOre: 27449, savingOre: 10001, leftOre: 62550 });
const TOTALER_E_FORRA = Object.freeze({ incomeOre: 100000, expenseOre: 25000, savingOre: 0, leftOre: 75000 });
const TOTALER_C = Object.freeze({ incomeOre: 100000, expenseOre: 112500, savingOre: 0, leftOre: -12500 });
const TOTALER_F = Object.freeze({ incomeOre: 100000, expenseOre: 80000, savingOre: 30000, leftOre: -10000 });

function stapelfacit(spenderat, sparat) {
  return [
    '<svg class="percent-bar-graphic" viewBox="0 0 1000 10" preserveAspectRatio="none" aria-hidden="true" focusable="false">',
    `<rect class="percent-bar-spent" x="0" y="0" width="${spenderat}" height="10">`,
    `<rect class="percent-bar-saved" x="${spenderat}" y="0" width="${sparat}" height="10">`
  ];
}

// Kortet som det ser ut: synligt, varje text och stapelns taggar.
function procentkortet(dom) {
  const text = (id) => dom.falt(id).textContent;
  return {
    dolt: dom.falt('percent-card').hidden,
    spenderat: text('percent-spent'),
    spenderatBelopp: text('percent-spent-amount'),
    sparat: text('percent-saved'),
    sparatBelopp: text('percent-saved-amount'),
    planerat: text('percent-planned'),
    stapel: dom.falt('percent-bar').children.flatMap((svg) => [oppningstagg(svg), ...svg.children.map((del) => oppningstagg(del))]),
    jamforelse: text('percent-change'),
    not: text('percent-note')
  };
}

const PROCENT_TOMT = Object.freeze({
  dolt: true, spenderat: '', spenderatBelopp: '', sparat: '', sparatBelopp: '', planerat: '', stapel: [], jamforelse: '', not: ''
});
const PROCENT_E = Object.freeze({
  dolt: false,
  spenderat: '27,4\u00a0%',
  spenderatBelopp: '274,49\u00a0kr',
  sparat: '72,6\u00a0%',
  sparatBelopp: '725,51\u00a0kr',
  planerat: 'varav planerat sparande 100,01\u00a0kr (10,0\u00a0%)',
  stapel: stapelfacit(274, 726),
  jamforelse: '\u2191 2,4 procentenheter mer spenderat än i augusti',
  not: ''
});
const PROCENT_C = Object.freeze({
  dolt: false,
  spenderat: '112,5\u00a0%',
  spenderatBelopp: '1\u00a0125,00\u00a0kr',
  sparat: '\u221212,5\u00a0%',
  sparatBelopp: '\u2212125,00\u00a0kr',
  planerat: 'varav planerat sparande 0,00\u00a0kr (0,0\u00a0%)',
  stapel: stapelfacit(1000, 0),
  jamforelse: '\u2191 87,5 procentenheter mer spenderat än i augusti',
  not: 'Utgifterna är större än inkomsterna.'
});
const PROCENT_UTAN_INKOMSTER = Object.freeze({
  ...PROCENT_TOMT,
  dolt: false,
  spenderat: '\u2013',
  sparat: '\u2013',
  not: 'Inga inkomster i september ännu, så andelen spenderat och sparat kan inte räknas ut.'
});

function procentsvar(totals, previousTotals, items = []) {
  return { status: 200, json: { items, totals, budgets: [], overlaps: [], previousTotals } };
}

const SVAR_E = procentsvar(TOTALER_E, TOTALER_E_FORRA);
const SVAR_C = procentsvar(TOTALER_C, TOTALER_E_FORRA);

// Alla textelement utom stapeln är ifyllda, så att en utebliven tömning syns.
function kravIfylltKort(dom) {
  const kortet = procentkortet(dom);
  assert.deepEqual(kortet, PROCENT_C, 'utgångsläget är inte rad C');
  assert.equal(Object.values(kortet).includes(''), false, 'ett textelement är tomt i utgångsläget');
}

test('(PV1) kortet Spenderat och sparat står ordagrant i index.html mellan summeringen och formuläret', async () => {
  const rader = await indexrader();
  const kortet = blocketStar(rader, PROCENTKORTET_HTML);
  const summeringen = blocketStar(rader, MANADENS_KORT_HTML);
  assert.deepEqual(rader.slice(summeringen + MANADENS_KORT_HTML.length, kortet), [''], 'kortet står inte direkt efter summeringskorten');
  assert.deepEqual(
    rader.slice(kortet + PROCENTKORTET_HTML.length, kortet + PROCENTKORTET_HTML.length + 2),
    ['', '<section class="card" id="item-form-card" hidden>'],
    'kortet står inte direkt före formuläret'
  );
});

test('(PV2) ett lyckat svar visar andelarna, beloppen, stapeln och jämförelsen med förra månaden', async (t) => {
  const { dom } = await starta(t, planInloggad(() => SVAR_E));
  assert.deepEqual(procentkortet(dom), PROCENT_E);
  assert.equal(dom.falt('percent-bar').children[0].namespace, 'http://www.w3.org/2000/svg');
  assert.equal(dom.falt('total-left').textContent, formatSek(62550));
});

test('(PV3) utan inkomster visas streck, inga belopp, ingen stapel, ingen jämförelse och förklaringen', async (t) => {
  for (const [namn, svaret] of [
    ['incomeOre är 0', procentsvar({ incomeOre: 0, expenseOre: 50000, savingOre: 1000, leftOre: -51000 }, TOTALER_E_FORRA)],
    ['svaret saknar totals', procentsvar(undefined, TOTALER_E_FORRA, SEKTIONSPOSTER)]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom } = await starta(t2, planInloggad(() => svaret));
      assert.deepEqual(procentkortet(dom), PROCENT_UTAN_INKOMSTER);
    });
  }
});

test('(PV4) utgifter över inkomsterna ger negativt Sparat, full stapel och texten om utgifterna', async (t) => {
  const { dom } = await starta(t, planInloggad(() => SVAR_C));
  assert.deepEqual(procentkortet(dom), PROCENT_C);
});

test('(PV5) ett planerat sparande större än det sparade ger sin text', async (t) => {
  const { dom } = await starta(t, planInloggad(() => procentsvar(TOTALER_F, null)));
  assert.deepEqual(procentkortet(dom), {
    dolt: false,
    spenderat: '80,0\u00a0%',
    spenderatBelopp: '800,00\u00a0kr',
    sparat: '20,0\u00a0%',
    sparatBelopp: '200,00\u00a0kr',
    planerat: 'varav planerat sparande 300,00\u00a0kr (30,0\u00a0%)',
    stapel: stapelfacit(800, 200),
    jamforelse: '',
    not: 'Det planerade sparandet är större än det som blir över efter utgifterna.'
  });
  assert.equal(dom.falt('total-left').textContent, formatSek(-10000));
});

test('(PV6) jämförelsen följer förra månadens summor och är tom när svaret saknar dem', async (t) => {
  const forra = (expenseOre, incomeOre = 100000) => ({ incomeOre, expenseOre, savingOre: 0, leftOre: incomeOre - expenseOre });
  const { previousTotals: _utan, ...utanNyckeln } = SVAR_E.json;
  for (const [namn, svaret, facit] of [
    ['lägre', procentsvar(TOTALER_E, forra(25000)), '\u2191 2,4 procentenheter mer spenderat än i augusti'],
    ['högre', procentsvar(TOTALER_E, forra(30000)), '\u2193 2,6 procentenheter mindre spenderat än i augusti'],
    ['samma', procentsvar(TOTALER_E, forra(27449)), 'Lika stor andel spenderat som i augusti'],
    ['utan inkomster', procentsvar(TOTALER_E, forra(5000, 0)), 'Ingen jämförelse med augusti, som saknar inkomster.'],
    ['null', procentsvar(TOTALER_E, null), ''],
    ['utan nyckeln', { status: 200, json: utanNyckeln }, '']
  ]) {
    await t.test(namn, async (t2) => {
      const { dom } = await starta(t2, planInloggad(() => svaret));
      assert.deepEqual(procentkortet(dom), { ...PROCENT_E, jamforelse: facit });
    });
  }
});

test('(PV7) kortet skrivs om helt vid nästa rendering', async (t) => {
  // Månadsbytet tömmer kortet; en omhämtning av samma månad gör det inte, så där
  // är det renderingen själv som ska skriva över det förra svaret.
  const spara = async (dom) => {
    dom.falt('add-variable').utlos('click');
    fyllFormularet(dom, { name: 'Mat', amountSek: '10', category: 'groceries' });
    skickaFormularet(dom);
    await flush();
  };
  const utanInkomster = procentsvar({ incomeOre: 0, expenseOre: 27449, savingOre: 0, leftOre: -27449 }, TOTALER_E_FORRA);
  for (const [namn, svaren, forst, sedan] of [
    ['rad C och sedan testdatan', [SVAR_C, SVAR_E], PROCENT_C, PROCENT_E],
    ['testdatan och sedan utan inkomster', [SVAR_E, utanInkomster], PROCENT_E, PROCENT_UTAN_INKOMSTER]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom } = await starta(t2, planInloggad(ikoordning(svaren), () => ({ status: 201, json: { item: null } })));
      assert.deepEqual(procentkortet(dom), forst);
      await spara(dom);
      assert.deepEqual(procentkortet(dom), sedan);
    });
  }
});

test('(PV8) en misslyckad hämtning tömmer och döljer kortet', async (t) => {
  // Både efter ett månadsbyte och efter en omhämtning av samma månad: bara i det
  // andra fallet är kortet ifyllt när felet kommer.
  for (const [fel, svaret, felraden] of [
    ['500', { status: 500, json: { error: 'Månaden gick inte att läsa.' } }, 'Månaden gick inte att läsa.'],
    ['avvisat fetch', new TypeError('Failed to fetch'), GENERAL_ERROR]
  ]) {
    for (const vag of ['månadsbyte', 'samma månad']) {
      await t.test(`${fel}, ${vag}`, async (t2) => {
        const { dom } = await starta(
          t2,
          planInloggad(ikoordning([SVAR_C, svaret]), () => ({ status: 201, json: { item: null } }))
        );
        kravIfylltKort(dom);
        if (vag === 'månadsbyte') {
          dom.falt('month-next').utlos('click');
        } else {
          dom.falt('add-variable').utlos('click');
          fyllFormularet(dom, { name: 'Mat', amountSek: '10', category: 'groceries' });
          skickaFormularet(dom);
        }
        await flush();
        assert.equal(dom.falt('month-error').textContent, felraden);
        assert.deepEqual(procentkortet(dom), PROCENT_TOMT);
      });
    }
  }
});

test('(PV9) konto A:s kort syns inte i konto B:s session, inte heller efter ett sent svar för A', async (t) => {
  let manader = 0;
  const plan = planTvaKonton(null, 1, {
    // A:s månad, A:s omhämtning (hålls kvar) och B:s månad (hålls kvar).
    manad: () => {
      manader += 1;
      return manader === 1 ? SVAR_C : null;
    }
  });
  const { dom, anrop } = await starta(t, plan);
  kravIfylltKort(dom);
  dom.falt('month-next').utlos('click');
  await flush();
  dom.falt('month-prev').utlos('click');
  await flush();
  const hallna = anrop.filter((anropet) => anropet.url === MANADSVAG && anropet.svara !== null);
  assert.equal(hallna.length, 1, 'konto A:s omhämtning hölls inte kvar');
  await loggaUtOchIn(dom);
  assert.equal(anrop.filter((anropet) => anropet.url === MANADSVAG && anropet.svara !== null).length, 2, 'konto B:s månad hänger inte');
  assert.deepEqual(procentkortet(dom), PROCENT_TOMT, 'före konto A:s sena svar');
  hallna[0].svara(SVAR_C);
  await flush();
  assert.deepEqual(procentkortet(dom), PROCENT_TOMT, 'efter konto A:s sena svar');
});

test('(PV9) kortet töms när kontot byts medan det visas', async (t) => {
  let manader = 0;
  const { dom } = await starta(t, planTvaKonton(null, 1, {
    manad: () => {
      manader += 1;
      return manader === 1 ? SVAR_C : null;
    }
  }));
  kravIfylltKort(dom);
  await loggaUtOchIn(dom);
  assert.equal(dom.falt('month-view').hidden, false, 'konto B är inte inloggat');
  assert.deepEqual(procentkortet(dom), PROCENT_TOMT);
});

test('(PV10) kortets två ikoner är kvittot och spargrisen', async (t) => {
  const { dom } = await starta(t, planInloggad(() => SVAR_E));
  for (const [id, nyckel] of [['percent-spent-icon', 'receipt'], ['percent-saved-icon', 'piggy-bank']]) {
    const barn = dom.falt(id).children;
    assert.equal(barn.length, 1, id);
    kravIkon(barn[0], nyckel, id);
  }
});

test('(PV11) varje klass i paket 25:s regler i style.css finns i app.js eller index.html', async () => {
  const stil = await fs.readFile(STYLE_PATH, 'utf8');
  const kalla = await fs.readFile(APP_KALLA_PATH, 'utf8');
  const html = await fs.readFile(INDEX_PATH, 'utf8');
  const testet = await fs.readFile(TEST_PATH, 'utf8');
  for (const klass of [
    'percent-figures',
    'percent-figure',
    'percent-label',
    'percent-value',
    'percent-amount',
    'percent-planned',
    'percent-change',
    'percent-bar-graphic',
    'percent-bar-spent',
    'percent-bar-saved',
    'section-card-percent'
  ]) {
    assert.match(stil, new RegExp(`(^|\\n)\\.${klass}\\s*[,{]`), `style.css saknar regeln .${klass}`);
    const ord = new RegExp(`(^|[^\\w-])${klass}([^\\w-]|$)`);
    assert.equal(ord.test(kalla) || ord.test(html), true, `.${klass} används varken i app.js eller index.html`);
    assert.equal(ord.test(testet), true, `.${klass} prövas inte i tests/app.test.js`);
  }
});

const PROCENTPOSTER = Object.freeze([
  post('c0000000-0000-4000-8000-000000000001', 'income', 'Lön', 150000, 'salary'),
  post('c0000000-0000-4000-8000-000000000002', 'expense', 'Hyra', 27449, 'housing'),
  post('c0000000-0000-4000-8000-000000000003', 'expense', 'Mat 1', 10050, 'groceries'),
  post('c0000000-0000-4000-8000-000000000004', 'expense', 'Mat 2', 50, 'groceries'),
  post('c0000000-0000-4000-8000-000000000005', 'saving', 'Uttag', -500, 'goals')
]);
const PROCENTPOSTERNAS_TOTALER = Object.freeze({ incomeOre: 200000, expenseOre: 37549, savingOre: -500, leftOre: 162951 });

// Varje korts barn i alla fyra sektionerna: taggen, och texten för procentraden.
function kortensBarn(dom) {
  return CATEGORY_TYPES.map((typ) => dom.falt(`cards-${typ}`).children.map((kort) => kort.children.map((barn) =>
    barn.className === 'section-card-percent' ? [oppningstagg(barn), barn.textContent] : [oppningstagg(barn)])));
}

function barnfacit(...procent) {
  return [
    ['<h4 class="section-card-title">'],
    ...procent.map((text) => ['<p class="section-card-percent">', text]),
    ['<ul class="item-list">']
  ];
}

test('(PV12) varje kort visar sin andel av inkomsterna under titeln', async (t) => {
  const { dom } = await starta(t, planInloggad(() => procentsvar(PROCENTPOSTERNAS_TOTALER, null, PROCENTPOSTER)));
  assert.deepEqual(kortensBarn(dom), [
    [barnfacit('75,0\u00a0% av inkomsterna')],
    [barnfacit('13,7\u00a0% av inkomsterna')],
    [barnfacit('5,1\u00a0% av inkomsterna')],
    [barnfacit('\u22120,2\u00a0% av inkomsterna')]
  ]);
});

test('(PV12) ett belopp som inte är ett heltal räknas som 0 i andelen, som i raden', async (t) => {
  const poster = [post('c0000000-0000-4000-8000-000000000006', 'expense', 'Trasig', '27449', 'housing'), PROCENTPOSTER[2]];
  const { dom } = await starta(t, planInloggad(() => procentsvar(PROCENTPOSTERNAS_TOTALER, null, poster)));
  assert.equal(celltext(dom.poster('expense')[0], 'item-amount'), '0,00\u00a0kr');
  assert.deepEqual(kortensBarn(dom), [[], [barnfacit('0,0\u00a0% av inkomsterna')], [barnfacit('5,0\u00a0% av inkomsterna')], []]);
});

test('(PV13) utan inkomster har korten titel och lista men ingen procentrad', async (t) => {
  const utanRader = [[barnfacit()], [barnfacit()], [barnfacit()], [barnfacit()]];
  const { incomeOre: _inkomster, ...utanInkomstnyckel } = PROCENTPOSTERNAS_TOTALER;
  for (const [namn, totals] of [
    ['nollor', NOLLOR],
    ['utan nyckeln incomeOre', utanInkomstnyckel],
    ['incomeOre är en sträng', { ...PROCENTPOSTERNAS_TOTALER, incomeOre: '200000' }],
    ['utan totals', undefined]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom } = await starta(t2, planInloggad(() => procentsvar(totals, null, PROCENTPOSTER)));
      assert.deepEqual(kortensBarn(dom), utanRader);
    });
  }
  await t.test('raden försvinner när nästa svar saknar inkomster', async (t2) => {
    const { dom } = await starta(t2, planInloggad(ikoordning([
      procentsvar(PROCENTPOSTERNAS_TOTALER, null, PROCENTPOSTER),
      procentsvar(NOLLOR, null, PROCENTPOSTER)
    ])));
    assert.equal(kortensBarn(dom).flat().every((barn) => barn.length === 3), true, 'korten saknar raden efter det första svaret');
    dom.falt('month-next').utlos('click');
    await flush();
    assert.deepEqual(kortensBarn(dom), utanRader);
  });
});

test('(PV14) kortet töms medan en annan månad hämtas', async (t) => {
  const nasta = '/api/manad/2026-10';
  const { dom, anrop } = await starta(t, planInloggad((url) => (url === nasta ? null : SVAR_C)));
  kravIfylltKort(dom);

  dom.falt('month-next').utlos('click');
  await flush();
  const hallet = anrop.find((anropet) => anropet.url === nasta);
  assert.notEqual(hallet, undefined);
  assert.deepEqual(procentkortet(dom), PROCENT_TOMT, 'medan nästa månad hämtas');
  assert.equal(dom.falt('total-left').textContent, '');

  hallet.svara(SVAR_E);
  await flush();
  assert.deepEqual(procentkortet(dom), { ...PROCENT_E, jamforelse: '\u2191 2,4 procentenheter mer spenderat än i september' });
});

test('(PV14) kortet står kvar medan samma månad hämtas om', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(ikoordning([SVAR_C, null]), () => ({ status: 201, json: { item: null } })));
  kravIfylltKort(dom);

  dom.falt('add-variable').utlos('click');
  fyllFormularet(dom, { name: 'Mat', amountSek: '10', category: 'groceries' });
  skickaFormularet(dom);
  await flush();
  const hallet = anrop.filter((anropet) => anropet.method === 'GET' && anropet.url === MANADSVAG)[1];
  assert.notEqual(hallet, undefined, 'månaden hämtades inte om');
  assert.notEqual(hallet.svara, null, 'omhämtningen hölls inte kvar');
  assert.deepEqual(procentkortet(dom), PROCENT_C, 'medan samma månad hämtas om');

  hallet.svara(SVAR_E);
  await flush();
  assert.deepEqual(procentkortet(dom), PROCENT_E);
});

// (PV14) och (PV15), svar som kommer i fel ordning: bara den senaste hämtningen
// skrivs. En månadsknapp är låst under sitt eget anrop, så två byten i följd går
// genom #month-next och sedan #month-prev.
const OKTOBERVAG = '/api/manad/2026-10';

function manadsbilden(dom) {
  return {
    rubrik: dom.falt('month-label').textContent,
    kvar: dom.falt('total-left').textContent,
    procent: procentkortet(dom),
    utgifter: namnen(dom, 'expense'),
    fel: dom.falt('month-error').textContent
  };
}

test('(PV14) efter två månadsbyten skrivs bara den visade månadens svar, också när det äldre kommer sist', async (t) => {
  const septembers = procentsvar(TOTALER_E, TOTALER_E_FORRA, [post('d0000000-0000-4000-8000-000000000001', 'expense', 'September', 27449, 'housing')]);
  const oktobers = procentsvar(TOTALER_C, TOTALER_E_FORRA, [post('d0000000-0000-4000-8000-000000000002', 'expense', 'Oktober', 112500, 'housing')]);
  const facit = { rubrik: MANAD_RUBRIK, kvar: formatSek(62550), procent: PROCENT_E, utgifter: ['September'], fel: '' };
  for (const [namn, avsluta] of [
    ['200', (hallet) => hallet.svara(oktobers)],
    ['500', (hallet) => hallet.svara({ status: 500, json: { error: 'Oktober gick inte att läsa.' } })],
    ['avvisat fetch', (hallet) => hallet.kasta(new TypeError('Failed to fetch'))]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop } = await starta(t2, planInloggad((url) => (url === OKTOBERVAG ? null : septembers)));
      dom.falt('month-next').utlos('click');
      await flush();
      dom.falt('month-prev').utlos('click');
      await flush();
      assert.deepEqual(manadsbilden(dom), facit, 'före oktobers svar');
      avsluta(halletAnrop(anrop, 'GET', OKTOBERVAG));
      await flush();
      assert.deepEqual(manadsbilden(dom), facit, 'efter oktobers svar');
    });
  }
});

test('(PV14) en sparad post vars omhämtning dröjer skrivs inte under nästa månads rubrik', async (t) => {
  for (const forst of ['månadsbytet', 'omhämtningen']) {
    await t.test(`${forst} svarar först`, async (t2) => {
      const { dom, anrop } = await starta(t2, planInloggad(ikoordning([SVAR_C, null, null]), () => ({ status: 201, json: { item: null } })));
      kravIfylltKort(dom);
      dom.falt('add-variable').utlos('click');
      fyllFormularet(dom, { name: 'Mat', amountSek: '10', category: 'groceries' });
      skickaFormularet(dom);
      await flush();
      dom.falt('month-next').utlos('click');
      await flush();
      const oktober = halletAnrop(anrop, 'GET', OKTOBERVAG);

      const omhamtningen = halletAnrop(anrop, 'GET', MANADSVAG);
      const kontroll = (procent, kvar, nar) => {
        assert.equal(dom.falt('month-label').textContent, 'Oktober 2026', nar);
        assert.deepEqual([procentkortet(dom), dom.falt('total-left').textContent, dom.falt('month-error').textContent], [procent, kvar, ''], nar);
      };
      const oktoberbilden = { ...PROCENT_E, jamforelse: '\u2191 2,4 procentenheter mer spenderat än i september' };
      if (forst === 'omhämtningen') {
        omhamtningen.svara(procentsvar(TOTALER_F, null));
        await flush();
        kontroll(PROCENT_TOMT, '', 'septembers svar skrevs under oktober');
        oktober.svara(SVAR_E);
      } else {
        oktober.svara(SVAR_E);
        await flush();
        kontroll(oktoberbilden, formatSek(62550), 'före omhämtningens svar');
        omhamtningen.svara(procentsvar(TOTALER_F, null));
      }
      await flush();
      kontroll(oktoberbilden, formatSek(62550), 'efter båda svaren');
    });
  }
});

test('(RG14) konto A:s månad och rapport skrivs inte när svaret kommer mellan utloggningen och konto B:s inloggning', async (t) => {
  // Då är A:s hämtning fortfarande den senaste, så bara kontrollen av kontot
  // hindrar skrivningen.
  for (const [namn, vag, svaret] of [
    ['loadMonth', '/api/manad/', manadssvar([KONTO_A_POST])],
    ['loadReport', RAPPORTVAG_PREFIX, rapportsvar(KORT_RAPPORT)]
  ]) {
    await t.test(namn, async (t2) => {
      let manader = 0;
      const { dom, anrop } = await starta(t2, planTvaKonton(namn === 'loadReport' ? vag : null, 1, {
        manad: () => {
          manader += 1;
          return manader === 1 ? manadssvar([]) : null;
        }
      }));
      if (namn === 'loadMonth') {
        dom.falt('month-next').utlos('click');
        await flush();
      }
      const hallet = halletAnrop(anrop, 'GET', vag);
      dom.falt('log-out').utlos('click');
      await flush();
      assert.equal(dom.falt('login-view').hidden, false, 'konto A är inte utloggat');
      hallet.svara(svaret);
      await flush();
      const inget = (nar) => {
        assert.deepEqual([dom.poster('expense'), rapportrader(dom)], [[], []], nar);
        assert.equal(dom.falt('percent-card').hidden, true, nar);
        assert.equal(dom.falt('report-card').hidden, true, nar);
      };
      inget('före konto B:s inloggning');
      dom.falt('login-email').value = 'berit@example.se';
      dom.falt('login-password').value = 'ett-langt-losenord';
      dom.falt('login-form').utlos('submit', { preventDefault() {} });
      await flush();
      assert.equal(anrop.filter((anropet) => anropet.url.startsWith('/api/manad/')).at(-1).svara !== null, true, 'konto B:s månad hålls inte');
      inget('i konto B:s session');
    });
  }
});

test('(PV15) rapporten skriver bara svaret för den senast valda perioden och månaden', async (t) => {
  const rapportbilden = (dom) => [
    markeringen(dom),
    rapportrader(dom).map((rad) => celltext(rad, 'report-category')),
    medKlass(rapportsvgen(dom), 'chart-label').map((text) => text.textContent),
    dom.falt('report-error').textContent
  ];
  const lan = [kategorinamn('loan')];
  for (const [namn, forsta, hallen, andra, markerad, nedladdning] of [
    ['två perioder', 'report-period-3', rapportvag(MANAD, 3), 'report-period-6', ['false', 'true', 'false'], rapportvag(MANAD, 6)],
    ['två månader', 'month-next', rapportvag('2026-10', 12), 'month-prev', ['false', 'false', 'true'], rapportvag(MANAD, 12)],
    ['period och sedan månad', 'report-period-3', rapportvag(MANAD, 3), 'month-next', ['false', 'false', 'true'], rapportvag('2026-10', 12)]
  ]) {
    for (const [svarsnamn, avsluta] of [
      ['200', (hallet) => hallet.svara(rapportsvar(LANG_RAPPORT))],
      ['500', (hallet) => hallet.svara({ status: 500, json: { error: 'Det äldre felet.' } })],
      ['avvisat fetch', (hallet) => hallet.kasta(new TypeError('Failed to fetch'))]
    ]) {
      await t.test(`${namn}, ${svarsnamn}`, async (t2) => {
        const { dom, anrop } = await starta(t2, planInloggad(
          () => manadssvar([]),
          () => null,
          () => RAKNINGAR_TOM,
          () => SPARMAL_TOM,
          (anropet) => (anropet.url === hallen ? null : rapportsvar(KORT_RAPPORT))
        ));
        dom.falt(forsta).utlos('click');
        await flush();
        const hallet = halletAnrop(anrop, 'GET', hallen);
        dom.falt(andra).utlos('click');
        await flush();
        assert.deepEqual(rapportbilden(dom), [markerad, lan, lan, ''], 'före det äldre svaret');
        avsluta(hallet);
        await flush();
        assert.deepEqual(rapportbilden(dom), [markerad, lan, lan, ''], 'efter det äldre svaret');
        dom.falt('report-download').utlos('click');
        await flush();
        assert.equal(anrop.at(-1).url, `${nedladdning}/csv`);
      });
    }
  }
});

// Paket 27: ringdiagrammet (ARKITEKTUR.md del 13, spec delsteg 5, "Kravlista för paket 27").
const RINGPOSTER = Object.freeze([
  post('e0000000-0000-4000-8000-000000000001', 'income', 'Lön', 2500000, 'salary'),
  post('e0000000-0000-4000-8000-000000000002', 'expense', 'El vår', 300000, 'electricity'),
  post('e0000000-0000-4000-8000-000000000003', 'expense', 'Hyra', 1200000, 'housing'),
  post('e0000000-0000-4000-8000-000000000004', 'expense', 'Gymkort', 50000, 'finns-inte'),
  post('e0000000-0000-4000-8000-000000000005', 'expense', 'El höst', 150000, 'electricity'),
  post('e0000000-0000-4000-8000-000000000006', 'saving', 'Buffert', 500000, 'buffer')
]);
const RINGTOTALER = Object.freeze({ incomeOre: 3000000, expenseOre: 1700000, savingOre: 500000, leftOre: 800000 });
const RINGKATEGORIER = () => kategorisvar([{ key: 'electricity', hidden: true, name: null, icon: null, color: null }]);
const RINGSVAR = manadssvar(RINGPOSTER, RINGTOTALER);
const RING_EMPTY_TEXT = 'Ringen visas när månaden har en utgift.';
const RING_HINT_TEXT = 'Välj en kategori för att se dess utgifter.';

function ringcirkel(klass, streck, forskjutning, titel) {
  return [
    `<circle class="ring-slice ${klass}" cx="21" cy="21" r="15.9" pathLength="1000" stroke-dasharray="${streck} 1000" stroke-dashoffset="${forskjutning}" transform="rotate(-90 21 21)">`,
    ['title', titel]
  ];
}

const mittext = (klass, y, text) => [`<text class="${klass}" x="21" y="${y}" text-anchor="middle">`, text];

// Hela ringen som den ser ut: svg:n, förklaringen, tabellen och texterna.
function ringen(dom) {
  const text = (id) => dom.falt(id).textContent;
  return {
    svg: dom.falt('ring-chart').children.map((svg) => [
      oppningstagg(svg),
      svg.namespace,
      ...svg.children.map((del) => (del.tagName === 'circle'
        ? [oppningstagg(del), ...del.children.map((barn) => [barn.tagName, barn.textContent])]
        : [oppningstagg(del), del.textContent]))
    ]),
    hjalp: text('ring-hint'),
    forklaring: dom.rader('ring-legend').map((rad) => {
      const [knappen, lista, ...fler] = rad.children;
      assert.deepEqual(fler, []);
      return [
        oppningstagg(rad),
        oppningstagg(knappen),
        knappen.children.map((barn) => [oppningstagg(barn), texten(barn)]),
        oppningstagg(lista),
        lista.children.map((element) => [oppningstagg(element), ...element.children.map((barn) => [oppningstagg(barn), barn.textContent])])
      ];
    }),
    tabellDold: dom.falt('ring-table').hidden,
    tabell: tabellrader(dom, 'ring-rows'),
    tom: text('ring-empty')
  };
}

function tabellrader(dom, id) {
  return dom.rader(id).map((rad) => [oppningstagg(rad), ...rad.children.map((barn) => [oppningstagg(barn), barn.textContent])]);
}

const RING_TOM = Object.freeze({ svg: [], hjalp: '', forklaring: [], tabellDold: true, tabell: [], tom: '' });
const RING_UTAN_UTGIFTER = Object.freeze({ ...RING_TOM, tom: RING_EMPTY_TEXT });

const ringpost = (namn, belopp) => ['<li class="ring-item">', ['<span class="ring-item-name">', namn], ['<span class="ring-item-amount">', belopp]];
const tabellrad = (...celler) => ['<tr>', ...celler.map((text) => ['<td>', text])];
const fargklass = (key) => `category-color-${findCategory(KATEGORIER, key).color}`;

function ringfacit(rader, summa) {
  return {
    svg: [[
      '<svg class="ring-graphic" viewBox="0 0 42 42" aria-hidden="true" focusable="false">',
      'http://www.w3.org/2000/svg',
      ...rader.map((rad) => ringcirkel(rad.sektorklass, rad.streck, rad.forskjutning, `${rad.namn}: ${rad.belopp}`)),
      mittext('ring-center-label', '19.5', 'Utgifter'),
      mittext('ring-total', '23.5', summa)
    ]],
    hjalp: RING_HINT_TEXT,
    forklaring: rader.map((rad) => [
      '<li class="ring-legend-row">',
      '<button type="button" class="ring-legend-button" aria-expanded="false">',
      [
        [`<span class="${rad.markesklass}">`, rad.namn],
        ['<span class="ring-legend-amount">', rad.belopp],
        ...(rad.procent === '' ? [] : [['<span class="ring-legend-percent">', rad.procent]])
      ],
      '<ul class="ring-items" hidden>',
      rad.poster
    ]),
    tabellDold: false,
    tabell: [...rader.map((rad) => tabellrad(rad.namn, rad.belopp, rad.procent)), tabellrad('Totalt', summa, '')],
    tom: ''
  };
}

const RINGRAD_BOENDE = Object.freeze({
  markesklass: `category ${fargklass('housing')}`,
  sektorklass: fargklass('housing'),
  namn: 'Boende',
  belopp: '12\u00a0000,00\u00a0kr',
  procent: '40,0\u00a0% av inkomsterna',
  streck: '706',
  forskjutning: '0',
  poster: [ringpost('Hyra', '12\u00a0000,00\u00a0kr')]
});
const RINGRAD_EL = Object.freeze({
  markesklass: `category ${fargklass('electricity')}`,
  sektorklass: fargklass('electricity'),
  namn: 'El',
  belopp: '4\u00a0500,00\u00a0kr',
  procent: '15,0\u00a0% av inkomsterna',
  streck: '265',
  forskjutning: '-706',
  poster: [ringpost('El vår', '3\u00a0000,00\u00a0kr'), ringpost('El höst', '1\u00a0500,00\u00a0kr')]
});
const RINGRAD_OKAND = Object.freeze({
  markesklass: 'category category-unknown',
  sektorklass: 'ring-slice-unknown',
  namn: 'Okänd kategori',
  belopp: '500,00\u00a0kr',
  procent: '1,7\u00a0% av inkomsterna',
  streck: '39',
  forskjutning: '-971',
  poster: [ringpost('Gymkort', '500,00\u00a0kr')]
});
const RINGRADER = Object.freeze([RINGRAD_BOENDE, RINGRAD_EL, RINGRAD_OKAND]);
const RINGSUMMA = '17\u00a0000,00\u00a0kr';
const RING_R = ringfacit(RINGRADER, RINGSUMMA);

// Kategoristaplarna under ringen: svg:ns roll och titel, etiketterna och beloppen.
function staplarna(dom) {
  return dom.falt('chart').children.map((svg) => [
    svg.getAttribute('role'),
    svg.getAttribute('aria-hidden'),
    elementen(svg, 'title').map((titel) => titel.textContent),
    medKlass(svg, 'chart-label').map((text) => text.textContent),
    medKlass(svg, 'chart-amount').map((text) => text.textContent)
  ]);
}

const STAPLAR_R = [['img', null, [CHART_TITLE], ['Boende', 'El', 'Okänd kategori'], ['12\u00a0000,00\u00a0kr', '4\u00a0500,00\u00a0kr', '500,00\u00a0kr']]];

const ringknappen = (dom, index) => dom.rader('ring-legend')[index].children[0];

function oppnaRader(dom) {
  return dom.rader('ring-legend').map((rad) => {
    const [knappen, lista] = rad.children;
    assert.equal(knappen.getAttribute('aria-expanded'), lista.hidden ? 'false' : 'true', 'aria-expanded följer inte listan');
    return !lista.hidden;
  });
}

test('(DR0) ikonerna i staplarna har storleken som attribut, i månadens diagram och i rapportens', async (t) => {
  const { dom } = await starta(t, planInloggad(
    () => RINGSVAR,
    () => null,
    () => RAKNINGAR_TOM,
    () => SPARMAL_TOM,
    () => rapportsvar([
      rapportrad('expense', 'housing', [1200000, 1200000, 1200000], [null, null, null], 0),
      rapportrad('expense', 'transport', [90000, 90000, 90000], [null, null, null], 0),
      rapportrad('expense', 'finns-inte', [1000, 1000, 1000], [null, null, null], 0)
    ])
  ), FRYST_IDAG, { kategorier: RINGKATEGORIER });
  for (const [namn, svg] of [['#chart', svgen(dom)], ['#report-chart', rapportsvgen(dom)]]) {
    assert.equal(medKlass(svg, 'chart-label').length, 3, namn);
    const ikoner = elementen(svg, 'g').flatMap((grupp) => elementen(grupp, 'svg'));
    assert.deepEqual(ikoner.map((ikon) => [ikon.getAttribute('width'), ikon.getAttribute('height')]), [['5', '5'], ['5', '5']], namn);
  }
});

test('(DR1) ringen, förklaringen och tabellen följer varje svar, och staplarna visar samma kategorier', async (t) => {
  const { dom } = await starta(
    t,
    planInloggad(ikoordning([
      RINGSVAR,
      manadssvar([RINGPOSTER[0], RINGPOSTER[5]], RINGTOTALER),
      manadssvar([RINGPOSTER[2]], RINGTOTALER)
    ])),
    FRYST_IDAG,
    { kategorier: RINGKATEGORIER }
  );
  assert.deepEqual(ringen(dom), RING_R);
  assert.deepEqual(staplarna(dom), STAPLAR_R);

  dom.falt('month-next').utlos('click');
  await flush();
  assert.deepEqual(ringen(dom), RING_UTAN_UTGIFTER);
  assert.deepEqual(staplarna(dom), []);

  dom.falt('month-next').utlos('click');
  await flush();
  assert.deepEqual(ringen(dom), ringfacit([{ ...RINGRAD_BOENDE, streck: '1010' }], '12\u00a0000,00\u00a0kr'));
  assert.deepEqual(staplarna(dom), [['img', null, [CHART_TITLE], ['Boende'], ['12\u00a0000,00\u00a0kr']]]);
});

test('(FD7) varje sektor vrids så att ringen börjar klockan 12, medan texterna i mitten står kvar', async (t) => {
  const { dom } = await starta(t, planInloggad(() => RINGSVAR), FRYST_IDAG, { kategorier: RINGKATEGORIER });
  const [svg] = dom.falt('ring-chart').children;
  const vridning = (tagg) => svg.children.filter(({ tagName }) => tagName === tagg).map((del) => del.getAttribute('transform') ?? null);
  assert.deepEqual(vridning('circle'), Array(3).fill('rotate(-90 21 21)'));
  assert.deepEqual(vridning('text'), [null, null]);
  assert.equal(svg.getAttribute('transform') ?? null, null);
});

test('(DR2) utan inkomster har förklaringen ingen procent och tabellens tredje cell är tom', async (t) => {
  const facit = ringfacit(RINGRADER.map((rad) => ({ ...rad, procent: '' })), RINGSUMMA);
  for (const [namn, totals] of [
    ['incomeOre är 0', { ...RINGTOTALER, incomeOre: 0 }],
    ['incomeOre är en sträng', { ...RINGTOTALER, incomeOre: '3000000' }],
    ['svaret saknar totals', undefined]
  ]) {
    await t.test(namn, async (t2) => {
      const svaret = { status: 200, json: { items: RINGPOSTER, totals, budgets: [] } };
      const { dom } = await starta(t2, planInloggad(() => svaret), FRYST_IDAG, { kategorier: RINGKATEGORIER });
      assert.deepEqual(ringen(dom), facit);
    });
  }
});

test('(DR2) ett belopp som inte är ett heltal räknas som 0, som i postens rad', async (t) => {
  const trasig = post('e0000000-0000-4000-8000-000000000007', 'expense', 'Trasig', '100', 'housing');
  const { dom } = await starta(t, planInloggad(() => manadssvar([trasig, ...RINGPOSTER], RINGTOTALER)), FRYST_IDAG, { kategorier: RINGKATEGORIER });
  const boende = { ...RINGRAD_BOENDE, poster: [ringpost('Trasig', '0,00\u00a0kr'), ...RINGRAD_BOENDE.poster] };
  assert.deepEqual(ringen(dom), ringfacit([boende, RINGRAD_EL, RINGRAD_OKAND], RINGSUMMA));
});

test('(DR3) ett klick på en kategori, i förklaringen eller på sektorn, visar och döljer dess utgifter', async (t) => {
  const { dom } = await starta(t, planInloggad(() => RINGSVAR, () => ({ status: 201, json: { item: null } })), FRYST_IDAG, { kategorier: RINGKATEGORIER });
  assert.deepEqual(oppnaRader(dom), [false, false, false]);

  ringknappen(dom, 1).utlos('click');
  assert.deepEqual(oppnaRader(dom), [false, true, false]);
  assert.deepEqual(ringen(dom).forklaring[1][4], RINGRAD_EL.poster);
  ringknappen(dom, 0).utlos('click');
  assert.deepEqual(oppnaRader(dom), [true, true, false]);
  ringknappen(dom, 1).utlos('click');
  assert.deepEqual(oppnaRader(dom), [true, false, false]);

  elementen(dom.falt('ring-chart').children[0], 'circle')[1].utlos('click');
  assert.deepEqual(oppnaRader(dom), [true, true, false]);

  dom.falt('add-variable').utlos('click');
  fyllFormularet(dom, { name: 'Mat', amountSek: '10', category: 'groceries' });
  skickaFormularet(dom);
  await flush();
  assert.deepEqual(oppnaRader(dom), [false, false, false], 'omhämtningen stängde inte raderna');
});

// Konto A:s månad kommer med svaret; konto B:s månadshämtning hålls kvar.
function planKontobyte(svaret) {
  let manader = 0;
  return planTvaKonton(null, 1, {
    manad: () => {
      manader += 1;
      return manader === 1 ? svaret : null;
    }
  });
}

test('(DR4) ringen töms när kontot byts', async (t) => {
  const { dom } = await starta(t, planKontobyte(RINGSVAR), FRYST_IDAG, { kategorier: RINGKATEGORIER });
  assert.deepEqual(ringen(dom), RING_R);
  await loggaUtOchIn(dom);
  assert.equal(dom.falt('month-view').hidden, false, 'konto B är inte inloggat');
  assert.deepEqual(ringen(dom), RING_TOM);
});

const RINGKORTET_HTML = Object.freeze([
  '<section class="card">',
  '<h3>Utgifter per kategori</h3>',
  '<div id="ring-chart" class="ring"></div>',
  '<p class="ring-hint" id="ring-hint"></p>',
  '<ul class="ring-legend" id="ring-legend"></ul>',
  '<div class="visually-hidden">',
  '<table id="ring-table" hidden>',
  '<caption>Utgifter per kategori</caption>',
  '<thead><tr><th scope="col">Kategori</th><th scope="col">Belopp</th><th scope="col">Andel av inkomsterna</th></tr></thead>',
  '<tbody id="ring-rows"></tbody>',
  '</table>',
  '</div>',
  '<p class="empty-state" id="ring-empty"></p>',
  '</section>'
]);
const STAPELKORTET_HTML = Object.freeze([
  '<div class="card">',
  '<div id="chart" class="chart"></div>',
  '<p class="empty-state" id="chart-empty"></p>',
  '</div>'
]);

async function kravKlasser(klasser) {
  const stil = await fs.readFile(STYLE_PATH, 'utf8');
  const kalla = await fs.readFile(APP_KALLA_PATH, 'utf8');
  const html = await fs.readFile(INDEX_PATH, 'utf8');
  for (const klass of klasser) {
    assert.match(stil, new RegExp(`(^|\\n)\\.${klass}\\s*[,{]`), `style.css saknar regeln .${klass}`);
    const ord = new RegExp(`(^|[^\\w-])${klass}([^\\w-]|$)`);
    assert.equal(ord.test(kalla) || ord.test(html), true, `.${klass} används varken i app.js eller index.html`);
  }
}

test('(DR5) ringens kort står ordagrant direkt före staplarnas kort, och varje klass i dess regler används', async () => {
  const rader = await indexrader();
  const efter = blocketStar(rader, RINGKORTET_HTML) + RINGKORTET_HTML.length;
  assert.deepEqual(rader.slice(efter, efter + 1 + STAPELKORTET_HTML.length), ['', ...STAPELKORTET_HTML]);
  await kravKlasser([
    'visually-hidden',
    'ring-graphic',
    'ring-slice',
    'ring-slice-unknown',
    'ring-center-label',
    'ring-total',
    'ring-hint',
    'ring-legend',
    'ring-items',
    'ring-legend-button',
    'ring-legend-amount',
    'ring-item-amount',
    'ring-legend-percent',
    'ring-item'
  ]);
});

// Paket 28: de senaste sex månaderna (ARKITEKTUR.md del 13, spec delsteg 5, "Kravlista för paket 28").
const trendrad = (month, incomeOre, expenseOre) => ({ month, incomeOre, expenseOre, savingOre: 0, leftOre: incomeOre - expenseOre });
const TREND_T = Object.freeze([
  trendrad('2026-04', 3000000, 1000000),
  trendrad('2026-05', 3100000, 1200000),
  trendrad('2026-06', 2900000, 3200000),
  trendrad('2026-07', 0, 0),
  trendrad('2026-08', 3150000, 900000),
  trendrad('2026-09', 2800000, 1700000)
]);
const TREND_EMPTY_TEXT = 'Inga inkomster eller utgifter de senaste sex månaderna ännu.';

function trendsvar(trend, items = [], totals = NOLLOR) {
  return { status: 200, json: { items, totals, budgets: [], overlaps: [], previousTotals: null, trend } };
}

// Hela kortet som det ser ut: svg:n, tabellen, sammanfattningen och det dolda.
function trendkortet(dom) {
  const text = (id) => dom.falt(id).textContent;
  return {
    dolt: ['trend-key', 'trend-table', 'trend-summary'].map((id) => dom.falt(id).hidden),
    svg: dom.falt('trend-chart').children.map((svg) => [
      oppningstagg(svg),
      svg.namespace,
      ...svg.children.map((del) => [oppningstagg(del), del.textContent, ...del.children.map((barn) => [barn.tagName, barn.textContent])])
    ]),
    tabell: tabellrader(dom, 'trend-rows'),
    inkomstsnitt: text('trend-average-income'),
    utgiftssnitt: text('trend-average-expense'),
    dyrast: text('trend-highest'),
    not: text('trend-note'),
    tom: text('trend-empty')
  };
}

const TREND_TOMT = Object.freeze({
  dolt: [true, true, true], svg: [], tabell: [], inkomstsnitt: '', utgiftssnitt: '', dyrast: '', not: '', tom: ''
});
const TREND_UTAN_BELOPP = Object.freeze({ ...TREND_TOMT, tom: TREND_EMPTY_TEXT });

// rader: [månadens namn, inkomst, utgift, inkomststapelns höjd, utgiftsstapelns höjd]
function trendfacit(rader, [inkomstsnitt, utgiftssnitt, dyrast, not]) {
  const bredd = 120 / rader.length;
  return {
    dolt: [false, false, false],
    svg: [[
      '<svg viewBox="0 0 120 48" aria-hidden="true" focusable="false">',
      'http://www.w3.org/2000/svg',
      ...rader.flatMap(([namn, inkomst, utgift, hojdIn, hojdUt], i) => [
        [`<rect class="trend-bar-income" x="${i * bredd + 2}" y="${40 - hojdIn}" width="8" height="${hojdIn}">`, '', ['title', `${namn}, inkomster: ${inkomst}`]],
        [`<rect class="trend-bar-expense" x="${i * bredd + 10}" y="${40 - hojdUt}" width="8" height="${hojdUt}">`, '', ['title', `${namn}, utgifter: ${utgift}`]],
        [`<text class="chart-label" x="${i * bredd + 10}" y="46" text-anchor="middle">`, namn.slice(0, 3)]
      ])
    ]],
    tabell: rader.map(([namn, inkomst, utgift]) => tabellrad(namn, inkomst, utgift)),
    inkomstsnitt,
    utgiftssnitt,
    dyrast,
    not,
    tom: ''
  };
}

const TRENDKORTET_T = trendfacit([
  ['April 2026', '30\u00a0000,00\u00a0kr', '10\u00a0000,00\u00a0kr', 38, 13],
  ['Maj 2026', '31\u00a0000,00\u00a0kr', '12\u00a0000,00\u00a0kr', 39, 15],
  ['Juni 2026', '29\u00a0000,00\u00a0kr', '32\u00a0000,00\u00a0kr', 36, 40],
  ['Juli 2026', '0,00\u00a0kr', '0,00\u00a0kr', 0, 0],
  ['Augusti 2026', '31\u00a0500,00\u00a0kr', '9\u00a0000,00\u00a0kr', 39, 11],
  ['September 2026', '28\u00a0000,00\u00a0kr', '17\u00a0000,00\u00a0kr', 35, 21]
], [
  '29\u00a0900,00\u00a0kr',
  '16\u00a0000,00\u00a0kr',
  'Juni 2026, 32\u00a0000,00\u00a0kr',
  'Snittet räknas på 5 månader med inkomster eller utgifter.'
]);

test('(DT1) staplarna, tabellen och sammanfattningen följer varje svar', async (t) => {
  const baraNollor = TREND_T.map((rad) => trendrad(rad.month, 0, 0));
  const enInkomst = [trendrad('2026-10', 0, 0), trendrad('2026-11', 250000, 0)];
  const { dom } = await starta(t, planInloggad(ikoordning([trendsvar(TREND_T), trendsvar(baraNollor), trendsvar(enInkomst)])));
  assert.deepEqual(trendkortet(dom), TRENDKORTET_T);
  assert.deepEqual(
    dom.falt('trend-chart').children[0].children.filter((del) => del.tagName === 'text').map((del) => del.textContent),
    ['Apr', 'Maj', 'Jun', 'Jul', 'Aug', 'Sep']
  );

  dom.falt('month-next').utlos('click');
  await flush();
  assert.deepEqual(trendkortet(dom), TREND_UTAN_BELOPP);

  dom.falt('month-next').utlos('click');
  await flush();
  assert.deepEqual(trendkortet(dom), trendfacit([
    ['Oktober 2026', '0,00\u00a0kr', '0,00\u00a0kr', 0, 0],
    ['November 2026', '2\u00a0500,00\u00a0kr', '0,00\u00a0kr', 40, 0]
  ], ['2\u00a0500,00\u00a0kr', '0,00\u00a0kr', '\u2013', 'Snittet räknas på 1 månad med inkomster eller utgifter.']));
});

test('(DT1) ett svar utan månader, och belopp som inte är heltal, ger tomtexten', async (t) => {
  for (const [namn, trend] of [
    ['tom lista', []],
    ['trend saknas', undefined],
    ['trend är inte en lista', 'x'],
    ['beloppen är strängar', [{ month: MANAD, incomeOre: '100', expenseOre: '50' }]]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom } = await starta(t2, planInloggad(() => trendsvar(trend)));
      assert.deepEqual(trendkortet(dom), TREND_UTAN_BELOPP);
    });
  }
});

test('(DT2) ett månadsbyte gör en enda hämtning av månaden och uppdaterar alla tre diagrammen, och ett 500 tömmer dem', async (t) => {
  const forsta = trendsvar(TREND_T, RINGPOSTER, RINGTOTALER);
  const andra = trendsvar(TREND_T.slice(3), [RINGPOSTER[2]], RINGTOTALER);
  const { dom, anrop } = await starta(
    t,
    planInloggad(ikoordning([forsta, andra, { status: 500, json: { error: 'Månaden gick inte att läsa.' } }])),
    FRYST_IDAG,
    { kategorier: RINGKATEGORIER }
  );
  assert.deepEqual([ringen(dom), staplarna(dom), trendkortet(dom)], [RING_R, STAPLAR_R, TRENDKORTET_T]);

  const fore = anrop.length;
  dom.falt('month-next').utlos('click');
  await flush();
  assert.deepEqual(anrop.slice(fore).map((anropet) => anropet.url).filter((url) => !url.startsWith(RAPPORTVAG_PREFIX)), [OKTOBERVAG]);
  const nya = [
    ringfacit([{ ...RINGRAD_BOENDE, streck: '1010' }], '12\u00a0000,00\u00a0kr'),
    [['img', null, [CHART_TITLE], ['Boende'], ['12\u00a0000,00\u00a0kr']]],
    trendfacit([
      ['Juli 2026', '0,00\u00a0kr', '0,00\u00a0kr', 0, 0],
      ['Augusti 2026', '31\u00a0500,00\u00a0kr', '9\u00a0000,00\u00a0kr', 40, 11],
      ['September 2026', '28\u00a0000,00\u00a0kr', '17\u00a0000,00\u00a0kr', 36, 22]
    ], [
      '29\u00a0750,00\u00a0kr',
      '13\u00a0000,00\u00a0kr',
      'September 2026, 17\u00a0000,00\u00a0kr',
      'Snittet räknas på 2 månader med inkomster eller utgifter.'
    ])
  ];
  assert.deepEqual([ringen(dom), staplarna(dom), trendkortet(dom)], nya);

  dom.falt('month-next').utlos('click');
  await flush();
  assert.equal(dom.falt('month-error').textContent, 'Månaden gick inte att läsa.');
  assert.equal(dom.falt('month-label').textContent, 'November 2026');
  assert.deepEqual([ringen(dom), staplarna(dom), trendkortet(dom)], [RING_TOM, [], TREND_TOMT]);
});

test('(DT3) sexmånaderskortet töms när kontot byts', async (t) => {
  const { dom } = await starta(t, planKontobyte(trendsvar(TREND_T)));
  assert.deepEqual(trendkortet(dom), TRENDKORTET_T);
  await loggaUtOchIn(dom);
  assert.equal(dom.falt('month-view').hidden, false, 'konto B är inte inloggat');
  assert.deepEqual(trendkortet(dom), TREND_TOMT);
});

const TRENDKORTET_HTML = Object.freeze([
  '<section class="card">',
  '<h3>De senaste sex månaderna</h3>',
  '<p class="trend-key-row" id="trend-key" hidden><span class="trend-key trend-key-income"></span>Inkomster <span class="trend-key trend-key-expense"></span>Utgifter</p>',
  '<div id="trend-chart" class="chart"></div>',
  '<div class="visually-hidden">',
  '<table id="trend-table" hidden>',
  '<caption>Inkomster och utgifter per månad</caption>',
  '<thead><tr><th scope="col">Månad</th><th scope="col">Inkomster</th><th scope="col">Utgifter</th></tr></thead>',
  '<tbody id="trend-rows"></tbody>',
  '</table>',
  '</div>',
  '<div id="trend-summary" hidden>',
  '<p class="summary-row"><span class="summary-label">Inkomster i snitt per månad</span><span class="summary-amount" id="trend-average-income"></span></p>',
  '<p class="summary-row"><span class="summary-label">Utgifter i snitt per månad</span><span class="summary-amount" id="trend-average-expense"></span></p>',
  '<p class="summary-row"><span class="summary-label">Dyraste månaden</span><span class="summary-amount" id="trend-highest"></span></p>',
  '<p class="trend-note" id="trend-note"></p>',
  '</div>',
  '<p class="empty-state" id="trend-empty"></p>',
  '</section>'
]);

test('(DT4) sexmånaderskortet står ordagrant direkt efter staplarnas kort, och varje klass i dess regler används', async () => {
  const rader = await indexrader();
  const kortet = blocketStar(rader, TRENDKORTET_HTML);
  assert.deepEqual(rader.slice(kortet - 1 - STAPELKORTET_HTML.length, kortet), [...STAPELKORTET_HTML, '']);
  const efter = kortet + TRENDKORTET_HTML.length;
  assert.equal(rader[efter], '</div>');
  await kravKlasser(['trend-bar-income', 'trend-bar-expense', 'trend-key', 'trend-key-income', 'trend-key-expense', 'trend-note']);
});

test('(MB3) felraderna står direkt efter månadsväljarens kort och före notiskortet', async () => {
  const rader = await indexrader();
  const valjare = rader.indexOf('<div class="card month-picker">');
  const slut = rader.indexOf('</div>', valjare);
  assert.deepEqual(rader.slice(slut + 1, slut + 6), [
    '',
    '<p class="form-error" id="month-error" role="alert"></p>',
    KATEGORIFEL_TAGG,
    '',
    '<div class="card notice" id="notice-card" role="status" hidden>'
  ]);
});

// (MB1): allt månadsbundet töms när en annan månad hämtas och när kontot byts
// (ARKITEKTUR.md del 13, spec delsteg 4, "Medan en hämtning pågår: hela månadsvyn").
function manadsvyn(dom) {
  return {
    summor: ['total-income', 'total-expense', 'total-saving', 'total-left'].map((id) => dom.falt(id).textContent),
    kvarklass: dom.falt('total-left').className,
    kvarlage: dom.falt('total-left-state').textContent,
    kort: CATEGORY_TYPES.map((typ) => dom.falt(`cards-${typ}`).children.map((kortet) => texten(kortet))),
    tomtexter: CATEGORY_TYPES.map((typ) => dom.falt(`empty-${typ}`).textContent),
    staplar: staplarna(dom),
    stapeltext: dom.falt('chart-empty').textContent,
    budget: budgetrader(dom).map(texten),
    budgettext: dom.falt('budget-empty').textContent,
    ring: ringen(dom),
    trend: trendkortet(dom),
    procent: procentkortet(dom)
  };
}

const MANADSVYN_TOM = Object.freeze({
  summor: ['', '', '', ''],
  kvarklass: 'summary-amount',
  kvarlage: '',
  kort: [[], [], [], []],
  tomtexter: ['', '', '', ''],
  staplar: [],
  stapeltext: '',
  budget: [],
  budgettext: '',
  ring: RING_TOM,
  trend: TREND_TOMT,
  procent: PROCENT_TOMT
});

const FYLLD_MANAD = Object.freeze({
  status: 200,
  json: {
    items: [...RINGPOSTER, post('f0000000-0000-4000-8000-000000000001', 'expense', 'Mat', 1000, 'groceries')],
    totals: { incomeOre: 1000000, expenseOre: 1701000, savingOre: 500000, leftOre: -1201000 },
    budgets: [{ category: 'groceries', amountOre: 300000, spentOre: 1000, leftOre: 299000 }],
    overlaps: [],
    previousTotals: TOTALER_E_FORRA,
    trend: TREND_T
  }
});
const TOM_MANAD = trendsvar([]);

// Varje område ur svaret är ifyllt i minst ett av de två utgångslägena.
function kravUtgangslage(dom, svaret) {
  const vyn = manadsvyn(dom);
  if (svaret === FYLLD_MANAD) {
    assert.equal(vyn.kvarklass, 'summary-amount left-negative');
    assert.equal(vyn.kort.every((korten) => korten.length > 0), true, 'en sektion saknar kort');
    assert.deepEqual([vyn.staplar.length, vyn.budget.length, vyn.ring.svg.length, vyn.trend.svg.length, vyn.procent.dolt], [1, 1, 1, 1, false]);
  } else {
    assert.equal([...vyn.tomtexter, vyn.stapeltext, vyn.ring.tom, vyn.trend.tom, vyn.procent.not].includes(''), false, 'en tomtext saknas');
  }
  assert.equal(vyn.summor.includes(''), false);
  return vyn;
}

test('(MB1) ett månadsbyte tömmer varje område innan svaret kommer, också efter ett fel, och nästa svar fyller dem', async (t) => {
  for (const [lage, svaret] of [['ifylld månad', FYLLD_MANAD], ['månad utan poster', TOM_MANAD]]) {
    for (const [fel, avsluta, felraden] of [
      ['500', (hallet) => hallet.svara({ status: 500, json: { error: 'Månaden gick inte att läsa.' } }), 'Månaden gick inte att läsa.'],
      ['avvisat fetch', (hallet) => hallet.kasta(new TypeError('Failed to fetch')), GENERAL_ERROR]
    ]) {
      await t.test(`${lage}, ${fel}`, async (t2) => {
        const { dom, anrop } = await starta(t2, planInloggad((url) => (url === OKTOBERVAG ? null : svaret)), FRYST_IDAG, { kategorier: RINGKATEGORIER });
        const fore = kravUtgangslage(dom, svaret);

        dom.falt('month-next').utlos('click');
        await flush();
        assert.equal(dom.falt('month-label').textContent, 'Oktober 2026');
        assert.equal(dom.falt('month-error').textContent, '');
        assert.deepEqual(manadsvyn(dom), MANADSVYN_TOM, 'medan svaret väntar');

        avsluta(halletAnrop(anrop, 'GET', OKTOBERVAG));
        await flush();
        assert.equal(dom.falt('month-label').textContent, 'Oktober 2026');
        assert.equal(dom.falt('month-error').textContent, felraden);
        assert.deepEqual(manadsvyn(dom), MANADSVYN_TOM, 'efter felet');

        dom.falt('month-prev').utlos('click');
        await flush();
        assert.equal(dom.falt('month-error').textContent, '');
        assert.deepEqual(manadsvyn(dom), fore, 'efter nästa lyckade svar');
      });
    }
  }
});

test('(MB1) en omhämtning av samma månad lämnar varje område orört tills svaret kommer', async (t) => {
  for (const [lage, svaret] of [['ifylld månad', FYLLD_MANAD], ['månad utan poster', TOM_MANAD]]) {
    await t.test(lage, async (t2) => {
      const { dom, anrop } = await starta(
        t2,
        planInloggad(ikoordning([svaret, null]), () => ({ status: 201, json: { item: null } })),
        FRYST_IDAG,
        { kategorier: RINGKATEGORIER }
      );
      const fore = kravUtgangslage(dom, svaret);
      dom.falt('add-variable').utlos('click');
      fyllFormularet(dom, { name: 'Mat', amountSek: '10', category: 'groceries' });
      skickaFormularet(dom);
      await flush();
      halletAnrop(anrop, 'GET', MANADSVAG);
      assert.deepEqual(manadsvyn(dom), fore);
    });
  }
});

test('(MB1) ett kontobyte tömmer varje område', async (t) => {
  for (const [lage, svaret] of [['ifylld månad', FYLLD_MANAD], ['månad utan poster', TOM_MANAD]]) {
    await t.test(lage, async (t2) => {
      const { dom } = await starta(t2, planKontobyte(svaret), FRYST_IDAG, { kategorier: RINGKATEGORIER });
      kravUtgangslage(dom, svaret);
      await loggaUtOchIn(dom);
      assert.equal(dom.falt('month-view').hidden, false, 'konto B är inte inloggat');
      assert.deepEqual(manadsvyn(dom), MANADSVYN_TOM);
    });
  }
});

// (KB1): kontobytet tömmer allt som bär kontots uppgifter (ARKITEKTUR.md del 13,
// spec delsteg 4, "Kontobytet tömmer allt som bär kontots uppgifter"). De fyra
// listorna följer tabellen över varje id i index.html.
const KB_TEXT = Object.freeze([
  'error-email', 'error-password', 'error-code', 'login-note', 'login-error', 'user-email', 'account-email',
  'month-label', 'month-error', 'categories-error', 'reminder-text',
  'total-income', 'total-expense', 'total-saving', 'total-left', 'total-left-state',
  'percent-spent', 'percent-spent-amount', 'percent-saved', 'percent-saved-amount', 'percent-planned', 'percent-change', 'percent-note',
  'month-only-note', 'item-form-error', 'error-name', 'error-amountSek', 'error-category', 'error-occurredOn', 'error-note',
  'error-interval', 'error-toMonth', 'error-bindingUntil', 'error-isBill', 'error-remindDays', 'error-billReference', 'error-dueDate',
  'empty-income', 'empty-fixed', 'empty-variable', 'empty-savings', 'bill-empty', 'budget-empty', 'goal-empty',
  'budget-form-error', 'goal-form-error', 'deposit-form-error',
  'report-chart-empty', 'report-average-note', 'report-empty', 'report-error', 'ring-hint', 'ring-empty', 'chart-empty',
  'trend-average-income', 'trend-average-expense', 'trend-highest', 'trend-note', 'trend-empty',
  'overview-label', 'overview-saved', 'overview-average', 'overview-average-note', 'overview-best', 'overview-bills-text',
  'email-note', 'email-new-error', 'email-old-code-error', 'email-new-code-error', 'email-error', 'email-status',
  'logout-all-error', 'account-export-error', 'account-csv-error', 'import-file-error', 'import-header', 'import-sign-note', 'import-skipped', 'import-date-example', 'import-text-example', 'import-amount-example', 'import-amount-in-example', 'import-columns-error', 'import-status', 'import-load-error', 'import-save-error', 'comparison-message', 'comparison-error', 'delete-note', 'delete-error', 'category-settings-status', 'category-settings-error', 'category-dialog-text', 'error-target',
  'calc-growth-start-error', 'calc-growth-monthly-error', 'calc-growth-rate-error', 'calc-growth-years-error',
  'calc-growth-final', 'calc-growth-paid', 'calc-growth-return', 'calc-growth-end',
  'calc-loan-amount-error', 'calc-loan-rate-error', 'calc-loan-months-error', 'calc-loan-amortization-error',
  'calc-loan-monthly-label', 'calc-loan-monthly', 'calc-loan-interest', 'calc-loan-amortized', 'calc-loan-last',
  'calc-loan-total-interest', 'calc-loan-time',
  'calc-goal-target-error', 'calc-goal-date-error', 'calc-goal-start-error', 'calc-goal-name-error',
  'calc-goal-monthly', 'calc-goal-period', 'calc-goal-budget-error', 'calc-goal-budget-done',
  'calc-currency-amount-error', 'calc-currency-value', 'calc-currency-rate', 'calc-currency-note',
  'calc-buffer-saved-error', 'calc-buffer-average', 'calc-buffer-low', 'calc-buffer-high', 'calc-buffer-left-low', 'calc-buffer-left-high',
  'calc-buffer-cover', 'calc-buffer-period',
  'contracts-error', 'subscription-lead', 'subscription-empty', 'subscription-year', 'subscription-month', 'price-empty',
  'whatif-empty', 'whatif-month', 'whatif-month-change', 'whatif-year', 'whatif-year-change', 'whatif-five', 'whatif-five-change',
  'deposit-form-title', 'calendar-label', 'calendar-error', 'calendar-empty', 'calendar-total', 'calendar-bills-empty', 'calendar-months-note',
  'mail-status', 'mail-error',
  'partner-invitation-text', 'partner-email-error', 'partner-pending-text', 'partner-linked-text', 'partner-theirs', 'partner-status', 'partner-error',
  'partner-owner', 'partner-label', 'partner-view-error', 'partner-view-empty', 'partner-left', 'partner-income', 'partner-expense', 'partner-saving',
  'partner-income-list-empty', 'partner-expense-list-empty', 'partner-saving-list-empty', 'partner-bill-list-empty', 'partner-budget-list-empty', 'partner-goal-list-empty',
  'shared-status', 'shared-error', 'shared-debt', 'shared-paid', 'shared-split', 'shared-form-error', 'shared-list-empty',
  'review-status', 'review-error', 'error-review-stars', 'error-review-name', 'error-review-body', 'review-own-stars', 'review-own-name', 'review-own-body',
  'review-admin-error', 'review-admin-waiting-empty', 'review-admin-approved-empty', 'review-admin-denied-empty', 'review-waiting'
]);
const KB_BARN = Object.freeze([
  'notice-list', 'percent-bar', 'item-category', 'item-category-preview', 'budget-category',
  'cards-income', 'cards-fixed', 'cards-variable', 'cards-savings', 'bill-list', 'budget-list', 'goal-list',
  'report-chart', 'report-rows', 'ring-chart', 'ring-legend', 'ring-rows', 'chart', 'trend-chart', 'trend-rows',
  'overview-flows', 'overview-chart', 'overview-chart-ticks', 'overview-rows', 'category-groups', 'category-dialog-target',
  'calc-growth-chart', 'calc-growth-rows', 'calc-loan-rows', 'calc-currency-code',
  'subscription-list', 'price-list', 'whatif-income-list', 'whatif-expense-list', 'whatif-saving-list',
  'calendar-weeks', 'calendar-bills', 'calendar-undated-list', 'calendar-months',
  'comparison-people', 'comparison-rows', 'import-preview', 'import-rows', 'import-error-list', 'import-date', 'import-text', 'import-amount', 'import-amount-in', 'import-month',
  'partner-question', 'partner-income-list', 'partner-expense-list', 'partner-saving-list', 'partner-bill-list', 'partner-budget-list', 'partner-goal-list',
  'shared-budget', 'shared-list', 'former-lists',
  'review-question', 'review-admin-waiting', 'review-admin-approved', 'review-admin-denied'
]);
const KB_VARDE = Object.freeze([
  'login-email', 'login-password', 'login-code', 'item-name', 'item-amount', 'item-category', 'item-occurred-on', 'item-note',
  'item-interval', 'item-to-month', 'item-binding-until', 'item-due-date', 'item-remind-days', 'item-bill-reference',
  'budget-category', 'budget-amount', 'goal-name', 'goal-target', 'goal-target-date',
  'deposit-amount', 'deposit-date', 'email-new', 'email-old-code', 'email-new-code', 'account-csv-year', 'import-file', 'import-date', 'import-text', 'import-amount', 'import-amount-in', 'import-month', 'delete-password', 'delete-code',
  'calc-growth-start', 'calc-growth-monthly', 'calc-growth-rate', 'calc-growth-years',
  'calc-loan-amount', 'calc-loan-rate', 'calc-loan-mode', 'calc-loan-months', 'calc-loan-amortization',
  'calc-goal-target', 'calc-goal-date', 'calc-goal-start', 'calc-goal-name',
  'calc-currency-amount', 'calc-currency-direction', 'calc-currency-code',
  'calc-buffer-saved', 'partner-email',
  'shared-name', 'shared-amount', 'shared-date', 'shared-percent',
  'review-stars', 'review-name', 'review-body'
]);
const KB_FASTA = Object.freeze([
  'login-view', 'login-title', 'login-new', 'login-new-register', 'login-intro', 'login-tabs', 'tab-login', 'tab-register', 'login-form', 'login-email-field',
  'login-password-field', 'login-password-label', 'password-hint', 'login-code-field', 'login-submit', 'forgot-link', 'back-to-login', 'resend-code', 'change-email',
  'month-view', 'show-overview', 'show-account', 'show-settings', 'log-out', 'month-prev', 'month-next',
  'notice-card', 'notice-close', 'reminder-card', 'reminder-close', 'percent-card', 'percent-spent-icon', 'percent-saved-icon',
  'item-form-card', 'item-form-title', 'item-form', 'name-field', 'category-field', 'single-fields', 'item-occurred-on-label',
  'recurring-field', 'item-recurring', 'recurring-fields', 'binding-field', 'bill-field', 'item-is-bill', 'bill-fields', 'due-date-field',
  'item-submit', 'item-cancel',
  'section-income', 'add-income', 'section-fixed', 'add-fixed', 'section-variable', 'add-variable', 'section-savings', 'add-savings',
  'bill-card', 'add-bill', 'budget-card', 'add-budget', 'budget-form', 'budget-submit', 'budget-cancel',
  'goal-card', 'add-goal', 'goal-form', 'goal-submit', 'goal-cancel', 'deposit-form', 'deposit-submit', 'deposit-cancel',
  'report-card', 'report-period-3', 'report-period-6', 'report-period-12', 'report-download',
  'ring-table', 'trend-key', 'trend-table', 'trend-summary',
  'overview-view', 'back-to-month', 'overview-bills', 'overview-flows-key', 'overview-table-card',
  'comparison-card', 'comparison-lead', 'comparison-year', 'comparison-retry', 'comparison-result', 'comparison-young', 'comparison-source',
  'account-view', 'back-from-account', 'account-export', 'account-csv', 'account-csv-field',
  'show-import', 'import-view', 'back-from-import', 'import-continue', 'import-retry', 'import-save',
  'import-columns', 'import-flipped', 'import-preview-content', 'import-months', 'import-month-content', 'import-errors',
  // Frågan ur ett mejls länk hör till nyckeln i den, inte till kontot.
  'unsubscribe-card', 'unsubscribe-question', 'unsubscribe-submit', 'unsubscribe-status', 'unsubscribe-error',
  'mail-card', 'mail-delayed', 'mail-loading', 'mail-form', 'mail-reminders', 'mail-report', 'mail-save',
  'email-card', 'email-form', 'email-new-field', 'email-codes', 'email-submit', 'email-restart', 'logout-all',
  'delete-form', 'delete-password-field', 'delete-code-field', 'delete-submit', 'delete-restart',
  'settings-view', 'settings-title', 'back-from-settings', 'category-settings', 'category-dialog', 'category-dialog-target-field',
  'category-dialog-confirm', 'category-dialog-cancel',
  'show-calc', 'calc-view', 'back-from-calc', 'calc-show-growth', 'calc-show-loan', 'calc-show-goal', 'calc-show-currency', 'calc-show-buffer',
  'calc-growth', 'calc-growth-form', 'calc-growth-empty', 'calc-growth-result', 'calc-growth-details',
  'calc-loan', 'calc-loan-form', 'calc-loan-empty', 'calc-loan-result', 'calc-loan-details', 'calc-loan-months-field', 'calc-loan-amortization-field',
  'calc-goal', 'calc-goal-form', 'calc-goal-empty', 'calc-goal-result', 'calc-goal-budget-form', 'calc-goal-submit',
  'calc-currency', 'calc-currency-form', 'calc-currency-empty', 'calc-currency-result',
  'calc-buffer', 'calc-buffer-form', 'calc-buffer-empty', 'calc-buffer-result',
  'show-contracts', 'contracts-view', 'back-from-contracts', 'contracts-prices',
  'contracts-show-subscriptions', 'contracts-show-prices', 'contracts-subscriptions', 'subscription-result',
  'contracts-show-whatif', 'contracts-whatif', 'whatif-result', 'whatif-reset', 'whatif-income', 'whatif-expense', 'whatif-saving',
  'show-calendar', 'calendar-view', 'back-from-calendar', 'calendar-prev', 'calendar-next', 'calendar-content', 'calendar-undated',
  'partner-card', 'partner-invitation', 'partner-accept', 'partner-decline', 'partner-close', 'partner-invite-form', 'partner-invite-submit',
  'partner-pending', 'partner-cancel', 'partner-linked', 'partner-share-form', 'partner-share-yes', 'partner-share-no', 'partner-share-save',
  'partner-show', 'partner-remove', 'partner-retry',
  'show-partner', 'partner-view', 'back-from-partner', 'partner-prev', 'partner-next', 'partner-content',
  'shared-part', 'shared-card', 'shared-add', 'shared-settle', 'shared-form', 'shared-note', 'shared-budget-field', 'shared-name-field', 'shared-percent-field',
  'shared-submit', 'shared-cancel', 'former-card',
  'review-card', 'review-title', 'review-intro', 'review-form', 'review-name-hint', 'review-body-hint', 'review-submit', 'review-own', 'review-remove', 'review-retry',
  'review-admin-card', 'review-admin-title', 'review-admin-lists'
]);
const KB_DOLDA = Object.freeze([
  'notice-card', 'reminder-card', 'percent-card', 'item-form-card', 'budget-form', 'goal-card', 'goal-form', 'deposit-form',
  'report-card', 'ring-table', 'trend-key', 'trend-table', 'trend-summary', 'overview-bills', 'overview-flows-key', 'category-dialog',
  'calc-growth-result', 'calc-loan-result', 'calc-goal-result', 'calc-currency-result', 'calc-buffer-result', 'calc-loan-amortization-field',
  'calc-growth-details', 'calc-loan-details',
  'contracts-prices', 'subscription-result', 'contracts-whatif', 'whatif-result', 'calendar-empty', 'calendar-content', 'calendar-undated',
  'import-columns', 'import-months', 'import-month-content', 'import-errors', 'import-retry',
  'comparison-card', 'comparison-retry', 'comparison-result', 'comparison-young',
  'partner-invitation', 'partner-invite-form', 'partner-pending', 'partner-linked', 'partner-question', 'partner-retry',
  'partner-owner', 'partner-view-empty', 'partner-content', 'shared-card', 'shared-form', 'former-card',
  'email-codes', 'email-restart', 'delete-code-field', 'delete-restart',
  'review-card', 'review-status', 'review-form', 'review-own', 'review-remove', 'review-question', 'review-retry', 'review-admin-card', 'review-admin-lists', 'review-waiting'
]);

// Var en text står i dokumentet: i ett element med id eller en av dess ättlingar,
// som text, värde, titel eller attribut, också när elementet är dolt.
function staellenMed(dom, text) {
  const platser = [];
  for (const id of dom.ids) {
    const rot = dom.falt(id);
    for (const element of [rot, ...rot.attlingar()]) {
      const delar = [element.textContent, element.value, element.title, ...element.attributes.values()];
      if (delar.some((del) => String(del).includes(text))) {
        platser.push(id);
      }
    }
  }
  return [...new Set(platser)];
}

test('(KB1) varje id i index.html är avgjort, och inget av kontots uppgifter står kvar efter utloggning, 401 eller Ta bort kontot', async (t) => {
  assert.deepEqual([...new Set([...KB_TEXT, ...KB_BARN, ...KB_VARDE, ...KB_FASTA])].sort(), await idsFranIndexHtml());
  assert.deepEqual(KB_FASTA.filter((id) => [...KB_TEXT, ...KB_BARN, ...KB_VARDE].includes(id)), []);

  const skicka = async (dom, id) => {
    dom.falt(id).utlos('submit', { preventDefault() {} });
    await flush();
  };
  const TILL_STEG_2 = Object.freeze({ steg1: async () => {}, email: (dom) => skicka(dom, 'email-form'), delete: (dom) => skicka(dom, 'delete-form') });
  const vyer = [];
  for (const [namn, steg, byt] of [
    ['Logga ut', 'steg1', (dom) => dom.falt('log-out').utlos('click')],
    ...['email', 'delete'].flatMap((steg) => [
      ['Logga ut', steg, (dom) => dom.falt('log-out').utlos('click')],
      ['401', steg, (dom) => dom.falt('month-next').utlos('click')],
      ['Utloggad överallt', steg, (dom) => dom.falt('logout-all').utlos('click')]
    ]),
    ['Ta bort kontot', 'delete', (dom) => skicka(dom, 'delete-form')]
  ]) {
    await t.test(`${namn}, ${steg}`, async (t2) => {
      const plan = planTvaKonton(null);
      const { dom } = await starta(t2, (anropet) => {
        if (anropet.url === '/api/manad/2026-10') {
          return MIG_401;
        }
        if (anropet.url === '/api/mig/epost-kod' || anropet.url === '/api/mig/radera-kod') {
          return { status: 202, json: { token: 'token-a' } };
        }
        return anropet.method === 'DELETE' || anropet.url === '/api/mig/logga-ut-alla' ? { status: 204 } : plan(anropet);
      });
      dom.falt('email-new').value = 'segling@example.se';
      await TILL_STEG_2[steg](dom);
      for (const id of KB_TEXT) {
        dom.falt(id).textContent = 'KONTO A';
      }
      for (const id of KB_BARN) {
        const barn = dom.document.createElement('span');
        barn.textContent = 'KONTO A';
        dom.falt(id).append(barn);
      }
      for (const id of KB_VARDE) {
        dom.falt(id).value = 'KONTO A';
      }
      for (const id of KB_DOLDA) {
        dom.falt(id).hidden = false;
      }
      dom.falt('item-recurring').checked = true;

      await byt(dom);
      await flush();
      assert.equal(dom.falt('login-view').hidden, false, 'inloggningsvyn visas inte');
      assert.deepEqual(staellenMed(dom, 'KONTO A'), []);
      assert.deepEqual(KB_DOLDA.filter((id) => !dom.falt(id).hidden), []);
      assert.equal(dom.falt('item-recurring').checked, false);
      vyer.push(dom.ids.filter((id) => id !== 'login-note').map((id) => {
        const { textContent, value, hidden, children } = dom.falt(id);
        return [id, textContent, value, hidden, children.length];
      }));
    });
  }
  for (const [index, vy] of vyer.entries()) {
    assert.deepEqual(vy, vyer[0], `sätt ${index} ger en annan vy än en utloggning`);
  }
});

const MIG_BERIT = Object.freeze({ status: 200, json: { email: 'berit@example.se', id: 'konto-berit' } });

// En serie i svaret från GET /api/avtal/<dag>, med ett pris per månad från januari 2026.
function avtalsrad(name, belopp) {
  return {
    seriesId: SERIE_ID, kind: 'expense', name, category: 'mobile', amountOre: belopp.at(-1), interval: 'monthly',
    endMonth: null, bindingUntil: null, usage: null, startDate: '2026-01-01', isBill: false, history: belopp.map((amountOre, i) => ({ fromMonth: `2026-0${i + 1}`, amountOre, interval: 'monthly' }))
  };
}

// Konto A med uppgifter i varje del av sidan, öppna formulär och en öppen dialog.
// Med lage.konto satt till något annat än 'A' hålls varje svar utom inloggningens;
// lage.mig är svaret på GET /api/mig.
async function startaKontoA(t) {
  const EGEN = Object.freeze({ id: 'egen-katt', type: 'variable', name: 'Kattgymmet', icon: 'ticket', color: 'teal', hidden: false });
  const SUMMOR = Object.freeze({ incomeOre: 5111100, expenseOre: 1222200, savingOre: 133300, leftOre: 3755600 });
  const A = {
    kategorier: listsvar([], [EGEN], { 'egen-katt': { posts: 3, budgetMonths: [] } }),
    manad: {
      status: 200,
      json: {
        items: [
          post('a1', 'income', 'Alviks lön', 5111100, 'salary', { occurredOn: '2026-09-02' }),
          post('a2', 'expense', 'Lindgatans hyra', 722200, 'housing', { occurredOn: '2026-09-02' }),
          post('a3', 'expense', 'Olles middag', 500000, 'egen-katt', { occurredOn: '2026-09-02' }),
          post('a4', 'saving', 'Kajakspar', 133300, 'buffer', { occurredOn: '2026-09-02' })
        ],
        totals: SUMMOR,
        previousTotals: SUMMOR,
        trend: [{ month: MANAD, ...SUMMOR }],
        budgets: [{ category: 'egen-katt', amountOre: 614400, spentOre: 500000, leftOre: 114400 }]
      }
    },
    rakningar: rakningssvar(
      [rakning(FORFALLEN_ID, 'Tandläkare Ek', 815500, '2026-09-10', -6, 'forfallen', { id: `item:${FORFALLEN_ID}`, billReference: 'OCR 9161' })],
      [rakning(FORFALLEN_ID, 'Tandläkare Ek', 815500, '2026-09-10', -6, 'forfallen')]
    ),
    sparmal: sparmalssvar([sparmal('g-a', 'Segelbåten', {
      targetOre: 9171700, targetDate: null, savedOre: 181800, leftOre: 8989900, percent: 2, monthsLeft: null, perMonthOre: null, status: 'pagaende',
      deposits: [{ id: 'ins-a', amountOre: 343400, madeOn: '2026-09-04' }]
    })]),
    rapport: rapportsvar([rapportrad('expense', 'egen-katt', [191900, 191900, 191900], [null, null, null], 0)]),
    notiser: notissvar([{ kind: 'bills_counted', text: 'Notisen till Nils.' }]),
    kalender: {
      status: 200,
      json: {
        month: '2026-10',
        items: [{ id: 'k-a', name: 'Garaget Sjövik', category: 'housing', amountOre: 717100, dueDate: '2026-10-05', isBill: true, interval: 'yearly', paid: false }],
        months: [{ month: '2026-10', amountOre: 717100, irregular: ['Garaget Sjövik'] }, { month: '2026-11', amountOre: 0, irregular: [] }]
      }
    },
    avtal: { status: 200, json: { contracts: [avtalsrad('Elavtal Nord', [44100, 45500])] } },
    partner: { status: 200, json: { partner: { linkId: 'koppling-a', email: 'partner-siv@example.se', shares: true, partnerShares: true }, invite: null } },
    gemensamt: {
      status: 200,
      json: {
        shared: {
          linkId: 'koppling-a', email: 'partner-siv@example.se', summary: { paidByMeOre: 6262600, paidByPartnerOre: 0, balanceOre: 3131300 },
          entries: [{ id: 'gem-a', mine: true, kind: 'expense', name: 'Bastun vid sjön', amountOre: 6262600, partnerShareOre: 3131300, spentOn: '2026-09-06' }]
        },
        former: [{
          linkId: 'koppling-0', email: 'forra@example.se', summary: { paidByMeOre: 0, paidByPartnerOre: 7373700, balanceOre: -3636300 },
          entries: [{ id: 'gem-0', mine: false, kind: 'expense', name: 'Gamla soffan', amountOre: 7373700, partnerShareOre: 3636300, spentOn: '2026-08-06' }]
        }]
      }
    },
    partnerbudget: {
      status: 200,
      json: {
        budget: {
          email: 'partner-siv@example.se', month: MANAD, totals: { incomeOre: 3111700, expenseOre: 81900, savingOre: 0, leftOre: 3029800 },
          items: [{
            kind: 'expense', name: 'Sivs hemliga köp', amountOre: 81900, category: 'Sivs kategori', occurredOn: '2026-09-05', dueDate: null, note: 'Sivs anteckning', recurring: false,
            interval: null, toMonth: null, bindingUntil: null, isBill: false, paid: false, billReference: null, deposit: false
          }],
          budgets: [], bills: [], goals: [{ name: 'Sivs segel', targetOre: 6161600, savedOre: 0, targetDate: null }]
        }
      }
    },
    recension: { status: 200, json: { review: { stars: 5, name: 'Nils på ön', body: 'Nils egen recension', status: 'waiting', updatedAt: '2026-09-01T08:00:00.000Z' } } },
    recensioner: { status: 200, json: { waiting: 1, reviews: [{ id: 'rec-1', stars: 2, name: 'Olga i Umeå', body: 'Olgas recension', status: 'waiting', updatedAt: '2026-09-02T08:00:00.000Z' }] } }
  };
  const IFYLLT = Object.freeze({
    'item-name': 'Ändrat namn', 'item-amount': '20202', 'item-note': 'Anteckning ett', 'budget-amount': '21212',
    'goal-name': 'Nytt mål', 'goal-target': '22222', 'deposit-amount': '23232', 'delete-password': 'nils-losenord',
    'email-old-code': '445566', 'email-new-code': '665544', 'delete-code': '778899', 'login-email': 'nils@example.se', 'login-code': '918273'
  });
  const EGNA = Object.freeze([
    'nils@example.se', 'segling@example.se', 'Kattgymmet', 'Alviks lön', 'Lindgatans hyra', 'Olles middag', 'Kajakspar', 'Tandläkare Ek', 'OCR 9161', 'Segelbåten', 'Notisen till Nils.', 'Elavtal Nord', 'Garaget Sjövik', 'Oktober 2026',
    'partner-siv@example.se', 'Sivs hemliga köp', 'Sivs kategori', 'Sivs anteckning', 'Sivs segel',
    'Bastun vid sjön', 'forra@example.se', 'Gamla soffan',
    'Nils på ön', 'Nils egen recension', 'Olga i Umeå', 'Olgas recension', '1 recension väntar på dig',
    ...[6262600, 3131300, 7373700, 3636300, 5111100, 1222200, 722200, 614400, 815500, 9171700, 343400, 191900, 44100, 45500, 717100, 3111700, 81900, 6161600, SPARAT_I_AR].map((ore) => formatSek(ore)),
    '1 räkning har förfallit.', ...Object.values(IFYLLT)
  ]);

  // Konto A godkänner recensioner.
  const lage = { konto: 'A', mig: { status: 200, json: { ...MIG_200.json, reviewOwner: true } } };
  const startad = await starta(t, (anropet) => {
    if (anropet.url === '/api/mig') {
      return lage.mig;
    }
    if (anropet.url.startsWith('/api/auth/')) {
      return { status: 204 };
    }
    if (anropet.url === '/api/mig/epost-kod') {
      return { status: 202, json: { token: 'token-a' } };
    }
    if (lage.konto !== 'A') {
      return null;
    }
    const [, svaret] = [
      ['/api/manad/', A.manad], [RAKNINGSVAG_PREFIX, A.rakningar], [SPARMALSVAG_PREFIX, A.sparmal], [RAPPORTVAG_PREFIX, A.rapport], ['/api/oversikt/', OVERSIKTSSVAR], ['/api/avtal/', A.avtal], ['/api/kalender/', A.kalender]
    ].find(([vag]) => anropet.url.startsWith(vag));
    return svaret;
  }, FRYST_IDAG, {
    kategorier: () => (lage.konto !== 'A' ? null : A.kategorier),
    notiser: (anropet) => (lage.konto !== 'A' ? null : anropet.method === 'GET' ? A.notiser : { status: 204 }),
    partner: (anropet) => (lage.konto !== 'A' ? null : ({ '/api/partner': A.partner, '/api/partner/gemensamt': A.gemensamt })[anropet.url] ?? A.partnerbudget),
    recension: (anropet) => (lage.konto !== 'A' ? null : anropet.url === '/api/recension' ? A.recension : A.recensioner)
  });
  const { dom } = startad;

  dom.falt('show-account').utlos('click');
  dom.falt('email-new').value = 'segling@example.se';
  dom.falt('email-form').utlos('submit', { preventDefault() {} });
  await flush();
  dom.falt('back-from-account').utlos('click');
  await oppnaOversikten(dom);
  dom.falt('back-to-month').utlos('click');
  dom.falt('show-partner').utlos('click');
  await flush();
  // Sidan lämnas utan Tillbaka, som tömmer vyn.
  dom.falt('show-calendar').utlos('click');
  dom.falt('calendar-next').utlos('click');
  await flush();
  dom.falt('back-from-calendar').utlos('click');
  dom.falt('show-contracts').utlos('click');
  await flush();
  const ruta = dom.falt('whatif-expense-list').attlingar().find(({ tagName }) => tagName === 'input');
  ruta.checked = false;
  ruta.utlos('change');
  dom.falt('back-from-contracts').utlos('click');
  dom.falt('show-settings').utlos('click');
  await flush();
  knappIRaden(radenFor(dom, 'Kattgymmet'), 'remove').utlos('click');
  assert.equal(dom.falt('category-dialog-target').value, 'other_variable');
  dom.falt('back-from-settings').utlos('click');
  await flush();
  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  dom.falt('add-budget').utlos('click');
  const [malet] = sparmalsrader(dom);
  knapp(malet, 'secondary goal-toggle').utlos('click');
  knapp(malet, 'edit').utlos('click');
  knapp(malet.children.find(({ className }) => className === 'goal-deposits').children[0], 'edit').utlos('click');
  assert.deepEqual(['goal-submit', 'deposit-submit'].map((id) => dom.falt(id).textContent), ['Spara ändring', 'Spara ändring']);
  for (const [id, varde] of Object.entries(IFYLLT)) {
    dom.falt(id).value = varde;
  }
  assert.deepEqual(EGNA.filter((text) => staellenMed(dom, text).length === 0), [], 'konto A:s texter fanns inte före bytet');

  const krav = (nar, formular = ['item-form-card', 'budget-form']) => {
    assert.deepEqual(EGNA.filter((text) => staellenMed(dom, text).length > 0), [], nar);
    assert.deepEqual(['goal-submit', 'deposit-submit'].map((id) => dom.falt(id).textContent), ['Spara', 'Spara'], nar);
    for (const id of ['goal-card', 'report-card', 'goal-form', 'deposit-form', ...formular]) {
      assert.equal(dom.falt(id).hidden, true, `${nar}: #${id} är synligt`);
    }
  };
  return { ...startad, lage, krav, egna: () => EGNA.filter((text) => staellenMed(dom, text).length > 0) };
}

test('(KB1) konto A:s namn och belopp finns varken efter utloggningen eller i något steg för konto B', async (t) => {
  const { dom, anrop, kategorianrop, notisanrop, lage, krav } = await startaKontoA(t);
  dom.falt('log-out').utlos('click');
  await flush();
  krav('efter utloggningen');

  lage.konto = 'B';
  lage.mig = MIG_BERIT;
  await loggaUtOchIn(dom);
  krav('medan kategorierna väntar');
  dom.falt('add-variable').utlos('click');
  dom.falt('add-budget').utlos('click');
  krav('medan kategorierna väntar, med öppna formulär', []);
  assert.deepEqual([alternativ(dom.falt('item-category')), grupper(dom.falt('budget-category')).flatMap(([, , nycklar]) => nycklar)], [[], []]);
  dom.falt('item-cancel').utlos('click');
  dom.falt('budget-cancel').utlos('click');
  kategorianrop.at(-1).svara(KATEGORIER_200);
  await flush();
  krav('medan månaden väntar');
  anrop.at(-1).svara(manadssvar([]));
  await flush();
  krav('medan räkningarna, notiserna, sparmålen och rapporten väntar');
  const sista = [...anrop.slice(-3), notisanrop.at(-1)];
  assert.deepEqual(sista.map(({ url }) => url), [RAKNINGSVAG, SPARMALSVAG, rapportvag(MANAD, 12), '/api/notiser']);
  for (const anropet of sista) {
    anropet.svara({ status: 403, json: { error: 'Funktionen ingår inte.' } });
  }
  await flush();
  krav('efter 403');
});

const KB_VYER = Object.freeze(['login-view', 'month-view', 'overview-view', 'account-view', 'calc-view', 'calendar-view', 'contracts-view', 'partner-view', 'settings-view']);

function synligaVyer(dom) {
  return KB_VYER.filter((id) => !dom.falt(id).hidden);
}

test('(KB1) en sida ur bakåtcachen visar inget av konto A efter en utloggning, från varje vy', async (t) => {
  for (const [vy, oppna] of [
    ['month-view', () => {}],
    ['overview-view', (dom) => dom.falt('show-overview').utlos('click')],
    ['settings-view', (dom) => dom.falt('show-settings').utlos('click')],
    ['account-view', (dom) => dom.falt('show-account').utlos('click')],
    ['calc-view', (dom) => dom.falt('show-calc').utlos('click')],
    ['calendar-view', (dom) => dom.falt('show-calendar').utlos('click')],
    ['contracts-view', (dom) => dom.falt('show-contracts').utlos('click')],
    ['partner-view', (dom) => dom.falt('show-partner').utlos('click')]
  ]) {
    await t.test(vy, async (t2) => {
      const { dom, anrop, kategorianrop, notisanrop, window, lage, krav } = await startaKontoA(t2);
      oppna(dom);
      await flush();
      assert.deepEqual(synligaVyer(dom), [vy]);
      lage.konto = null;
      lage.mig = null;
      const fore = [anrop.length + 1, kategorianrop.length, notisanrop.length];
      window.utlos('pageshow', { persisted: true });
      krav('före svaret');
      assert.deepEqual(synligaVyer(dom), ['login-view']);
      assert.equal(anrop.at(-1).url, '/api/mig');
      anrop.at(-1).svara(MIG_401);
      await flush();
      krav('efter 401');
      assert.deepEqual(synligaVyer(dom), ['login-view']);
      assert.deepEqual([anrop.length, kategorianrop.length, notisanrop.length], fore, '401 gav fler anrop');
    });
  }
});

test('(KB1) en sida ur bakåtcachen hämtar kontots uppgifter på nytt för den som är inloggad', async (t) => {
  const { dom, anrop, window, lage, krav, egna } = await startaKontoA(t);
  lage.mig = null;
  const start = anrop.slice(0, 5).map(({ url }) => url);
  const fore = anrop.length;
  window.utlos('pageshow', { persisted: true });
  krav('före svaret');
  assert.deepEqual(synligaVyer(dom), ['login-view']);
  anrop.at(-1).svara(MIG_200);
  await flush();
  assert.deepEqual(synligaVyer(dom), ['month-view']);
  assert.deepEqual(anrop.slice(fore).map(({ url }) => url), start);
  assert.equal(start.includes(rapportvag(MANAD, 12)), true, 'starten är inte hela sidladdningen');
  assert.deepEqual(
    ['nils@example.se', 'Kattgymmet', 'Alviks lön', 'Tandläkare Ek', 'Segelbåten'].filter((text) => !egna().includes(text)),
    [],
    'konto A:s uppgifter visas inte igen'
  );
  assert.equal(dom.falt('item-form-card').hidden, true);
});

test('(KB1) en sida ur bakåtcachen visar det konto som nu är inloggat', async (t) => {
  const { dom, anrop, kategorianrop, window, lage, krav } = await startaKontoA(t);
  lage.konto = 'B';
  lage.mig = null;
  window.utlos('pageshow', { persisted: true });
  krav('före svaret');
  assert.deepEqual(synligaVyer(dom), ['login-view']);
  anrop.at(-1).svara(MIG_BERIT);
  await flush();
  kategorianrop.at(-1).svara(KATEGORIER_200);
  await flush();
  anrop.at(-1).svara(manadssvar([post('b1', 'expense', 'Berits buss', 4200, 'transport')]));
  await flush();
  krav('med konto B');
  assert.deepEqual(synligaVyer(dom), ['month-view']);
  assert.equal(dom.falt('user-email').textContent, 'berit@example.se');
  assert.deepEqual(namnen(dom, 'expense'), ['Berits buss']);
});

test('(KB1) ett GET /api/mig från före bakåtcachen som avvisas visar inte inloggningsvyn', async (t) => {
  const plan = planTvaKonton(null);
  const { dom, anrop, laddningen } = await startaUtanAttVanta(
    t,
    (anropet, index) => (anropet.url === '/api/mig' ? (index === 0 ? null : MIG_BERIT) : plan(anropet)),
    () => KATEGORIER_200
  );
  await tills(() => anrop.length === 1);
  globalThis.window.utlos('pageshow', { persisted: true });
  await flush();
  assert.deepEqual(synligaVyer(dom), ['month-view']);
  anrop[0].kasta(new TypeError('Failed to fetch'));
  await laddningen;
  await flush();
  assert.deepEqual(synligaVyer(dom), ['month-view']);
  assert.equal(dom.falt('login-error').textContent, '');
  assert.equal(dom.falt('user-email').textContent, 'berit@example.se');
});

test('(KB1) kroppen i ett GET /api/mig från före bakåtcachen skrivs inte när den kommer efteråt', async (t) => {
  const { dom, anrop, laddningen } = await startaUtanAttVanta(t, (_anropet, index) => (index === 0 ? null : MIG_401), () => KATEGORIER_200);
  await tills(() => anrop.length === 1);
  let geKroppen;
  anrop[0].svara({
    status: 200,
    json: new Promise((resolve) => {
      geKroppen = resolve;
    })
  });
  await flush();
  globalThis.window.utlos('pageshow', { persisted: true });
  await flush();
  assert.deepEqual(synligaVyer(dom), ['login-view']);
  geKroppen(MIG_200.json);
  await laddningen;
  await flush();
  assert.deepEqual(synligaVyer(dom), ['login-view']);
  assert.deepEqual(staellenMed(dom, 'nils@example.se'), []);
  assert.equal(anrop.length, 2);
});

test('(KB1) en sida ur bakåtcachen visar inget av den som loggade in genom formuläret', async (t) => {
  const plan = planTvaKonton(null, 1, { manad: () => manadssvar([KONTO_A_POST]) });
  let mig = MIG_401;
  const { dom, anrop, window } = await starta(t, (anropet) => (anropet.url === '/api/mig' ? mig : plan(anropet)));
  assert.deepEqual(synligaVyer(dom), ['login-view']);
  mig = MIG_200;
  dom.falt('login-form').utlos('submit', { preventDefault() {} });
  await flush();
  assert.deepEqual([synligaVyer(dom), namnen(dom, 'expense')], [['month-view'], [KONTO_A_POST.name]]);
  mig = MIG_401;
  const fore = anrop.length;
  window.utlos('pageshow', { persisted: true });
  for (const nar of ['före svaret', 'efter 401']) {
    assert.deepEqual(synligaVyer(dom), ['login-view'], nar);
    assert.deepEqual([...staellenMed(dom, 'nils@example.se'), ...staellenMed(dom, KONTO_A_POST.name)], [], nar);
    await flush();
  }
  assert.deepEqual(anrop.slice(fore).map(({ url }) => url), ['/api/mig']);
});

test('(KB1) en sida ur bakåtcachen behåller läget Skapa konto och den ifyllda adressen', async (t) => {
  const dom = createDom();
  const { fetch, anrop } = createFetch(() => MIG_401);
  await loadApp(t, { document: dom.document, fetch, idag: FRYST_IDAG, search: '?registrera' });
  dom.falt('login-email').value = 'cecilia@example.se';
  const bild = () => ['login-title', 'login-submit', 'login-password-label'].map((id) => dom.falt(id).textContent);
  const fore = bild();
  assert.equal(fore[0], 'Skapa konto');
  globalThis.window.utlos('pageshow', { persisted: true });
  await flush();
  assert.deepEqual(synligaVyer(dom), ['login-view']);
  assert.deepEqual(bild(), fore);
  assert.equal(dom.falt('login-email').value, 'cecilia@example.se');
  assert.equal(anrop.length, 1);
});

test('(KB1) en sida ur bakåtcachen som lades undan före beskedet om inloggningen frågar igen', async (t) => {
  const dom = createDom();
  const { fetch, anrop } = createFetch((_anropet, index) => (index === 0 ? null : MIG_401));
  const laddningen = loadApp(t, { document: dom.document, fetch, idag: FRYST_IDAG, search: '?registrera' });
  await tills(() => anrop.length === 1);
  dom.falt('login-email').value = 'cecilia@example.se';
  globalThis.window.utlos('pageshow', { persisted: true });
  await flush();
  assert.deepEqual(anrop.map(({ url }) => url), ['/api/mig', '/api/mig']);
  assert.deepEqual(synligaVyer(dom), ['login-view']);
  anrop[0].kasta(new TypeError('Failed to fetch'));
  await laddningen;
});

test('(KB1) en sida ur bakåtcachen med en återställningslänk behåller formuläret för nytt lösenord utan anrop', async (t) => {
  const dom = createDom();
  const { fetch, anrop } = createFetch(() => MIG_200);
  await loadApp(t, { document: dom.document, fetch, idag: FRYST_IDAG, search: '?aterstall=lanken' });
  const titel = dom.falt('login-title').textContent;
  dom.falt('login-password').value = 'halvskrivet';
  globalThis.window.utlos('pageshow', { persisted: true });
  await flush();
  assert.deepEqual(synligaVyer(dom), ['login-view']);
  assert.equal(dom.falt('login-title').textContent, titel);
  assert.equal(dom.falt('login-email-field').hidden, true, 'formuläret är inte det för nytt lösenord');
  assert.equal(dom.falt('login-password').value, 'halvskrivet');
  assert.equal(anrop.length, 0);
});

// (KG14-6): bakåtcachen och kodsteget för ett nytt konto (ARKITEKTUR.md del 14, "Gränssnittet").
const STEG_NYCKEL = 'hemochekonomi_inloggning';
const STEG_ANNA = Object.freeze({ token: 'token-anna', email: 'anna@example.se' });
const STEG_BERIT = Object.freeze({ token: 'token-berit', email: 'berit@example.se' });

function sparaSteg(lager, steg) {
  if (steg === null) {
    lager.varden.delete(STEG_NYCKEL);
  } else {
    lager.varden.set(STEG_NYCKEL, JSON.stringify(steg));
  }
}

// Sidan med ett sparat steg eller utan, när det första GET /api/mig har gett 401.
// Varje senare GET /api/mig hålls.
async function startaSteg(t, steg) {
  const dom = createDom();
  const lager = createSessionStorage();
  sparaSteg(lager, steg);
  const { fetch, anrop } = createFetch((anropet, index) => {
    if (index === 0) {
      return MIG_401;
    }
    return anropet.url === '/api/mig' ? null : manadssvar([]);
  });
  await loadApp(t, { document: dom.document, fetch, idag: FRYST_IDAG, sessionStorage: lager });
  await flush();
  return { dom, lager, anrop, visaIgen: (persisted = true) => globalThis.window.utlos('pageshow', { persisted }) };
}

function stegbild(dom) {
  return {
    titel: dom.falt('login-title').textContent,
    adress: dom.falt('login-email').value,
    kod: dom.falt('login-code').value,
    not: dom.falt('login-note').textContent
  };
}

const LOGGA_IN_LAGET = Object.freeze({ titel: 'Logga in', adress: '', kod: '', not: '' });

function kodsteget({ email }, kod = '') {
  return {
    titel: 'Skriv in koden',
    adress: '',
    kod,
    not: `Vi har skickat ett mejl till ${email}. Skriv in koden som står där. Den gäller i 15 minuter. Titta också i skräpposten.`
  };
}

test('(KG14-6) kodsteget med en halvskriven kod står kvar ur bakåtcachen utan anrop när steget är oförändrat', async (t) => {
  const { dom, anrop, visaIgen } = await startaSteg(t, STEG_ANNA);
  dom.falt('login-code').value = '012';
  visaIgen();
  await flush();
  assert.deepEqual(stegbild(dom), kodsteget(STEG_ANNA, '012'));
  assert.equal(anrop.length, 1);
});

test('(KG14-6) är steget borttaget eller utbytt visar bakåtcachen varken den gamla adressen eller koden', async (t) => {
  for (const [namn, steg, efter] of [['borttaget', null, LOGGA_IN_LAGET], ['utbytt', STEG_BERIT, kodsteget(STEG_BERIT)]]) {
    for (const [svarnamn, svar] of [['401', MIG_401], ['200', MIG_200]]) {
      await t.test(`${namn}, ${svarnamn}`, async (t2) => {
        const { dom, lager, anrop, visaIgen } = await startaSteg(t2, STEG_ANNA);
        dom.falt('login-code').value = '012987';
        sparaSteg(lager, steg);
        visaIgen();
        await flush();
        assert.deepEqual([...staellenMed(dom, 'anna@example.se'), ...staellenMed(dom, '012987')], [], 'före svaret');
        assert.deepEqual(anrop.map(({ url }) => url), ['/api/mig', '/api/mig']);
        anrop[1].svara(svar);
        await flush();
        if (svar === MIG_200) {
          assert.deepEqual(synligaVyer(dom), ['month-view']);
          assert.equal(lager.varden.size, 0);
        } else {
          assert.deepEqual(synligaVyer(dom), ['login-view']);
          assert.deepEqual(stegbild(dom), efter);
        }
      });
    }
  }
});

test('(KG14-6) läget Logga in står kvar orört ur bakåtcachen, också när ett kodsteg har sparats under tiden', async (t) => {
  const { dom, lager, anrop, visaIgen } = await startaSteg(t, null);
  dom.falt('login-email').value = 'cecilia@example.se';
  dom.falt('login-password').value = 'halvskrivet';
  sparaSteg(lager, STEG_BERIT);
  visaIgen();
  await flush();
  assert.deepEqual(stegbild(dom), { ...LOGGA_IN_LAGET, adress: 'cecilia@example.se' });
  assert.equal(dom.falt('login-password').value, 'halvskrivet');
  assert.equal(anrop.length, 1);
});

test('(KG14-6) en andra pageshow frågar igen medan svaret på den första väntar', async (t) => {
  const { lager, anrop, visaIgen } = await startaSteg(t, STEG_ANNA);
  sparaSteg(lager, STEG_BERIT);
  visaIgen();
  await flush();
  assert.equal(anrop.length, 2);
  visaIgen();
  await flush();
  assert.deepEqual(anrop.map(({ url }) => url), ['/api/mig', '/api/mig', '/api/mig']);
});

test('(KB1) pageshow utan persisted ändrar inget och hämtar inget', async (t) => {
  const { dom, anrop, kategorianrop, notisanrop, window, egna } = await startaKontoA(t);
  const bild = () => [synligaVyer(dom), egna(), anrop.length, kategorianrop.length, notisanrop.length];
  const fore = bild();
  window.utlos('pageshow', { persisted: false });
  await flush();
  assert.deepEqual(bild(), fore);
});

test('(KB1) konto B börjar i dagens månad med förvalsperioden och gör samma anrop som en ny start', async (t) => {
  const { dom, anrop } = await starta(t, planTvaKonton(null));
  const start = anrop.map(({ method, url }) => `${method} ${url}`);
  dom.falt('month-next').utlos('click');
  await flush();
  dom.falt('report-period-3').utlos('click');
  await flush();
  assert.equal(anrop.at(-1).url, rapportvag('2026-10', 3));
  const fore = anrop.length;
  await loggaUtOchIn(dom);
  const efter = anrop.slice(fore).map(({ method, url }) => `${method} ${url}`);
  assert.deepEqual(efter, ['POST /api/auth/logga-ut', 'POST /api/auth/logga-in', ...start]);
  assert.equal(efter.find((rad) => rad.startsWith('GET /api/manad/')), `GET ${MANADSVAG}`);
  assert.equal(efter.find((rad) => rad.startsWith(`GET ${RAPPORTVAG_PREFIX}`)), `GET ${rapportvag(MANAD, 12)}`);
  assert.equal(dom.falt('month-label').textContent, MANAD_RUBRIK);
});

test('(KB1) en omhämtning för konto A hämtar inget mer när månadens svar kommer efter utloggningen', async (t) => {
  for (const [namn, gor] of [
    ['månadsbyte', (dom) => dom.falt('month-next').utlos('click')],
    ['sparad post', (dom) => {
      dom.falt('add-fixed').utlos('click');
      fyllFormularet(dom);
      skickaFormularet(dom);
    }],
    ['insättning', (dom) => sattIn(dom)],
    ['betald räkning', (dom) => knapp(rakningsrader(dom)[0], 'bill-paid').utlos('click')]
  ]) {
    await t.test(namn, async (t2) => {
      let manader = 0;
      const plan = planTvaKonton(null, 1, {
        manad: () => {
          manader += 1;
          return manader === 1 ? manadssvar([]) : null;
        },
        sparmal: () => sparmalssvar([INSATTNINGSMAL])
      });
      const { dom, anrop } = await starta(t2, (anropet) => {
        if (anropet.method === 'GET' && anropet.url.startsWith(RAKNINGSVAG_PREFIX)) {
          return rakningssvar([KORTETS_RAKNINGAR[0]]);
        }
        if (anropet.method === 'POST' && !anropet.url.startsWith('/api/auth/')) {
          return anropet.url.endsWith('/betald') ? { status: 204 } : { status: 201, json: {} };
        }
        return plan(anropet);
      });
      gor(dom);
      await flush();
      const hallet = halletAnrop(anrop, 'GET', '/api/manad/');
      dom.falt('log-out').utlos('click');
      await flush();
      dom.falt('login-email').value = 'berit@example.se';
      const fore = anrop.length;
      hallet.svara(manadssvar([KONTO_A_POST]));
      await flush();
      assert.deepEqual(anrop.slice(fore).map(({ url }) => url), []);
      assert.equal(dom.falt('login-email').value, 'berit@example.se', 'det konto B skrivit försvann');
      assert.deepEqual(staellenMed(dom, KONTO_A_POST.name), []);
    });
  }
});

test('(MB2) en ändring av en mall sparas i månaden formuläret öppnades i, också efter ett månadsbyte', async (t) => {
  for (const [namn, val, vagen] of [
    ['Bara', 'scope-month', `/api/poster/${MALL_ID}/manad/${MANAD}`],
    ['Från och med', 'scope-forward', `/api/mallar/${SERIE_ID}/${MANAD}`]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop } = await starta(t2, planInloggad(
        (url) => (url === OKTOBERVAG ? null : manadssvar([mallpost()])),
        () => ({ status: 200, json: { item: null } })
      ));
      knapp(dom.poster('expense')[0], 'edit').utlos('click');
      knapp(fragan(dom.poster('expense')[0]), val).utlos('click');
      dom.falt('month-next').utlos('click');
      await flush();
      assert.equal(dom.falt('item-form-card').hidden, false, 'månadsbytet stängde formuläret');
      dom.falt('item-amount').value = '100';
      skickaFormularet(dom);
      await flush();
      assert.deepEqual(anrop.filter((anropet) => anropet.method === 'PUT').map((anropet) => anropet.url), [vagen]);
    });
  }
});

test('(MB2) en ny post, en ny mall och ett budgettak sparas i den månad rubriken visar medan svaret väntar', async (t) => {
  const nyPost = (aterkommande) => (dom) => {
    dom.falt('add-variable').utlos('click');
    fyllFormularet(dom, { name: 'Mat', amountSek: '10', category: 'groceries' });
    if (aterkommande) {
      dom.falt('item-recurring').checked = true;
    }
    dom.falt('month-next').utlos('click');
    return () => skickaFormularet(dom);
  };
  for (const [namn, oppna, facit] of [
    ['ny post', nyPost(false), 'POST /api/manad/2026-10'],
    ['ny mall', nyPost(true), 'POST /api/mallar/2026-10'],
    ['budgettak', (dom) => {
      dom.falt('add-budget').utlos('click');
      dom.falt('budget-category').value = 'groceries';
      dom.falt('budget-amount').value = '3000';
      dom.falt('month-next').utlos('click');
      return () => dom.falt('budget-form').utlos('submit', { preventDefault() {} });
    }, 'PUT /api/budget/2026-10']
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, anrop } = await starta(t2, planInloggad((url) => (url === OKTOBERVAG ? null : manadssvar([]))));
      const skicka = oppna(dom);
      await flush();
      halletAnrop(anrop, 'GET', OKTOBERVAG);
      skicka();
      await flush();
      assert.deepEqual(
        anrop.filter((anropet) => anropet.method !== 'GET').map((anropet) => `${anropet.method} ${anropet.url}`),
        [facit]
      );
    });
  }
});

// ---------------------------------------------------------------------------
// (ID9) id:t för en sparning (ARKITEKTUR.md, "Etapp 5", "Id:t på sidan")
// ---------------------------------------------------------------------------

const REDAN_SPARAT = 'Ditt förra försök är redan sparat, med det du skrev då. Ändra eller ta bort det i appen om det blev fel.';
const BORTTAGET = 'Det du sparade har tagits bort. Spara igen om du vill lägga till det på nytt.';

const nyPostFormular = (aterkommande) => ({
  form: 'item-form', fel: 'item-form-error', kort: 'item-form-card', falt: 'item-amount', url: aterkommande ? `/api/mallar/${MANAD}` : MANADSVAG,
  oppna(dom) {
    dom.falt('add-variable').utlos('click');
    fyllFormularet(dom, { name: 'Mat', amountSek: '10', category: 'groceries' });
    dom.falt('item-recurring').checked = aterkommande;
  }
});
const SPARFORMULAR = Object.freeze({
  'en ny post': nyPostFormular(false),
  'en ny återkommande post': nyPostFormular(true),
  'ett sparmål': {
    form: 'goal-form', fel: 'goal-form-error', kort: 'goal-form', falt: 'goal-target', url: '/api/sparmal',
    oppna(dom) {
      dom.falt('add-goal').utlos('click');
      dom.falt('goal-name').value = 'Resa';
      dom.falt('goal-target').value = '10';
    }
  },
  'en insättning': {
    form: 'deposit-form', fel: 'deposit-form-error', kort: 'deposit-form', falt: 'deposit-amount', url: `/api/sparmal/${BUFFERT.id}/insattning`,
    oppna(dom) {
      knapp(sparmalsrader(dom)[0], 'goal-deposit').utlos('click');
      dom.falt('deposit-amount').value = '10';
      dom.falt('deposit-date').value = FRYST_IDAG;
    }
  }
});

for (const [namn, { form, fel, kort, falt, url, oppna }] of Object.entries(SPARFORMULAR)) {
  test(`(ID9) ${namn}: id:t behålls tills det är känt att sparningen gick igenom, och byts efter 201, 422 och 410`, async (t) => {
    const svaren = [];
    const { dom, anrop } = await starta(t, planInloggad(
      () => manadssvar([]), () => svaren.shift(), () => RAKNINGAR_TOM, () => sparmalssvar([BUFFERT])
    ));
    const spara = async (svar) => {
      svaren.push(svar);
      const fore = anrop.length;
      dom.falt(form).utlos('submit', { preventDefault() {} });
      await flush();
      const [post, ...omhamtningar] = anrop.slice(fore);
      assert.deepEqual([post.method, post.url], ['POST', url]);
      assert.match(post.headers['X-Save-Id'], SAVE_ID_PATTERN);
      return { id: post.headers['X-Save-Id'], hamtade: omhamtningar.map((anropet) => anropet.url) };
    };
    const lage = () => [dom.falt(fel).textContent, dom.falt(kort).hidden, dom.falt(falt).value];
    const SPARAD = { status: 201, json: {} };

    oppna(dom);
    const osakra = [await spara(new TypeError('Failed to fetch'))];
    dom.falt(falt).value = '20';
    osakra.push(await spara({ status: 500, json: { error: 'Trasigt.' } }));
    osakra.push(await spara({ status: 400, json: { error: 'Fel belopp.' } }));
    assert.deepEqual(osakra.map(({ hamtade }) => hamtade), [[], [], []]);
    const sparad = await spara(SPARAD);
    assert.deepEqual(osakra.map(({ id }) => id), Array(3).fill(sparad.id));
    assert.notEqual(sparad.hamtade.length, 0);

    oppna(dom);
    const anvand = await spara({ status: 422, json: { error: REDAN_SPARAT } });
    assert.deepEqual(lage(), [REDAN_SPARAT, false, '10']);
    const borttagen = await spara({ status: 410, json: { error: BORTTAGET } });
    assert.deepEqual(lage(), [BORTTAGET, false, '10']);
    const sista = await spara(SPARAD);
    assert.equal(dom.falt(kort).hidden, true);
    assert.deepEqual([anvand.hamtade, borttagen.hamtade], [sparad.hamtade, sparad.hamtade]);
    const id = [sparad, anvand, borttagen, sista].map((svar) => svar.id);
    assert.equal(new Set(id).size, 4, id.join());
  });
}

test('(ID9) kategoriformuläret har ett id per öppning, och 422 och 410 hämtar om listan med texten kvar', async (t) => {
  const svaren = [];
  const { dom, anrop, kategorianrop } = await oppnaInstallningar(t, { listor: () => listsvar(), ovrigt: () => svaren.shift() });
  const oppna = () => {
    const [, fast] = grupperna(dom);
    fast.children.at(-1).utlos('click');
    const [form] = formularen(dom);
    faltet(form, 'name').control.value = 'Parkering';
    return form;
  };
  const spara = async (form, svar) => {
    svaren.push(svar);
    skicka(form);
    await flush();
    const { method, url, headers } = anrop.at(-1);
    assert.deepEqual([method, url], ['POST', '/api/kategorier']);
    assert.match(headers['X-Save-Id'], SAVE_ID_PATTERN);
    return headers['X-Save-Id'];
  };
  const form = oppna();
  const id = [];
  for (const svar of [new TypeError('Failed to fetch'), { status: 500, json: { error: 'Trasigt.' } }, { status: 400, json: { error: 'Fel.', fieldErrors: [] } }, { status: 201, json: {} }]) {
    id.push(await spara(form, svar));
    faltet(form, 'name').control.value += 'x';
  }
  assert.equal(new Set(id).size, 1, id.join());
  assert.deepEqual(formularen(dom), []);
  for (const [status, error] of [[422, REDAN_SPARAT], [410, BORTTAGET]]) {
    const fore = kategorianrop.length;
    id.push(await spara(oppna(), { status, json: { error } }));
    assert.equal(kategorianrop.length, fore + 1, String(status));
    assert.deepEqual(formularen(dom), []);
    assert.equal(dom.falt('category-settings-error').textContent, error);
  }
  assert.equal(new Set(id).size, 3, id.join());
});

test('(ID9) bara sparningar av något nytt bär ett id', async (t) => {
  const enPost = post('11111111-1111-4111-8111-111111111111', 'expense', 'Mat', 1000, 'groceries');
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([enPost]), () => ({ status: 200, json: {} })));
  knapp(dom.poster('expense')[0], 'edit').utlos('click');
  skickaFormularet(dom);
  await flush();
  dom.falt('add-budget').utlos('click');
  dom.falt('budget-form').utlos('submit', { preventDefault() {} });
  await flush();
  bekrafta(dom.poster('expense')[0]).utlos('click');
  await flush();
  assert.deepEqual(anrop.filter(({ method }) => method !== 'GET').map(({ method }) => method), ['PUT', 'PUT', 'DELETE']);
  assert.equal(anrop.some(({ headers }) => 'X-Save-Id' in headers), false);
});

// ---------------------------------------------------------------------------
// (KN5) till (KN9): ändra och ta bort sparmål, insättningar och tak (ARKITEKTUR.md,
// "Etapp 5", "Knapparna")

const TIDIGARE = Object.freeze({ id: 'ins-1', amountOre: 150000, madeOn: '2026-08-20' });
const UTTAGET = Object.freeze({ id: 'ins-2', amountOre: -25050, madeOn: '2026-09-02' });
const RESMAL = Object.freeze({ ...BUFFERT, id: 'g-resa', name: 'Resa', deposits: [UTTAGET, TIDIGARE] });
const BILMAL = Object.freeze({ ...PENSION, id: 'g-bil', name: 'Bil', deposits: [{ id: 'ins-3', amountOre: 1000, madeOn: '2026-09-01' }] });
const TOMT_MAL = Object.freeze({ ...PENSION, id: 'g-tom', name: 'Tomt', deposits: [] });
const MATTAK = Object.freeze({ category: 'groceries', amountOre: 600000, spentOre: 100000, leftOre: 500000 });
const MALENS_OMHAMTNING = Object.freeze([`GET ${MANADSVAG}`, `GET /api/rapport/${MANAD}/12`, `GET ${SPARMALSVAG}`]);

// Månaden med ett tak och målen i lage.goals; svaret på en ändring är lage.svar.
async function startaMalen(t, goals = [RESMAL, BILMAL, TOMT_MAL]) {
  const lage = { goals, svar: { status: 204 } };
  const engang = post(TAND_ID, 'expense', 'Tandläkare', 95000, 'health', { occurredOn: '2026-09-20', note: null });
  const startad = await starta(t, planInloggad(
    () => ({ status: 200, json: { items: [engang], totals: NOLLOR, budgets: [MATTAK] } }),
    () => lage.svar,
    () => RAKNINGAR_TOM,
    () => sparmalssvar(lage.goals)
  ));
  const { dom, anrop } = startad;
  const rad = (namn) => sparmalsrader(dom).find((mal) => celltext(mal, 'goal-name') === namn);
  const insattningar = (namn) => rad(namn).children.find(({ className }) => className === 'goal-deposits');
  return {
    ...startad, lage, rad, insattningar,
    vaxel: (namn) => knapp(rad(namn), 'secondary goal-toggle'),
    takrad: () => budgetrader(dom)[0],
    // Anropen som gjordes av handlingen.
    async efter(handling) {
      const fore = anrop.length;
      handling();
      await flush();
      return anrop.slice(fore).map(({ method, url }) => `${method} ${url}`);
    },
    skicka: (id) => dom.falt(id).utlos('submit', { preventDefault() {} })
  };
}

function ruta(rad) {
  return rad.children.find(({ className }) => className === 'item-question');
}

function fragerutan(rad) {
  const { hidden, children } = ruta(rad);
  return hidden ? null : children.map(({ className, textContent }) => [className, textContent]);
}

const FRAGEKNAPPAR = Object.freeze([['danger confirm-remove', 'Ta bort'], ['secondary confirm-cancel', 'Avbryt']]);

test('(KN5) Ta bort frågar först, med texten för målet, insättningen, uttaget och taket', async (t) => {
  const { insattningar, rad, takrad, efter } = await startaMalen(t);
  for (const [hamta, text] of [
    [() => rad('Tomt'), 'Ta bort sparmålet Tomt?'],
    [() => rad('Bil'), 'Ta bort sparmålet Bil? Målets insättning tas också bort, och sparandet i den månaden räknas om.'],
    [() => rad('Resa'), 'Ta bort sparmålet Resa? Målets 2 insättningar tas också bort, och sparandet i de månaderna räknas om.'],
    [() => insattningar('Resa').children[1], 'Ta bort insättningen på 1\u00a0500,00\u00a0kr från 2026-08-20?'],
    [() => insattningar('Resa').children[0], 'Ta bort uttaget på 250,50\u00a0kr från 2026-09-02?'],
    [takrad, `Ta bort taket för ${kategorinamn('groceries')} i september 2026? Utgifterna finns kvar.`]
  ]) {
    const raden = hamta();
    assert.equal(fragerutan(raden), null, text);
    assert.deepEqual(await efter(() => knapp(raden, 'remove').utlos('click')), [], text);
    assert.deepEqual(fragerutan(raden), [['question-text', text], ...FRAGEKNAPPAR]);
    assert.deepEqual(await efter(() => knapp(ruta(raden), 'secondary confirm-cancel').utlos('click')), [], text);
    assert.equal(fragerutan(raden), null, `Avbryt stängde inte: ${text}`);
  }
});

test('(KN5) borttagningen görs efter bekräftelsen, ett 404 räknas som klart och ett 500 visar texten', async (t) => {
  const { dom, lage, insattningar, rad, takrad, efter } = await startaMalen(t);
  for (const [hamta, anropet, omhamtning, vad] of [
    [() => rad('Bil'), 'DELETE /api/sparmal/g-bil', MALENS_OMHAMTNING, 'Bil'],
    [() => insattningar('Resa').children[0], 'DELETE /api/insattningar/ins-2', MALENS_OMHAMTNING, 'Uttaget på 250,50\u00a0kr från 2026-09-02'],
    [takrad, `DELETE /api/budget/${MANAD}/groceries`, MALENS_OMHAMTNING.slice(0, 2), 'Taket för Mat & dagligvaror i september']
  ]) {
    const bekrafta = async (svar) => {
      lage.svar = svar;
      const raden = hamta();
      knapp(raden, 'remove').utlos('click');
      return await efter(() => knapp(ruta(raden), 'danger confirm-remove').utlos('click'));
    };
    assert.deepEqual(await bekrafta({ status: 500, json: { error: 'Databasen svarar inte.' } }), [anropet]);
    assert.equal(dom.falt('month-error').textContent, `${vad} togs inte bort: Databasen svarar inte.`);
    assert.deepEqual(await bekrafta({ status: 204 }), [anropet, ...omhamtning]);
    assert.equal(dom.falt('month-error').textContent, '');
    assert.deepEqual(await bekrafta({ status: 404, json: { error: 'Finns inte.' } }), [anropet, ...omhamtning]);
    assert.equal(dom.falt('month-error').textContent, '');
  }

  // En engångspost: som för de andra är ett 404 klart, och kortet Kommande räkningar hämtas också.
  lage.svar = { status: 404, json: { error: 'Posten finns inte.' } };
  assert.deepEqual(
    await efter(() => bekrafta(dom.poster('expense')[0]).utlos('click')),
    [`DELETE /api/poster/${TAND_ID}`, ...MALENS_OMHAMTNING.slice(0, 2), `GET ${RAKNINGSVAG}`]
  );
  assert.equal(dom.falt('month-error').textContent, '');
});

test('(KN5) taket tas bort i månaden raden ritades för, också när en annan månad har valts', async (t) => {
  const { dom, takrad, efter } = await startaMalen(t);
  const raden = takrad();
  dom.falt('month-next').utlos('click');
  knapp(raden, 'remove').utlos('click');
  assert.equal(fragerutan(raden)[0][1].includes(' i september 2026?'), true, fragerutan(raden)[0][1]);
  const [forsta] = await efter(() => knapp(ruta(raden), 'danger confirm-remove').utlos('click'));
  assert.equal(forsta, `DELETE /api/budget/${MANAD}/groceries`);
});

const MALFALT = ['goal-name', 'goal-target', 'goal-target-date'];
const INSATTNINGSFALT = ['deposit-amount', 'deposit-date'];

test('(KN6) Ändra fyller i formuläret, skickar PUT och stänger, och därefter sparas nytt med POST', async (t) => {
  const { dom, anrop, lage, insattningar, rad, efter, skicka } = await startaMalen(t);
  const formular = (id, falt, knappen) => [dom.falt(id).hidden, dom.falt(knappen).textContent, ...falt.map((namn) => dom.falt(namn).value)];
  const malet = () => formular('goal-form', MALFALT, 'goal-submit');
  const insattningen = () => formular('deposit-form', INSATTNINGSFALT, 'deposit-submit');

  lage.svar = { status: 200, json: {} };
  knapp(rad('Resa'), 'edit').utlos('click');
  assert.deepEqual(malet(), [false, 'Spara ändring', 'Resa', '50000', '2027-06-30']);
  dom.falt('goal-name').value = 'Stora resan';
  assert.deepEqual(await efter(() => skicka('goal-form')), ['PUT /api/sparmal/g-resa', ...MALENS_OMHAMTNING]);
  const andrat = anrop.find(({ method }) => method === 'PUT');
  assert.deepEqual(JSON.parse(andrat.body), { name: 'Stora resan', targetSek: '50000', targetDate: '2027-06-30' });
  assert.deepEqual(malet().slice(0, 2), [true, 'Spara']);
  knapp(rad('Bil'), 'edit').utlos('click');
  assert.deepEqual(malet().slice(2), ['Bil', '100000', '']);
  dom.falt('goal-cancel').utlos('click');
  assert.deepEqual(malet().slice(0, 2), [true, 'Spara']);

  knapp(insattningar('Resa').children[0], 'edit').utlos('click');
  assert.deepEqual(insattningen(), [false, 'Spara ändring', '-250.5', '2026-09-02']);
  assert.deepEqual(await efter(() => skicka('deposit-form')), ['PUT /api/insattningar/ins-2', ...MALENS_OMHAMTNING]);
  assert.deepEqual(JSON.parse(anrop.findLast(({ method }) => method === 'PUT').body), { amountSek: '-250.5', madeOn: '2026-09-02' });
  assert.deepEqual(insattningen().slice(0, 2), [true, 'Spara']);

  lage.svar = { status: 201, json: {} };
  dom.falt('add-goal').utlos('click');
  assert.deepEqual(malet(), [false, 'Spara', '', '', '']);
  assert.deepEqual(await efter(() => skicka('goal-form')), ['POST /api/sparmal', `GET ${SPARMALSVAG}`]);
  knapp(rad('Bil'), 'goal-deposit').utlos('click');
  assert.deepEqual(insattningen(), [false, 'Spara', '', FRYST_IDAG]);
  assert.deepEqual(await efter(() => skicka('deposit-form')), ['POST /api/sparmal/g-bil/insattning', ...MALENS_OMHAMTNING]);

  // Ett 404 vid Ändra är ett fel som andra, och formuläret står kvar.
  lage.svar = { status: 404, json: { error: 'Finns inte.' } };
  for (const [oppna, id] of [[() => knapp(rad('Resa'), 'edit').utlos('click'), 'goal-form'], [() => knapp(insattningar('Resa').children[0], 'edit').utlos('click'), 'deposit-form']]) {
    oppna();
    assert.equal((await efter(() => skicka(id))).length, 1, id);
    assert.deepEqual([dom.falt(id).hidden, dom.falt(`${id}-error`).textContent], [false, 'Finns inte.']);
  }
});

test('(KN6) ett formulär stängs när dess mål eller insättning tas bort, och bara då', async (t) => {
  const { dom, insattningar, rad, efter } = await startaMalen(t);
  const oppna = {
    'målet Resa': () => knapp(rad('Resa'), 'edit').utlos('click'),
    'ny insättning i Resa': () => knapp(rad('Resa'), 'goal-deposit').utlos('click'),
    'insättning 1 i Resa': () => knapp(insattningar('Resa').children[1], 'edit').utlos('click')
  };
  const taBort = {
    Resa: () => rad('Resa'),
    Bil: () => rad('Bil'),
    'insättning 1': () => insattningar('Resa').children[1],
    'insättning 2': () => insattningar('Resa').children[0]
  };
  for (const [oppnat, formular, stangs] of [
    ['målet Resa', 'goal-form', ['Resa']],
    ['ny insättning i Resa', 'deposit-form', ['Resa']],
    ['insättning 1 i Resa', 'deposit-form', ['Resa', 'insättning 1']]
  ]) {
    for (const [namn, hamta] of Object.entries(taBort)) {
      for (const id of ['goal', 'deposit']) {
        if (!dom.falt(`${id}-form`).hidden) { dom.falt(`${id}-cancel`).utlos('click'); }
      }
      oppna[oppnat]();
      const raden = hamta();
      knapp(raden, 'remove').utlos('click');
      await efter(() => knapp(ruta(raden), 'danger confirm-remove').utlos('click'));
      assert.equal(dom.falt(formular).hidden, stangs.includes(namn), `${oppnat}, ${namn} tas bort`);
    }
  }
});

test('(KN7) insättningarnas lista: högst en är öppen, och den är öppen också efter en omhämtning', async (t) => {
  const { lage, insattningar, rad, takrad, vaxel, efter } = await startaMalen(t);
  const lista = () => ['Resa', 'Bil'].map((namn) => [insattningar(namn).hidden, vaxel(namn).getAttribute('aria-expanded')]);
  const [STANGD, OPPEN] = [[true, 'false'], [false, 'true']];
  assert.deepEqual(['Resa', 'Bil'].map((namn) => vaxel(namn).textContent), ['Insättningar (2)', 'Insättningar (1)']);
  assert.deepEqual(
    insattningar('Resa').children.map((barn) => [barn.tagName, barn.className, celltext(barn, 'deposit-date'), celltext(barn, 'deposit-amount')]),
    [['li', 'deposit-row', '2026-09-02', '\u2212250,50\u00a0kr'], ['li', 'deposit-row', '2026-08-20', '1\u00a0500,00\u00a0kr']]
  );
  assert.deepEqual(rad('Tomt').children.filter(({ className }) => /goal-toggle|goal-deposits/.test(className)), []);
  assert.deepEqual(rad('Resa').children.slice(-6).map(({ className }) => className), ['goal-deposit', 'edit', 'remove', 'secondary goal-toggle', 'goal-deposits', 'item-question']);

  assert.deepEqual(lista(), [STANGD, STANGD]);
  vaxel('Resa').utlos('click');
  assert.deepEqual(lista(), [OPPEN, STANGD]);
  vaxel('Bil').utlos('click');
  assert.deepEqual(lista(), [STANGD, OPPEN]);
  const fore = rad('Bil');
  knapp(insattningar('Resa').children[0], 'remove').utlos('click');
  await efter(() => knapp(ruta(insattningar('Resa').children[0]), 'danger confirm-remove').utlos('click'));
  assert.notEqual(rad('Bil'), fore, 'målen ritades inte om');
  assert.deepEqual(lista(), [STANGD, OPPEN]);

  const etiketter = (element) => element.children.filter(({ tagName }) => tagName === 'button').map((knappen) => knappen.getAttribute('aria-label'));
  assert.deepEqual(etiketter(rad('Resa')), ['Sätt in på Resa', 'Ändra sparmålet Resa', 'Ta bort sparmålet Resa', 'Insättningar (2) på Resa']);
  assert.deepEqual(etiketter(insattningar('Resa').children[0]), ['Ändra insättningen 2026-09-02 på Resa', 'Ta bort insättningen 2026-09-02 på Resa']);
  assert.deepEqual(etiketter(takrad()), [`Ta bort taket för ${kategorinamn('groceries')}`]);

  vaxel('Bil').utlos('click');
  assert.deepEqual(lista(), [STANGD, STANGD]);
  const { deposits, ...utan } = RESMAL;
  lage.goals = [utan];
  knapp(takrad(), 'remove').utlos('click');
  knapp(rad('Resa'), 'remove').utlos('click');
  await efter(() => knapp(ruta(rad('Resa')), 'danger confirm-remove').utlos('click'));
  assert.equal(rad('Resa').children.some(({ className }) => className === 'goal-deposits'), false);
});

test('(KN8) fokus följer formulären, frågan och borttagningen, och flyttas inte vid utloggning', async (t) => {
  const { dom, anrop, lage, insattningar, rad, takrad, vaxel, efter, skicka } = await startaMalen(t);
  const prototyp = Object.getPrototypeOf(dom.falt('add-goal'));
  const { focus } = prototyp;
  t.after(() => { prototyp.focus = focus; });
  let fokus = [];
  prototyp.focus = function logga() {
    fokus.push([this, anrop.at(-1)?.method]);
    focus.call(this);
  };
  // Elementen som fick fokus, och metoden på det senaste anropet då.
  const efterat = async (handling) => {
    fokus = [];
    await efter(handling);
    return fokus;
  };
  const till = (id, metod = 'GET') => [[dom.falt(id), metod]];
  // Jämför utan att skriva ut elementen: ett fel skulle annars skriva ut hela sidan.
  const krav = (fick, facit, namn) => {
    const lika = fick.length === facit.length && fick.every(([element, metod], i) => element === facit[i][0] && metod === facit[i][1]);
    assert.equal(lika, true, `${namn}: ${fick.map(([{ id, className }, metod]) => `${id || className} ${metod}`).join(', ')}`);
  };

  krav(await efterat(() => dom.falt('add-goal').utlos('click')), till('goal-name'), 'nytt mål');
  krav(await efterat(() => dom.falt('goal-cancel').utlos('click')), till('add-goal'), 'Avbryt i nytt mål');
  lage.svar = { status: 200, json: {} };
  for (const [namn, hamta, falt, formular] of [
    ['mål', () => knapp(rad('Resa'), 'edit'), 'goal-name', 'goal'],
    ['+ Sätt in', () => knapp(rad('Resa'), 'goal-deposit'), 'deposit-amount', 'deposit'],
    ['insättning', () => knapp(insattningar('Bil').children[0], 'edit'), 'deposit-amount', 'deposit']
  ]) {
    const oppnare = hamta();
    if (namn === 'insättning') { vaxel('Bil').utlos('click'); }
    krav(await efterat(() => oppnare.utlos('click')), till(falt), namn);
    krav(await efterat(() => dom.falt(`${formular}-cancel`).utlos('click')), [[oppnare, 'GET']], `Avbryt, ${namn}`);
    if (namn !== '+ Sätt in') {
      oppnare.utlos('click');
      krav(await efterat(() => skicka(`${formular}-form`)), till('add-goal', 'PUT'), `sparat, ${namn}`);
    }
  }

  lage.svar = { status: 204 };
  for (const [hamta, mal] of [[() => rad('Bil'), 'add-goal'], [() => insattningar('Resa').children[0], 'add-goal'], [takrad, 'add-budget']]) {
    const raden = hamta();
    const taBort = knapp(raden, 'remove');
    const bekrafta = () => knapp(ruta(raden), 'danger confirm-remove').utlos('click');
    const oppnad = await efterat(() => taBort.utlos('click'));
    const avbryt = knapp(ruta(raden), 'secondary confirm-cancel');
    krav(oppnad, [[avbryt, 'GET']], 'frågan');
    krav(await efterat(() => avbryt.utlos('click')), [[taBort, 'GET']], 'Avbryt i frågan');
    taBort.utlos('click');
    // Den som har gått vidare medan borttagningen väntar störs inte.
    krav(await efterat(() => { bekrafta(); dom.falt('month-next').focus(); }), till('month-next', 'DELETE'), 'gått vidare');
    dom.document.body.fokus = dom.document.body;
    krav(await efterat(bekrafta), till(mal, 'DELETE'), 'borttaget');
  }

  dom.falt('add-goal').utlos('click');
  knapp(rad('Resa'), 'goal-deposit').utlos('click');
  const vidUtloggning = (await efterat(() => dom.falt('log-out').utlos('click'))).map(([element]) => element);
  assert.equal(dom.falt('login-view').hidden, false);
  assert.deepEqual(['add-goal', 'add-budget', 'goal-name', 'deposit-amount'].filter((id) => vidUtloggning.includes(dom.falt(id))), []);
});

test('(KN9) listan är stängd och knapparna heter Spara när någon loggar in igen', async (t) => {
  const { dom, insattningar, rad, vaxel } = await startaMalen(t);
  vaxel('Resa').utlos('click');
  knapp(rad('Resa'), 'edit').utlos('click');
  knapp(insattningar('Resa').children[0], 'edit').utlos('click');
  await loggaUtOchIn(dom);
  assert.deepEqual([insattningar('Resa').hidden, vaxel('Resa').getAttribute('aria-expanded')], [true, 'false']);
  assert.deepEqual(['goal-submit', 'deposit-submit'].map((id) => dom.falt(id).textContent), ['Spara', 'Spara']);
});

// Etapp 2, paket 2.3 (ARKITEKTUR.md): formulärens rubriker, plats och fokus, och tomma lägen.
const FOKUSPOSTER = Object.freeze([
  post('a1111111-1111-4111-8111-111111111111', 'income', 'Lön', 3000000, 'salary'),
  post('a2222222-2222-4222-8222-222222222222', 'expense', 'Bio', 25000, 'groceries'),
  mallpost()
]);
const radenMed = (dom, namn) => ['income', 'expense'].flatMap((slag) => dom.poster(slag))
  .find((rad) => celltext(rad, 'item-name') === namn);

function klicka(element) {
  assert.equal(element.utlos('click'), true);
  return element;
}

function valjMall(dom, val) {
  klicka(knapp(radenMed(dom, 'Hyra'), 'edit'));
  return klicka(knapp(fragan(radenMed(dom, 'Hyra')), val));
}

// Varje sätt att öppna ett formulär: hur, fältet som får fokus, reservknappen, formuläret,
// statusen för en lyckad sparning och rubriken.
const OPPNINGAR = Object.freeze({
  ...Object.fromEntries([
    ['add-income', 'Ny inkomst i september'], ['add-fixed', 'Ny fast kostnad i september'],
    ['add-variable', 'Ny utgift i september'], ['add-savings', 'Nytt sparande i september'],
    ['add-bill', 'Ny räkning i september']
  ].map(([id, rubrik]) => [id, { oppna: (dom) => klicka(dom.falt(id)), falt: 'item-name', reserv: id, formular: 'item-form', status: 201, rubrik }])),
  'Ändra en inkomst': {
    oppna: (dom) => klicka(knapp(radenMed(dom, 'Lön'), 'edit')), falt: 'item-name', reserv: 'add-income', formular: 'item-form', status: 200, rubrik: 'Ändra post'
  },
  'Ändra en rörlig utgift': {
    oppna: (dom) => klicka(knapp(radenMed(dom, 'Bio'), 'edit')), falt: 'item-name', reserv: 'add-variable', formular: 'item-form', status: 200, rubrik: 'Ändra post'
  },
  'Bara månaden': {
    oppna: (dom) => valjMall(dom, 'scope-month'), falt: 'item-amount', reserv: 'add-fixed', formular: 'item-form', status: 200, rubrik: 'Ändra post'
  },
  'Från och med månaden': {
    oppna: (dom) => valjMall(dom, 'scope-forward'), falt: 'item-name', reserv: 'add-fixed', formular: 'item-form', status: 200, rubrik: 'Ändra post'
  },
  'add-budget': { oppna: (dom) => klicka(dom.falt('add-budget')), falt: 'budget-category', reserv: 'add-budget', formular: 'budget-form', status: 200 },
  'add-goal': { oppna: (dom) => klicka(dom.falt('add-goal')), falt: 'goal-name', reserv: 'add-goal', formular: 'goal-form', status: 201 },
  '+ Sätt in': {
    oppna: (dom) => klicka(knapp(sparmalsrader(dom)[0], 'goal-deposit')), falt: 'deposit-amount', reserv: 'add-goal', formular: 'deposit-form', status: 201
  },
  'Ändra ett sparmål': {
    oppna: (dom) => klicka(knapp(sparmalsrader(dom)[1], 'edit')), falt: 'goal-name', reserv: 'add-goal', formular: 'goal-form', status: 200
  },
  'Ändra en insättning': {
    oppna: (dom) => {
      const raden = sparmalsrader(dom)[1];
      const lista = raden.children.find(({ className }) => className === 'goal-deposits');
      if (lista.hidden) { klicka(knapp(raden, 'secondary goal-toggle')); }
      return klicka(knapp(lista.children[0], 'edit'));
    },
    falt: 'deposit-amount', reserv: 'add-goal', formular: 'deposit-form', status: 200
  }
});
const SPARKNAPP = Object.freeze({ 'item-form': 'item-submit', 'budget-form': 'budget-submit', 'goal-form': 'goal-submit', 'deposit-form': 'deposit-submit' });
const AVBRYT = Object.freeze({ 'item-form': 'item-cancel', 'budget-form': 'budget-cancel', 'goal-form': 'goal-cancel', 'deposit-form': 'deposit-cancel' });

// Jämför utan assert.equal på elementen: ett fel skulle annars skriva ut hela sidan.
function kravFokus(fokus, element) {
  const { id, className, tagName } = fokus();
  assert.equal(fokus() === element, true, `fokus är på ${id || className || tagName}`);
}

// Med hallHamtningar hålls varje hämtning av månaden och sparmålen efter den första, och
// varje anrop som sparar väntar på testet.
async function startaFokus(t, { hallHamtningar = false } = {}) {
  const forst = (svar) => {
    let antal = 0;
    return () => {
      antal += 1;
      return hallHamtningar && antal > 1 ? null : svar;
    };
  };
  const sida = await starta(t, planInloggad(
    forst(manadssvar(FOKUSPOSTER, NOLLOR, BUDGETRADER)),
    (anropet) => (anropet.url === '/api/auth/logga-ut' ? { status: 204 } : null),
    () => RAKNINGAR_TOM,
    forst(sparmalssvar([INSATTNINGSMAL, BILMAL]))
  ));
  await flush();
  const { dom } = sida;
  return {
    ...sida,
    fokus: () => dom.document.activeElement,
    skicka: async (formular) => {
      dom.falt(formular).utlos('submit', { preventDefault() {} });
      await flush();
      const sparandet = sida.anrop.at(-1);
      assert.notEqual(sparandet.method, 'GET', 'inget anrop sparar');
      return sparandet;
    }
  };
}

for (const [namn, { oppna, falt, reserv, formular, status, rubrik }] of Object.entries(OPPNINGAR)) {
  test(`(E2-14) ${namn}: fältet får fokus i klicket, också när formuläret öppnas igen`, async (t) => {
    const { dom, fokus } = await startaFokus(t);
    oppna(dom);
    kravFokus(fokus, dom.falt(falt));
    dom.falt('month-next').focus();
    oppna(dom);
    kravFokus(fokus, dom.falt(falt));
  });

  if (rubrik !== undefined) {
    test(`(E2-13) ${namn}: formulärets rubrik, också efter ett annat sätt att öppna det`, async (t) => {
      const { dom } = await startaFokus(t);
      oppna(dom);
      assert.equal(dom.falt('item-form-title').textContent, rubrik);
      klicka(dom.falt(reserv === 'add-income' ? 'add-savings' : 'add-income'));
      assert.notEqual(dom.falt('item-form-title').textContent, rubrik);
      oppna(dom);
      assert.equal(dom.falt('item-form-title').textContent, rubrik);
    });
  }

  test(`(E2-15) ${namn}: Avbryt lämnar tillbaka fokus till knappen, eller till reservknappen när raden är ombyggd`, async (t) => {
    const { dom, fokus } = await startaFokus(t);
    const oppnare = oppna(dom);
    klicka(dom.falt(AVBRYT[formular]));
    kravFokus(fokus, oppnare);

    oppna(dom);
    for (const id of [...CATEGORY_TYPES.map((typ) => `cards-${typ}`), 'goal-list']) {
      dom.falt(id).replaceChildren();
    }
    klicka(dom.falt(AVBRYT[formular]));
    kravFokus(fokus, dom.falt(reserv));
  });

  for (const [plats, stall] of [['i fältet', falt], ['på Spara', SPARKNAPP[formular]]]) {
    test(`(E2-15) ${namn}: sparat med fokus ${plats} ger + Ny fokus före omhämtningen`, async (t) => {
      const { dom, fokus, skicka, anrop } = await startaFokus(t, { hallHamtningar: true });
      oppna(dom);
      dom.falt(stall).focus();
      const sparandet = await skicka(formular);
      sparandet.svara({ status, json: {} });
      await flush();
      assert.equal(anrop.at(-1).method, 'GET', 'omhämtningen har inte börjat');
      kravFokus(fokus, dom.falt(reserv));
    });
  }

  test(`(E2-15) ${namn}: den som har gått vidare när svaret kommer behåller sitt fokus`, async (t) => {
    const { dom, fokus, skicka } = await startaFokus(t);
    oppna(dom);
    const sparandet = await skicka(formular);
    dom.falt('month-next').focus();
    sparandet.svara({ status, json: {} });
    await flush();
    kravFokus(fokus, dom.falt('month-next'));
  });

  test(`(E2-15) ${namn}: den som har gjort något annat medan svaret väntar får inget nytt fokus`, async (t) => {
    const gor = Object.fromEntries(['pointerdown', 'keydown', 'wheel', 'touchmove'].map((typ) => [typ, () => window.utlos(typ)]));
    for (const [vad, handling] of Object.entries({ ...gor, månadsbyte: (dom) => klicka(dom.falt('month-next')) })) {
      await t.test(vad, async (t2) => {
        const { dom, skicka } = await startaFokus(t2);
        oppna(dom);
        // Det som sker före sparningen räknas inte.
        window.utlos('pointerdown');
        const sparandet = await skicka(formular);
        const fore = dom.falt(reserv).fokusanrop;
        handling(dom);
        sparandet.svara({ status, json: {} });
        await flush();
        assert.equal(dom.falt(formular === 'item-form' ? 'item-form-card' : formular).hidden, true, 'formuläret stängdes inte');
        assert.equal(dom.falt(reserv).fokusanrop, fore, 'fokus flyttades');
      });
    }
  });

  test(`(E2-15) ${namn}: ett fel, ett månadsbyte och en utloggning flyttar inte fokus`, async (t) => {
    const { dom, fokus, skicka } = await startaFokus(t);
    const flyttar = () => dom.ids.filter((id) => id !== 'login-email').map((id) => dom.falt(id).fokusanrop);
    oppna(dom);
    const fore = flyttar();
    for (const svaret of [{ status: 400, json: { error: 'Fel.' } }, { status: 500, json: { error: 'Fel.' } }, null]) {
      const sparandet = await skicka(formular);
      if (svaret === null) {
        sparandet.kasta(new TypeError('Failed to fetch'));
      } else {
        sparandet.svara(svaret);
      }
      await flush();
      kravFokus(fokus, dom.falt(falt));
    }
    klicka(dom.falt('month-next'));
    await flush();
    assert.deepEqual(flyttar(), fore);
    klicka(dom.falt('log-out'));
    await flush();
    assert.equal(dom.falt('login-view').hidden, false);
    assert.deepEqual(flyttar(), fore);
    assert.equal([dom.document.body, dom.falt('login-email')].includes(fokus()), true);
  });
}

test('(E2-15) fokus går till knappen som användes senast, inte till den första', async (t) => {
  const { dom, fokus, skicka } = await startaFokus(t);
  for (const id of ['add-income', 'add-variable']) {
    klicka(dom.falt(id));
    const sparandet = await skicka('item-form');
    sparandet.svara({ status: 201, json: {} });
    await flush();
    kravFokus(fokus, dom.falt(id));
  }
  for (const rad of sparmalsrader(dom)) {
    const sattInKnapp = klicka(knapp(rad, 'goal-deposit'));
    klicka(dom.falt('deposit-cancel'));
    kravFokus(fokus, sattInKnapp);
  }
});

// Varje borttagning som flyttar fokus: raden med frågan, knappen som sedan får fokus och anropet.
const BORTTAGNINGAR = Object.freeze({
  budgettaket: [(dom) => budgetrader(dom)[0], 'add-budget', /^\/api\/budget\//],
  'sparmålet': [(dom) => sparmalsrader(dom)[0], 'add-goal', /^\/api\/sparmal\//],
  'insättningen': [
    (dom) => sparmalsrader(dom)[1].children.find(({ className }) => className === 'goal-deposits').children[0],
    'add-goal', /^\/api\/insattningar\//
  ]
});

for (const [namn, [raden, reserv, vagen]] of Object.entries(BORTTAGNINGAR)) {
  test(`(E2-15) ${namn} borttaget flyttar fokus bara om användaren inte har gjort något annat`, async (t) => {
    for (const handling of ['inget', 'pointerdown', 'keydown', 'wheel', 'touchmove']) {
      await t.test(handling, async (t2) => {
        const { dom, anrop } = await startaFokus(t2);
        const rad = raden(dom);
        klicka(knapp(rad, 'remove'));
        klicka(knapp(fragan(rad), 'danger confirm-remove'));
        await flush();
        const borttagningen = anrop.at(-1);
        assert.equal(borttagningen.method, 'DELETE');
        assert.match(borttagningen.url, vagen);
        const fore = dom.falt(reserv).fokusanrop;
        if (handling !== 'inget') { window.utlos(handling); }
        borttagningen.svara({ status: 204 });
        await flush();
        assert.equal(dom.falt(reserv).fokusanrop, handling === 'inget' ? fore + 1 : fore);
      });
    }
  });
}

test('(E2-22) det andra klicket i ett dubbelklick öppnar inget formulär och ingen fråga', async (t) => {
  const KNAPPAR = {
    ...Object.fromEntries([...CATEGORY_TYPES.map((typ) => `add-${typ}`), 'add-bill'].map((id) => [id, ['item-form-card', (dom) => dom.falt(id)]])),
    'add-budget': ['budget-form', (dom) => dom.falt('add-budget')],
    'add-goal': ['goal-form', (dom) => dom.falt('add-goal')],
    'Ändra en post': ['item-form-card', (dom) => knapp(radenMed(dom, 'Bio'), 'edit')],
    'Ändra ett mål': ['goal-form', (dom) => knapp(sparmalsrader(dom)[1], 'edit')],
    '+ Sätt in': ['deposit-form', (dom) => knapp(sparmalsrader(dom)[0], 'goal-deposit')]
  };
  for (const [namn, [kort, hitta]] of Object.entries(KNAPPAR)) {
    await t.test(namn, async (t2) => {
      const { dom } = await startaFokus(t2);
      for (const [detail, dolt] of [[2, true], [3, true], [1, false]]) {
        hitta(dom).utlos('click', { detail });
        assert.equal(dom.falt(kort).hidden, dolt, String(detail));
      }
      dom.falt(kort).hidden = true;
      hitta(dom).utlos('click', { detail: 0 });
      assert.equal(dom.falt(kort).hidden, false, 'tangentbordet');
    });
  }
  await t.test('Ta bort', async (t2) => {
    const { dom, anrop } = await startaFokus(t2);
    const fore = anrop.length;
    knapp(radenMed(dom, 'Bio'), 'remove').utlos('click', { detail: 2 });
    const rad = sparmalsrader(dom)[0];
    knapp(rad, 'remove').utlos('click', { detail: 2 });
    assert.deepEqual([anrop.length, fragan(rad).hidden], [fore, true]);
    knapp(rad, 'remove').utlos('click', { detail: 1 });
    assert.equal(fragan(rad).hidden, false);
  });
});

test('(E2-24) rubriken säger månaden en ny post sparas i, också efter ett månadsbyte', async (t) => {
  const { dom } = await startaFokus(t);
  const rubriken = () => dom.falt('item-form-title').textContent;
  const andra = (id, egenskaper) => {
    Object.assign(dom.falt(id), egenskaper);
    dom.falt(id).utlos(id === 'item-occurred-on' ? 'input' : 'change');
  };
  klicka(dom.falt('add-variable'));
  klicka(dom.falt('month-next'));
  assert.equal(rubriken(), 'Ny utgift i oktober');
  andra('item-occurred-on', { value: '2027-03-05' });
  assert.equal(rubriken(), 'Ny utgift i oktober');
  // En räkning som gäller en gång sparas i månaden den förfaller.
  andra('item-is-bill', { checked: true });
  assert.equal(rubriken(), 'Ny utgift i mars');
  andra('item-occurred-on', { value: '2027-04-05' });
  assert.equal(rubriken(), 'Ny utgift i april');
  andra('item-recurring', { checked: true });
  assert.equal(rubriken(), 'Ny utgift i oktober');
  await flush();
  klicka(knapp(radenMed(dom, 'Bio'), 'edit'));
  klicka(dom.falt('month-prev'));
  assert.equal(rubriken(), 'Ändra post');
});

test('(E2-23) ett långt belopp i summeringskorten är märkt, i båda vyerna', async (t) => {
  const TOTALER = { incomeOre: 99999999, expenseOre: 100000000, savingOre: 0, leftOre: -99999999 };
  const { dom } = await starta(t, planInloggad(() => manadssvar([], TOTALER)));
  assert.deepEqual(
    ['total-income', 'total-expense', 'total-saving', 'total-left'].map((id) => [dom.falt(id).textContent.length, dom.falt(id).getAttribute('data-long')]),
    [[13, 'false'], [15, 'true'], [7, 'false'], [14, 'true']]
  );
});

test('(E2-15) Avbryt ger reservknappen fokus när valknappen har dolts av en annan rads fråga', async (t) => {
  const { dom, fokus } = await startaFokus(t);
  const valet = valjMall(dom, 'scope-month');
  fragan(radenMed(dom, 'Hyra')).hidden = true;
  klicka(dom.falt('item-cancel'));
  assert.equal(valet.isConnected, true);
  kravFokus(fokus, dom.falt('add-fixed'));
});

test('(E2-13) index.html har rubriken först i formulärets kort och knappens nya text', async () => {
  const rader = await indexrader();
  blocketStar(rader, [
    '<section class="card" id="item-form-card" hidden>',
    '<h3 id="item-form-title"></h3>',
    '<form id="item-form" aria-labelledby="item-form-title" novalidate>'
  ]);
  for (const [id, text] of [
    ...CATEGORY_TYPES.map((typ) => [`add-${typ}`, KNAPPTEXTER[typ]]),
    ['add-bill', '+ Ny räkning'], ['add-budget', '+ Nytt budgettak'], ['add-goal', '+ Nytt sparmål']
  ]) {
    assert.equal(rader.includes(`<button type="button" class="add" id="${id}">${text}</button>`), true, id);
  }
});

const TOMT_BUDGETKORT = 'Inget budgettak i september ännu - lägg till ditt första.';
const TOMT_SPARMALSKORT = 'Inga sparmål ännu - lägg till ditt första.';

test('(E2-16) budgetens tomtext följer listan och töms medan en ny månad hämtas', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(ikoordning([
    manadssvar([]), manadssvar([], NOLLOR, BUDGETRADER), manadssvar([]), null
  ])));
  const text = () => dom.falt('budget-empty').textContent;
  const bytManad = async (id) => {
    klicka(dom.falt(id));
    await flush();
  };
  assert.equal(text(), TOMT_BUDGETKORT);
  await bytManad('month-next');
  assert.equal(text(), '');
  await bytManad('month-prev');
  assert.equal(text(), TOMT_BUDGETKORT);
  await bytManad('month-next');
  assert.equal(text(), '');
  halletAnrop(anrop, 'GET', OKTOBERVAG).svara({ status: 500, json: { error: 'Fel.' } });
  await flush();
  assert.equal(text(), '');
});

test('(E2-16) budgetens tomtext har den visade månadens namn', async (t) => {
  const { dom } = await starta(t, planInloggad(() => manadssvar([])));
  klicka(dom.falt('month-next'));
  await flush();
  assert.equal(dom.falt('budget-empty').textContent, 'Inget budgettak i oktober ännu - lägg till ditt första.');
});

test('(E2-16) budgetens tomtext försvinner när det första taket är sparat', async (t) => {
  const { dom } = await starta(t, planInloggad(
    ikoordning([manadssvar([]), manadssvar([], NOLLOR, BUDGETRADER)]),
    () => ({ status: 200, json: { budgets: BUDGETRADER } })
  ));
  assert.equal(dom.falt('budget-empty').textContent, TOMT_BUDGETKORT);
  klicka(dom.falt('add-budget'));
  skickaBudgetformularet(dom);
  await flush();
  assert.equal(dom.falt('budget-empty').textContent, '');
});

test('(E2-16) sparmålens tomtext skrivs när svaret har kommit och försvinner efter det första målet', async (t) => {
  const { dom, anrop } = await starta(t, planInloggad(
    () => manadssvar([]),
    () => ({ status: 201, json: {} }),
    () => RAKNINGAR_TOM,
    ikoordning([null, sparmalssvar([INSATTNINGSMAL])])
  ));
  await flush();
  assert.equal(dom.falt('goal-empty').textContent, '', 'före svaret');
  halletAnrop(anrop, 'GET', SPARMALSVAG_PREFIX).svara(SPARMAL_TOM);
  await flush();
  assert.equal(dom.falt('goal-empty').textContent, TOMT_SPARMALSKORT);
  klicka(dom.falt('add-goal'));
  dom.falt('goal-form').utlos('submit', { preventDefault() {} });
  await flush();
  assert.equal(dom.falt('goal-empty').textContent, '');
});

test('(E2-16) sparmålens tomtext skrivs inte vid ett fel', async (t) => {
  const { dom } = await starta(t, planInloggad(
    () => manadssvar([]), () => null, () => RAKNINGAR_TOM, () => ({ status: 500, json: { error: 'Fel.' } })
  ));
  await flush();
  assert.equal(dom.falt('goal-empty').textContent, '');
});

test('(E2-16) båda tomtexterna är borta efter en utloggning', async (t) => {
  const { dom } = await starta(t, planTvaKonton(null));
  await flush();
  assert.deepEqual([dom.falt('budget-empty').textContent, dom.falt('goal-empty').textContent], [TOMT_BUDGETKORT, TOMT_SPARMALSKORT]);
  klicka(dom.falt('log-out'));
  await flush();
  assert.deepEqual([dom.falt('budget-empty').textContent, dom.falt('goal-empty').textContent], ['', '']);
});

// (MA2) stycket om när målet nås (ARKITEKTUR.md, "5.3 Sparmål med beräknad månad").
const FOR_FA = 'När du har satt in pengar i två olika månader det senaste halvåret räknar vi ut när målet nås.';

test('(MA2) målraden visar månaden målet nås i varje läge, och inget stycke när det är nått', async (t) => {
  const belopp = (id, amountOre, madeOn) => ({ id, amountOre, madeOn });
  const mal = (id, name, savedOre, deposits, ovrigt = {}) => (
    { ...PENSION, id, name, targetOre: 1000000, savedOre, leftOre: 1000000 - savedOre, ...ovrigt, ...(deposits === null ? {} : { deposits }) }
  );
  const TVA = [belopp('i1', 100000, '2026-08-03'), belopp('i2', 100000, '2026-09-03')];
  const STILLA = [...TVA, belopp('i3', -200000, '2026-09-04')];
  const lage = {
    goals: [
      mal('g1', 'I takt', 200000, TVA),
      mal('g2', 'Sent', 200000, TVA, { targetDate: '2027-04-30' }),
      mal('g3', 'Få', 100000, [TVA[0]]),
      mal('g4', 'Saknas', 100000, null),
      mal('g5', 'Stilla', 1, STILLA),
      mal('g6', 'Långt', 2, [belopp('i1', 1, '2026-08-03'), belopp('i2', 1, '2026-09-03')]),
      mal('g7', 'Nått', 1000000, TVA, { status: 'klart' })
    ]
  };
  const { dom } = await starta(t, planInloggad(
    () => manadssvar([]), () => ({ status: 201, json: {} }), () => RAKNINGAR_TOM, () => sparmalssvar(lage.goals)
  ));
  await flush();
  const stycken = () => Object.fromEntries(sparmalsrader(dom).map((rad) => [
    celltext(rad, 'goal-name'), rad.children.filter(({ className }) => className === 'goal-forecast').map(({ textContent }) => textContent)
  ]));
  const I_TAKT = 'I din takt, 1\u00a0000,00\u00a0kr i månaden, når du målet i maj 2027.';
  assert.deepEqual(stycken(), {
    'I takt': [I_TAKT],
    Sent: [`${I_TAKT} Det är efter ditt slutdatum.`],
    Få: [FOR_FA],
    Saknas: [FOR_FA],
    Stilla: ['Med takten det senaste halvåret nås inte målet.'],
    Långt: ['Med takten det senaste halvåret tar det mer än 100 år att nå målet.'],
    Nått: []
  });
  const klasser = sparmalsrader(dom)[0].children.map(({ className }) => className);
  assert.deepEqual(klasser.slice(klasser.indexOf('goal-note'), klasser.indexOf('goal-note') + 3), ['goal-note', 'goal-forecast', 'goal-deposit']);

  // En ny insättning hämtar om målen, och stycket räknas om.
  lage.goals = [mal('g3', 'Få', 200000, TVA)];
  await sattIn(dom);
  assert.deepEqual(stycken(), { Få: [I_TAKT] });
});

// (KN11) ett svar rör bara den öppning av formuläret som skickades (ARKITEKTUR.md, "Etapp 5",
// "Öppningar av formulären"). forsta och andra öppnar och fyller i.
const fyll = (dom, varden) => {
  for (const [id, varde] of Object.entries(varden)) {
    dom.falt(id).value = varde;
  }
};
const FORMULARSKYDD = Object.freeze({
  'en post': {
    form: 'item-form', kort: 'item-form-card', fel: 'item-form-error', spara: 'item-submit', status: 201, falt: 'item-name', hamtar: MANADSVAG, vad: 'Ett i september',
    forsta: (dom) => { klicka(dom.falt('add-variable')); fyllFormularet(dom, { name: 'Ett', amountSek: '10', category: 'groceries' }); },
    andra: (dom) => { klicka(dom.falt('add-income')); fyllFormularet(dom, { name: 'Två', amountSek: '20', category: 'salary' }); }
  },
  'ett sparmål': {
    form: 'goal-form', kort: 'goal-form', fel: 'goal-form-error', spara: 'goal-submit', status: 201, falt: 'goal-name', hamtar: SPARMALSVAG, vad: 'Ett',
    forsta: (dom) => { klicka(dom.falt('add-goal')); fyll(dom, { 'goal-name': 'Ett', 'goal-target': '10' }); },
    andra: (dom) => { klicka(knapp(sparmalsrader(dom)[1], 'edit')); fyll(dom, { 'goal-name': 'Två' }); }
  },
  'en insättning': {
    form: 'deposit-form', kort: 'deposit-form', fel: 'deposit-form-error', spara: 'deposit-submit', status: 201, falt: 'deposit-amount', hamtar: MANADSVAG, vad: 'Insättningen i september',
    forsta: (dom) => { klicka(knapp(sparmalsrader(dom)[0], 'goal-deposit')); fyll(dom, { 'deposit-amount': '1', 'deposit-date': FRYST_IDAG }); },
    andra: (dom) => {
      const lista = sparmalsrader(dom)[1].children.find(({ className }) => className === 'goal-deposits');
      klicka(knapp(lista.children[0], 'edit'));
      fyll(dom, { 'deposit-amount': 'Två' });
    }
  },
  'ett tak': {
    form: 'budget-form', kort: 'budget-form', fel: 'budget-form-error', spara: 'budget-submit', status: 200, falt: 'budget-amount', hamtar: MANADSVAG, vad: 'Taket för Mat & dagligvaror i september',
    forsta: (dom) => { klicka(dom.falt('add-budget')); fyll(dom, { 'budget-category': 'groceries', 'budget-amount': '1' }); },
    andra: (dom) => { klicka(dom.falt('add-budget')); fyll(dom, { 'budget-category': 'home', 'budget-amount': 'Två' }); }
  }
});

for (const [namn, { form, kort, fel, spara, status, falt, hamtar, vad, forsta, andra }] of Object.entries(FORMULARSKYDD)) {
  for (const [utfall, svaret, feltext, hamtas] of [
    ['lyckat', { status, json: {} }, '', true],
    ['500', { status: 500, json: { error: 'Trasigt.' } }, `${vad} sparades inte: Trasigt.`, false],
    ['avvisat', null, `${vad} sparades inte: ${GENERAL_ERROR}`, false],
    ['422', { status: 422, json: { error: REDAN_SPARAT } }, `${vad}: ${REDAN_SPARAT}`, true]
  ].filter(([utfallet]) => utfallet !== '422' || form !== 'budget-form')) {
    test(`(KN11) ${namn}: ett ${utfall} svar på en tidigare sparning rör inte formuläret som är öppet nu`, async (t) => {
      const { dom, anrop } = await startaFokus(t);
      const skickade = () => anrop.filter(({ method }) => method !== 'GET');
      const skickaIn = async () => {
        dom.falt(form).utlos('submit', { preventDefault() {} });
        await flush();
      };
      const oppet = () => [dom.falt(kort).hidden, dom.falt(fel).textContent, dom.falt(falt).value, dom.falt(spara).disabled];

      forsta(dom);
      await skickaIn();
      await skickaIn();
      assert.equal(skickade().length, 1, 'dubbelklicket skickade två');
      assert.equal(dom.falt(spara).disabled, true);
      andra(dom);
      dom.falt(falt).focus();
      assert.deepEqual(oppet(), [false, '', 'Två', false]);

      const fore = anrop.length;
      const [ett] = skickade();
      if (svaret === null) { ett.kasta(new TypeError('Failed to fetch')); } else { ett.svara(svaret); }
      await flush();
      assert.deepEqual(oppet(), [false, '', 'Två', false]);
      kravFokus(() => dom.document.activeElement, dom.falt(falt));
      assert.equal(dom.falt('month-error').textContent, feltext);
      assert.equal(anrop.slice(fore).some(({ url }) => url === hamtar), hamtas, 'omhämtningen');

      await skickaIn();
      assert.equal(skickade().length, 2, 'det öppna formuläret gick inte att skicka');
      const idn = skickade().map(({ headers }) => headers['X-Save-Id']).filter((id) => id !== undefined);
      assert.equal(new Set(idn).size, idn.length);
      skickade()[1].svara({ status: skickade()[1].method === 'POST' ? 201 : 200, json: {} });
      await flush();
      assert.equal(dom.falt(kort).hidden, true);
    });
  }

  test(`(KN11) ${namn}: det nya formuläret går att skicka medan det förra väntar, och ett stängt öppnas inte`, async (t) => {
    const { dom, anrop } = await startaFokus(t);
    const skickade = () => anrop.filter(({ method }) => method !== 'GET');
    const skickaIn = async () => {
      dom.falt(form).utlos('submit', { preventDefault() {} });
      await flush();
    };
    forsta(dom);
    await skickaIn();
    andra(dom);
    await skickaIn();
    assert.equal(skickade().length, 2);
    skickade()[0].svara({ status, json: {} });
    await flush();
    await skickaIn();
    assert.deepEqual([skickade().length, dom.falt(spara).disabled, dom.falt(kort).hidden], [2, true, false], 'det första svaret släppte spärren');
    klicka(dom.falt(AVBRYT[form]));
    skickade()[1].svara({ status: 500, json: { error: 'Trasigt.' } });
    await flush();
    assert.deepEqual([dom.falt(kort).hidden, dom.falt(fel).textContent, dom.falt('month-error').textContent], [true, '', `${vad.replace('Ett', 'Två').replace('Mat & dagligvaror', 'Hem & inredning')} sparades inte: Trasigt.`]);
  });
}

// (KN12) felen från sparningar och hämtningar töms var för sig, och ett halvt datum skickas inte.
for (const [namn, { form, status, vad, forsta, andra }] of Object.entries(FORMULARSKYDD)) {
  test(`(KN12) ${namn}: felet från en sparning står kvar när nästa sparning lyckas och allt hämtas om`, async (t) => {
    const { dom, anrop } = await startaFokus(t);
    const skickade = () => anrop.filter(({ method }) => method !== 'GET');
    const skickaIn = async () => {
      dom.falt(form).utlos('submit', { preventDefault() {} });
      await flush();
    };
    const felet = () => dom.falt('month-error').textContent;
    const FEL = `${vad} sparades inte: Trasigt.`;
    forsta(dom);
    await skickaIn();
    andra(dom);
    await skickaIn();
    skickade()[0].svara({ status: 500, json: { error: 'Trasigt.' } });
    await flush();
    const fore = anrop.length;
    skickade()[1].svara({ status: skickade()[1].method === 'POST' ? 201 : 200, json: {} });
    await flush();
    assert.notEqual(anrop.length, fore, 'listorna hämtades inte om');
    assert.equal(felet(), FEL);

    // Nästa formulär som skickas tömmer det.
    forsta(dom);
    assert.equal(felet(), FEL);
    await skickaIn();
    assert.equal(felet(), '');
    skickade()[2].svara({ status, json: {} });
    await flush();
  });
}

test('(KN12) ett sparfel töms av ett månadsbyte och av varje annan vy', async (t) => {
  for (const id of ['month-next', 'show-overview', 'show-account', 'show-settings', 'show-calc', 'show-calendar', 'show-contracts']) {
    await t.test(id, async (t2) => {
      const { dom, anrop } = await startaFokus(t2);
      FORMULARSKYDD['en post'].forsta(dom);
      dom.falt('item-form').utlos('submit', { preventDefault() {} });
      await flush();
      klicka(dom.falt('item-cancel'));
      anrop.find(({ method }) => method === 'POST').svara({ status: 500, json: { error: 'Trasigt.' } });
      await flush();
      assert.equal(dom.falt('month-error').textContent, 'Ett i september sparades inte: Trasigt.');
      klicka(dom.falt(id));
      await flush();
      assert.equal(dom.falt('month-error').textContent.includes('Trasigt.'), false);
    });
  }
});

test('(KN12) två sparfel och ett hämtningsfel visas på var sin rad, och hämtningen tömmer bara sitt eget', async (t) => {
  let sparmalen = { status: 500, json: { error: 'Sparmålen gick inte att läsa.' } };
  const { dom, anrop } = await starta(t, (anropet) => {
    if (anropet.url === '/api/mig') { return MIG_200; }
    if (anropet.method !== 'GET') { return null; }
    if (anropet.url.startsWith('/api/manad/')) { return manadssvar([]); }
    if (anropet.url === SPARMALSVAG) { return sparmalen; }
    return anropet.url === RAKNINGSVAG ? rakningssvar([], []) : rapportsvar([]);
  });
  const felet = () => dom.falt('month-error').textContent;
  assert.equal(felet(), 'Sparmålen gick inte att läsa.');
  for (const name of ['Hyra', '']) {
    klicka(dom.falt('add-variable'));
    fyllFormularet(dom, { name, amountSek: '1', category: 'groceries' });
    dom.falt('item-form').utlos('submit', { preventDefault() {} });
    await flush();
    klicka(dom.falt('item-cancel'));
  }
  const poster = anrop.filter(({ method }) => method === 'POST');
  poster[0].svara({ status: 500, json: { error: 'Trasigt.' } });
  await flush();
  poster[1].kasta(new TypeError('Failed to fetch'));
  await flush();
  const SPARFEL = `Hyra i september sparades inte: Trasigt.\nPosten i september sparades inte: ${GENERAL_ERROR}`;
  assert.equal(felet(), `${SPARFEL}\nSparmålen gick inte att läsa.`);

  sparmalen = sparmalssvar([]);
  klicka(dom.falt('add-goal'));
  fyll(dom, { 'goal-name': 'Resa', 'goal-target': '10' });
  dom.falt('goal-form').utlos('submit', { preventDefault() {} });
  await flush();
  assert.equal(felet(), 'Sparmålen gick inte att läsa.', 'hämtningsfelet hör till hämtningen');
  anrop.at(-1).svara({ status: 201, json: {} });
  await flush();
  assert.equal(felet(), '');
});

test('(KN12) kategorierna: sparfelet står kvar efter en lyckad sparning och efter Dölj, tills nästa formulär skickas', async (t) => {
  const { dom, anrop } = await oppnaInstallningar(t, { listor: () => listsvar() });
  const skickaNy = async (grupp, namnet) => {
    klicka(grupperna(dom)[grupp].children.at(-1));
    const [form] = formularen(dom);
    faltet(form, 'name').control.value = namnet;
    skicka(form);
    await flush();
  };
  const skickade = () => anrop.filter(({ method }) => method !== 'GET');
  const felet = () => dom.falt('category-settings-error').textContent;
  await skickaNy(1, 'Ett');
  await skickaNy(2, 'Två');
  skickade()[0].svara({ status: 500, json: { error: 'Trasigt.' } });
  await flush();
  skickade()[1].svara({ status: 201, json: {} });
  await flush();
  assert.equal(felet(), 'Ett sparades inte: Trasigt.');
  klicka(knappIRaden(radenFor(dom, 'Mobil'), 'category-toggle'));
  await flush();
  assert.equal(felet(), 'Ett sparades inte: Trasigt.');
  await skickaNy(1, 'Tre');
  assert.equal(felet(), '');
});

test('(KN12) ett halvt ifyllt datum skickas inte, visar sin text och får fokus', async (t) => {
  const TEXT = 'Skriv hela datumet eller töm fältet.';
  for (const [form, datum, fel, oppna] of [
    ['item-form', 'item-binding-until', 'error-bindingUntil', (dom) => {
      klicka(dom.falt('add-fixed'));
      fyllFormularet(dom);
      kryssaAterkommande(dom, true);
    }],
    ['goal-form', 'goal-target-date', 'goal-form-error', FORMULARSKYDD['ett sparmål'].forsta],
    ['deposit-form', 'deposit-date', 'deposit-form-error', FORMULARSKYDD['en insättning'].forsta]
  ]) {
    await t.test(datum, async (t2) => {
      const { dom, anrop } = await startaFokus(t2);
      const skickade = () => anrop.filter(({ method }) => method !== 'GET').length;
      oppna(dom);
      dom.falt(datum).value = '';
      dom.falt(datum).validity = { badInput: true };
      dom.falt(form).utlos('submit', { preventDefault() {} });
      await flush();
      assert.deepEqual([skickade(), dom.falt(fel).textContent], [0, TEXT]);
      kravFokus(() => dom.document.activeElement, dom.falt(datum));
      dom.falt(datum).validity = { badInput: false };
      dom.falt(form).utlos('submit', { preventDefault() {} });
      await flush();
      assert.deepEqual([skickade(), dom.falt(fel).textContent], [1, '']);
    });
  }
});

// Månaden med något av varje slag att ändra. Ändringarna och oktober väntar på testet.
async function startaAndringar(t) {
  const engang = post(TAND_ID, 'expense', 'Tandläkare', 95000, 'health', { occurredOn: '2026-09-20', note: null });
  const hyra = mallpost({ isBill: true, remindDays: 5, billReference: null, startDate: '2026-09-01', dueDate: '2026-09-28', paidAt: null, originalDueOn: null });
  const sida = await starta(t, planInloggad(
    (url) => (url === MANADSVAG ? { status: 200, json: { items: [engang, hyra], totals: NOLLOR, budgets: [MATTAK] } } : null),
    () => null,
    () => rakningssvar([{ id: 'item:gammal', name: 'El', amountOre: 100, dueDate: '2026-08-28', interval: null, status: 'forfallen', daysUntil: -9 }]),
    () => sparmalssvar([RESMAL])
  ));
  const { dom, anrop } = sida;
  const rad = (namn) => dom.poster('expense').find((kandidat) => celltext(kandidat, 'item-name') === namn);
  const bekrafta = (raden) => {
    klicka(knapp(raden, 'remove'));
    klicka(knapp(ruta(raden), 'danger confirm-remove'));
  };
  const malet = () => sparmalsrader(dom)[0];
  return {
    ...sida,
    felet: () => dom.falt('month-error').textContent,
    skickade: () => anrop.filter(({ method }) => method !== 'GET'),
    oktober: () => anrop.find(({ url }) => url === '/api/manad/2026-10'),
    handlingar: {
      engang: () => bekrafta(rad('Tandläkare')),
      manaden: () => { klicka(knapp(rad('Hyra'), 'remove')); klicka(valen(rad('Hyra'))[0]); },
      avsluta: () => { klicka(knapp(rad('Hyra'), 'remove')); klicka(valen(rad('Hyra'))[1]); },
      betald: () => klicka(knapp(rad('Hyra'), 'bill-mark-paid')),
      forfallen: () => klicka(dom.falt('bill-list').attlingar().find(({ className }) => className === 'bill-paid')),
      tak: () => bekrafta(budgetrader(dom)[0]),
      mal: () => bekrafta(malet()),
      insattning: () => bekrafta(malet().children.find(({ className }) => className === 'goal-deposits').children[1]),
      formular: () => {
        klicka(dom.falt('add-variable'));
        fyllFormularet(dom, { name: 'Bio', amountSek: '1', category: 'groceries' });
        dom.falt('item-form').utlos('submit', { preventDefault() {} });
        klicka(dom.falt('item-cancel'));
      }
    }
  };
}

const ANDRINGAR = Object.freeze({
  engang: 'Tandläkare i september togs inte bort', manaden: 'Hyra i september togs inte bort',
  avsluta: 'Hyra togs inte bort från och med september', betald: 'Hyra i september markerades inte som betald',
  forfallen: 'El i augusti markerades inte som betald',
  tak: 'Taket för Mat & dagligvaror i september togs inte bort', mal: 'Resa togs inte bort',
  insattning: 'Insättningen på 1\u00a0500,00\u00a0kr från 2026-08-20 togs inte bort', formular: 'Bio i september sparades inte'
});

test('(KN12) ett fel som kommer efter klicket på Nästa står kvar, före och efter månadens svar', async (t) => {
  for (const [handling, vad] of Object.entries(ANDRINGAR)) {
    for (const forst of [true, false]) {
      await t.test(`${handling}, felet ${forst ? 'före' : 'efter'} månaden`, async (t2) => {
        const { dom, handlingar, skickade, oktober, felet } = await startaAndringar(t2);
        handlingar[handling]();
        await flush();
        klicka(dom.falt('month-next'));
        await flush();
        const svaren = [
          () => skickade()[0].svara({ status: 500, json: { error: 'Trasigt.' } }),
          () => oktober().svara(manadssvar([]))
        ];
        for (const svara of forst ? svaren : svaren.toReversed()) {
          svara();
          await flush();
        }
        assert.equal(felet(), `${vad}: Trasigt.`);
        klicka(dom.falt('month-next'));
        assert.equal(felet(), '', 'nästa klick tömmer felet som visas');
      });
    }
  }
});

test('(KN12) två ändringar som misslyckas visar var sitt fel, och nästa ändring tömmer båda', async (t) => {
  const { handlingar, skickade, felet } = await startaAndringar(t);
  handlingar.engang();
  handlingar.betald();
  await flush();
  skickade()[0].kasta(new TypeError('Failed to fetch'));
  await flush();
  skickade()[1].svara({ status: 500, json: { error: 'Trasigt.' } });
  await flush();
  assert.equal(felet(), `${ANDRINGAR.engang}: ${GENERAL_ERROR}\n${ANDRINGAR.betald}: Trasigt.`);
  handlingar.mal();
  assert.equal(felet(), '');
});

test('(KN12) ett fel som kommer medan översikten väntar står kvar när den har öppnats', async (t) => {
  const { dom, anrop, handlingar, skickade, felet } = await startaAndringar(t);
  handlingar.engang();
  klicka(dom.falt('show-overview'));
  await flush();
  skickade()[0].svara({ status: 500, json: { error: 'Trasigt.' } });
  await flush();
  const oversikten = anrop.find(({ url }) => url.startsWith('/api/oversikt/'));
  assert.equal(typeof oversikten.svara, 'function');
  oversikten.svara({ status: 200, json: { months: [], savedOre: 0, averageLeftOre: 0, bestMonth: null } });
  await flush();
  assert.equal(dom.falt('overview-view').hidden, false);
  assert.equal(felet(), `${ANDRINGAR.engang}: Trasigt.`);
});

test('(KN12) ett fel från en kategori efter att Inställningar lämnats visas i månaden', async (t) => {
  for (const [handling, svar, facit] of [
    ['dölj', { status: 500, json: { error: 'Trasigt.' } }, 'Mobil doldes inte: Trasigt.'],
    ['dölj', { status: 404, json: { error: 'Finns inte.' } }, 'Mobil doldes inte: Finns inte.'],
    ['ta bort', { status: 404, json: { error: 'Finns inte.' } }, 'Gym togs inte bort: Finns inte.'],
    ['ta bort', { status: 500, json: { error: 'Trasigt.' } }, 'Gym togs inte bort: Trasigt.'],
    ['ta bort', { status: 400, json: { error: 'Välj.', fieldErrors: [{ field: 'target', message: 'Välj.' }] } }, 'Gym togs inte bort: Välj.'],
    ['ny', { status: 500, json: { error: 'Trasigt.' } }, 'Ett sparades inte: Trasigt.']
  ]) {
    await t.test(`${handling} ${svar.status}`, async (t2) => {
      let trasig = false;
      const { dom, anrop } = await oppnaInstallningar(t2, {
        listor: () => (trasig ? { status: 500, json: { error: 'Listan.' } } : listsvar([], [EGEN_GYM]))
      });
      if (handling === 'dölj') {
        klicka(knappIRaden(radenFor(dom, 'Mobil'), 'category-toggle'));
      } else if (handling === 'ta bort') {
        klicka(knappIRaden(radenFor(dom, 'Gym'), 'remove'));
        klicka(dom.falt('category-dialog-confirm'));
      } else {
        klicka(grupperna(dom)[1].children.at(-1));
        const [form] = formularen(dom);
        faltet(form, 'name').control.value = 'Ett';
        skicka(form);
      }
      await flush();
      klicka(dom.falt('back-from-settings'));
      await flush();
      trasig = true;
      anrop.find(({ method }) => method !== 'GET').svara(svar);
      await flush();
      assert.equal(dom.falt('month-error').textContent, facit);
    });
  }
});

test('(KN11) kategoriformuläret: ett svar på en tidigare sparning rör inte formuläret som är öppet nu', async (t) => {
  for (const [utfall, svaret, feltext, hamtas] of [
    ['lyckat', { status: 201, json: {} }, '', true],
    ['400', { status: 400, json: { error: 'Namnet är taget.', fieldErrors: [{ field: 'name', message: 'Namnet är taget.' }] } }, 'Ett sparades inte: Namnet är taget.', false],
    ['500', { status: 500, json: { error: 'Trasigt.' } }, 'Ett sparades inte: Trasigt.', false],
    ['avvisat', null, `Ett sparades inte: ${GENERAL_ERROR}`, false],
    ['422', { status: 422, json: { error: REDAN_SPARAT } }, `Ett: ${REDAN_SPARAT}`, true]
  ]) {
    await t.test(utfall, async (t2) => {
      const { dom, anrop, kategorianrop } = await oppnaInstallningar(t2, { listor: () => listsvar() });
      const oppna = (grupp, namnet) => {
        klicka(grupperna(dom)[grupp].children.at(-1));
        const [form] = formularen(dom);
        faltet(form, 'name').control.value = namnet;
        return form;
      };
      const skickade = () => anrop.filter(({ method }) => method !== 'GET');
      const forsta = oppna(1, 'Ett');
      skicka(forsta);
      skicka(forsta);
      await flush();
      assert.equal(skickade().length, 1, 'dubbelklicket skickade två');
      const andra = oppna(2, 'Två');
      const { control, fel } = faltet(andra, 'name');
      control.focus();
      const fore = kategorianrop.length;
      if (svaret === null) { skickade()[0].kasta(new TypeError('Failed to fetch')); } else { skickade()[0].svara(svaret); }
      await flush();
      assert.deepEqual([formularen(dom).length, formularen(dom)[0] === andra, control.value, fel.textContent], [1, true, 'Två', '']);
      kravFokus(() => dom.document.activeElement, control);
      // En webbläsare tar bort fokus när elementet flyttas; attrappen gör det inte.
      assert.equal(control.fokusanrop, hamtas ? 2 : 1, 'fokus gavs inte tillbaka');
      assert.equal(dom.falt('category-settings-error').textContent, feltext);
      assert.equal(kategorianrop.length - fore, hamtas ? 1 : 0, 'omhämtningen');
      skicka(andra);
      await flush();
      assert.equal(skickade().length, 2);
      skickade()[1].svara({ status: 201, json: {} });
      await flush();
      assert.deepEqual(formularen(dom), []);
    });
  }
});

// ---------------------------------------------------------------------------
// (SA3) till (SA6): rättningarna efter slutprovet som användare (ARKITEKTUR.md)

const NAMN_PA_KNAPP = (element) => element.getAttribute('aria-label') ?? texten(element);

// Knapparna som syns i vyn och hör till en rad, alltså inte de med ett eget id.
function radknappar(vyn) {
  return vyn.attlingar().filter((element) => element.tagName === 'button' && element.id === '' && !element.dold());
}

function kravEgnaNamn(vyn) {
  const knappar = radknappar(vyn);
  const namn = knappar.map(NAMN_PA_KNAPP);
  assert.deepEqual(namn.filter((ett, index) => namn.indexOf(ett) !== index), [], 'två knappar har samma namn');
  for (const element of knappar) {
    const synligt = texten(element).replace(/^\+ /, '');
    assert.ok(NAMN_PA_KNAPP(element).includes(synligt), `${NAMN_PA_KNAPP(element)} saknar ${synligt}`);
  }
  return namn;
}

test('(SA3) insättningens formulär står i målets rad, med målets namn, datumet och rätt plats efter en omritning', async (t) => {
  const { dom, anrop, lage, insattningar, rad, vaxel, efter, skicka } = await startaMalen(t);
  const formularet = dom.falt('deposit-form');
  const iRaden = (namn) => rad(namn).children.includes(formularet);
  const rubriken = () => dom.falt('deposit-form-title').textContent;

  knapp(rad('Resa'), 'goal-deposit').utlos('click');
  assert.deepEqual([iRaden('Resa'), iRaden('Bil'), rubriken(), dom.falt('deposit-date').value], [true, false, 'Sätt in på Resa', FRYST_IDAG]);
  const klasser = rad('Resa').children.map(({ className, id }) => id || className);
  assert.equal(klasser.indexOf('deposit-form'), klasser.indexOf('remove') + 1);
  assert.equal(klasser[klasser.indexOf('deposit-form') + 1], 'secondary goal-toggle');

  knapp(rad('Bil'), 'goal-deposit').utlos('click');
  assert.deepEqual([iRaden('Resa'), iRaden('Bil'), rubriken()], [false, true, 'Sätt in på Bil']);
  knapp(rad('Tomt'), 'goal-deposit').utlos('click');
  assert.deepEqual([iRaden('Bil'), iRaden('Tomt'), rubriken()], [false, true, 'Sätt in på Tomt']);

  // Målen ritas om medan formuläret är öppet, och målet har bytt namn.
  dom.falt('deposit-amount').value = '75';
  dom.falt('deposit-date').focus();
  lage.goals = [RESMAL, BILMAL, { ...TOMT_MAL, name: 'Båten' }];
  const fore = rad('Tomt');
  knapp(rad('Resa'), 'edit').utlos('click');
  dom.falt('deposit-date').focus();
  await efter(() => skicka('goal-form'));
  lage.svar = { status: 200, json: {} };
  // Attrappen behåller fokus när ett element flyttas, vilket webbläsaren inte gör.
  const fokusanrop = dom.falt('deposit-date').fokusanrop;
  await efter(() => skicka('goal-form'));
  assert.equal(dom.falt('deposit-date').fokusanrop, fokusanrop + 1);
  assert.notEqual(rad('Båten'), fore);
  assert.deepEqual([iRaden('Båten'), rubriken(), dom.falt('deposit-amount').value, formularet.hidden], [true, 'Sätt in på Båten', '75', false]);
  assert.equal(dom.document.activeElement.id, 'deposit-date');

  dom.falt('deposit-cancel').utlos('click');
  assert.deepEqual([iRaden('Båten'), dom.falt('goal-card').children.includes(formularet), rubriken(), formularet.hidden], [false, true, '', true]);

  vaxel('Resa').utlos('click');
  knapp(insattningar('Resa').children[1], 'edit').utlos('click');
  assert.deepEqual([iRaden('Resa'), rubriken(), dom.falt('deposit-date').value], [true, 'Ändra insättningen på Resa', '2026-08-20']);

  // Är målet borta efter en omhämtning står formuläret före listan, med det ifyllda kvar.
  dom.falt('deposit-amount').value = '123';
  lage.goals = [BILMAL];
  lage.svar = { status: 204 };
  knapp(rad('Bil'), 'edit').utlos('click');
  await efter(() => skicka('goal-form'));
  lage.svar = { status: 200, json: {} };
  await efter(() => skicka('goal-form'));
  const kortet = dom.falt('goal-card').children;
  assert.equal(rad('Resa'), undefined);
  assert.equal(kortet.indexOf(formularet) !== -1 && kortet.indexOf(formularet) === kortet.indexOf(dom.falt('goal-list')) - 1, true);
  assert.deepEqual([formularet.hidden, dom.falt('deposit-amount').value], [false, '123']);

  // En annan månad: insättningen gäller den, från dess första dag.
  dom.falt('month-next').utlos('click');
  await flush();
  knapp(rad('Bil'), 'goal-deposit').utlos('click');
  assert.equal(dom.falt('deposit-date').value, '2026-10-01');
  assert.equal(anrop.some(({ url }) => url.includes('/insattning')), false);
  assert.match(await fs.readFile(new URL('../src/web/index.html', import.meta.url), 'utf8'), /<form id="deposit-form" aria-labelledby="deposit-form-title" novalidate hidden>\s*<h4 id="deposit-form-title"><\/h4>/);
});

test('(SA4) varje knapp på en rad i månadsvyn och i Inställningar har ett eget namn', async (t) => {
  const items = [
    mallpost(),
    post(TAND_ID, 'expense', 'Tandläkare', 95000, 'health', { occurredOn: '2026-09-20', note: null }),
    rakningspost('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'Elräkning', '2026-09-25'),
    rakningspost('ffffffff-ffff-4fff-8fff-ffffffffffff', 'Vatten', '2026-08-25', { originalDueOn: '2026-08-25' }),
    SPARRAD_POST
  ];
  const { dom } = await starta(t, planInloggad(
    () => ({ status: 200, json: { items, totals: NOLLOR, budgets: [MATTAK, { ...MATTAK, category: 'clothing' }], overlaps: [PAR_RAD] } }),
    () => null,
    () => rakningssvar([
      rakning('series:x:2026-09', 'Elräkning', 50000, '2026-09-25', 9, 'kommande'),
      rakning('series:x:2026-10', 'Elräkning', 50000, '2026-10-25', 39, 'kommande')
    ]),
    () => sparmalssvar([RESMAL, BILMAL, TOMT_MAL])
  ), FRYST_IDAG, { kategorier: () => listsvar([], [EGEN_GYM, DOLD_GYM]) });
  knapp(sparmalsrader(dom)[0], 'secondary goal-toggle').utlos('click');
  const manaden = kravEgnaNamn(dom.falt('month-view'));
  for (const namn of ['Ändra Tandläkare', 'Ta bort Tandläkare', 'Ta bort Vatten', 'Markera som betald: Elräkning', 'Markera som betald: Elräkning, 2026-10-25', 'Sätt in på Bil', 'Ta bort sparposten Extra']) {
    assert.ok(manaden.includes(namn), namn);
  }

  dom.falt('show-settings').utlos('click');
  await flush();
  const installningar = kravEgnaNamn(dom.falt('settings-view'));
  assert.ok(installningar.length > 40, String(installningar.length));
  for (const namn of ['Ändra Gym', 'Dölj Gym', 'Ta bort Gym', 'Visa Bastu', 'Ta bort Bastu']) {
    assert.ok(installningar.includes(namn), namn);
  }

  const html = await fs.readFile(new URL('../src/web/index.html', import.meta.url), 'utf8');
  for (const [id, namn] of [['mail-save', 'Spara valen för mejl'], ['partner-share-save', 'Spara valet för partnern']]) {
    assert.match(html, new RegExp(`id="${id}" aria-label="${namn}"`));
  }
});

test('(SA5) Översikt och Inställningar flyttar fokus till rubriken', async (t) => {
  const html = await fs.readFile(new URL('../src/web/index.html', import.meta.url), 'utf8');
  for (const [visa, rubrik, tagg] of [
    ['show-overview', 'overview-label', '<h2 id="overview-label" tabindex="-1">'],
    ['show-settings', 'settings-title', '<h2 id="settings-title" tabindex="-1">']
  ]) {
    assert.ok(html.includes(tagg), tagg);
    await t.test(visa, async (t2) => {
      const { dom } = await starta(t2, planInloggad(
        (url) => (url.startsWith('/api/oversikt/') ? { status: 200, json: { months: [], savedOre: 0, averageLeftOre: 0, bestMonth: null } } : manadssvar([]))
      ));
      dom.falt(visa).focus();
      dom.falt(visa).utlos('click');
      await flush();
      assert.equal(dom.document.activeElement?.id, rubrik);
    });
  }
});

test('(SA5) Ta bort på en engångspost och en förfallen förekomst frågar först, och fokus följer med', async (t) => {
  const engang = post(TAND_ID, 'expense', 'Tandläkare', 95000, 'health', { occurredOn: '2026-09-20', note: null });
  const forfallen = rakningspost('ffffffff-ffff-4fff-8fff-ffffffffffff', 'Vatten', '2026-08-25', { originalDueOn: '2026-08-25' });
  for (const { id, name } of [engang, forfallen]) {
    await t.test(name, async (t2) => {
      const { dom, anrop } = await starta(t2, planInloggad(() => manadssvar([engang, forfallen]), () => null));
      const raden = dom.poster('expense').find((rad) => celltext(rad, 'item-name') === name);
      const aktivt = () => dom.document.activeElement;
      const fore = anrop.length;

      knapp(raden, 'remove').utlos('click', { detail: 2 });
      assert.equal(fragerutan(raden), null, 'det andra klicket i ett dubbelklick räknades');
      knapp(raden, 'remove').utlos('click');
      assert.deepEqual(fragerutan(raden), [['question-text', `Ta bort ${name} i september 2026?`], ...FRAGEKNAPPAR]);
      assert.equal(aktivt().textContent, 'Avbryt');
      const stoppade = [1, 2].map((detail) => {
        let stoppad = false;
        knapp(raden, 'remove').utlos('mousedown', { detail, preventDefault() { stoppad = true; } });
        return stoppad;
      });
      assert.deepEqual(stoppade, [false, true], 'dubbelklicket tar fokus från Avbryt');
      aktivt().utlos('click');
      assert.equal(fragerutan(raden), null);
      assert.equal(aktivt() === knapp(raden, 'remove'), true, 'Avbryt lämnade inte tillbaka fokus');
      assert.equal(anrop.length, fore, 'ett anrop före svaret på frågan');

      const ja = bekrafta(raden);
      assert.equal(ja.utlos('click'), true);
      assert.equal(ja.utlos('click'), false);
      await flush();
      assert.deepEqual(anrop.slice(fore).map(({ method, url }) => `${method} ${url}`), [`DELETE /api/poster/${id}`]);
      anrop.at(-1).svara({ status: 204 });
      await flush();
      assert.equal(aktivt()?.id, name === 'Vatten' ? 'add-fixed' : 'add-variable');
    });
  }

  await t.test('den som har gått vidare behåller sin plats', async (t2) => {
    const { dom, anrop, window } = await starta(t2, planInloggad(() => manadssvar([engang]), () => null));
    bekrafta(dom.poster('expense')[0]).utlos('click');
    await flush();
    window.utlos('keydown');
    dom.falt('month-next').focus();
    anrop.at(-1).svara({ status: 204 });
    await flush();
    assert.equal(dom.document.activeElement?.id, 'month-next');
  });
});

test('(SA6) Datum och Första förfallodag är datumväljare, och ett delvis ifyllt datum skickas inte', async (t) => {
  const html = await fs.readFile(new URL('../src/web/index.html', import.meta.url), 'utf8');
  for (const tagg of [
    '<label for="item-occurred-on" id="item-occurred-on-label">Datum (valfritt)</label>',
    '<input id="item-occurred-on" name="occurredOn" type="date" autocomplete="off" />',
    '<input id="item-due-date" name="dueDate" type="date" autocomplete="off" />',
    '<label for="item-to-month">Till och med (ÅÅÅÅ-MM, valfritt)</label>'
  ]) {
    assert.equal(html.split(tagg).length, 2, tagg);
  }
  const { dom, anrop } = await starta(t, planInloggad(() => manadssvar([]), () => ({ status: 201, json: {} })));
  dom.falt('add-fixed').utlos('click');
  fyllFormularet(dom);
  const fore = anrop.length;
  for (const [id, fel, aterkommande] of [['item-occurred-on', 'error-occurredOn', false], ['item-due-date', 'error-dueDate', true], ['item-binding-until', 'error-bindingUntil', true]]) {
    kryssaAterkommande(dom, aterkommande);
    dom.falt(id).validity = { badInput: true };
    skickaFormularet(dom);
    await flush();
    assert.notEqual(dom.falt(fel).textContent, '', id);
    assert.equal(anrop.length, fore, id);
    dom.falt(id).validity = { badInput: false };
  }
  // Fältet för den andra sortens post är dolt och hindrar inte sparningen.
  kryssaAterkommande(dom, false);
  dom.falt('item-due-date').validity = { badInput: true };
  skickaFormularet(dom);
  await flush();
  assert.equal(anrop[fore].method, 'POST');
});
