import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sameBillName } from '../src/core/bill.js';
import { addMonthsClamped, compareIsoDates, compareMonths, firstDayOfMonth, monthOfIsoDate, shiftMonth } from '../src/core/dates.js';
import { formatSek } from '../src/core/money.js';
import { MONTHS_PER_PERIOD } from '../src/core/schedule.js';
import { readUpcomingBills } from '../src/server/bills.js';
import { MEMORY_PATH, openDatabase, readRows, transaction, write } from '../src/server/db.js';
import { BILLS_STEP } from '../src/server/migration-bills.js';
import { readMonth } from '../src/server/months.js';
import { readNotices } from '../src/server/notices.js';
import { insertAccount } from './helpers/sql.js';

// tests/bill-migration.test.js: (RS1)-(RS8) i ARKITEKTUR.md del 13, spec 9.
// Databasen öppnas med förvalda steg (version 4, bills tom) och fylls med SQL i
// dagens form; räkningssteget körs därefter som migrate kör det, och en andra
// gång som version 5.

const NU = '2026-11-20T09:30:00.000Z';
const IDAG = '2026-11-20';
const M = monthOfIsoDate(IDAG);
// Räkningarnas förvalda created_at skiljer sig från stegets now, så att varje
// tillstånd visar vilken av de två källorna steget läste (RS7).
const SKAPAD = '2026-08-01T08:00:00.000Z';

// Varje tabell steget kan röra, med kolumnen att sortera på.
const TABELLER = Object.freeze([
  ['templates', 'id'], ['month_items', 'id'], ['overrides', 'id'], ['bills', 'id'], ['bill_payments', 'id'],
  ['migration_log', 'id'], ['account_notices', 'id'], ['goals', 'id'], ['categories', 'id']
]);

async function nyDatabas(t) {
  const db = await openDatabase(MEMORY_PATH, { log: () => {}, today: IDAG, now: NU });
  t.after(() => db.close());
  return db;
}

async function konto(db, id) {
  await insertAccount(db, id, `${id}@example.se`, NU);
}

async function mall(db, { id, userId, name, amount, category = 'housing', interval = 'monthly', start, from = '2026-01', to = null, kind = 'expense', series = id }) {
  await write(
    db,
    `INSERT INTO templates (id, user_id, series_id, kind, name, amount_ore, category, interval, start_date, from_month, to_month, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, series, kind, name, amount, category, interval, start, from, to, NU]
  );
}

async function engång(db, { id, userId, month, name, amount, category = 'other_variable', occurredOn = null, kind = 'expense' }) {
  await write(
    db,
    `INSERT INTO month_items (id, user_id, month, kind, name, amount_ore, category, created_at, occurred_on)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, month, kind, name, amount, category, NU, occurredOn]
  );
}

async function räkning(db, { id, userId, name, amount, due, anchor = due, interval = null, remind = 3, paid = null, created = SKAPAD }) {
  await write(
    db,
    `INSERT INTO bills (id, user_id, name, amount_ore, due_date, anchor_date, interval, remind_days, paid_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, name, amount, due, anchor, interval, remind, paid, created]
  );
}

async function hoppa(db, { id, userId, templateId, month, amount = null }) {
  await write(
    db,
    `INSERT INTO overrides (id, user_id, template_id, month, amount_ore, skipped, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, templateId, month, amount, amount === null ? 1 : 0, NU]
  );
}

async function egenKategori(db, { id, userId, type }) {
  await write(
    db,
    `INSERT INTO categories (id, user_id, type, name, icon, color, hidden, created_at)
     VALUES (?, ?, ?, ?, 'tag', 'slate', 0, ?)`,
    [id, userId, type, `Egen ${id}`, NU]
  );
}

// Räkningssteget som migrate kör det: query är db.run i stegets transaktion.
async function steg(db, { today = IDAG, now = NU } = {}) {
  const rader = [];
  await transaction(db, () => BILLS_STEP.up((sql, params = []) => db.run(sql, params), Object.freeze({ today, now, log: (rad) => rader.push(rad) })));
  return rader;
}

async function läge(db) {
  const bild = {};
  for (const [tabell, ordning] of TABELLER) {
    bild[tabell] = await readRows(db, `SELECT * FROM ${tabell} ORDER BY ${ordning}`);
  }
  return bild;
}

function loggrad(kopplade, nya, kvar, konton) {
  return `Migreringssteg 4: ${kopplade} räkningar kopplades till en befintlig fast kostnad, ${nya} blev nya poster och ${kvar} står kvar i bills, i ${konton} konton.`;
}

async function bills(db) {
  return readRows(db, 'SELECT * FROM bills ORDER BY created_at, id');
}

async function versioner(db, seriesId) {
  return readRows(db, 'SELECT id, from_month, to_month, is_bill, remind_days FROM templates WHERE series_id = ? ORDER BY from_month', [seriesId]);
}

async function nyaMallar(db, userId, name) {
  return readRows(db, "SELECT * FROM templates WHERE user_id = ? AND name = ? AND category = 'other_fixed' ORDER BY from_month", [userId, name]);
}

async function poster(db, userId, name) {
  return readRows(db, 'SELECT * FROM month_items WHERE user_id = ? AND name = ? AND is_bill = 1 ORDER BY occurred_on, original_due_on', [userId, name]);
}

function utgifter(totals) {
  return totals.expenseOre;
}

// --- Datan för historiktestet (RS1), (RS4) och (RS5) ---

const H = 'u-hist';

// Belopp på minst 1 000 kr, så att inget belopp är lika med ett tal i loggraden.
const HIST = Object.freeze({
  hyra: { name: 'Hyra', amount: 1200000 },
  bredband: { name: 'Bredband', amount: 199000 },
  forsakring: { name: 'Försäkring', amount: 250000 },
  gym: { name: 'Gym', amount: 150000 },
  tidning: { name: 'Tidning', amount: 120000 },
  kvartal: { name: 'Kvartalsavgift', amount: 300000 },
  tand: { name: 'Tandläkare', amount: 180000 },
  glas: { name: 'Glasögon', amount: 110000 },
  jul: { name: 'Julklapp', amount: 140000 },
  mobil: { name: 'Mobil', amount: 130000 },
  vatten: { name: 'Vatten', amount: 160000 },
  bot: { name: 'Bot', amount: 115000 },
  lakare: { name: 'Läkare', amount: 170000 },
  kabel: { name: 'Kabel-TV', amount: 210000 },
  lan: { name: 'Lån', amount: 500000 },
  parkering: { name: 'Parkering', amount: 135000 },
  nfc: { name: 'A\u030arsavgift', amount: 125000 }
});

