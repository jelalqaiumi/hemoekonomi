import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { migratedCategoryKey } from '../src/core/category.js';
import {
  DATABASE_MESSAGES,
  DatabaseError,
  MEMORY_PATH,
  MIGRATION_STEPS,
  SCHEMA_VERSION,
  openDatabase,
  readRows,
  write
} from '../src/server/db.js';
import { BILLS_STEP } from '../src/server/migration-bills.js';
import { CATEGORIES_STEP } from '../src/server/migration-categories.js';
import { ACCOUNT_CODES_STEP } from '../src/server/migration-account-codes.js';
import { EXCHANGE_RATES_STEP } from '../src/server/migration-exchange-rates.js';
import { LOGIN_CODES_STEP } from '../src/server/migration-login-codes.js';
import { SAVE_REQUESTS_STEP } from '../src/server/migration-save-requests.js';
import { BINDING_STEP } from '../src/server/migration-binding.js';
import { JOB_RUNS_STEP } from '../src/server/migration-job-runs.js';
import { MAILINGS_STEP } from '../src/server/migration-mailings.js';
import { NEWSLETTER_STEP } from '../src/server/migration-newsletter.js';
import { PARTNER_STEP } from '../src/server/migration-partner.js';
import { REVIEWS_STEP } from '../src/server/migration-reviews.js';
import { SHARED_ENTRIES_STEP } from '../src/server/migration-shared-entries.js';
import { SUBSCRIPTION_CHECKS_STEP } from '../src/server/migration-subscription-checks.js';
import { VISIT_COUNTS_STEP } from '../src/server/migration-visit-counts.js';
import { allRows, fillEveryTable, newTarget, stepsUpTo, withDatabase } from './helpers/migration.js';
import { insertUser } from './helpers/sql.js';

// Proven (a)-(l) för migreringarna i ARKITEKTUR.md del 13, "Tillägg för paket 2".

const NU = '2026-11-23T10:00:00.000Z';
const IDAG = '2026-11-23';
const TYST = Object.freeze({ log: () => {} });
// En databas i version 2: från och med paket 5 kör förvalen kategoristeget, så
// ett prov som behöver version 2 öppnar med en tom stegslista.
const VERSION_2 = Object.freeze({ ...TYST, steps: [] });

// Varje tabell i SCHEMA_SQL utom schema_version, med en kolumn att sortera på.
const DATATABELLER = Object.freeze([
  'users', 'login_attempts', 'password_resets', 'sessions', 'templates', 'month_items',
  'overrides', 'budgets', 'bills', 'goals', 'goal_deposits'
]);

async function nyKatalog(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-migr-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return path.join(dir, 'databas');
}

async function medDatabas(target, options, work) {
  const db = await openDatabase(target, options);
  try {
    return await work(db);
  } finally {
    await db.close();
  }
}

function steg(version, up) {
  return Object.freeze({ version, up });
}

async function version(db) {
  return readRows(db, 'SELECT version FROM schema_version');
}

async function tabellFinns(db, namn) {
  const rader = await readRows(
    db,
    'SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ?',
    [namn]
  );
  return rader.length === 1;
}

