import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { authenticate, logIn } from '../src/server/auth.js';
import { DATABASE_MESSAGES, DatabaseError, SCHEMA_VERSION, openDatabase, readRows, write } from '../src/server/db.js';
import { BILLS_STEP } from '../src/server/migration-bills.js';
import { CATEGORIES_STEP } from '../src/server/migration-categories.js';
import { LOGIN_CODES_STEP } from '../src/server/migration-login-codes.js';
import { readMonth } from '../src/server/months.js';
import { ServerStartError, asStartError } from '../src/server/server.js';

// ARKITEKTUR.md del 14, "Migreringssteg 5", (MI1) och (MI2).

const NU = '2026-12-27T10:00:00.000Z';
const IDAG = '2026-12-27';
const MANAD = '2026-12';
const TYST = Object.freeze({ log: () => {}, today: IDAG, now: NU });
const TILL_VERSION_4 = Object.freeze([CATEGORIES_STEP, BILLS_STEP]);
const LOSENORD = 'ett gammalt lösenord';
const TESTVERSION = 'Databasen kommer från en testversion av appen där lösenorden var borttagna, och den går inte att använda. Flytta undan databaskatalogen och starta igen, så skapas en ny.';

async function nyKatalog(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-kod-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return path.join(dir, 'databas');
}

async function medDatabas(target, options, work) {
  const db = await openDatabase(target, { ...TYST, ...options });
  try {
    return await work(db);
  } finally {
    await db.close();
  }
}

async function tabeller(db) {
  const rader = await readRows(
    db,
    'SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY table_name'
  );
  return rader.map((rad) => rad.table_name);
}

async function kolumner(db, tabell) {
  const rader = await readRows(
    db,
    'SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? ORDER BY column_name',
    [tabell]
  );
  return rader.map((rad) => rad.column_name);
}

async function schemat(db) {
  return {
    version: await readRows(db, 'SELECT version FROM schema_version'),
    tabeller: await tabeller(db),
    kolumner: await readRows(
      db,
      `SELECT table_name, column_name, data_type, collation_name, is_nullable, column_default
         FROM information_schema.columns WHERE table_schema = current_schema()
        ORDER BY table_name, column_name`
    ),
    villkor: await readRows(
      db,
      `SELECT conrelid::regclass::text AS tabell, conname, contype::text AS slag, pg_get_constraintdef(oid) AS villkor
         FROM pg_constraint WHERE connamespace = current_schema()::regnamespace
        ORDER BY 1, 2`
    ),
    index: await readRows(db, 'SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = current_schema() ORDER BY indexname')
  };
}