async function historik(db) {
  await konto(db, H);
  // Poster i flera månader.
  await mall(db, { id: 't-lon', userId: H, name: 'Lön', amount: 3000000, category: 'salary', kind: 'income', start: '2026-01-25' });
  for (const month of ['2026-07', '2026-08', '2026-09', '2026-10']) {
    await engång(db, { id: `m-mat-${month}`, userId: H, month, name: 'Mat', amount: 450000, category: 'groceries' });
  }
  // Kopplad, m lika med M, mot en version som börjar före M (delas).
  await mall(db, { id: 't-hyra', userId: H, ...pick(HIST.hyra), start: '2026-01-25' });
  await räkning(db, { id: 'b-01', userId: H, ...pick(HIST.hyra), due: '2026-11-25', anchor: '2026-01-25', interval: 'monthly' });
  // Kopplad, m lika med M - 2 (två obetalda förfallodatum före M).
  await mall(db, { id: 't-bredband', userId: H, ...pick(HIST.bredband), category: 'internet', start: '2026-01-10' });
  await räkning(db, { id: 'b-02', userId: H, ...pick(HIST.bredband), due: '2026-09-10', anchor: '2026-01-10', interval: 'monthly' });
  // Kopplad, m lika med M + 1.
  await mall(db, { id: 't-forsakring', userId: H, ...pick(HIST.forsakring), category: 'insurance', start: '2026-01-05' });
  await räkning(db, { id: 'b-03', userId: H, ...pick(HIST.forsakring), due: '2026-12-05', anchor: '2026-01-05', interval: 'monthly' });
  // Återkommande, m lika med M, utan matchning.
  await räkning(db, { id: 'b-04', userId: H, ...pick(HIST.gym), due: '2026-11-12', interval: 'monthly' });
  // Återkommande, skapad med förfallodagen två månader efter M.
  await räkning(db, { id: 'b-05', userId: H, ...pick(HIST.tidning), due: '2027-01-08', interval: 'monthly' });
  // Kvartalsräkning som betalats sent (värdena ur granskarens körning).
  await räkning(db, { id: 'b-06', userId: H, ...pick(HIST.kvartal), due: '2027-01-10', anchor: '2026-04-10', interval: 'quarterly' });
  // Engångsräkning med samma namn, belopp och datum som en engångsutgift.
  await engång(db, { id: 'm-tand', userId: H, month: M, ...pick(HIST.tand), occurredOn: '2026-11-18' });
  await räkning(db, { id: 'b-07', userId: H, ...pick(HIST.tand), due: '2026-11-18' });
  // Engångsräkningar med m lika med M och M + 1.
  await räkning(db, { id: 'b-08', userId: H, ...pick(HIST.glas), due: '2026-11-28' });
  await räkning(db, { id: 'b-09', userId: H, ...pick(HIST.jul), due: '2026-12-15' });
  // Månadsräkning tre månader före M, utan matchning.
  await räkning(db, { id: 'b-10', userId: H, ...pick(HIST.mobil), due: '2026-08-20', anchor: '2026-01-20', interval: 'monthly' });
  // Kvartalsräkning före M, utan matchning.
  await räkning(db, { id: 'b-11', userId: H, ...pick(HIST.vatten), due: '2026-10-03', anchor: '2026-07-03', interval: 'quarterly' });
  // Betald och obetald engångsräkning före M.
  await räkning(db, { id: 'b-12', userId: H, ...pick(HIST.bot), due: '2026-09-02', paid: '2026-09-01T12:00:00.000Z' });
  await räkning(db, { id: 'b-13', userId: H, ...pick(HIST.lakare), due: '2026-10-09' });
  // R1h: kopplad, m lika med M - 3, hoppad i M - 2 (beslut 40).
  await mall(db, { id: 't-kabel', userId: H, ...pick(HIST.kabel), category: 'electricity', start: '2026-01-07' });
  await hoppa(db, { id: 'o-kabel', userId: H, templateId: 't-kabel', month: '2026-09' });
  await räkning(db, { id: 'b-14', userId: H, ...pick(HIST.kabel), due: '2026-08-07', anchor: '2026-01-07', interval: 'monthly' });
  // Overrides i M för en kopplad räkning med m lika med M - 1.
  await mall(db, { id: 't-lan', userId: H, ...pick(HIST.lan), category: 'loan', start: '2026-01-28' });
  await hoppa(db, { id: 'o-lan', userId: H, templateId: 't-lan', month: M, amount: 520000 });
  await räkning(db, { id: 'b-15', userId: H, ...pick(HIST.lan), due: '2026-10-28', anchor: '2026-01-28', interval: 'monthly' });
  await mall(db, { id: 't-parkering', userId: H, ...pick(HIST.parkering), category: 'transport', start: '2026-01-02' });
  await hoppa(db, { id: 'o-parkering', userId: H, templateId: 't-parkering', month: M });
  await räkning(db, { id: 'b-16', userId: H, ...pick(HIST.parkering), due: '2026-10-02', anchor: '2026-01-02', interval: 'monthly' });
  // En engångsräkning med ett kombinerande tecken i namnet (RS4).
  await räkning(db, { id: 'b-17', userId: H, ...pick(HIST.nfc), due: '2026-11-26' });
}

function pick({ name, amount }) {
  return { name, amount };
}

function månaderFrån(första, sista) {
  const lista = [];
  for (let month = första; compareMonths(month, sista) <= 0; month = shiftMonth(month, 1)) {
    lista.push(month);
  }
  return lista;
}

// Förfallodatumen på rutnätet från anchor, från och med from, till och med den
// sista i månaden last, räknade oberoende med addMonthsClamped.
function rutnät(anchor, interval, from, last) {
  const datum = [];
  const steg = MONTHS_PER_PERIOD[interval];
  for (let k = 0; ; k += 1) {
    const date = addMonthsClamped(anchor, k * steg);
    if (compareMonths(monthOfIsoDate(date), last) > 0) {
      return datum;
    }
    if (compareIsoDates(date, from) >= 0) {
      datum.push(date);
    }
  }
}

// Förekomsterna av en räkningsserie (isBill) med namnet, från månaden first
// till och med last, som readMonth visar dem.
async function seriensDatum(db, userId, name, first, last) {
  const datum = [];
  for (const month of månaderFrån(first, last)) {
    for (const item of (await readMonth(userId, month, { db })).items) {
      if (item.recurring && item.isBill && item.name === name) {
        datum.push(item.dueDate);
      }
    }
  }
  return datum;
}