async function fyllVarjeTabell(db) {
  await insertUser(db, 'u-a', 'a@example.se', NU);
  await write(db, "INSERT INTO login_attempts (id, email, request_ip, created_at, succeeded) VALUES ('la', 'a@example.se', '127.0.0.1', ?, 1)", [NU]);
  await write(db, "INSERT INTO password_resets (id, user_id, token_hash, created_at, expires_at, request_ip) VALUES ('pr', 'u-a', 'h1', ?, ?, '127.0.0.1')", [NU, NU]);
  await write(db, "INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES ('se', 'u-a', 'h2', ?, ?)", [NU, NU]);
  await write(
    db,
    `INSERT INTO templates (id, user_id, series_id, kind, name, amount_ore, category, interval, start_date, from_month, created_at)
     VALUES ('te', 'u-a', 'se1', 'expense', 'Hyra', 1200000, 'housing', 'monthly', '2026-01-25', '2026-01', ?)`,
    [NU]
  );
  await write(
    db,
    "INSERT INTO month_items (id, user_id, month, kind, name, amount_ore, category, created_at, occurred_on, note) VALUES ('mi', 'u-a', '2026-11', 'expense', 'Mat', 250000, 'food', ?, '2026-11-02', 'åäö')",
    [NU]
  );
  await write(db, "INSERT INTO overrides (id, user_id, template_id, month, amount_ore, skipped, created_at) VALUES ('ov', 'u-a', 'te', '2026-11', 1300000, 0, ?)", [NU]);
  await write(db, "INSERT INTO budgets (id, user_id, month, category, amount_ore, created_at) VALUES ('bu', 'u-a', '2026-11', 'food', 400000, ?)", [NU]);
  await write(
    db,
    "INSERT INTO bills (id, user_id, name, amount_ore, due_date, anchor_date, interval, remind_days, paid_at, created_at) VALUES ('bi', 'u-a', 'El', 90000, '2026-12-01', '2026-12-01', 'monthly', 3, NULL, ?)",
    [NU]
  );
  await write(db, "INSERT INTO goals (id, user_id, name, target_ore, target_date, created_at) VALUES ('go', 'u-a', 'Resa', 2000000, '2027-06-01', ?)", [NU]);
  await write(db, "INSERT INTO goal_deposits (id, user_id, goal_id, amount_ore, made_on, created_at) VALUES ('gd', 'u-a', 'go', 150000, '2026-11-20', ?)", [NU]);
}

async function allData(db) {
  const data = {};
  for (const tabell of DATATABELLER) {
    data[tabell] = await readRows(db, `SELECT * FROM ${tabell} ORDER BY id`);
  }
  return data;
}

// En databas i version 2 med en rad i varje tabell, och dess innehåll.
async function version2MedData(t) {
  const target = await nyKatalog(t);
  const före = await medDatabas(target, VERSION_2, async (db) => {
    await fyllVarjeTabell(db);
    return allData(db);
  });
  for (const tabell of DATATABELLER) {
    assert.equal(före[tabell].length, 1, tabell);
  }
  return { target, före };
}

function tvåSteg(räknare = { tre: 0, fyra: 0 }) {
  return [
    steg(3, async (query) => {
      räknare.tre += 1;
      await query('CREATE TABLE prov_tre (id TEXT PRIMARY KEY, varde TEXT NOT NULL)');
    }),
    steg(4, async (query) => {
      räknare.fyra += 1;
      await query('INSERT INTO prov_tre (id, varde) VALUES (?, ?)', ['r1', 'från steg 4']);
    })
  ];
}

test('(a) en databas i version 2 öppnas med en tom stegslista: datan finns kvar och versionen är 2', async (t) => {
  const { target, före } = await version2MedData(t);
  await medDatabas(target, { steps: [] }, async (db) => {
    assert.deepEqual(await allData(db), före);
    assert.deepEqual(await version(db), [{ version: 2 }]);
  });
});

// Tabellerna vars nyckel kategoristeget skriver om.
const KATEGORITABELLER = Object.freeze(['templates', 'month_items', 'budgets']);

test('(a2) en databas i version 2 öppnas med kategoristeget: versionen är 3 och varje rad finns kvar', async (t) => {
  const { target, före } = await version2MedData(t);
  await medDatabas(target, { ...TYST, steps: [CATEGORIES_STEP], today: '2026-11-20' }, async (db) => {
    assert.deepEqual(await version(db), [{ version: 3 }]);
    const efter = await allData(db);
    for (const tabell of DATATABELLER) {
      const förväntat = före[tabell].map((rad) => {
        if (!KATEGORITABELLER.includes(tabell)) {
          return rad;
        }
        const kind = tabell === 'budgets' ? null : rad.kind;
        return { ...rad, category: migratedCategoryKey(rad.category, kind, tabell) };
      });
      // Kolumnen source finns bara efter steget; den prövas i (KD7).
      const lästa = efter[tabell].map((rad) => {
        if (tabell !== 'month_items') {
          return rad;
        }
        const { source, ...utan } = rad;
        assert.equal(source, 'manual', 'month_items.source');
        return utan;
      });
      assert.deepEqual(lästa, förväntat, tabell);
    }
  });
});

