import assert from 'node:assert/strict';
import test from 'node:test';

import { REMIND_DAYS_DEFAULT, REMIND_DAYS_MAX, REMIND_DAYS_MIN } from '../src/core/bill.js';
import { INTERVALS } from '../src/core/entry.js';
import { MEMORY_PATH, openDatabase, transaction } from '../src/server/db.js';
import { markOccurrencePaid, readUpcomingBills } from '../src/server/bills.js';
import { BILLS_STEP } from '../src/server/migration-bills.js';
import { collectReminders } from '../src/server/reminders.js';
import { insertAccount, prepare, tableSchema } from './helpers/sql.js';

// tests/bills.test.js: R9 (CHECK-listan för bills) och (RS11) och (RS12) i
// ARKITEKTUR.md del 13, spec 9.

const NU = '2026-11-20T09:30:00.000Z';
const SENARE = '2026-11-21T08:15:00.000Z';
const IDAG = '2026-11-20';
const ANVANDARE = 'u1';
const ANNAN = 'u2';

async function freshDatabase() {
  const db = await openDatabase(MEMORY_PATH);
  await insertAccount(db, ANVANDARE, 'anna@example.se', NU);
  await insertAccount(db, ANNAN, 'berit@example.se', NU);
  return db;
}

// En rad i bills skriven med SQL, i dagens form.
async function räkning(db, id, ändringar = {}) {
  const rad = {
    id,
    user_id: ANVANDARE,
    name: 'Elräkning',
    amount_ore: 85000,
    due_date: '2026-10-15',
    interval: null,
    remind_days: REMIND_DAYS_DEFAULT,
    paid_at: null,
    created_at: NU,
    ...ändringar
  };
  rad.anchor_date = ändringar.anchor_date ?? rad.due_date;
  await prepare(db, `INSERT INTO bills
      (id, user_id, name, amount_ore, due_date, anchor_date, interval, remind_days, paid_at, created_at)
      VALUES (:id, :user_id, :name, :amount_ore, :due_date, :anchor_date, :interval, :remind_days, :paid_at, :created_at)`).run(rad);
}

async function mall(db, ändringar = {}) {
  const rad = {
    id: 't1',
    user_id: ANVANDARE,
    kind: 'expense',
    name: 'Hyra',
    amount_ore: 1200000,
    category: 'housing',
    interval: 'monthly',
    start_date: '2026-01-15',
    from_month: '2026-01',
    to_month: null,
    is_bill: 0,
    remind_days: null,
    ...ändringar
  };
  rad.series_id = ändringar.series_id ?? rad.id;
  await prepare(db, `INSERT INTO templates
      (id, user_id, series_id, kind, name, amount_ore, category, interval, start_date, from_month, to_month,
       created_at, is_bill, remind_days)
      VALUES (:id, :user_id, :series_id, :kind, :name, :amount_ore, :category, :interval, :start_date,
              :from_month, :to_month, :created_at, :is_bill, :remind_days)`).run({ ...rad, created_at: NU });
}

async function engångspost(db, ändringar = {}) {
  const rad = {
    id: 'm1',
    user_id: ANVANDARE,
    month: '2026-11',
    name: 'Tandläkare',
    amount_ore: 95000,
    category: 'other_variable',
    occurred_on: '2026-11-25',
    is_bill: 1,
    remind_days: 3,
    original_due_on: null,
    ...ändringar
  };
  await prepare(db, `INSERT INTO month_items
      (id, user_id, month, kind, name, amount_ore, category, created_at, occurred_on, is_bill, remind_days,
       original_due_on)
      VALUES (:id, :user_id, :month, 'expense', :name, :amount_ore, :category, :created_at, :occurred_on,
              :is_bill, :remind_days, :original_due_on)`).run({ ...rad, created_at: NU });
}

// Räkningssteget kört på en öppen databas, som migrate kör det.
async function räkningssteget(db, today = IDAG) {
  await transaction(db, () => BILLS_STEP.up((sql, params = []) => db.run(sql, params), Object.freeze({ today, now: NU, log: () => {} })));
}