test('(RS1) historiken är oförändrad, och M till M + 2 ökar med exakt de nya posterna och de förfallna förekomsterna', async (t) => {
  const db = await nyDatabas(t);
  await historik(db);
  const passerade = månaderFrån('2026-01', shiftMonth(M, -1));
  const kommande = [M, shiftMonth(M, 1), shiftMonth(M, 2)];
  const före = {};
  for (const month of [...passerade, ...kommande]) {
    före[month] = (await readMonth(H, month, { db })).totals;
  }

  await steg(db);

  for (const month of passerade) {
    assert.deepEqual((await readMonth(H, month, { db })).totals, före[month], month);
  }
  // Nya poster och förfallna förekomster per månad; de kopplade (Hyra,
  // Bredband, Försäkring, Kabel-TV, Lån, Parkering) bidrar med 0 kr.
  const ökning = {
    [M]: [HIST.gym, HIST.mobil, HIST.mobil, HIST.mobil, HIST.mobil, HIST.vatten, HIST.tand, HIST.glas, HIST.lakare, HIST.kabel, HIST.nfc],
    [shiftMonth(M, 1)]: [HIST.gym, HIST.mobil, HIST.jul],
    [shiftMonth(M, 2)]: [HIST.gym, HIST.mobil, HIST.tidning, HIST.kvartal, HIST.vatten]
  };
  for (const month of kommande) {
    const efter = (await readMonth(H, month, { db })).totals;
    const väntad = ökning[month].reduce((summa, rad) => summa + rad.amount, 0);
    assert.equal(utgifter(efter) - utgifter(före[month]), väntad, month);
  }

  // Varje kopplad serie: versionen före F har is_bill 0 och versionen från F 1.
  for (const [series, F] of [['t-hyra', M], ['t-bredband', '2026-09'], ['t-forsakring', '2026-12'], ['t-kabel', '2026-08'], ['t-lan', '2026-10'], ['t-parkering', '2026-10']]) {
    const rader = await versioner(db, series);
    assert.deepEqual(rader.map((rad) => [rad.from_month, rad.to_month, rad.is_bill]), [['2026-01', shiftMonth(F, -1), 0], [F, null, 1]], series);
  }
  assert.deepEqual(await readRows(db, 'SELECT id FROM bill_payments'), []);

  // Den kopplade räkningen med m lika med M - 2.
  const lista = await readUpcomingBills(H, IDAG, { db });
  const bredband = lista.filter((rad) => rad.name === 'Bredband');
  assert.deepEqual(bredband.map((rad) => [rad.dueDate, rad.status]), [
    ['2026-09-10', 'forfallen'],
    ['2026-10-10', 'forfallen'],
    ['2026-11-10', 'forfallen'],
    ['2026-12-10', 'kommande']
  ]);
  assert.deepEqual(await poster(db, H, 'Bredband'), []);

  // Overrides i M: det ändrade beloppet och hoppningen följer med till den nya versionen.
  assert.deepEqual(await readRows(db, "SELECT template_id, month, amount_ore, skipped FROM overrides WHERE id IN ('o-lan', 'o-parkering') ORDER BY id"), [
    { template_id: (await versioner(db, 't-lan'))[1].id, month: M, amount_ore: 520000, skipped: 0 },
    { template_id: (await versioner(db, 't-parkering'))[1].id, month: M, amount_ore: null, skipped: 1 }
  ]);
});

// Vilket av villkoren (a), (b) och (c) som gäller för varje räkning i historiken.
const VILLKOR_PER_RAKNING = Object.freeze({
  Hyra: 'b', Bredband: 'b', Försäkring: 'b', Gym: 'b', Tidning: 'b', Kvartalsavgift: 'b', Tandläkare: 'c', Glasögon: 'c',
  Julklapp: 'c', Mobil: 'c', Vatten: 'c', Bot: 'a', Läkare: 'c', 'Kabel-TV': 'b', Lån: 'b', Parkering: 'b', 'A\u030arsavgift': 'c'
});

test('(RS4) ingen räkning försvinner: exakt ett av (a), (b) och (c) för varje rad, och R11 med (d)', async (t) => {
  const db = await nyDatabas(t);
  await historik(db);
  // Fall (i) och (ii) ur (RS7): R11 kombinerat med R6 respektive R4.
  await konto(db, 'u-r11');
  await räkning(db, { id: 'b-r11-i', userId: 'u-r11', name: 'Streaming', amount: 149000, due: '2026-12-10', interval: 'monthly', paid: '2026-12-01T11:00:00.000Z' });
  await räkning(db, { id: 'b-r11-ii', userId: 'u-r11', name: 'Förening', amount: 189000, due: '2026-09-10', interval: 'monthly', paid: '2026-12-01T11:00:00.000Z' });
  const före = await bills(db);

  await steg(db);

  const kvar = await bills(db);
  const betalningar = await readRows(db, 'SELECT user_id, series_id, month, paid_at FROM bill_payments WHERE series_id IS NOT NULL');
  for (const rad of före) {
    const m = monthOfIsoDate(rad.due_date);
    const a = kvar.some((kvarRad) => JSON.stringify(kvarRad) === JSON.stringify({ ...rad, name: rad.name.normalize('NFC') }));
    const b = (await readMonth(rad.user_id, m, { db })).items.some((item) => item.recurring === true && item.isBill === true
      && item.dueDate === rad.due_date && sameBillName(item.name, rad.name) && item.amountOre === rad.amount_ore);
    const c = (await readRows(db, 'SELECT name, amount_ore, occurred_on, original_due_on FROM month_items WHERE user_id = ? AND is_bill = 1', [rad.user_id]))
      .some((post) => sameBillName(post.name, rad.name) && post.amount_ore === rad.amount_ore
        && (post.occurred_on === rad.due_date || post.original_due_on === rad.due_date));
    const d = betalningar.some((betalning) => betalning.user_id === rad.user_id && betalning.month === m && betalning.paid_at === rad.paid_at);
    if (rad.interval !== null && rad.paid_at !== null) {
      const r4 = compareMonths(m, M) < 0;
      assert.deepEqual({ a, b, c, d }, { a: false, b: !r4, c: false, d: true }, rad.name);
    } else {
      assert.equal([a, b, c].filter(Boolean).length, 1, `${rad.name}: ${JSON.stringify({ a, b, c })}`);
      assert.equal(d, false, rad.name);
      // Vilket av dem, efter tillståndet: R9 står kvar, R4 och engångsräkningarna
      // finns som rader i month_items, och övriga återkommande som förekomster.
      const väntat = VILLKOR_PER_RAKNING[rad.name];
      assert.deepEqual({ a, b, c }, { a: väntat === 'a', b: väntat === 'b', c: väntat === 'c' }, rad.name);
    }
  }
  // Namnet sparas i NFC i den nya posten.
  assert.deepEqual((await poster(db, H, 'Årsavgift')).map((post) => post.name), ['Årsavgift']);
  // Ingen räkning finns som en andra post med samma belopp: de kopplade har ingen rad i month_items.
  for (const namn of ['Hyra', 'Bredband', 'Försäkring', 'Lån', 'Parkering']) {
    assert.deepEqual(await poster(db, H, namn), [], namn);
    assert.deepEqual(await nyaMallar(db, H, namn), [], namn);
  }
});

test('(RS1) en override exakt i F följer med den delade versionen, och summorna är oförändrade', async (t) => {
  const db = await nyDatabas(t);
  await konto(db, 'f1');
  await mall(db, { id: 'f1-el', userId: 'f1', name: 'El', amount: 50000, category: 'electricity', start: '2026-01-15', from: '2026-01' });
  await hoppa(db, { id: 'f1-o', userId: 'f1', templateId: 'f1-el', month: '2026-10', amount: 60000 });
  await räkning(db, { id: 'f1-b', userId: 'f1', name: 'El', amount: 60000, due: '2026-10-15', interval: 'monthly' });
  const månader = ['2026-09', '2026-10', '2026-11'];
  const före = {};
  for (const month of månader) {
    före[month] = (await readMonth('f1', month, { db })).totals;
  }
  await steg(db);
  assert.equal(await kopplade(db, 'f1'), 1, 'räkningen kopplas genom V7, med beloppet i m ur overriden');
  assert.deepEqual((await versioner(db, 'f1-el')).map((rad) => [rad.from_month, rad.to_month, rad.is_bill]), [['2026-01', '2026-09', 0], ['2026-10', null, 1]]);
  for (const month of månader) {
    assert.deepEqual((await readMonth('f1', month, { db })).totals, före[month], month);
  }
});