test('(a4) en databas i version 6, den publicerade, får alla steg och behåller varje rad', async (t) => {
  const target = await newTarget(t);
  const före = await withDatabase(target, stepsUpTo(6), fillEveryTable);
  await withDatabase(target, MIGRATION_STEPS, async (db) => {
    assert.deepEqual(await version(db), [{ version: SCHEMA_VERSION }]);
    const efter = await allRows(db, Object.keys(före));
    for (const [tabell, rader] of Object.entries(före)) {
      const kolumner = Object.keys(JSON.parse(rader[0]));
      const kvar = efter[tabell].map((rad) => JSON.parse(rad)).map((rad) => JSON.stringify(Object.fromEntries(kolumner.map((kolumn) => [kolumn, rad[kolumn]]))));
      assert.deepEqual(kvar, rader, tabell);
    }
  });
});

// Värdena i de nya kolumnerna för en post som inte är räkning.
const INGEN_RAKNING = Object.freeze({ is_bill: 0, remind_days: null, bill_reference: null });

test('(a3) en databas i version 2 öppnas med förvalda steg: versionen är den senaste', async (t) => {
  const { target, före } = await version2MedData(t);
  await medDatabas(target, { ...TYST, today: '2026-11-20' }, async (db) => {
    assert.deepEqual(await version(db), [{ version: SCHEMA_VERSION }]);
    const efter = await allData(db);
    // Räkningen bi (El, monthly, 2026-12-01) matchar inte mallen Hyra och blir R6.
    assert.deepEqual(efter.bills, [], 'bills är tom');
    const nya = efter.templates.filter((rad) => rad.id !== 'te');
    assert.equal(nya.length, 1, 'en ny mallserie');
    const ny = nya[0];
    assert.equal(ny.series_id, ny.id);
    assert.equal(ny.name, 'El');
    assert.equal(ny.amount_ore, 90000);
    assert.equal(ny.interval, 'monthly');
    assert.equal(ny.from_month, '2026-12');
    assert.equal(ny.to_month, null);
    assert.equal(ny.start_date, '2026-12-01');
    assert.equal(ny.category, 'other_fixed');
    assert.equal(ny.is_bill, 1);
    assert.equal(ny.remind_days, 3);
    assert.equal(ny.bill_reference, null);
    for (const tabell of DATATABELLER.filter((namn) => namn !== 'bills')) {
      const förväntat = före[tabell].map((rad) => {
        let väntad = rad;
        if (KATEGORITABELLER.includes(tabell)) {
          const kind = tabell === 'budgets' ? null : rad.kind;
          väntad = { ...rad, category: migratedCategoryKey(rad.category, kind, tabell) };
        }
        if (tabell === 'templates') {
          väntad = { ...väntad, ...INGEN_RAKNING, binding_until: null };
        }
        if (tabell === 'month_items') {
          väntad = { ...väntad, ...INGEN_RAKNING, source: 'manual', original_due_on: null };
        }
        return väntad;
      });
      const lästa = efter[tabell].filter((rad) => tabell !== 'templates' || rad.id === 'te');
      assert.deepEqual(lästa, förväntat, tabell);
    }
  });
});

test('(b) inskickade steg 3 och 4 ger version 4, stegens rad och kvarvarande data', async (t) => {
  const { target, före } = await version2MedData(t);
  await medDatabas(target, { ...TYST, steps: tvåSteg() }, async (db) => {
    assert.deepEqual(await version(db), [{ version: 4 }]);
    assert.deepEqual(await readRows(db, 'SELECT id, varde FROM prov_tre'), [{ id: 'r1', varde: 'från steg 4' }]);
    assert.deepEqual(await allData(db), före);
  });
});

