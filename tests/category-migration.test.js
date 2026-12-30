import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { monthTotals } from '../src/core/budget.js';
import { migratedCategoryKey } from '../src/core/category.js';
import { monthOfIsoDate, shiftMonth } from '../src/core/dates.js';
import { formatSek } from '../src/core/money.js';
import { SESSION_COOKIE_NAME } from '../src/server/auth.js';
import { MIGRATION_STEPS, closeDatabase, getDatabase, openDatabase, readRows, write } from '../src/server/db.js';
import { readGoals } from '../src/server/goals.js';
import { CATEGORIES_STEP } from '../src/server/migration-categories.js';
import { ACCOUNT_CODES_STEP } from '../src/server/migration-account-codes.js';
import { EXCHANGE_RATES_STEP } from '../src/server/migration-exchange-rates.js';
import { LOGIN_CODES_STEP } from '../src/server/migration-login-codes.js';
import { BILLS_STEP } from '../src/server/migration-bills.js';
import { SAVE_REQUESTS_STEP } from '../src/server/migration-save-requests.js';
import { BINDING_STEP } from '../src/server/migration-binding.js';
import { MAILINGS_STEP } from '../src/server/migration-mailings.js';
import { PARTNER_STEP } from '../src/server/migration-partner.js';
import { SHARED_ENTRIES_STEP } from '../src/server/migration-shared-entries.js';
import { SUBSCRIPTION_CHECKS_STEP } from '../src/server/migration-subscription-checks.js';
import { readMonth } from '../src/server/months.js';
import { insertUser } from './helpers/sql.js';

// tests/category-migration.test.js: (KD1)-(KD7) i ARKITEKTUR.md del 13, spec
// delsteg 1, mot en tillfällig PGlite-katalog med today och now inskickade och
// serverloggen fångad.

const NU = '2026-11-20T09:30:00.000Z';
const IDAG = '2026-11-20';
const M = monthOfIsoDate(IDAG);
const ANDRA_IDAG = '2026-12-02';
const TYST = Object.freeze({ log: () => {} });

const GAMLA_NYCKLAR = Object.freeze(['housing', 'subscription', 'insurance', 'transport', 'loan', 'other', 'gym']);
const SLAG = Object.freeze(['income', 'expense', 'saving']);
const POSTTABELLER = Object.freeze(['templates', 'month_items']);
// Belopp på minst 1 000 kr, så att inget belopp är lika med något tal i
// serverloggens rad (ARKITEKTUR.md del 13, "Loggen över vad migreringen flyttade").
const BELOPP = Object.freeze([150000, 263400]);
const TAKMANADER = Object.freeze(['2026-10', '2026-11']);

const OVRIGT_TEXT = 'Övrigt har delats upp i Övrig fast kostnad och Övrigt. Ditt budgettak gäller nu Övrigt (rörliga utgifter).';

// Varje tabell som steget kan röra, med kolumnen att sortera på.
const ALLA_TABELLER = Object.freeze([
  ['users', 'id'], ['templates', 'id'], ['month_items', 'id'], ['overrides', 'id'], ['budgets', 'id'],
  ['bills', 'id'], ['goals', 'id'], ['goal_deposits', 'id'], ['categories', 'id'], ['category_settings', 'id'],
  ['migration_log', 'id'], ['account_notices', 'id'], ['goal_counting_start', 'user_id'],
  ['saving_overlap_dismissals', 'id']
]);