test('(RS1) en återkommande räkning med förfallodag efter M och ett rutnät som har en förekomst i M räknas inte i M', async (t) => {
  const db = await nyDatabas(t);
  const K = 'u-framåt';
  await konto(db, K);
  // Betald i förväg: förfallodagen ligger i M + 2, men rutnätet från anchor har
  // en förekomst i varje månad.
  await räkning(db, { id: 'b-tvatt', userId: K, name: 'Tvätt', amount: 145000, due: '2027-01-05', anchor: '2026-01-05', interval: 'monthly' });
  const månader = [M, shiftMonth(M, 1), shiftMonth(M, 2)];
  const före = {};
  for (const month of månader) {
    före[month] = utgifter((await readMonth(K, month, { db })).totals);
  }
  await steg(db);
  assert.deepEqual(
    månader.map((month) => före[month]),
    [0, 0, 0]
  );
  const efter = [];
  for (const month of månader) {
    efter.push(utgifter((await readMonth(K, month, { db })).totals));
  }
  assert.deepEqual(efter, [0, 0, 145000]);
  assert.deepEqual((await nyaMallar(db, K, 'Tvätt')).map((rad) => [rad.from_month, rad.start_date]), [['2027-01', '2026-01-05']]);
});

test('(RS5) ingen förfallen förekomst räknas två gånger och ingen försvinner', async (t) => {
  const db = await nyDatabas(t);
  await historik(db);
  await steg(db);
  const sista = shiftMonth(M, 12);
  for (const [nyckel, due, anchor, interval] of [['mobil', '2026-08-20', '2026-01-20', 'monthly'], ['vatten', '2026-10-03', '2026-07-03', 'quarterly']]) {
    const { name } = HIST[nyckel];
    const förfallna = (await poster(db, H, name)).map((post) => post.original_due_on);
    for (const post of await poster(db, H, name)) {
      assert.equal(post.month, M, name);
    }
    const serie = await seriensDatum(db, H, name, M, sista);
    const alla = [...förfallna, ...serie];
    assert.equal(new Set(alla).size, alla.length, `${name}: dubbletter ${alla}`);
    assert.deepEqual([...alla].sort(), rutnät(anchor, interval, due, sista), name);
  }
  assert.equal((await poster(db, H, 'Mobil')).length, 3);
  // Den kopplade räkningen med m lika med M - 2: seriens förekomster, inga förfallna rader.
  assert.deepEqual(await seriensDatum(db, H, 'Bredband', '2026-09', sista), rutnät('2026-01-10', 'monthly', '2026-09-10', sista));
  assert.deepEqual(await poster(db, H, 'Bredband'), []);
});

test('(RS5) hoppad månad för en kopplad räkning: en förfallen förekomst i M med mallens kategori', async (t) => {
  const db = await nyDatabas(t);
  const K = 'u-hopp';
  await konto(db, K);
  await mall(db, { id: 't-kabel', userId: K, ...pick(HIST.kabel), category: 'electricity', start: '2026-01-07' });
  await hoppa(db, { id: 'o-kabel', userId: K, templateId: 't-kabel', month: '2026-09' });
  await räkning(db, { id: 'b-kabel', userId: K, ...pick(HIST.kabel), due: '2026-08-07', anchor: '2026-01-07', interval: 'monthly' });
  const passerade = månaderFrån('2026-01', shiftMonth(M, -1));
  const före = {};
  for (const month of [...passerade, M]) {
    före[month] = (await readMonth(K, month, { db })).totals;
  }

  await steg(db);

  for (const month of passerade) {
    assert.deepEqual((await readMonth(K, month, { db })).totals, före[month], month);
  }
  assert.equal((await readMonth(K, '2026-09', { db })).items.some((item) => item.name === 'Kabel-TV'), false);
  const förfallna = await poster(db, K, 'Kabel-TV');
  assert.deepEqual(
    förfallna.map((post) => [post.month, post.occurred_on, post.original_due_on, post.amount_ore, post.category, post.created_at]),
    [[M, firstDayOfMonth(M), '2026-09-07', HIST.kabel.amount, 'electricity', NU]]
  );
  assert.equal(utgifter((await readMonth(K, M, { db })).totals) - utgifter(före[M]), HIST.kabel.amount);
  for (const month of ['2026-08', '2026-10']) {
    const items = (await readMonth(K, month, { db })).items.filter((rad) => rad.name === 'Kabel-TV');
    assert.deepEqual(items.map((item) => [item.recurring, item.isBill, item.paidAt]), [[true, true, null]], month);
  }
  const datum = [...förfallna.map((post) => post.original_due_on), ...(await seriensDatum(db, K, 'Kabel-TV', '2026-08', shiftMonth(M, 12)))];
  assert.equal(new Set(datum).size, datum.length);
  assert.deepEqual([...datum].sort(), rutnät('2026-01-07', 'monthly', '2026-08-07', shiftMonth(M, 12)));
});

// --- (RS2) Matchningen, villkor för villkor ---

const D = '2026-11-15';

// Ett konto med en räkning och mallar; svarar med var räkningen finns efter steget.
async function matchning(db, id, { mallar = [], räkningar = [{}], kategorier = [] }) {
  await konto(db, id);
  for (const kategori of kategorier) {
    await egenKategori(db, { userId: id, ...kategori });
  }
  for (const [index, rad] of mallar.entries()) {
    const { overrides = [], userId = id, ...resten } = rad;
    await mall(db, { id: `${id}-t${index}`, userId, name: 'Elavtal', amount: 250000, category: 'electricity', start: '2026-01-15', ...resten });
    for (const [n, override] of overrides.entries()) {
      await hoppa(db, { id: `${id}-o${index}-${n}`, userId, templateId: `${id}-t${index}`, ...override });
    }
  }
  for (const [index, rad] of räkningar.entries()) {
    await räkning(db, { id: `${id}-b${index}`, userId: id, name: 'Elavtal', amount: 250000, due: D, anchor: '2026-01-15', interval: 'monthly', ...rad });
  }
}

async function kopplade(db, id) {
  return (await readRows(db, "SELECT row_count FROM migration_log WHERE user_id = ? AND to_value = 'linked'", [id]))[0]?.row_count ?? 0;
}

async function nya(db, id) {
  return (await readRows(db, "SELECT COUNT(*) AS n FROM templates WHERE user_id = ? AND category = 'other_fixed'", [id]))[0].n;
}