test('(c) en andra öppning med samma steg anropar inget up och ändrar ingenting', async (t) => {
  const { target, före } = await version2MedData(t);
  const första = { tre: 0, fyra: 0 };
  await medDatabas(target, { ...TYST, steps: tvåSteg(första) }, async () => {});
  assert.deepEqual(första, { tre: 1, fyra: 1 });
  const andra = { tre: 0, fyra: 0 };
  await medDatabas(target, { ...TYST, steps: tvåSteg(andra) }, async (db) => {
    assert.deepEqual(andra, { tre: 0, fyra: 0 }, 'inget up anropades andra gången');
    assert.deepEqual(await version(db), [{ version: 4 }]);
    assert.deepEqual(await readRows(db, 'SELECT id, varde FROM prov_tre'), [{ id: 'r1', varde: 'från steg 4' }]);
    assert.deepEqual(await allData(db), före);
  });
});

test('README.md säger samma databasversion som koden, på båda ställena', async () => {
  const readme = await fs.readFile(new URL('../README.md', import.meta.url), 'utf8');
  const versions = [...readme.matchAll(/Den här versionen (?:använder databasversion|uppgraderar databasen till version) (\d+)\./g)].map(([, version]) => Number(version));
  assert.deepEqual(versions, [SCHEMA_VERSION, SCHEMA_VERSION]);
});

test('(d) SCHEMA_VERSION är 17, MIGRATION_STEPS är fryst med stegen i ordning och klarar spärrarna', async () => {
  assert.equal(SCHEMA_VERSION, 17);
  assert.deepEqual(MIGRATION_STEPS, [CATEGORIES_STEP, BILLS_STEP, LOGIN_CODES_STEP, EXCHANGE_RATES_STEP, ACCOUNT_CODES_STEP, SAVE_REQUESTS_STEP, BINDING_STEP, SUBSCRIPTION_CHECKS_STEP, MAILINGS_STEP, JOB_RUNS_STEP, PARTNER_STEP, NEWSLETTER_STEP, VISIT_COUNTS_STEP, SHARED_ENTRIES_STEP, REVIEWS_STEP]);
  assert.equal(MIGRATION_STEPS[0], CATEGORIES_STEP);
  assert.equal(MIGRATION_STEPS[1], BILLS_STEP);
  assert.equal(MIGRATION_STEPS[2], LOGIN_CODES_STEP);
  assert.equal(MIGRATION_STEPS[3], EXCHANGE_RATES_STEP);
  assert.equal(MIGRATION_STEPS[4], ACCOUNT_CODES_STEP);
  assert.equal(MIGRATION_STEPS[5], SAVE_REQUESTS_STEP);
  assert.equal(MIGRATION_STEPS[6], BINDING_STEP);
  assert.equal(MIGRATION_STEPS[7], SUBSCRIPTION_CHECKS_STEP);
  assert.equal(MIGRATION_STEPS[8], MAILINGS_STEP);
  assert.equal(MIGRATION_STEPS[9], JOB_RUNS_STEP);
  assert.equal(MIGRATION_STEPS[10], PARTNER_STEP);
  assert.equal(MIGRATION_STEPS[11], NEWSLETTER_STEP);
  assert.equal(MIGRATION_STEPS[12], VISIT_COUNTS_STEP);
  assert.equal(MIGRATION_STEPS[13], SHARED_ENTRIES_STEP);
  assert.equal(MIGRATION_STEPS[14], REVIEWS_STEP);
  assert.equal(Object.isFrozen(MIGRATION_STEPS), true);
  await medDatabas(MEMORY_PATH, undefined, async (db) => {
    assert.deepEqual(await version(db), [{ version: SCHEMA_VERSION }]);
  });
  await medDatabas(MEMORY_PATH, { steps: MIGRATION_STEPS }, async (db) => {
    assert.deepEqual(await version(db), [{ version: SCHEMA_VERSION }]);
  });
});

