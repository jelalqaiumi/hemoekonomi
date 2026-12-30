import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DATABASE_MESSAGES, DatabaseError, MEMORY_PATH, openDatabase, readRows, write } from '../src/server/db.js';
import { SHARED_ENTRIES_STEP } from '../src/server/migration-shared-entries.js';
import { NOW, QUIET, allRows, columnsByTable, fillEveryTable, insert, newTarget, schema, stepsUpTo, user, version, withDatabase } from './helpers/migration.js';

// (GU1) ARKITEKTUR.md, "Etapp 6.6b". Versionen läses ur steget, som är dess enda ägare.

const VERSION = SHARED_ENTRIES_STEP.version;
const STEPS = stepsUpTo(VERSION);
const EARLIER = stepsUpTo(VERSION - 1);

test('(GU1) en tom databas och varje tidigare version får samma schema, också efter en öppning till', async (t) => {
  const target = await newTarget(t);
  const expected = await withDatabase(target, STEPS, schema);
  assert.deepEqual(expected.version, [{ version: VERSION }]);
  assert.deepEqual(await withDatabase(target, STEPS, schema), expected);
  assert.deepEqual(
    expected.columns.filter((column) => column.table_name === 'shared_entries')
      .map((column) => `${column.column_name} ${column.data_type} ${column.collation_name ?? ''} ${column.is_nullable} ${column.column_default ?? ''}`),
    [
      'amount_ore integer  NO ', 'created_at text C NO ', 'entry_id text  NO ', 'kind text  NO ', 'link_id text  NO ', 'mine smallint  NO ', 'name text  YES ',
      'partner_id text  YES ', 'partner_share_ore integer  NO ', 'spent_on text C NO ', 'user_id text  NO '
    ]
  );
  assert.equal(expected.indexes.some(({ indexdef }) => indexdef.endsWith('shared_entries USING btree (partner_id)')), true);
  for (let from = 2; from < VERSION; from += 1) {
    const older = await newTarget(t);
    await withDatabase(older, stepsUpTo(from), async () => {});
    assert.deepEqual(await withDatabase(older, STEPS, schema), expected, `från version ${from}`);
  }
});

test('(GU1) data i varje tabell i versionen före är oförändrad, och den nya tabellen är tom', async (t) => {
  const target = await newTarget(t);
  const before = await withDatabase(target, EARLIER, fillEveryTable);
  assert.equal(Object.values(before).every((rows) => rows.length > 0), true);
  await withDatabase(target, STEPS, async (db) => {
    assert.deepEqual(await version(db), [{ version: VERSION }]);
    assert.deepEqual(await allRows(db, Object.keys(before)), before);
    assert.deepEqual(await allRows(db, ['shared_entries']), { shared_entries: [] });
  });
});

const entry = (userId, changes) => ({
  user_id: userId, entry_id: 'e-1', link_id: 'k', partner_id: null, mine: 1, kind: 'expense', name: 'Middag', amount_ore: 1000, partner_share_ore: 500,
  spent_on: '2026-12-05', created_at: NOW, ...changes
});

async function accounts(db) {
  for (const id of ['anna', 'berit', 'cecilia']) {
    await insert(db, 'users', user(id));
  }
}

test('(GU1) villkoren för en rad', async () => {
  await withDatabase(MEMORY_PATH, STEPS, async (db) => {
    await accounts(db);
    const add = (userId, changes) => insert(db, 'shared_entries', entry(userId, changes));
    await add('anna', { partner_id: 'berit' });
    await add('berit', { partner_id: 'anna', mine: 0 });
    await add('anna', { entry_id: 'hela', partner_share_ore: 1000 });
    await add('anna', { entry_id: 'minsta', amount_ore: 1, partner_share_ore: 1 });
    await add('anna', { entry_id: 'betalning', kind: 'payment', name: null, partner_share_ore: 1000 });
    const CHECK = '23514';
    for (const [name, code, changes] of [
      ['samma rad två gånger i ett konto', '23505', { entry_id: 'e-1' }],
      ['samma rad i en annan lista', '23505', { entry_id: 'e-1', link_id: 'k-2' }],
      ['delen 0', CHECK, { partner_share_ore: 0 }],
      ['delen över beloppet', CHECK, { partner_share_ore: 1001 }],
      ['beloppet 0', CHECK, { amount_ore: 0, partner_share_ore: 0 }],
      ['ett negativt belopp', CHECK, { amount_ore: -5, partner_share_ore: -6 }],
      ['mine 2', CHECK, { mine: 2 }],
      ['ett annat slag', CHECK, { kind: 'annat', name: null, partner_share_ore: 1000 }],
      ['en utgift utan namn', CHECK, { name: null }],
      ['en betalning med namn', CHECK, { kind: 'payment', partner_share_ore: 1000 }],
      ['en betalning med annan del', CHECK, { kind: 'payment', name: null }],
      ['datumet i fel form', CHECK, { spent_on: '2026-12-5' }],
      ['sig själv som partner', CHECK, { partner_id: 'anna' }],
      ['okänd partner', '23503', { partner_id: 'okänd' }],
      ['okänt konto', '23503', { user_id: 'okänd' }],
      ...['user_id', 'entry_id', 'link_id', 'mine', 'kind', 'amount_ore', 'partner_share_ore', 'spent_on', 'created_at'].map((column) => [`${column} saknas`, '23502', { [column]: null }])
    ]) {
      await assert.rejects(() => add('anna', { entry_id: 'ny', ...changes }), (error) => error.cause.code === code, name);
    }
  });
});

test('(GU1) ett raderat konto tar sina egna rader och nollar partnern i den andras, och en borttagen koppling ändrar inget', async () => {
  await withDatabase(MEMORY_PATH, STEPS, async (db) => {
    await accounts(db);
    for (const [own, partner, mine] of [['anna', 'berit', 1], ['berit', 'anna', 0]]) {
      await insert(db, 'partner_links', { user_id: own, partner_id: partner, link_id: 'k', created_at: NOW });
      await insert(db, 'shared_entries', entry(own, { partner_id: partner, mine }));
    }
    await insert(db, 'shared_entries', entry('cecilia', { entry_id: 'c', link_id: 'c' }));
    const before = await allRows(db, ['shared_entries']);
    await write(db, 'DELETE FROM partner_links');
    assert.deepEqual(await allRows(db, ['shared_entries']), before);
    await write(db, "DELETE FROM users WHERE id = 'anna'");
    assert.deepEqual(await readRows(db, 'SELECT user_id, partner_id, mine, name, amount_ore FROM shared_entries ORDER BY user_id'), [
      { user_id: 'berit', partner_id: null, mine: 0, name: 'Middag', amount_ore: 1000 },
      { user_id: 'cecilia', partner_id: null, mine: 1, name: 'Middag', amount_ore: 1000 }
    ]);
  });
});

test('(GU1) kastar steget står versionen före kvar utan tabellen', async (t) => {
  const target = await newTarget(t);
  const interruption = new Error('steget avbröts');
  const broken = Object.freeze({
    version: VERSION,
    up: async (query, context) => {
      await SHARED_ENTRIES_STEP.up(query, context);
      throw interruption;
    }
  });
  await assert.rejects(
    () => openDatabase(target, { ...QUIET, steps: [...EARLIER, broken] }),
    (error) => error instanceof DatabaseError && error.message === DATABASE_MESSAGES.openFailed && error.cause === interruption
  );
  await withDatabase(target, EARLIER, async (db) => {
    assert.deepEqual(await version(db), [{ version: VERSION - 1 }]);
    assert.equal((await columnsByTable(db)).has('shared_entries'), false);
  });
});