test('(R9) värdelistan i bills interval-CHECK är INTERVALS', async (t) => {
  const db = await freshDatabase();
  t.after(() => db.close());
  const schema = tableSchema('bills');
  const lista = (värden) => värden.map((värde) => `'${värde}'`).join(', ');
  assert.equal(
    schema.includes(`interval IS NULL OR interval IN (${lista([...INTERVALS])})`),
    true,
    schema
  );
  assert.equal(
    schema.includes(`remind_days >= ${REMIND_DAYS_MIN} AND remind_days <= ${REMIND_DAYS_MAX}`),
    true,
    schema
  );
  assert.equal(schema.includes(`DEFAULT ${REMIND_DAYS_DEFAULT}`), true, schema);
});

test('(R9) de fyra intervallen och NULL går igenom, allt annat avvisas', async (t) => {
  const db = await freshDatabase();
  t.after(() => db.close());
  for (const [index, interval] of [null, ...INTERVALS].entries()) {
    await räkning(db, `b-${index}`, { interval });
  }
  assert.equal(
    (await prepare(db, 'SELECT COUNT(*) AS antal FROM bills').get()).antal,
    INTERVALS.length + 1
  );
  await assert.rejects(async () => await räkning(db, 'b-fel', { interval: 'weekly' }), /Uppgifterna kunde inte sparas/);
});

test('(R9) due_date i fel format och ett belopp som inte är positivt avvisas', async (t) => {
  const db = await freshDatabase();
  t.after(() => db.close());
  for (const dueDate of ['2026-2-1', '20261015', '2026-10', '', 'imorgon']) {
    await assert.rejects(
      async () => await räkning(db, `b-${dueDate}`, { due_date: dueDate, anchor_date: '2026-10-15' }),
      /Uppgifterna kunde inte sparas/,
      `due_date ${JSON.stringify(dueDate)} skulle ha avvisats`
    );
  }
  for (const amountOre of [0, -1]) {
    await assert.rejects(
      async () => await räkning(db, `b-${amountOre}`, { amount_ore: amountOre }),
      /Uppgifterna kunde inte sparas/,
      `amount_ore ${amountOre} skulle ha avvisats`
    );
  }
});

test('(R9) ett konto som tas bort tar sina räkningar med sig', async (t) => {
  const db = await freshDatabase();
  t.after(() => db.close());
  await räkning(db, 'b-min');
  await räkning(db, 'b-hennes', { user_id: ANNAN });
  await prepare(db, 'DELETE FROM users WHERE id = ?').run(ANVANDARE);
  assert.deepEqual(
    (await prepare(db, 'SELECT id FROM bills ORDER BY id').all()).map((rad) => rad.id),
    ['b-hennes']
  );
});

// Kontot ANVANDARE med räkningen Hyra (m lika med M - 2) kopplad till mallen
// Hyra, och kontot ANNAN med rader som har samma serie, samma nycklar och samma
// mallversion att peka på, så att varje villkor på user_id i läsningarna avgör.
async function kopplad(db) {
  await mall(db);
  await räkning(db, 'b-hyra', { name: 'Hyra', amount_ore: 1200000, due_date: '2026-09-15', anchor_date: '2026-01-15', interval: 'monthly' });
  await räkningssteget(db);
  const ny = await prepare(db, "SELECT id FROM templates WHERE series_id = 't1' AND from_month = '2026-09'").get();
  // Annans rader: en version med samma series_id, en betalning för samma serie i
  // oktober, en hoppning av den egna nya versionen i september och en engångspost.
  await mall(db, { id: 't-annan', series_id: 't1', user_id: ANNAN, name: 'Bertils el', amount_ore: 50000, start_date: '2026-11-25', from_month: '2026-11', is_bill: 1, remind_days: 3 });
  await prepare(db, `INSERT INTO bill_payments (id, user_id, series_id, month_item_id, month, paid_at, created_at)
      VALUES ('p-annan', ?, 't1', NULL, '2026-10', ?, ?)`).run(ANNAN, NU, NU);
  await prepare(db, `INSERT INTO overrides (id, user_id, template_id, month, amount_ore, skipped, created_at)
      VALUES ('o-annan', ?, ?, '2026-09', NULL, 1, ?)`).run(ANNAN, ny.id, NU);
  await engångspost(db, { id: 'm-annan', user_id: ANNAN, name: 'Hennes räkning' });
  return ny.id;
}