test('(e) ett steg som kastar rullas tillbaka: versionen står kvar på steget före, och föregående steg finns kvar', async (t) => {
  const { target, före } = await version2MedData(t);
  const avbrott = new Error('steg 4 avbröts');
  const stegTre = steg(3, async (query) => {
    await query('CREATE TABLE prov_tre (id TEXT PRIMARY KEY)');
    await query('INSERT INTO prov_tre (id) VALUES (?)', ['r3']);
  });
  const stegFyra = steg(4, async (query) => {
    await query('CREATE TABLE prov_fyra (id TEXT PRIMARY KEY)');
    throw avbrott;
  });
  const fel = await openDatabase(target, { ...TYST, steps: [stegTre, stegFyra] }).then(
    (db) => db.close().then(() => null),
    (error) => error
  );
  assert.ok(fel instanceof DatabaseError, 'felet är DatabaseError');
  assert.equal(fel.message, DATABASE_MESSAGES.openFailed);
  assert.equal(fel.cause, avbrott);
  // Läs utan att köra steg 3 igen: ett nytt körande av steget skulle själv skapa
  // det som provet letar efter.
  const inteIgen = steg(3, async () => {
    throw new Error('steg 3 får inte köras igen');
  });
  await medDatabas(target, { ...TYST, steps: [inteIgen] }, async (db) => {
    assert.deepEqual(await version(db), [{ version: 3 }]);
    assert.equal(await tabellFinns(db, 'prov_fyra'), false, 'tabellen från steg 4 finns inte');
    assert.deepEqual(await readRows(db, 'SELECT id FROM prov_tre'), [{ id: 'r3' }]);
    assert.deepEqual(await allData(db), före);
  });
});

test('(f) ett lagrat nummer högre än det högsta steget öppnas inte, och numret skrivs inte över', async (t) => {
  const target = await nyKatalog(t);
  await medDatabas(target, VERSION_2, async (db) => {
    await write(db, 'UPDATE schema_version SET version = ?', [5]);
  });
  const räknare = { tre: 0, fyra: 0 };
  const fel = await openDatabase(target, { ...TYST, steps: tvåSteg(räknare) }).then(
    (db) => db.close().then(() => null),
    (error) => error
  );
  assert.ok(fel instanceof DatabaseError, 'felet är DatabaseError');
  assert.equal(fel.message, DATABASE_MESSAGES.openFailed);
  assert.equal(fel.cause.message, 'databasen har schemaversion 5, koden känner högst 4');
  assert.deepEqual(räknare, { tre: 0, fyra: 0 });
  // Utan steg är det högsta numret 2.
  const utanSteg = await openDatabase(target, VERSION_2).then((db) => db.close().then(() => null), (error) => error);
  assert.ok(utanSteg instanceof DatabaseError);
  assert.equal(utanSteg.message, DATABASE_MESSAGES.openFailed);
  assert.equal(utanSteg.cause.message, 'databasen har schemaversion 5, koden känner högst 2');
  // Läs numret med en lista som når 5, så att databasen öppnas utan att något steg körs.
  const ingen = steg(5, async () => {
    throw new Error('steg 5 får inte köras');
  });
  await medDatabas(target, { ...TYST, steps: [...tvåSteg(räknare), ingen] }, async (db) => {
    assert.deepEqual(await version(db), [{ version: 5 }]);
  });
  assert.deepEqual(räknare, { tre: 0, fyra: 0 });
});

test('(m) ett up som kastar ett DatabaseError ger ändå openFailed, och versionen står kvar på 2', async (t) => {
  const target = await nyKatalog(t);
  const kastat = new DatabaseError(DATABASE_MESSAGES.constraintFailed);
  const stegTre = steg(3, async () => {
    throw kastat;
  });
  const fel = await openDatabase(target, { ...TYST, steps: [stegTre] }).then(
    (db) => db.close().then(() => null),
    (error) => error
  );
  assert.ok(fel instanceof DatabaseError, 'felet är DatabaseError');
  assert.equal(fel.message, DATABASE_MESSAGES.openFailed);
  assert.equal(fel.cause, kastat);
  // Utan steg är det högsta numret 2, så databasen öppnas utan att något steg körs.
  await medDatabas(target, { ...TYST, steps: [] }, async (db) => {
    assert.deepEqual(await version(db), [{ version: 2 }]);
  });
});