async function nyKatalog(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-kategoristeg-'));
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

// En databas i version 2, fylld av fyll(db).
async function version2(target, fyll) {
  await medDatabas(target, { ...TYST, steps: [] }, async (db) => {
    assert.deepEqual(await readRows(db, 'SELECT version FROM schema_version'), [{ version: 2 }]);
    await fyll(db);
  });
}

// Kör kategoristeget en gång, och vid andra: true en gång till som version 4.
async function migrera(target, { today = IDAG, now = NU, andra = false } = {}) {
  const rader = [];
  const steps = andra
    ? [CATEGORIES_STEP, Object.freeze({ version: 4, up: CATEGORIES_STEP.up })]
    : [CATEGORIES_STEP];
  await medDatabas(target, { steps, today, now, log: (rad) => rader.push(rad) }, async () => {});
  return rader;
}

async function ögonblicksbild(db) {
  const bild = {};
  for (const [tabell, ordning] of ALLA_TABELLER) {
    bild[tabell] = await readRows(db, `SELECT * FROM ${tabell} ORDER BY ${ordning}`);
  }
  return bild;
}

async function konto(db, id) {
  await insertUser(db, id, `${id}@example.se`, NU);
}

async function mall(db, { id, userId, kind, category, amountOre }) {
  await write(
    db,
    `INSERT INTO templates (id, user_id, series_id, kind, name, amount_ore, category, interval, start_date, from_month, created_at)
     VALUES (?, ?, ?, ?, 'Post', ?, ?, 'monthly', '2026-01-25', '2026-01', ?)`,
    [id, userId, id, kind, amountOre, category, NU]
  );
}

async function engangspost(db, { id, userId, month, kind, category, amountOre, name = 'Post' }) {
  await write(
    db,
    `INSERT INTO month_items (id, user_id, month, kind, name, amount_ore, category, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, month, kind, name, amountOre, category, NU]
  );
}

async function tak(db, { id, userId, month, category, amountOre }) {
  await write(
    db,
    'INSERT INTO budgets (id, user_id, month, category, amount_ore, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, userId, month, category, amountOre, NU]
  );
}

const BLANDAT = 'u-blandat';

function kontoId(tabell, kind, nyckel) {
  return `u-${tabell}-${kind}-${nyckel}`;
}

// Ett konto per kombination av gammal nyckel, slag och tabell med två rader, och
// ett konto per gammal nyckel med tak i två månader.
async function fyllMappning(db) {
  for (const tabell of POSTTABELLER) {
    for (const kind of SLAG) {
      for (const nyckel of GAMLA_NYCKLAR) {
        const userId = kontoId(tabell, kind, nyckel);
        await konto(db, userId);
        for (const [i, amountOre] of BELOPP.entries()) {
          const id = `${userId}-${i}`;
          if (tabell === 'templates') {
            await mall(db, { id, userId, kind, category: nyckel, amountOre });
          } else {
            await engangspost(db, { id, userId, month: M, kind, category: nyckel, amountOre });
          }
        }
      }
    }
  }
  for (const nyckel of GAMLA_NYCKLAR) {
    const userId = kontoId('budgets', 'tak', nyckel);
    await konto(db, userId);
    for (const [i, month] of TAKMANADER.entries()) {
      await tak(db, { id: `${userId}-${i}`, userId, month, category: nyckel, amountOre: BELOPP[i] });
    }
  }
  // Ett konto med flyttade rader i alla tre tabellerna: det räknas en gång i
  // serverloggens <konton>, men får tre rader i migration_log.
  await konto(db, BLANDAT);
  for (const [i, amountOre] of BELOPP.entries()) {
    await mall(db, { id: `${BLANDAT}-mall-${i}`, userId: BLANDAT, kind: 'income', category: 'other', amountOre });
    await engangspost(db, { id: `${BLANDAT}-post-${i}`, userId: BLANDAT, month: M, kind: 'saving', category: 'gym', amountOre });
    await tak(db, { id: `${BLANDAT}-tak-${i}`, userId: BLANDAT, month: TAKMANADER[i], category: 'other', amountOre });
  }
}

// Det steget ska ha gjort, räknat ur mappningsfunktionen.
function förväntadLogg() {
  const rader = [];
  for (const tabell of POSTTABELLER) {
    for (const kind of SLAG) {
      for (const nyckel of GAMLA_NYCKLAR) {
        const till = migratedCategoryKey(nyckel, kind, tabell);
        if (till !== nyckel) {
          rader.push({ user_id: kontoId(tabell, kind, nyckel), version: 3, table_name: tabell, kind, from_value: nyckel, to_value: till, row_count: BELOPP.length, created_at: NU });
        }
      }
    }
  }
  for (const nyckel of GAMLA_NYCKLAR) {
    const till = migratedCategoryKey(nyckel, null, 'budgets');
    if (till !== nyckel) {
      rader.push({ user_id: kontoId('budgets', 'tak', nyckel), version: 3, table_name: 'budgets', kind: null, from_value: nyckel, to_value: till, row_count: TAKMANADER.length, created_at: NU });
    }
  }
  rader.push(
    { user_id: BLANDAT, version: 3, table_name: 'templates', kind: 'income', from_value: 'other', to_value: 'other_income', row_count: BELOPP.length, created_at: NU },
    { user_id: BLANDAT, version: 3, table_name: 'month_items', kind: 'saving', from_value: 'gym', to_value: 'other_savings', row_count: BELOPP.length, created_at: NU },
    { user_id: BLANDAT, version: 3, table_name: 'budgets', kind: null, from_value: 'other', to_value: 'other_variable', row_count: TAKMANADER.length, created_at: NU }
  );
  return rader;
}

function sorteradLogg(rader) {
  return [...rader].sort((a, b) => (`${a.user_id}|${a.table_name}` < `${b.user_id}|${b.table_name}` ? -1 : 1));
}

async function läsLogg(db) {
  const rader = await readRows(db, 'SELECT user_id, version, table_name, kind, from_value, to_value, row_count, created_at FROM migration_log');
  return sorteradLogg(rader);
}

test('(KD1) varje rad får den nyckel migratedCategoryKey ger, och antal rader och belopp är oförändrade', async (t) => {
  const target = await nyKatalog(t);
  await version2(target, fyllMappning);
  const läs = async (db) => {
    const bild = {};
    for (const tabell of [...POSTTABELLER, 'budgets']) {
      bild[tabell] = await readRows(db, `SELECT * FROM ${tabell} ORDER BY id`);
    }
    return bild;
  };
  const före = await medDatabas(target, { ...TYST, steps: [] }, läs);
  await migrera(target);
  await medDatabas(target, { ...TYST, steps: [CATEGORIES_STEP] }, async (db) => {
    const efter = await läs(db);
    for (const tabell of [...POSTTABELLER, 'budgets']) {
      assert.equal(efter[tabell].length, före[tabell].length, `antal rader i ${tabell}`);
      for (const [i, rad] of före[tabell].entries()) {
        const kind = tabell === 'budgets' ? null : rad.kind;
        const ny = efter[tabell][i];
        assert.equal(ny.id, rad.id, `${tabell} ${rad.id}`);
        assert.equal(ny.amount_ore, rad.amount_ore, `belopp ${tabell} ${rad.id}`);
        assert.equal(ny.category, migratedCategoryKey(rad.category, kind, tabell), `nyckel ${tabell} ${rad.id} (${rad.category}, ${kind})`);
      }
    }
    // Nycklarna som redan är giltiga för radens slag står kvar.
    const hyra = efter.templates.find((rad) => rad.id === `${kontoId('templates', 'expense', 'housing')}-0`);
    assert.equal(hyra.category, 'housing');
    const övrigt = efter.templates.find((rad) => rad.id === `${kontoId('templates', 'expense', 'other')}-0`);
    assert.equal(övrigt.category, 'other_fixed');
    const rörlig = efter.month_items.find((rad) => rad.id === `${kontoId('month_items', 'expense', 'other')}-0`);
    assert.equal(rörlig.category, 'other_variable');
  });
});

test('(KD2) steget en andra gång ändrar ingen tabell och skriver inga nya rader', async (t) => {
  const target = await nyKatalog(t);
  await version2(target, fyllMappning);
  await migrera(target);
  const första = await medDatabas(target, { ...TYST, steps: [CATEGORIES_STEP] }, ögonblicksbild);
  assert.notEqual(första.migration_log.length, 0);
  assert.notEqual(första.goal_counting_start.length, 0);
  const rader = await migrera(target, { andra: true });
  await medDatabas(target, { ...TYST, steps: [CATEGORIES_STEP, Object.freeze({ version: 4, up: CATEGORIES_STEP.up })] }, async (db) => {
    assert.deepEqual(await readRows(db, 'SELECT version FROM schema_version'), [{ version: 4 }]);
    const andra = await ögonblicksbild(db);
    for (const [tabell] of ALLA_TABELLER) {
      assert.deepEqual(andra[tabell], första[tabell], tabell);
    }
  });
  assert.deepEqual(rader, ['Migreringssteg 3: 0 rader fick ny kategori i 0 konton.']);
});

test('(KD3) migration_log har exakt en rad per konto och flytt, med antalet rader', async (t) => {
  const target = await nyKatalog(t);
  await version2(target, fyllMappning);
  await migrera(target);
  await medDatabas(target, { ...TYST, steps: [CATEGORIES_STEP] }, async (db) => {
    assert.deepEqual(await läsLogg(db), sorteradLogg(förväntadLogg()));
    const id = await readRows(db, 'SELECT id FROM migration_log');
    assert.equal(new Set(id.map((rad) => rad.id)).size, id.length, 'varje loggrad har ett eget id');
  });
});

test('(KD4) serverloggen är exakt mallens rad med testdatans tal, och raden med 0 efter en andra körning', async (t) => {
  const target = await nyKatalog(t);
  await version2(target, fyllMappning);
  const väntad = förväntadLogg();
  const antalRader = väntad.reduce((summa, rad) => summa + rad.row_count, 0);
  const antalKonton = new Set(väntad.map((rad) => rad.user_id)).size;
  assert.deepEqual([antalRader, antalKonton], [74, 35]);
  for (const belopp of BELOPP) {
    for (const tal of [3, antalRader, antalKonton]) {
      assert.notEqual(belopp, tal);
      assert.notEqual(belopp / 100, tal);
    }
  }
  const första = await migrera(target);
  const andra = await migrera(target, { andra: true });
  assert.deepEqual([...första, ...andra], [
    `Migreringssteg 3: ${antalRader} rader fick ny kategori i ${antalKonton} konton.`,
    'Migreringssteg 3: 0 rader fick ny kategori i 0 konton.'
  ]);
  // Raderna innehåller inget belopp i någon stavning.
  for (const rad of första) {
    for (const belopp of BELOPP) {
      for (const stavning of [String(belopp), String(belopp / 100), (belopp / 100).toFixed(2), (belopp / 100).toFixed(2).replace('.', ','), formatSek(belopp)]) {
        assert.equal(rad.includes(stavning), false, stavning);
      }
    }
  }
});

// En session för kontot, så att API:t kan anropas mot den migrerade katalogen.
async function session(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await write(
    db,
    'INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    [`s-${userId}`, userId, crypto.createHash('sha256').update(token).digest('hex'), NU, '2099-01-01T00:00:00.000Z']
  );
  return `${SESSION_COOKIE_NAME}=${token}`;
}

function makeRequest(method, body, cookie) {
  const req = new EventEmitter();
  req.method = method;
  req.headers = { cookie };
  req.socket = { remoteAddress: '198.51.100.7' };
  setImmediate(() => {
    if (body !== undefined) {
      req.emit('data', Buffer.from(JSON.stringify(body), 'utf8'));
    }
    req.emit('end');
  });
  return req;
}

// Anropar API:t mot katalogen target, som delad databas.
async function medApi(t, target, work) {
  const { handleApiRequest } = await import('../src/server/api.js');
  const tidigare = process.env.HEMOCHEKONOMI_DB_FILE;
  process.env.HEMOCHEKONOMI_DB_FILE = target;
  await closeDatabase();
  try {
    const call = async (method, pathname, { body, cookie } = {}) => {
      const res = {
        statusCode: null,
        chunks: [],
        writeHead(statusCode) {
          this.statusCode = statusCode;
          return this;
        },
        end(chunk) {
          if (chunk !== undefined) {
            this.chunks.push(chunk);
          }
        }
      };
      await handleApiRequest(makeRequest(method, body, cookie), res, pathname, NU);
      const text = res.chunks.join('');
      return { status: res.statusCode, body: text === '' ? null : JSON.parse(text) };
    };
    return await work(await getDatabase(), call);
  } finally {
    await closeDatabase();
    if (tidigare === undefined) {
      delete process.env.HEMOCHEKONOMI_DB_FILE;
    } else {
      process.env.HEMOCHEKONOMI_DB_FILE = tidigare;
    }
  }
}

// Summorna före steget: monthTotals över månadens engångsposter, som readMonth
// räknade dem före kategoristeget. readMonth själv går inte att köra mot version
// 2 (den läser tabeller steget skapar), och kontona i proven nedan har inga mallar.
async function summorFöre(db, userId, month) {
  const rader = await readRows(db, 'SELECT kind, amount_ore FROM month_items WHERE user_id = ? AND month = ?', [userId, month]);
  return monthTotals(rader.map((rad) => ({ kind: rad.kind, amountOre: rad.amount_ore })));
}

test('(KD5) notisen om Övrigt: ett konto med tak på other får en, ett med tak bara på en okänd nyckel och ett utan tak ingen', async (t) => {
  const target = await nyKatalog(t);
  const MED_OVRIGT = 'u-tak-ovrigt';
  const OKAND = 'u-tak-okand';
  const UTAN = 'u-utan-tak';
  const månader = ['2026-10', '2026-11'];
  await version2(target, async (db) => {
    for (const id of [MED_OVRIGT, OKAND, UTAN]) {
      await konto(db, id);
      for (const month of månader) {
        await engangspost(db, { id: `${id}-in-${month}`, userId: id, month, kind: 'income', category: 'other', amountOre: 3100000 });
        await engangspost(db, { id: `${id}-ut-${month}`, userId: id, month, kind: 'expense', category: 'other', amountOre: 450000 });
        await engangspost(db, { id: `${id}-sp-${month}`, userId: id, month, kind: 'saving', category: 'loan', amountOre: 120000 });
      }
    }
    await tak(db, { id: 'b-1', userId: MED_OVRIGT, month: '2026-10', category: 'other', amountOre: 500000 });
    await tak(db, { id: 'b-2', userId: MED_OVRIGT, month: '2026-11', category: 'other', amountOre: 610000 });
    await tak(db, { id: 'b-3', userId: MED_OVRIGT, month: '2026-11', category: 'housing', amountOre: 900000 });
    await tak(db, { id: 'b-4', userId: OKAND, month: '2026-11', category: 'gym', amountOre: 300000 });
  });
  const före = await medDatabas(target, { ...TYST, steps: [] }, async (db) => {
    const summor = {};
    for (const id of [MED_OVRIGT, OKAND, UTAN]) {
      for (const month of månader) {
        summor[`${id} ${month}`] = await summorFöre(db, id, month);
      }
    }
    return summor;
  });

  await migrera(target);

  await medApi(t, target, async (db, call) => {
    const notiser = await readRows(db, 'SELECT user_id, kind, month, shown_at, created_at FROM account_notices ORDER BY user_id');
    assert.deepEqual(notiser, [{ user_id: MED_OVRIGT, kind: 'other_budget_moved', month: M, shown_at: null, created_at: NU }]);
    assert.deepEqual(
      await readRows(db, 'SELECT id, category, amount_ore FROM budgets ORDER BY id'),
      [
        { id: 'b-1', category: 'other_variable', amount_ore: 500000 },
        { id: 'b-2', category: 'other_variable', amount_ore: 610000 },
        { id: 'b-3', category: 'housing', amount_ore: 900000 },
        { id: 'b-4', category: 'other_variable', amount_ore: 300000 }
      ]
    );
    for (const id of [MED_OVRIGT, OKAND, UTAN]) {
      for (const month of månader) {
        assert.deepEqual((await readMonth(id, month, { db })).totals, före[`${id} ${month}`], `${id} ${month}`);
      }
    }
    const svar = await call('GET', '/api/notiser', { cookie: await session(db, MED_OVRIGT) });
    assert.equal(svar.status, 200);
    assert.deepEqual(svar.body, { notices: [{ kind: 'other_budget_moved', text: OVRIGT_TEXT }] });
    for (const id of [OKAND, UTAN]) {
      const tomt = await call('GET', '/api/notiser', { cookie: await session(db, id) });
      assert.deepEqual(tomt.body, { notices: [] }, id);
    }
  });

  // Ett tak på den gamla nyckeln som skrivs utanför API:t efter den första
  // körningen: den andra körningen flyttar det, men ger ingen andra notis.
  // medApi öppnade med de förvalda stegen, så databasen är redan i version 13.
  const andraKörningen = [CATEGORIES_STEP, BILLS_STEP, LOGIN_CODES_STEP, EXCHANGE_RATES_STEP, ACCOUNT_CODES_STEP, SAVE_REQUESTS_STEP, BINDING_STEP, SUBSCRIPTION_CHECKS_STEP, MAILINGS_STEP, PARTNER_STEP, SHARED_ENTRIES_STEP, Object.freeze({ version: SHARED_ENTRIES_STEP.version + 1, up: CATEGORIES_STEP.up })];
  await medDatabas(target, { ...TYST, steps: andraKörningen.slice(0, -1) }, async (db) => {
    await tak(db, { id: 'b-5', userId: MED_OVRIGT, month: '2026-12', category: 'other', amountOre: 720000 });
  });
  await medDatabas(target, { steps: andraKörningen, today: ANDRA_IDAG, now: NU, log: () => {} }, async () => {});
  await medDatabas(target, { ...TYST, steps: andraKörningen }, async (db) => {
    assert.deepEqual(
      await readRows(db, 'SELECT user_id, kind, month FROM account_notices ORDER BY user_id'),
      [{ user_id: MED_OVRIGT, kind: 'other_budget_moved', month: M }],
      'en andra körning ger ingen andra notis'
    );
    assert.deepEqual(await readRows(db, "SELECT category, amount_ore FROM budgets WHERE id = 'b-5'"), [{ category: 'other_variable', amount_ore: 720000 }]);
  });
});

const MAL = 'g-resa';

async function insattning(db, { id, userId, goalId = MAL, amountOre, madeOn }) {
  await write(
    db,
    'INSERT INTO goal_deposits (id, user_id, goal_id, amount_ore, made_on, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, userId, goalId, amountOre, madeOn, NU]
  );
}

async function sparmal(db, userId, id = MAL) {
  await write(
    db,
    "INSERT INTO goals (id, user_id, name, target_ore, target_date, created_at) VALUES (?, ?, 'Resa', 5000000, NULL, ?)",
    [id, userId, NU]
  );
}

test('(KD5) (KD6) notisens månad och startmånaden är månaden i today, också när now ligger i en annan månad', async (t) => {
  // now är UTC och today lokal tid: kring midnatt den sista i månaden ligger de i
  // olika månader (LARDOMAR.md 2026-11-25).
  const target = await nyKatalog(t);
  const KONTO_MED_TAK = 'u-midnatt';
  await version2(target, async (db) => {
    await konto(db, KONTO_MED_TAK);
    await tak(db, { id: 'b-midnatt', userId: KONTO_MED_TAK, month: '2026-11', category: 'other', amountOre: 500000 });
  });
  await migrera(target, { now: '2026-11-30T23:30:00.000Z', today: '2026-12-01' });
  await medDatabas(target, { ...TYST, steps: [CATEGORIES_STEP] }, async (db) => {
    assert.deepEqual(await readRows(db, 'SELECT month, created_at FROM account_notices'), [{ month: '2026-12', created_at: '2026-11-30T23:30:00.000Z' }]);
    assert.deepEqual(await readRows(db, 'SELECT from_month, created_at FROM goal_counting_start'), [{ from_month: '2026-12', created_at: '2026-11-30T23:30:00.000Z' }]);
  });
});

test('(KD6) historiken är orörd: insättningar räknas från startmånaden, med tecken, och en senare insättning före S ändrar inget', async (t) => {
  const target = await nyKatalog(t);
  const KONTO = 'u-historik';
  const månader = ['2026-08', '2026-09', '2026-10', M, shiftMonth(M, 1)];
  await version2(target, async (db) => {
    await konto(db, KONTO);
    await sparmal(db, KONTO);
    for (const month of månader) {
      await engangspost(db, { id: `lon-${month}`, userId: KONTO, month, kind: 'income', category: 'other', amountOre: 3200000 });
    }
    // Insättningar och uttag i två månader före M, den sista dagen i M - 1,
    // den första dagen i M, ett uttag i M och en insättning i M + 1. Alla har
    // created_at i M, så att en jämförelse mot created_at skulle räkna dem.
    await insattning(db, { id: 'd-1', userId: KONTO, amountOre: 210000, madeOn: '2026-08-10' });
    await insattning(db, { id: 'd-2', userId: KONTO, amountOre: -35000, madeOn: '2026-08-20' });
    await insattning(db, { id: 'd-3', userId: KONTO, amountOre: 180000, madeOn: '2026-09-15' });
    await insattning(db, { id: 'd-4', userId: KONTO, amountOre: -42000, madeOn: '2026-09-28' });
    await insattning(db, { id: 'd-5', userId: KONTO, amountOre: 125000, madeOn: '2026-10-31' });
    await insattning(db, { id: 'd-6', userId: KONTO, amountOre: 133000, madeOn: '2026-11-01' });
    await insattning(db, { id: 'd-7', userId: KONTO, amountOre: -47000, madeOn: '2026-11-15' });
    await insattning(db, { id: 'd-8', userId: KONTO, amountOre: 156000, madeOn: '2026-12-05' });
  });
  const före = await medDatabas(target, { ...TYST, steps: [] }, async (db) => {
    const summor = {};
    for (const month of månader) {
      summor[month] = await summorFöre(db, KONTO, month);
    }
    return summor;
  });

  await migrera(target);

  await medApi(t, target, async (db, call) => {
    assert.deepEqual(await readRows(db, 'SELECT from_month FROM goal_counting_start WHERE user_id = ?', [KONTO]), [{ from_month: M }]);
    for (const month of ['2026-08', '2026-09', '2026-10']) {
      assert.deepEqual((await readMonth(KONTO, month, { db })).totals, före[month], `${month} före M`);
    }
    const ändring = { [M]: 133000 - 47000, [shiftMonth(M, 1)]: 156000 };
    for (const [month, delta] of Object.entries(ändring)) {
      const efter = (await readMonth(KONTO, month, { db })).totals;
      assert.deepEqual(efter, {
        ...före[month],
        savingOre: före[month].savingOre + delta,
        leftOre: före[month].leftOre - delta
      }, `${month}`);
    }
    // Insättningarna står som poster i månaden, med sparmålets namn och kategorin goals.
    const poster = (await readMonth(KONTO, M, { db })).items.filter((post) => post.goalId !== null);
    assert.deepEqual(poster.map((post) => [post.id, post.kind, post.name, post.amountOre, post.category, post.goalId, post.occurredOn]), [
      ['d-6', 'saving', 'Resa', 133000, 'goals', MAL, '2026-11-01'],
      ['d-7', 'saving', 'Resa', -47000, 'goals', MAL, '2026-11-15']
    ]);

    const cookie = await session(db, KONTO);
    const svar = await call('POST', `/api/sparmal/${MAL}/insattning`, { cookie, body: { amountSek: '777', madeOn: '2026-10-15' } });
    assert.equal(svar.status, 201, JSON.stringify(svar.body));
    assert.deepEqual((await readMonth(KONTO, '2026-10', { db })).totals, före['2026-10'], 'en insättning före S räknas inte');
  });
});

test('(KD6) ingen dubbelräkning: månadens sparande är posten plus insättningarna, och en post i Sparmål avvisas', async (t) => {
  const target = await nyKatalog(t);
  const KONTO = 'u-dubbel';
  const ANNAT = 'u-annat-konto';
  await version2(target, async (db) => {
    await konto(db, KONTO);
    await sparmal(db, KONTO);
    // Ett annat kontos insättning samma månad räknas inte här.
    await konto(db, ANNAT);
    await sparmal(db, ANNAT, 'g-annat');
    await insattning(db, { id: 'd-annat', userId: ANNAT, goalId: 'g-annat', amountOre: 999000, madeOn: '2026-11-03' });
    await engangspost(db, { id: 'spar', userId: KONTO, month: M, kind: 'saving', category: 'loan', amountOre: 310000 });
    await insattning(db, { id: 'd-1', userId: KONTO, amountOre: 205000, madeOn: '2026-11-03' });
    await insattning(db, { id: 'd-2', userId: KONTO, amountOre: 251000, madeOn: '2026-11-21' });
    await insattning(db, { id: 'd-0', userId: KONTO, amountOre: 119000, madeOn: '2026-10-04' });
  });
  await migrera(target);
  await medApi(t, target, async (db, call) => {
    const { totals, items } = await readMonth(KONTO, M, { db });
    assert.equal(totals.savingOre, 310000 + 205000 + 251000);
    assert.equal(items.length, 3);
    const [mål] = await readGoals(KONTO, IDAG, { db });
    assert.equal(mål.savedOre, 205000 + 251000 + 119000, 'sparmålets förlopp räknar varje insättning');

    const cookie = await session(db, KONTO);
    const post = await call('POST', `/api/manad/${M}`, { cookie, body: { kind: 'saving', name: 'Resa', amountSek: '500', category: 'goals' } });
    assert.equal(post.status, 400);
    assert.deepEqual(post.body, {
      error: 'Sparande till ett sparmål läggs in som en insättning på sparmålet.',
      fieldErrors: [{ field: 'category', message: 'Sparande till ett sparmål läggs in som en insättning på sparmålet.' }]
    });
  });
});

test('(KD6) summorna är lika före och efter steget för ett konto utan insättningar', async (t) => {
  const target = await nyKatalog(t);
  const KONTO = 'u-utan-insattningar';
  const månader = ['2026-09', '2026-10', M, shiftMonth(M, 1)];
  await version2(target, async (db) => {
    await konto(db, KONTO);
    let n = 0;
    for (const month of månader) {
      for (const [kind, nyckel, amountOre] of [['income', 'other', 2900000], ['income', 'housing', 410000], ['expense', 'gym', 61000], ['expense', 'other', 230000], ['saving', 'other', 180000]]) {
        n += 1;
        await engangspost(db, { id: `p-${n}`, userId: KONTO, month, kind, category: nyckel, amountOre: amountOre + n });
      }
    }
  });
  const före = await medDatabas(target, { ...TYST, steps: [] }, async (db) => {
    const summor = {};
    for (const month of månader) {
      summor[month] = await summorFöre(db, KONTO, month);
    }
    return summor;
  });
  await migrera(target);
  await medDatabas(target, { ...TYST, steps: MIGRATION_STEPS, today: IDAG, now: NU }, async (db) => {
    for (const month of månader) {
      assert.deepEqual((await readMonth(KONTO, month, { db })).totals, före[month], month);
    }
  });
});

test('(KD7) month_items.source är manual för varje befintlig rad efter steget', async (t) => {
  const target = await nyKatalog(t);
  await version2(target, fyllMappning);
  await migrera(target);
  await medDatabas(target, { ...TYST, steps: [CATEGORIES_STEP] }, async (db) => {
    const rader = await readRows(db, 'SELECT source, COUNT(*) AS n FROM month_items GROUP BY source');
    assert.deepEqual(rader, [{ source: 'manual', n: (SLAG.length * GAMLA_NYCKLAR.length + 1) * BELOPP.length }]);
  });
});