test('(RS11) readUpcomingBills visar den kopplade räkningens förekomster i M - 2 och M - 1 som förfallna, och inget av en annan användares', async (t) => {
  const db = await freshDatabase();
  t.after(() => db.close());
  await kopplad(db);

  const lista = await readUpcomingBills(ANVANDARE, IDAG, { db });
  assert.deepEqual(
    lista.map((rad) => [rad.id, rad.name, rad.dueDate, rad.amountOre, rad.status]),
    [
      ['series:t1:2026-09', 'Hyra', '2026-09-15', 1200000, 'forfallen'],
      ['series:t1:2026-10', 'Hyra', '2026-10-15', 1200000, 'forfallen'],
      ['series:t1:2026-11', 'Hyra', '2026-11-15', 1200000, 'forfallen'],
      ['series:t1:2026-12', 'Hyra', '2026-12-15', 1200000, 'kommande']
    ]
  );
  assert.deepEqual(
    (await readUpcomingBills(ANNAN, IDAG, { db })).map((rad) => [rad.id, rad.name]),
    [
      ['series:t1:2026-11', 'Bertils el'],
      ['item:m-annan', 'Hennes räkning']
    ]
  );
});

test('(RS11) readUpcomingBills kräver ett dagens datum', async (t) => {
  const db = await freshDatabase();
  t.after(() => db.close());
  for (const today of ['2026-02-30', '', undefined, 42]) {
    await assert.rejects(() => readUpcomingBills(ANVANDARE, today, { db }), {
      name: 'RangeError',
      message: `readUpcomingBills kräver ett dagens datum på formen ÅÅÅÅ-MM-DD, fick "${String(today)}".`
    });
  }
});

test('(RS11) collectReminders ger bara paminnelse och forfallen, med fälten i grundspecen', async (t) => {
  const db = await freshDatabase();
  t.after(() => db.close());
  await kopplad(db);
  // En engångsräkning om två dagar (paminnelse) och en om tio (kommande).
  await engångspost(db, { id: 'm-snart', name: 'Försäkring', amount_ore: 230000, category: 'insurance', occurred_on: '2026-11-22' });
  await engångspost(db, { id: 'm-sen', name: 'Tandläkare', occurred_on: '2026-11-30' });

  assert.deepEqual(await collectReminders(ANVANDARE, IDAG, { db }), [
    { key: 'series:t1:2026-09', name: 'Hyra', amountOre: 1200000, dueDate: '2026-09-15', status: 'forfallen', category: 'housing' },
    { key: 'series:t1:2026-10', name: 'Hyra', amountOre: 1200000, dueDate: '2026-10-15', status: 'forfallen', category: 'housing' },
    { key: 'series:t1:2026-11', name: 'Hyra', amountOre: 1200000, dueDate: '2026-11-15', status: 'forfallen', category: 'housing' },
    { key: 'item:m-snart', name: 'Försäkring', amountOre: 230000, dueDate: '2026-11-22', status: 'paminnelse', category: 'insurance' }
  ]);
});