test('(h) up får query med ?-form', async () => {
  const stegTre = steg(3, async (query) => {
    await query('CREATE TABLE prov_h (a TEXT NOT NULL, b INTEGER NOT NULL)');
    const svar = await query('INSERT INTO prov_h (a, b) VALUES (?, ?)', ['x', 7]);
    assert.equal(svar.rowCount, 1);
  });
  await medDatabas(MEMORY_PATH, { ...TYST, steps: [stegTre] }, async (db) => {
    assert.deepEqual(await readRows(db, 'SELECT a, b FROM prov_h'), [{ a: 'x', b: 7 }]);
  });
});

test('(i) context är fryst och har exakt today, now och log med de inskickade värdena', async () => {
  let sett;
  const stegTre = steg(3, async (_query, context) => {
    sett = context;
  });
  await medDatabas(MEMORY_PATH, { ...TYST, today: IDAG, now: NU, steps: [stegTre] }, async () => {});
  assert.equal(Object.isFrozen(sett), true);
  assert.deepEqual(Object.keys(sett).sort(), ['log', 'now', 'today']);
  assert.equal(sett.today, IDAG);
  assert.equal(sett.now, NU);
  assert.equal(typeof sett.log, 'function');
});

test('(j) context.log skriver till log först när stegets transaktion har gått igenom', async () => {
  const rader = [];
  const log = (line) => rader.push(line);
  let underSteget;
  const lyckas = steg(3, async (_query, context) => {
    context.log('rad');
    underSteget = [...rader];
  });
  await medDatabas(MEMORY_PATH, { log, steps: [lyckas] }, async () => {});
  assert.deepEqual(underSteget, [], 'ingen rad nådde log under steget');
  assert.deepEqual(rader, ['rad']);

  const andra = [];
  const kastar = steg(3, async (_query, context) => {
    context.log('rad');
    throw new Error('avbrott');
  });
  await assert.rejects(
    () => openDatabase(MEMORY_PATH, { log: (line) => andra.push(line), steps: [kastar] }),
    (error) => error instanceof DatabaseError && error.message === DATABASE_MESSAGES.openFailed
  );
  assert.deepEqual(andra, [], 'ett steg som kastar ger ingen rad');
});