const FALL = Object.freeze([
  // [konto, beskrivning, uppsättning, antal kopplade, antal nya mallserier]
  ['v1', 'en engångsräkning mot en engångsutgift med samma namn, belopp och datum', async (db) => {
    await konto(db, 'v1');
    await engång(db, { id: 'v1-m', userId: 'v1', month: M, name: 'Elavtal', amount: 250000, occurredOn: D });
    await räkning(db, { id: 'v1-b', userId: 'v1', name: 'Elavtal', amount: 250000, due: D });
  }, 0, 0],
  ['v2', 'en mall hos ett annat konto', async (db) => {
    await konto(db, 'v2-annan');
    await matchning(db, 'v2', { mallar: [{ userId: 'v2-annan' }] });
  }, 0, 1],
  ['v3a', 'en mall vars enda version slutar i M mot en räkning i M + 1', (db) => matchning(db, 'v3a', {
    mallar: [{ to: M }],
    räkningar: [{ due: '2026-12-15' }]
  }), 0, 1],
  ['v3b', 'en version med räkningens belopp som slutar i M och en ny version från M + 1 med beloppet plus 100', async (db) => {
    await matchning(db, 'v3b', { mallar: [{ to: M, series: 's-v3b' }], räkningar: [{ due: '2026-12-15' }] });
    await mall(db, { id: 'v3b-t-ny', userId: 'v3b', series: 's-v3b', name: 'Elavtal', amount: 250100, category: 'electricity', start: '2026-01-15', from: '2026-12' });
  }, 0, 1],
  ['v4a', 'en mall i en kategori av typen variable', (db) => matchning(db, 'v4a', { mallar: [{ category: 'groceries' }] }), 0, 1],
  ['v4b', 'en mall i kontots egen kategori av typen variable', (db) => matchning(db, 'v4b', {
    kategorier: [{ id: 'egen-v4b', type: 'variable' }],
    mallar: [{ category: 'egen-v4b' }]
  }), 0, 1],
  ['v4c', 'en mall i kontots egen kategori av typen fixed kopplas', (db) => matchning(db, 'v4c', {
    kategorier: [{ id: 'egen-v4c', type: 'fixed' }],
    mallar: [{ category: 'egen-v4c' }]
  }), 1, 0],
  ['v5a', 'räkningen Elavtal mot mallen Elavtalet', (db) => matchning(db, 'v5a', { mallar: [{ name: 'Elavtalet' }] }), 0, 1],
  ['v5b', 'räkningen El avtal mot mallen Elavtal', (db) => matchning(db, 'v5b', { mallar: [{}], räkningar: [{ name: 'El avtal' }] }), 0, 1],
  ['v5c', 'mallens namn med ett blanksteg först och sist kopplas', (db) => matchning(db, 'v5c', { mallar: [{ name: ' Elavtal ' }] }), 1, 0],
  ['v5d', 'mallens namn med två blanksteg i rad kopplas', (db) => matchning(db, 'v5d', { mallar: [{ name: 'El  avtal' }], räkningar: [{ name: 'El avtal' }] }), 1, 0],
  ['v5e', 'versaler också i Å, Ä och Ö kopplas', (db) => matchning(db, 'v5e', { mallar: [{ name: 'årsavgift öland' }], räkningar: [{ name: 'Årsavgift Öland' }] }), 1, 0],
  ['v5f', 'Å som ett tecken mot A med U+030A kopplas', (db) => matchning(db, 'v5f', { mallar: [{ name: 'Årsavgift' }], räkningar: [{ name: 'A\u030arsavgift' }] }), 1, 0],
  ['v6', 'räkningen månadsvis, mallen kvartalsvis med start_date lika med due_date', (db) => matchning(db, 'v6', { mallar: [{ interval: 'quarterly', start: D }] }), 0, 1],
  ['v7a', 'mallen med räkningens belopp plus 1', (db) => matchning(db, 'v7a', { mallar: [{ amount: 250001 }] }), 0, 1],
  ['v7b', 'mallen med räkningens belopp men ett annat belopp i overrides i m', (db) => matchning(db, 'v7b', { mallar: [{ overrides: [{ month: M, amount: 260000 }] }] }), 0, 1],
  ['v8a', 'mallen med start_date en dag efter räkningens anchor_date', (db) => matchning(db, 'v8a', { mallar: [{ start: '2026-01-16' }] }), 0, 1],
  ['v8b', 'mallen med skipped = 1 i m', (db) => matchning(db, 'v8b', { mallar: [{ overrides: [{ month: M }] }] }), 0, 1],
  ['v9', 'tre räkningar som alla stämmer med samma mall: bara den med det tidigaste created_at kopplas', (db) => matchning(db, 'v9', {
    mallar: [{}],
    // Ordningen efter created_at (v9-b, v9-a, v9-c) är varken ordningen efter id eller dess omvändning.
    räkningar: [
      { id: 'v9-a', created: '2026-08-02T08:00:00.000Z', remind: 5 },
      { id: 'v9-b', created: '2026-08-01T08:00:00.000Z', remind: 10 },
      { id: 'v9-c', created: '2026-08-03T08:00:00.000Z', remind: 15 }
    ]
  }), 1, 2],
  ['v10', 'två mallar som båda stämmer med räkningen: ingen kopplas', (db) => matchning(db, 'v10', { mallar: [{}, {}] }), 0, 1]
]);

test('(RS2) varje testfall i tabellen Matchningen, villkor för villkor, och var räkningen finns efter steget', async (t) => {
  const db = await nyDatabas(t);
  for (const [, , uppsättning] of FALL) {
    await uppsättning(db);
  }
  await steg(db);
  for (const [id, beskrivning, , väntadeKopplade, väntadeNya] of FALL) {
    assert.equal(await kopplade(db, id), väntadeKopplade, `${id}: ${beskrivning}`);
    assert.equal(await nya(db, id), väntadeNya, `${id}: ${beskrivning}`);
  }
  // V1: engångsräkningen blir en ny post bredvid engångsutgiften.
  assert.equal((await readRows(db, "SELECT COUNT(*) AS n FROM month_items WHERE user_id = 'v1'"))[0].n, 2);
  assert.equal((await poster(db, 'v1', 'Elavtal')).length, 1);
  // V9: räkningen med det tidigaste created_at (v9-b, remind_days 10) kopplades;
  // v9-a och v9-c (remind_days 5 och 15) finns som var sin ny mallserie.
  assert.deepEqual(await readRows(db, "SELECT remind_days FROM templates WHERE user_id = 'v9' AND series_id = 'v9-t0' AND is_bill = 1"), [{ remind_days: 10 }]);
  assert.deepEqual(await readRows(db, "SELECT remind_days FROM templates WHERE user_id = 'v9' AND category = 'other_fixed' ORDER BY remind_days"), [{ remind_days: 5 }, { remind_days: 15 }]);
  // Mallen hos det andra kontot rörs inte.
  assert.deepEqual(await readRows(db, "SELECT is_bill FROM templates WHERE user_id = 'v2-annan'"), [{ is_bill: 0 }]);
  assert.deepEqual(await bills(db), []);
});

test('(RS3) en senare version av en kopplad serie med slaget income behåller is_bill = 0, och steget lyckas', async (t) => {
  const db = await nyDatabas(t);
  await konto(db, 'u-slag');
  await mall(db, { id: 't-a', series: 's-slag', userId: 'u-slag', name: 'El', amount: 250000, category: 'electricity', start: '2026-01-15', to: M });
  await mall(db, { id: 't-b', series: 's-slag', userId: 'u-slag', name: 'El', amount: 250000, category: 'other_income', kind: 'income', start: '2026-01-15', from: '2026-12' });
  await mall(db, { id: 't-c', series: 's-slag2', userId: 'u-slag', name: 'Vatten', amount: 150000, category: 'electricity', start: '2026-01-15', to: M });
  await mall(db, { id: 't-d', series: 's-slag2', userId: 'u-slag', name: 'Vatten', amount: 160000, category: 'electricity', start: '2026-01-15', from: '2026-12' });
  await räkning(db, { id: 'b-1', userId: 'u-slag', name: 'El', amount: 250000, due: D, anchor: '2026-01-15', interval: 'monthly' });
  await räkning(db, { id: 'b-2', userId: 'u-slag', name: 'Vatten', amount: 150000, due: D, anchor: '2026-01-15', interval: 'monthly' });
  await steg(db);
  assert.deepEqual((await versioner(db, 's-slag')).map((rad) => [rad.from_month, rad.is_bill]), [['2026-01', 0], [M, 1], ['2026-12', 0]]);
  assert.deepEqual((await versioner(db, 's-slag2')).map((rad) => [rad.from_month, rad.is_bill, rad.remind_days]), [['2026-01', 0, null], [M, 1, 3], ['2026-12', 1, 3]]);
});