test('(RS12) markOccurrencePaid skriver en rad med now för en serieförekomst och en engångspost', async (t) => {
  const db = await freshDatabase();
  t.after(() => db.close());
  await mall(db, { is_bill: 1, remind_days: 3 });
  await engångspost(db, { id: 'm-fall', month: '2026-11', occurred_on: '2026-11-01', original_due_on: '2026-09-20' });

  assert.equal(await markOccurrencePaid(ANVANDARE, 'series:t1:2026-10', { db, now: SENARE, makeId: () => 'p-serie' }), true);
  assert.equal(await markOccurrencePaid(ANVANDARE, 'item:m-fall', { db, now: SENARE, makeId: () => 'p-post' }), true);
  assert.deepEqual(await prepare(db, 'SELECT id, user_id, series_id, month_item_id, month, paid_at, created_at FROM bill_payments ORDER BY id').all(), [
    { id: 'p-post', user_id: ANVANDARE, series_id: null, month_item_id: 'm-fall', month: '2026-11', paid_at: SENARE, created_at: SENARE },
    { id: 'p-serie', user_id: ANVANDARE, series_id: 't1', month_item_id: null, month: '2026-10', paid_at: SENARE, created_at: SENARE }
  ]);
  assert.deepEqual(
    await prepare(db, "SELECT occurred_on, original_due_on FROM month_items WHERE id = 'm-fall'").get(),
    { occurred_on: '2026-11-01', original_due_on: '2026-09-20' }
  );
  assert.equal(
    (await readUpcomingBills(ANVANDARE, IDAG, { db })).some((rad) => rad.id === 'series:t1:2026-10' || rad.id === 'item:m-fall'),
    false
  );
  // En andra markering ger true och ändrar inte betaldatumet.
  assert.equal(await markOccurrencePaid(ANVANDARE, 'item:m-fall', { db, now: '2026-12-01T10:00:00.000Z' }), true);
  assert.equal((await prepare(db, "SELECT paid_at FROM bill_payments WHERE month_item_id = 'm-fall'").get()).paid_at, SENARE);
});

test('(RS12) markOccurrencePaid ger false för en hoppad månad, en månad utan förekomst, en version utan räkning, en felformad nyckel och en annan användares nyckel', async (t) => {
  const db = await freshDatabase();
  t.after(() => db.close());
  await mall(db, { is_bill: 1, remind_days: 3 });
  await mall(db, { id: 't-kvartal', interval: 'quarterly', name: 'Försäkring', start_date: '2026-01-10', is_bill: 1, remind_days: 3 });
  await mall(db, { id: 't-vanlig', name: 'Gym' });
  await prepare(db, `INSERT INTO overrides (id, user_id, template_id, month, amount_ore, skipped, created_at)
      VALUES ('o1', ?, 't1', '2026-11', NULL, 1, ?)`).run(ANVANDARE, NU);
  await engångspost(db, { id: 'm-vanlig', is_bill: 0, remind_days: null });
  await engångspost(db, { id: 'm-hennes', user_id: ANNAN });

  for (const nyckel of [
    'series:t1:2026-11',
    'series:t-kvartal:2026-02',
    'series:t-vanlig:2026-11',
    'series:t1:2025-12',
    'series:t1:2026-13',
    'series:t1:2026-11-01',
    'series::2026-11',
    'serie:t1:2026-11',
    'item:',
    'item:m-vanlig',
    'item:m-hennes',
    'item:finns-inte',
    't1',
    ''
  ]) {
    assert.equal(await markOccurrencePaid(ANVANDARE, nyckel, { db, now: SENARE }), false, nyckel);
  }
  assert.equal(await markOccurrencePaid(ANNAN, 'series:t1:2026-10', { db, now: SENARE }), false);
  assert.deepEqual(await prepare(db, 'SELECT id FROM bill_payments').all(), []);
});

test('(RS12) två samtidiga markeringar i 20 omgångar ger en rad och true för båda', async (t) => {
  const db = await freshDatabase();
  t.after(() => db.close());
  await mall(db, { is_bill: 1, remind_days: 3 });
  for (let omgång = 0; omgång < 20; omgång += 1) {
    const month = `2027-${String((omgång % 12) + 1).padStart(2, '0')}`;
    const nyckel = omgång < 12 ? `series:t1:${month}` : `item:m-${omgång}`;
    if (omgång >= 12) {
      await engångspost(db, { id: `m-${omgång}`, month: '2026-11', occurred_on: '2026-11-25' });
    }
    const svar = await Promise.all([
      markOccurrencePaid(ANVANDARE, nyckel, { db, now: SENARE }),
      markOccurrencePaid(ANVANDARE, nyckel, { db, now: SENARE })
    ]);
    assert.deepEqual(svar, [true, true], `omgång ${omgång}`);
  }
  assert.equal((await prepare(db, 'SELECT COUNT(*) AS antal FROM bill_payments').get()).antal, 20);
});