// Rad 2-12 i "Ingångsspärrar i openDatabase", varje fall mot MEMORY_PATH.
const giltigtSteg = steg(3, async () => {});
const SPÄRRFALL = Object.freeze([
  ['2 null', null, 'openDatabase kräver alternativen som ett objekt.'],
  ['2 lista', [], 'openDatabase kräver alternativen som ett objekt.'],
  ['2 sträng', 'x', 'openDatabase kräver alternativen som ett objekt.'],
  ['3', { steg: [] }, 'openDatabase känner inte alternativet "steg".'],
  ['4 objekt', { steps: {} }, 'openDatabase kräver stegen som en lista.'],
  ['4 undefined', { steps: undefined }, 'openDatabase kräver stegen som en lista.'],
  ['5 steg 0', { steps: [null] }, 'openDatabase kräver att steg 0 är ett objekt.'],
  ['5 steg 1', { steps: [giltigtSteg, []] }, 'openDatabase kräver att steg 1 är ett objekt.'],
  ['6 saknar up', { steps: [{ version: 3 }] }, 'openDatabase kräver att steg 0 har exakt fälten version och up.'],
  ['6 extra fält', { steps: [giltigtSteg, { version: 4, up: async () => {}, namn: 'x' }] }, 'openDatabase kräver att steg 1 har exakt fälten version och up.'],
  // Ett fält efter version i sorteringen, så att bara längden avgör.
  ['6 extra fält sist', { steps: [{ version: 3, up: async () => {}, x: 1 }] }, 'openDatabase kräver att steg 0 har exakt fälten version och up.'],
  // Två fält där bara det första namnet är fel, och två där bara det andra är fel.
  ['6 upp i stället för up', { steps: [{ version: 3, upp: async () => {} }] }, 'openDatabase kräver att steg 0 har exakt fälten version och up.'],
  ['6 versio i stället för version', { steps: [{ versio: 3, up: async () => {} }] }, 'openDatabase kräver att steg 0 har exakt fälten version och up.'],
  ['7 3.5', { steps: [{ version: 3.5, up: async () => {} }] }, 'openDatabase kräver att steg 0 har ett heltal som version, fick "3.5".'],
  ["7 '3'", { steps: [{ version: '3', up: async () => {} }] }, 'openDatabase kräver att steg 0 har ett heltal som version, fick "3".'],
  ['7 3n', { steps: [{ version: 3n, up: async () => {} }] }, 'openDatabase kräver att steg 0 har ett heltal som version, fick "3".'],
  ["7 Symbol('v')", { steps: [giltigtSteg, { version: Symbol('v'), up: async () => {} }] }, 'openDatabase kräver att steg 1 har ett heltal som version, fick "Symbol(v)".'],
  ['8 börjar på 4', { steps: [{ version: 4, up: async () => {} }] }, 'openDatabase kräver att steg 0 har version 3, fick 4.'],
  ['8 [3, 3]', { steps: [giltigtSteg, { version: 3, up: async () => {} }] }, 'openDatabase kräver att steg 1 har version 4, fick 3.'],
  ['8 [3, 5]', { steps: [giltigtSteg, { version: 5, up: async () => {} }] }, 'openDatabase kräver att steg 1 har version 4, fick 5.'],
  ['9 klass', { steps: [{ version: 3, up: class C {} }] }, 'openDatabase kräver att steg 0 har en funktion som up.'],
  ['9 sträng i steg 1', { steps: [giltigtSteg, { version: 4, up: 'up' }] }, 'openDatabase kräver att steg 1 har en funktion som up.'],
  ["10 '2026-02-30'", { today: '2026-02-30' }, 'openDatabase kräver today på formen ÅÅÅÅ-MM-DD, fick "2026-02-30".'],
  ['10 undefined', { today: undefined }, 'openDatabase kräver today på formen ÅÅÅÅ-MM-DD, fick "undefined".'],
  ["11 '2026-11-23'", { now: '2026-11-23' }, 'openDatabase kräver now som en tidpunkt från nowIso, fick "2026-11-23".'],
  ["11 '2026-11-23T10:00:00Z'", { now: '2026-11-23T10:00:00Z' }, 'openDatabase kräver now som en tidpunkt från nowIso, fick "2026-11-23T10:00:00Z".'],
  ['11 undefined', { now: undefined }, 'openDatabase kräver now som en tidpunkt från nowIso, fick "undefined".'],
  // Date.parse kastar för Symbol och new Date för BigInt; typkontrollen fäller dem först.
  ["11 Symbol('n')", { now: Symbol('n') }, 'openDatabase kräver now som en tidpunkt från nowIso, fick "Symbol(n)".'],
  ['11 1n', { now: 1n }, 'openDatabase kräver now som en tidpunkt från nowIso, fick "1".'],
  // toISOString kastar RangeError för ett ogiltigt datum; Date.parse fäller det först.
  ["11 'ingen tid'", { now: 'ingen tid' }, 'openDatabase kräver now som en tidpunkt från nowIso, fick "ingen tid".'],
  ['12 klass', { log: class C {} }, 'openDatabase kräver log som en funktion.'],
  ['12 undefined', { log: undefined }, 'openDatabase kräver log som en funktion.']
]);

test('(k) varje ingångsspärr ger TypeError med hela meddelandet', async () => {
  for (const [namn, options, meddelande] of SPÄRRFALL) {
    await assert.rejects(
      () => openDatabase(MEMORY_PATH, options),
      (error) => {
        assert.equal(error instanceof TypeError, true, `${namn}: TypeError`);
        assert.equal(error.message, meddelande, namn);
        return true;
      },
      namn
    );
  }
});

// openPgliteDirectory skapar katalogen först, och close() tar inte bort den, så en
// öppning före spärrarna lämnar katalogen kvar.
test('(l) spärrarna körs före öppningen: ingen PGlite-katalog skapas', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-sparr-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const katalog = path.join(dir, 'finns-inte');
  for (const [namn, options] of SPÄRRFALL) {
    await assert.rejects(() => openDatabase(katalog, options), TypeError, namn);
    assert.equal(existsSync(katalog), false, `${namn}: katalogen skapades`);
  }
});