test('(MI1) en tom databas och databaser i version 2, 3 och 4 får samma schema, också efter en öppning till', async (t) => {
  const mål = await nyKatalog(t);
  const facit = await medDatabas(mål, {}, schemat);
  assert.deepEqual(facit.version, [{ version: SCHEMA_VERSION }]);
  for (const tabell of ['login_attempts', 'password_resets', 'login_codes']) {
    assert.equal(facit.tabeller.includes(tabell), true, tabell);
  }
  assert.deepEqual(facit.kolumner.filter((k) => k.table_name === 'users').map((k) => k.column_name), ['created_at', 'email', 'id', 'password_hash', 'password_salt']);
  assert.deepEqual(facit.kolumner.filter((k) => k.table_name === 'login_codes').map((k) => [k.column_name, k.data_type, k.collation_name, k.is_nullable]), [
    ['attempts', 'integer', null, 'NO'],
    ['code_hash', 'text', null, 'NO'],
    ['created_at', 'text', 'C', 'NO'],
    ['email', 'text', null, 'NO'],
    ['expires_at', 'text', 'C', 'NO'],
    ['id', 'text', null, 'NO'],
    ['password_hash', 'text', null, 'NO'],
    ['password_salt', 'text', null, 'NO'],
    ['request_ip', 'text', null, 'NO'],
    ['token_hash', 'text', null, 'NO'],
    ['used_at', 'text', 'C', 'YES']
  ]);
  assert.deepEqual(
    facit.villkor.filter((v) => v.tabell === 'login_codes' && v.slag !== 'n').map((v) => v.villkor),
    ['CHECK ((attempts >= 0))', 'PRIMARY KEY (id)', 'UNIQUE (token_hash)']
  );
  const index = facit.index.filter((i) => i.indexname.startsWith('idx_login_codes')).map((i) => [i.indexname, i.indexdef.split(' USING ')[1]]);
  assert.deepEqual(index, [
    ['idx_login_codes_email', 'btree (email, created_at)'],
    ['idx_login_codes_ip', 'btree (request_ip, created_at)']
  ]);
  assert.deepEqual(await medDatabas(mål, {}, schemat), facit, 'en andra öppning');

  for (const [version, steps] of [[2, []], [3, [CATEGORIES_STEP]], [4, TILL_VERSION_4]]) {
    const target = await nyKatalog(t);
    await medDatabas(target, { steps }, async (db) => {
      assert.deepEqual(await readRows(db, 'SELECT version FROM schema_version'), [{ version }]);
      assert.equal((await tabeller(db)).includes('login_codes'), false);
    });
    assert.deepEqual(await medDatabas(target, {}, schemat), facit, `från version ${version}`);
    assert.deepEqual(await medDatabas(target, {}, schemat), facit, `från version ${version}, en andra öppning`);
  }
});

test('(MI1) finns schema_version men saknar rad byggs schemat från början', async (t) => {
  const facit = await medDatabas(await nyKatalog(t), {}, schemat);
  const target = await nyKatalog(t);
  await medDatabas(target, { steps: [] }, async (db) => {
    for (const tabell of (await tabeller(db)).filter((namn) => namn !== 'schema_version')) {
      await write(db, `DROP TABLE ${tabell} CASCADE`);
    }
    await write(db, 'DELETE FROM schema_version');
    assert.deepEqual(await tabeller(db), ['schema_version']);
  });
  assert.deepEqual(await medDatabas(target, {}, schemat), facit);
});

test('(MI1) en databas i version 5 utan lösenordskolumnerna vägras med ett tydligt besked, och inget i den ändras', async (t) => {
  const target = await nyKatalog(t);
  const före = await medDatabas(target, {}, async (db) => {
    await write(db, "INSERT INTO users (id, email, password_hash, password_salt, created_at) VALUES ('u-a', 'anna@example.se', 'h', 's', ?)", [NU]);
    await write(db, "INSERT INTO goals (id, user_id, name, target_ore, created_at) VALUES ('go', 'u-a', 'Resa', 100, ?)", [NU]);
    await write(db, 'ALTER TABLE users DROP COLUMN password_hash, DROP COLUMN password_salt');
    return allaRader(db, await tabeller(db));
  });
  const fel = await openDatabase(target, TYST).then(
    (db) => db.close().then(() => null),
    (error) => error
  );
  assert.ok(fel instanceof DatabaseError, 'felet är DatabaseError');
  assert.equal(fel.message, TESTVERSION);
  assert.equal(fel.message, DATABASE_MESSAGES.passwordsMissing);
  const startfel = asStartError(3000, fel);
  assert.ok(startfel instanceof ServerStartError);
  assert.equal(startfel.message, TESTVERSION);

  // Läs databasen direkt: ingen väg i appen öppnar den.
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = await PGlite.create(target);
  try {
    const db = { run: async (sql, params) => pg.query(sql.replace('?', '$1'), params) };
    assert.deepEqual(await allaRader(db, Object.keys(före)), före);
  } finally {
    await pg.close();
  }
});

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');

