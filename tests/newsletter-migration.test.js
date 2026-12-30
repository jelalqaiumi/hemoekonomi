import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DATABASE_MESSAGES, DatabaseError, MEMORY_PATH, MIGRATION_STEPS, SCHEMA_VERSION, openDatabase, readRows, write } from '../src/server/db.js';
import { NEWSLETTER_STEP } from '../src/server/migration-newsletter.js';
import { NOW, QUIET, allRows, columnsByTable, fillEveryTable, insert, newTarget, schema, stepsUpTo, user, version, withDatabase } from './helpers/migration.js';

// (E8-20) ARKITEKTUR.md, "Etapp 8, paket 8.5". Stegets nummer läses ur steget, så att
// testerna följer med när det numreras om.

const BEFORE = NEWSLETTER_STEP.version - 1;
const TABLE = 'newsletter_subscribers';
const PURPOSES = Object.freeze(['reset', 'delete', 'email', 'invite', 'newsletter']);

test('(E8-20) en tom databas och varje äldre version får samma schema, också efter en öppning till', async (t) => {
  const target = await newTarget(t);
  const expected = await withDatabase(target, MIGRATION_STEPS, schema);
  assert.deepEqual(expected.version, [{ version: SCHEMA_VERSION }]);
  assert.deepEqual(await withDatabase(target, MIGRATION_STEPS, schema), expected);
  assert.deepEqual(expected.columns.filter((column) => column.table_name === TABLE).map(({ column_name: name, is_nullable: nullable }) => [name, nullable]), [
    ['confirm_expires_at', 'NO'], ['confirm_token_hash', 'NO'], ['confirmed_at', 'YES'], ['created_at', 'NO'], ['email', 'NO'], ['id', 'NO'], ['unsubscribe_token', 'NO']
  ]);
  for (let from = 2; from <= BEFORE; from += 1) {
    const older = await newTarget(t);
    await withDatabase(older, stepsUpTo(from), async () => {});
    assert.deepEqual(await withDatabase(older, MIGRATION_STEPS, schema), expected, `från version ${from}`);
  }
});

test('(E8-20) gamla rader är orörda, och den nya tabellen är tom', async (t) => {
  const target = await newTarget(t);
  const before = await withDatabase(target, stepsUpTo(BEFORE), fillEveryTable);
  await withDatabase(target, MIGRATION_STEPS, async (db) => {
    assert.deepEqual(await allRows(db, Object.keys(before)), before);
    assert.deepEqual(await readRows(db, `SELECT * FROM ${TABLE}`), []);
  });
});

test('(E8-20) mail_requests godtar varje gammalt ändamål och newsletter, och de andra villkoren står kvar', async () => {
  await withDatabase(MEMORY_PATH, MIGRATION_STEPS, async (db) => {
    let number = 0;
    const request = (purpose, accountRef = null) => {
      number += 1;
      return insert(db, 'mail_requests', { id: `r-${number}`, purpose, account_ref: accountRef, email: 'x', request_ip: 'x', created_at: NOW });
    };
    for (const purpose of PURPOSES) {
      await request(purpose);
    }
    for (const args of [['annat'], ['reset', 'anna']]) {
      await assert.rejects(() => request(...args), (error) => error.cause.code === '23514', args.join());
    }
  });
});

test('(E8-20) rader med varje ändamål som fanns står kvar från version 10, 11 och steget före', async (t) => {
  for (const [from, count] of [[10, 3], [11, 3], [BEFORE, 4]]) {
    const target = await newTarget(t);
    const before = await withDatabase(target, stepsUpTo(from), async (db) => {
      for (const purpose of PURPOSES.slice(0, count)) {
        await insert(db, 'mail_requests', { id: purpose, purpose, email: 'x', request_ip: 'x', created_at: NOW });
      }
      return allRows(db, ['mail_requests']);
    });
    await withDatabase(target, MIGRATION_STEPS, async (db) => {
      assert.deepEqual(await version(db), [{ version: SCHEMA_VERSION }]);
      assert.deepEqual(await allRows(db, ['mail_requests']), before, `från version ${from}`);
      for (const purpose of PURPOSES) {
        await insert(db, 'mail_requests', { id: `ny-${purpose}`, purpose, email: 'x', request_ip: 'x', created_at: NOW });
      }
    });
  }
});

test('(E8-20) varje adress och nyckel finns en gång, och kontots borttagning rör inte prenumerationen', async () => {
  await withDatabase(MEMORY_PATH, MIGRATION_STEPS, async (db) => {
    const row = { id: '1', email: 'anna@example.se', confirm_token_hash: 'h', confirm_expires_at: NOW, unsubscribe_token: 'u', created_at: NOW };
    await insert(db, 'users', user('anna'));
    await insert(db, TABLE, row);
    for (const column of ['email', 'confirm_token_hash', 'unsubscribe_token']) {
      const other = { id: '2', email: 'b', confirm_token_hash: 'b', confirm_expires_at: NOW, unsubscribe_token: 'b', created_at: NOW };
      await assert.rejects(() => insert(db, TABLE, { ...other, [column]: row[column] }), (error) => error.cause.code === '23505', column);
    }
    await write(db, "DELETE FROM users WHERE id = 'anna'");
    assert.equal((await readRows(db, `SELECT id FROM ${TABLE}`)).length, 1);
  });
});

test('(E8-20) kastar steget står den förra versionen kvar med sitt villkor', async (t) => {
  const target = await newTarget(t);
  const interruption = new Error('steget avbröts');
  const broken = Object.freeze({
    version: NEWSLETTER_STEP.version,
    up: async (query, context) => {
      await NEWSLETTER_STEP.up(query, context);
      throw interruption;
    }
  });
  await assert.rejects(
    () => openDatabase(target, { ...QUIET, steps: [...stepsUpTo(BEFORE), broken] }),
    (error) => error instanceof DatabaseError && error.message === DATABASE_MESSAGES.openFailed && error.cause === interruption
  );
  await withDatabase(target, stepsUpTo(BEFORE), async (db) => {
    assert.deepEqual(await version(db), [{ version: BEFORE }]);
    assert.equal((await columnsByTable(db)).has(TABLE), false);
    await assert.rejects(() => insert(db, 'mail_requests', { id: 'r', purpose: 'newsletter', email: 'x', request_ip: 'x', created_at: NOW }));
  });
});