// --- (RS6) NFC i befintliga namn ---

test('(RS6) befintliga namn skrivs om till NFC i templates, month_items och bills, och en andra körning skriver inget', async (t) => {
  const db = await nyDatabas(t);
  await konto(db, 'u-nfc');
  const NFD = 'A\u030arsavgift';
  const FÖR_LÅNG = '\u0958'.repeat(60);
  await mall(db, { id: 't-nfd', userId: 'u-nfc', name: NFD, amount: 150000, start: '2026-01-15' });
  await mall(db, { id: 't-nfc', userId: 'u-nfc', name: 'Årsavgift', amount: 160000, start: '2026-01-15' });
  await mall(db, { id: 't-lang', userId: 'u-nfc', name: FÖR_LÅNG, amount: 170000, start: '2026-01-15' });
  await engång(db, { id: 'm-nfd', userId: 'u-nfc', month: '2026-10', name: NFD, amount: 180000 });
  await räkning(db, { id: 'b-nfd', userId: 'u-nfc', name: NFD, amount: 190000, due: '2026-09-05', paid: '2026-09-04T10:00:00.000Z' });
  await write(db, "INSERT INTO goals (id, user_id, name, target_ore, created_at) VALUES ('g-nfd', 'u-nfc', ?, 100000, ?)", [NFD, NU]);
  await write(db, "INSERT INTO categories (id, user_id, type, name, icon, color, hidden, created_at) VALUES ('c-nfd', 'u-nfc', 'fixed', ?, 'tag', 'slate', 0, ?)", [NFD, NU]);
  const nfcMall = await readRows(db, "SELECT * FROM templates WHERE id = 't-nfc'");

  await steg(db);

  const namn = async (tabell, id) => (await readRows(db, `SELECT name FROM ${tabell} WHERE id = ?`, [id]))[0].name;
  assert.equal(await namn('templates', 't-nfd'), 'Årsavgift');
  assert.equal(await namn('month_items', 'm-nfd'), 'Årsavgift');
  assert.equal(await namn('bills', 'b-nfd'), 'Årsavgift');
  assert.deepEqual(await readRows(db, "SELECT * FROM templates WHERE id = 't-nfc'"), nfcMall);
  assert.equal(await namn('templates', 't-lang'), FÖR_LÅNG);
  assert.equal(await namn('goals', 'g-nfd'), NFD);
  assert.equal(await namn('categories', 'c-nfd'), NFD);

  const första = await läge(db);
  const uppdateringar = [];
  await transaction(db, () => BILLS_STEP.up(async (sql, params = []) => {
    if (/^UPDATE (templates|month_items|bills) SET name/.test(sql)) {
      uppdateringar.push(sql);
    }
    return db.run(sql, params);
  }, Object.freeze({ today: IDAG, now: NU, log: () => {} })));
  assert.deepEqual(uppdateringar, []);
  assert.deepEqual(await läge(db), första);
});

test('(RS6) ett fel senare i steget rullar tillbaka omskrivningen av namnen', async (t) => {
  const db = await nyDatabas(t);
  await konto(db, 'u-rull');
  await mall(db, { id: 't-nfd', userId: 'u-rull', name: 'A\u030arsavgift', amount: 150000, start: '2026-01-15' });
  await assert.rejects(() => transaction(db, () => BILLS_STEP.up(async (sql, params = []) => {
    if (sql.includes('CREATE TABLE IF NOT EXISTS bill_payments')) {
      throw new Error('avbrott');
    }
    return db.run(sql, params);
  }, Object.freeze({ today: IDAG, now: NU, log: () => {} }))), /avbrott/);
  assert.equal((await readRows(db, "SELECT name FROM templates WHERE id = 't-nfd'"))[0].name, 'A\u030arsavgift');
});

// --- (RS7) tillstånden ---

// Ett konto per tillstånd R1 till R10, med räkningar vars förväntade rader i
// migration_log står bredvid.
const TILLSTÅND = Object.freeze([
  ['r1', async (db) => {
    await mall(db, { id: 'r1-t', userId: 'r1', name: 'Hyra', amount: 1200000, start: '2026-01-25' });
    await räkning(db, { id: 'r1-b', userId: 'r1', name: 'Hyra', amount: 1200000, due: '2026-09-25', anchor: '2026-01-25', interval: 'monthly' });
  }, [['linked', 1]], [1, 0, 0]],
  ['r1h', async (db) => {
    await mall(db, { id: 'r1h-t', userId: 'r1h', name: 'El', amount: 210000, category: 'electricity', start: '2026-01-07' });
    await hoppa(db, { id: 'r1h-o1', userId: 'r1h', templateId: 'r1h-t', month: '2026-09' });
    await hoppa(db, { id: 'r1h-o2', userId: 'r1h', templateId: 'r1h-t', month: '2026-10' });
    await räkning(db, { id: 'r1h-b', userId: 'r1h', name: 'El', amount: 210000, due: '2026-08-07', anchor: '2026-01-07', interval: 'monthly' });
  }, [['linked', 1], ['overdue_month_item', 2]], [1, 0, 0]],
  ['r2', async (db) => {
    await mall(db, { id: 'r2-t', userId: 'r2', name: 'Hyra', amount: 1200000, start: '2026-01-25' });
    await räkning(db, { id: 'r2-b', userId: 'r2', name: 'Hyra', amount: 1200000, due: '2026-11-25', anchor: '2026-01-25', interval: 'monthly' });
  }, [['linked', 1]], [1, 0, 0]],
  ['r3', async (db) => {
    await mall(db, { id: 'r3-t', userId: 'r3', name: 'Hyra', amount: 1200000, start: '2026-01-25' });
    await räkning(db, { id: 'r3-b', userId: 'r3', name: 'Hyra', amount: 1200000, due: '2026-12-25', anchor: '2026-01-25', interval: 'monthly' });
  }, [['linked', 1]], [1, 0, 0]],
  ['r4', async (db) => {
    await räkning(db, { id: 'r4-b', userId: 'r4', name: 'Mobil', amount: 130000, due: '2026-08-20', anchor: '2026-01-20', interval: 'monthly' });
  }, [['new_template', 1], ['overdue_month_item', 3]], [0, 1, 0]],
  ['r5', async (db) => {
    await räkning(db, { id: 'r5-b', userId: 'r5', name: 'Gym', amount: 150000, due: '2026-11-12', interval: 'monthly' });
  }, [['new_template', 1]], [0, 1, 0]],
  ['r6', async (db) => {
    await räkning(db, { id: 'r6-b', userId: 'r6', name: 'Tidning', amount: 120000, due: '2027-01-08', interval: 'monthly' });
  }, [['new_template', 1]], [0, 1, 0]],
  ['r7', async (db) => {
    await räkning(db, { id: 'r7-b', userId: 'r7', name: 'Glasögon', amount: 110000, due: '2026-11-28' });
  }, [['new_month_item', 1]], [0, 1, 0]],
  ['r8', async (db) => {
    await räkning(db, { id: 'r8-b', userId: 'r8', name: 'Julklapp', amount: 140000, due: '2026-12-15', paid: '2026-11-19T08:00:00.000Z' });
  }, [['new_month_item', 1]], [0, 1, 0]],
  ['r9', async (db) => {
    await räkning(db, { id: 'r9-b', userId: 'r9', name: 'Bot', amount: 115000, due: '2026-09-02', paid: '2026-09-01T12:00:00.000Z' });
    await räkning(db, { id: 'r9-c', userId: 'r9', name: 'Bot 2', amount: 116000, due: '2026-08-02', paid: '2026-08-01T12:00:00.000Z' });
  }, [['kept', 2]], [0, 0, 2]],
  ['r10', async (db) => {
    await räkning(db, { id: 'r10-b', userId: 'r10', name: 'Läkare', amount: 170000, due: '2026-10-09' });
  }, [['overdue_month_item', 1]], [0, 1, 0]]
]);