// En databas i version 4 med två konton, en session som gäller, en återkallad
// och minst en rad i varje tabell. Anna har alla posterna.
async function fyllVersion4(db) {
  const skriv = (sql, ...params) => write(db, sql, params);
  // Hashen görs här och inte med auth.js, så att en ändrad hashning skulle synas.
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(LOSENORD, salt, 64).toString('hex');
  for (const [id, email] of [['u-a', 'anna@example.se'], ['u-b', 'berit@example.se']]) {
    await skriv('INSERT INTO users (id, email, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?)', id, email, hash, salt.toString('hex'), NU);
  }
  await skriv("INSERT INTO login_attempts (id, email, request_ip, created_at, succeeded) VALUES ('la', 'anna@example.se', 'ip', ?, 1)", NU);
  await skriv("INSERT INTO password_resets (id, user_id, token_hash, created_at, expires_at, request_ip) VALUES ('pr', 'u-a', 'h', ?, ?, 'ip')", NU, NU);
  for (const [id, hash, återkallad] of [['s-1', sha('gäller'), null], ['s-2', sha('återkallad'), NU]]) {
    await skriv(
      "INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, revoked_at) VALUES (?, 'u-a', ?, ?, '2027-01-20T10:00:00.000Z', ?)",
      id, hash, NU, återkallad
    );
  }
  for (const user of ['u-a', 'u-b']) {
    await skriv("INSERT INTO goal_counting_start (user_id, from_month, created_at) VALUES (?, '2026-10', ?)", user, NU);
  }
  await skriv(
    `INSERT INTO templates (id, user_id, series_id, kind, name, amount_ore, category, interval, start_date, from_month, created_at, is_bill, remind_days, bill_reference)
     VALUES ('te', 'u-a', 'te', 'expense', 'Hyra', 1200000, 'housing', 'monthly', '2026-10-25', '2026-10', ?, 1, 3, 'OCR')`, NU);
  await skriv("INSERT INTO month_items (id, user_id, month, kind, name, amount_ore, category, created_at, occurred_on, note) VALUES ('mi', 'u-a', '2026-12', 'expense', 'Mat', 250000, 'groceries', ?, '2026-12-02', 'åäö')", NU);
  await skriv("INSERT INTO overrides (id, user_id, template_id, month, amount_ore, skipped, created_at) VALUES ('ov', 'u-a', 'te', '2026-11', 1300000, 0, ?)", NU);
  await skriv("INSERT INTO budgets (id, user_id, month, category, amount_ore, created_at) VALUES ('bu', 'u-a', '2026-12', 'groceries', 400000, ?)", NU);
  await skriv("INSERT INTO bills (id, user_id, name, amount_ore, due_date, anchor_date, interval, remind_days, paid_at, created_at) VALUES ('bi', 'u-a', 'Gammal', 90000, '2026-10-01', '2026-10-01', NULL, 3, ?, ?)", NU, NU);
  await skriv("INSERT INTO bill_payments (id, user_id, series_id, month, paid_at, created_at) VALUES ('bp', 'u-a', 'te', '2026-10', ?, ?)", NU, NU);
  await skriv("INSERT INTO goals (id, user_id, name, target_ore, target_date, created_at) VALUES ('go', 'u-a', 'Resa', 2000000, '2027-06-01', ?)", NU);
  await skriv("INSERT INTO goal_deposits (id, user_id, goal_id, amount_ore, made_on, created_at) VALUES ('gd', 'u-a', 'go', 150000, '2026-12-20', ?)", NU);
  await skriv("INSERT INTO categories (id, user_id, type, name, icon, color, created_at) VALUES ('ca', 'u-a', 'fixed', 'Gym', 'bolt', 'blue', ?)", NU);
  await skriv("INSERT INTO category_settings (id, user_id, category_key, hidden, name, created_at) VALUES ('cs', 'u-a', 'electricity', 0, 'Ström', ?)", NU);
  await skriv("INSERT INTO migration_log (id, user_id, version, table_name, kind, from_value, to_value, row_count, created_at) VALUES ('ml', 'u-a', 3, 'budgets', NULL, 'food', 'groceries', 1, ?)", NU);
  await skriv("INSERT INTO account_notices (id, user_id, kind, month, created_at) VALUES ('an', 'u-a', 'other_budget_moved', '2026-12', ?)", NU);
  await skriv("INSERT INTO saving_overlap_dismissals (id, user_id, post_key, goal_id, created_at) VALUES ('so', 'u-a', 'item:mi', 'go', ?)", NU);
}