async function loggRader(db, userId) {
  return readRows(
    db,
    'SELECT version, table_name, kind, from_value, to_value, row_count, created_at FROM migration_log WHERE user_id = ? AND version = 4 ORDER BY to_value',
    [userId]
  );
}

test('(RS7) tillstånden R1 till R10: raderna i migration_log, serverloggens rad och en andra körning', async (t) => {
  const db = await nyDatabas(t);
  for (const [id, uppsättning] of TILLSTÅND) {
    await konto(db, id);
    await uppsättning(db);
  }
  const rader = await steg(db);

  const summa = [0, 0, 0];
  for (const [id, , väntade, [k, n, kvar]] of TILLSTÅND) {
    const förväntat = väntade
      .map(([toValue, antal]) => ({ version: 4, table_name: 'bills', kind: null, from_value: 'bills', to_value: toValue, row_count: antal, created_at: NU }))
      .sort((x, y) => (x.to_value < y.to_value ? -1 : 1));
    assert.deepEqual(await loggRader(db, id), förväntat, id);
    summa[0] += k;
    summa[1] += n;
    summa[2] += kvar;
  }
  assert.deepEqual(rader, [loggrad(summa[0], summa[1], summa[2], TILLSTÅND.length)]);

  // R8: en rad i bill_payments med räkningens paid_at; R9 står kvar orörd.
  assert.deepEqual(
    await readRows(db, "SELECT series_id, month, paid_at FROM bill_payments WHERE user_id = 'r8'"),
    [{ series_id: null, month: '2026-12', paid_at: '2026-11-19T08:00:00.000Z' }]
  );
  assert.deepEqual((await bills(db)).map((rad) => rad.id), ['r9-b', 'r9-c']);
  // R1h: förfallna förekomster med mallens kategori, i M, created_at lika med now.
  assert.deepEqual(
    (await poster(db, 'r1h', 'El')).map((post) => [post.month, post.original_due_on, post.category, post.created_at]),
    [[M, '2026-09-07', 'electricity', NU], [M, '2026-10-07', 'electricity', NU]]
  );
  // R10: created_at från räkningen, kategorin other_variable.
  assert.deepEqual(
    (await poster(db, 'r10', 'Läkare')).map((post) => [post.month, post.occurred_on, post.original_due_on, post.category]),
    [[M, firstDayOfMonth(M), '2026-10-09', 'other_variable']]
  );
  // created_at per tillstånd, enligt raden created_at i "Varje kolumn i bills":
  // ny mallserie och ny engångspost räkningens, förfallen förekomst i R10
  // räkningens, i R4 och R1h stegets now, en delad version stegets now.
  for (const [id, name] of [['r4', 'Mobil'], ['r5', 'Gym'], ['r6', 'Tidning']]) {
    assert.deepEqual((await nyaMallar(db, id, name)).map((rad) => rad.created_at), [SKAPAD], `${id}: ny mallserie`);
  }
  for (const [id, name] of [['r7', 'Glasögon'], ['r8', 'Julklapp']]) {
    assert.deepEqual((await poster(db, id, name)).map((post) => post.created_at), [SKAPAD], `${id}: ny engångspost`);
  }
  assert.deepEqual((await poster(db, 'r10', 'Läkare')).map((post) => post.created_at), [SKAPAD], 'r10: förfallen förekomst');
  assert.deepEqual((await poster(db, 'r4', 'Mobil')).map((post) => post.created_at), [NU, NU, NU], 'r4: förfallna förekomster');
  assert.deepEqual((await poster(db, 'r1h', 'El')).map((post) => post.created_at), [NU, NU], 'r1h: förfallna förekomster');
  assert.deepEqual(
    await readRows(db, "SELECT created_at FROM templates WHERE series_id = 'r1-t' AND id <> 'r1-t'"),
    [{ created_at: NU }],
    'r1: den delade versionen'
  );
  // R6: serien börjar i m och räknas inte i M.
  assert.deepEqual((await nyaMallar(db, 'r6', 'Tidning')).map((rad) => [rad.from_month, rad.start_date, rad.is_bill]), [['2027-01', '2027-01-08', 1]]);

  const första = await läge(db);
  const andraRader = await steg(db);
  assert.deepEqual(await läge(db), första);
  assert.deepEqual(andraRader, [loggrad(0, 0, 2, 1)]);
});

test('(RS7) R11: (i) blir R6 med en rad i bill_payments för m, (ii) blir R4 utan förfallen förekomst för due_date, (iii) kopplad R2', async (t) => {
  const db = await nyDatabas(t);
  const BETALD = '2026-12-01T11:00:00.000Z';
  for (const id of ['r11-i', 'r11-ii', 'r11-iii']) {
    await konto(db, id);
  }
  await räkning(db, { id: 'b-i', userId: 'r11-i', name: 'Streaming', amount: 149000, due: '2026-12-10', interval: 'monthly', paid: BETALD });
  await räkning(db, { id: 'b-ii', userId: 'r11-ii', name: 'Förening', amount: 189000, due: '2026-09-10', interval: 'monthly', paid: BETALD });
  await mall(db, { id: 't-iii', userId: 'r11-iii', name: 'Hyra', amount: 1200000, start: '2026-11-25', from: M });
  await räkning(db, { id: 'b-iii', userId: 'r11-iii', name: 'Hyra', amount: 1200000, due: '2026-11-25', interval: 'monthly', paid: BETALD });

  const rader = await steg(db);
  assert.deepEqual(rader, [loggrad(1, 2, 0, 3)]);

  // (i)
  const [serieI] = await nyaMallar(db, 'r11-i', 'Streaming');
  assert.equal(serieI.from_month, '2026-12');
  assert.deepEqual(
    await readRows(db, "SELECT series_id, month_item_id, month, paid_at, created_at FROM bill_payments WHERE user_id = 'r11-i'"),
    [{ series_id: serieI.series_id, month_item_id: null, month: '2026-12', paid_at: BETALD, created_at: NU }]
  );
  assert.deepEqual((await readUpcomingBills('r11-i', IDAG, { db })).map((rad) => rad.dueDate), ['2027-01-10']);
  // (ii)
  const [serieII] = await nyaMallar(db, 'r11-ii', 'Förening');
  assert.equal(serieII.from_month, M);
  assert.deepEqual((await poster(db, 'r11-ii', 'Förening')).map((post) => post.original_due_on), ['2026-10-10']);
  assert.deepEqual(
    await readRows(db, "SELECT series_id, month, paid_at FROM bill_payments WHERE user_id = 'r11-ii'"),
    [{ series_id: serieII.series_id, month: '2026-09', paid_at: BETALD }]
  );
  assert.deepEqual(await loggRader(db, 'r11-ii'), [
    { version: 4, table_name: 'bills', kind: null, from_value: 'bills', to_value: 'new_template', row_count: 1, created_at: NU },
    { version: 4, table_name: 'bills', kind: null, from_value: 'bills', to_value: 'overdue_month_item', row_count: 1, created_at: NU }
  ]);
  // (iii)
  assert.deepEqual(
    await readRows(db, "SELECT series_id, month, paid_at FROM bill_payments WHERE user_id = 'r11-iii'"),
    [{ series_id: 't-iii', month: M, paid_at: BETALD }]
  );
  assert.equal((await readUpcomingBills('r11-iii', IDAG, { db })).some((rad) => rad.dueDate === '2026-11-25'), false);
  assert.deepEqual(await loggRader(db, 'r11-iii'), [
    { version: 4, table_name: 'bills', kind: null, from_value: 'bills', to_value: 'linked', row_count: 1, created_at: NU }
  ]);
  assert.deepEqual(await bills(db), []);
});

test('(RS7) serverloggen innehåller inget belopp i någon stavning', async (t) => {
  const db = await nyDatabas(t);
  await historik(db);
  const rader = await steg(db);
  assert.deepEqual(rader, [loggrad(6, 10, 1, 1)]);
  for (const { amount } of Object.values(HIST)) {
    for (const stavning of [String(amount), String(amount / 100), (amount / 100).toFixed(2), (amount / 100).toFixed(2).replace('.', ','), formatSek(amount)]) {
      assert.equal(rader[0].includes(stavning), false, stavning);
    }
  }
});

// --- (RS8) Notisen ---

const KONTON = Object.freeze([
  // [konto, uppsättning, antal notiser, notisens månad]
  ['A', async (db) => {
    await mall(db, { id: 'A-t', userId: 'A', name: 'Hyra', amount: 1200000, start: '2026-01-25' });
    await räkning(db, { id: 'A-b', userId: 'A', name: 'Hyra', amount: 1200000, due: '2026-11-25', anchor: '2026-01-25', interval: 'monthly' });
  }, 0],
  ['B', async (db) => {
    await mall(db, { id: 'B-t', userId: 'B', name: 'Hyra', amount: 1200000, start: '2026-01-25' });
    await räkning(db, { id: 'B-b', userId: 'B', name: 'Hyra', amount: 1200000, due: '2026-11-25', anchor: '2026-01-25', interval: 'monthly' });
    await räkning(db, { id: 'B-c', userId: 'B', name: 'Gym', amount: 150000, due: '2026-11-12', interval: 'monthly' });
  }, 1, M],
  ['C', (db) => räkning(db, { id: 'C-b', userId: 'C', name: 'Bot', amount: 115000, due: '2026-09-02', paid: '2026-09-01T12:00:00.000Z' }), 0],
  ['D', (db) => räkning(db, { id: 'D-b', userId: 'D', name: 'Läkare', amount: 170000, due: '2026-10-09' }), 1, M],
  ['E', (db) => räkning(db, { id: 'E-b', userId: 'E', name: 'Glasögon', amount: 110000, due: '2026-11-28' }), 1, M],
  ['F', async () => {}, 0],
  ['G', (db) => räkning(db, { id: 'G-b', userId: 'G', name: 'Tidning', amount: 120000, due: '2026-12-08', interval: 'monthly' }), 1, '2026-12'],
  ['H', (db) => räkning(db, { id: 'H-b', userId: 'H', name: 'Resa', amount: 400000, due: '2027-01-12' }), 1, '2027-01'],
  ['I', async (db) => {
    await räkning(db, { id: 'I-b', userId: 'I', name: 'Tidning', amount: 120000, due: '2026-12-08', interval: 'monthly' });
    await räkning(db, { id: 'I-c', userId: 'I', name: 'Gym', amount: 150000, due: '2026-11-12', interval: 'monthly' });
  }, 1, M],
  ['J', async (db) => {
    await räkning(db, { id: 'J-b', userId: 'J', name: 'Tidning', amount: 120000, due: '2026-12-08', interval: 'monthly' });
    await räkning(db, { id: 'J-c', userId: 'J', name: 'Läkare', amount: 170000, due: '2026-10-09' });
  }, 1, M],
  ['K', async (db) => {
    await mall(db, { id: 'K-t', userId: 'K', name: 'El', amount: 210000, category: 'electricity', start: '2026-01-07' });
    await hoppa(db, { id: 'K-o', userId: 'K', templateId: 'K-t', month: '2026-09' });
    await räkning(db, { id: 'K-b', userId: 'K', name: 'El', amount: 210000, due: '2026-08-07', anchor: '2026-01-07', interval: 'monthly' });
  }, 1, M]
]);

const NOTIS = 'Dina räkningar räknas nu in i månadens budget från och med ';

test('(RS8) notisen: bara konton där steget skrev en ny post eller en förfallen förekomst, med den tidigaste månaden', async (t) => {
  const db = await nyDatabas(t);
  for (const [id, uppsättning] of KONTON) {
    await konto(db, id);
    await uppsättning(db);
  }
  const rader = await steg(db);
  // Konto K:s räkning räknas i <kopplade>, inte i <nya>.
  assert.deepEqual(rader, [loggrad(3, 9, 1, 10)]);
  for (const körning of ['första', 'andra']) {
    for (const [id, , antal, månad] of KONTON) {
      const notiser = await readRows(db, "SELECT month FROM account_notices WHERE user_id = ? AND kind = 'bills_counted'", [id]);
      assert.equal(notiser.length, antal, `${körning} ${id}`);
      if (antal === 1) {
        assert.equal(notiser[0].month, månad, `${körning} ${id}`);
      }
    }
    await steg(db);
  }
  const texter = Object.fromEntries(
    await Promise.all(['G', 'H', 'I', 'J'].map(async (id) => [id, (await readNotices(id, { db })).find((rad) => rad.kind === 'bills_counted').text]))
  );
  assert.deepEqual(texter, {
    G: `${NOTIS}december.`,
    H: `${NOTIS}januari.`,
    I: `${NOTIS}november.`,
    J: `${NOTIS}november.`
  });
});

test('(RS8) notisens text följer migreringsmånaden: today 2026-11-03 och 2027-01-15', async (t) => {
  for (const [today, due, text] of [['2026-11-03', '2026-11-20', `${NOTIS}november.`], ['2027-01-15', '2027-01-20', `${NOTIS}januari.`]]) {
    const db = await openDatabase(MEMORY_PATH, { log: () => {}, today, now: NU });
    try {
      await konto(db, 'u-text');
      await räkning(db, { id: 'b-text', userId: 'u-text', name: 'Glasögon', amount: 110000, due });
      await steg(db, { today });
      assert.deepEqual(await readNotices('u-text', { db }), [{ kind: 'bills_counted', text }], today);
    } finally {
      await db.close();
    }
  }
});