// Varje rad i varje tabell utom schema_version, sorterad på sin text.
async function allaRader(db, namn) {
  const data = {};
  for (const tabell of namn) {
    const rader = await readRows(db, `SELECT * FROM ${tabell}`);
    data[tabell] = rader.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  }
  return data;
}

async function version4MedData(t) {
  const target = await nyKatalog(t);
  const före = await medDatabas(target, { steps: TILL_VERSION_4 }, async (db) => {
    await fyllVersion4(db);
    return allaRader(db, (await tabeller(db)).filter((tabell) => tabell !== 'schema_version'));
  });
  for (const [tabell, rader] of Object.entries(före)) {
    assert.notEqual(rader.length, 0, tabell);
  }
  return { target, före };
}

test('(MI2) version 4 med data: varje rad är oförändrad, sessionen gäller och ägaren loggar in med samma lösenord', async (t) => {
  const { target, före } = await version4MedData(t);
  await medDatabas(target, {}, async (db) => {
    // Steg 9 lägger till bindningstiden i mallarna.
    const templates = före.templates.map((rad) => ({ ...rad, binding_until: null }));
    assert.deepEqual(await allaRader(db, Object.keys(före)), { ...före, templates });
    assert.deepEqual(await readRows(db, 'SELECT * FROM login_codes'), []);

    assert.deepEqual(await authenticate(db, { token: 'gäller', now: NU }), { userId: 'u-a', email: 'anna@example.se' });
    assert.equal(await authenticate(db, { token: 'återkallad', now: NU }), null);

    assert.equal((await logIn(db, { email: 'anna@example.se', password: 'fel lösenord här', now: NU })).status, 401);
    const { status, token } = await logIn(db, { email: 'Anna@example.se', password: LOSENORD, now: NU });
    assert.equal(status, 204);
    const { userId } = await authenticate(db, { token, now: NU });
    assert.equal(userId, 'u-a');
    const namn = (await readMonth(userId, MANAD, { db })).items.map((post) => post.name).sort();
    assert.deepEqual(namn, ['Hyra', 'Mat', 'Resa']);
    assert.equal((await readRows(db, 'SELECT id FROM users')).length, 2);
  });
});

test('(MI2) kastar steget står version 4 kvar med alla rader', async (t) => {
  const { target, före } = await version4MedData(t);
  const avbrott = new Error('steg 5 avbröts');
  const trasigt = Object.freeze({
    version: 5,
    up: async (query, context) => {
      await LOGIN_CODES_STEP.up(query, context);
      throw avbrott;
    }
  });
  const fel = await openDatabase(target, { ...TYST, steps: [...TILL_VERSION_4, trasigt] }).then(
    (db) => db.close().then(() => null),
    (error) => error
  );
  assert.ok(fel instanceof DatabaseError, 'felet är DatabaseError');
  assert.equal(fel.message, DATABASE_MESSAGES.openFailed);
  assert.equal(fel.cause, avbrott);
  await medDatabas(target, { steps: TILL_VERSION_4 }, async (db) => {
    assert.deepEqual(await readRows(db, 'SELECT version FROM schema_version'), [{ version: 4 }]);
    assert.deepEqual(await kolumner(db, 'users'), ['created_at', 'email', 'id', 'password_hash', 'password_salt']);
    assert.equal((await tabeller(db)).includes('login_codes'), false);
    assert.deepEqual(await allaRader(db, Object.keys(före)), före);
  });
});
