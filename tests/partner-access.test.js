import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MEMORY_PATH, openDatabase, readRows, write } from '../src/server/db.js';
import { budgetOwnerFor, closeSharing } from '../src/server/partner-access.js';
import { readPartnerBudget } from '../src/server/partner.js';
import { insertAccount } from './helpers/sql.js';

// (PA2) och (PA3) ARKITEKTUR.md, "Etapp 6.6a", "Rätten att läsa".

const NOW = '2026-12-30T10:00:00.000Z';
const MONTH = '2026-12';
const TODAY = '2026-12-30';

// Anna och Berit är partner, Cecilia och Doris också, och Eva har ingen.
async function accounts(t, answers) {
  const db = await openDatabase(MEMORY_PATH, { log: () => undefined });
  t.after(() => db.close());
  for (const id of ['anna', 'berit', 'cecilia', 'doris', 'eva']) {
    await insertAccount(db, id, `${id}@example.se`, NOW);
    await write(db, 'INSERT INTO partner_invites (user_id, email, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', [id, 'x@example.se', id, NOW, NOW]);
  }
  for (const [id, partner] of [['anna', 'berit'], ['berit', 'anna'], ['cecilia', 'doris'], ['doris', 'cecilia']]) {
    await write(
      db,
      'INSERT INTO partner_links (user_id, partner_id, link_id, shares, created_at) VALUES (?, ?, ?, ?, ?)',
      [id, partner, ['anna', 'berit'].includes(id) ? 'k-1' : 'k-2', answers[id] ? 1 : 0, NOW]
    );
  }
  return db;
}

test('(PA2) ägarens svar avgör, åt vart håll för sig, och bara för den som är partner', async (t) => {
  for (const anna of [false, true]) {
    for (const berit of [false, true]) {
      await t.test(`Anna ${anna}, Berit ${berit}`, async (t2) => {
        const db = await accounts(t2, { anna, berit, cecilia: true, doris: false });
        assert.equal(await budgetOwnerFor(db, 'berit'), anna ? 'anna' : null, 'Berit läser Anna');
        assert.equal(await budgetOwnerFor(db, 'anna'), berit ? 'berit' : null, 'Anna läser Berit');
        assert.equal(await budgetOwnerFor(db, 'cecilia'), null, 'Doris har svarat Nej');
        assert.equal(await budgetOwnerFor(db, 'doris'), 'cecilia');
        assert.equal(await budgetOwnerFor(db, 'eva'), null, 'ingen partner');
        assert.equal(await budgetOwnerFor(db, 'finns-inte'), null);
      });
    }
  }
});

test('(PA2) closeSharing ändrar bara det egna svaret och tar bara bort den egna inbjudan', async (t) => {
  const db = await accounts(t, { anna: true, berit: true, cecilia: true, doris: true });
  await closeSharing(db, 'anna');
  assert.deepEqual(await readRows(db, 'SELECT user_id, shares FROM partner_links ORDER BY user_id'), [
    { user_id: 'anna', shares: 0 }, { user_id: 'berit', shares: 1 }, { user_id: 'cecilia', shares: 1 }, { user_id: 'doris', shares: 1 }
  ]);
  assert.deepEqual((await readRows(db, 'SELECT user_id FROM partner_invites ORDER BY user_id')).map((row) => row.user_id), ['berit', 'cecilia', 'doris', 'eva']);
  assert.equal(await budgetOwnerFor(db, 'berit'), null);
  assert.equal(await budgetOwnerFor(db, 'anna'), 'berit');
});

// En databas som sparar varje sats, och om den kördes i transaktionen.
function recorder(db) {
  const statements = [];
  let depth = 0;
  return {
    statements,
    run(sql, params) {
      statements.push([sql, depth]);
      return db.run(sql, params);
    },
    transaction(work) {
      return db.transaction(async () => {
        depth += 1;
        try {
          return await work();
        } finally {
          depth -= 1;
        }
      });
    }
  };
}

test('(PA3) rätten prövas först i transaktionen med ett lås, och utan rätt läses inget mer', async (t) => {
  const db = await accounts(t, { anna: true, berit: false, cecilia: false, doris: false });
  const right = 'SELECT user_id FROM partner_links WHERE partner_id = ? AND shares = 1 FOR SHARE';

  const denied = recorder(db);
  assert.equal(await readPartnerBudget('anna', MONTH, TODAY, { db: denied }), null);
  assert.deepEqual(denied.statements, [[right, 1]]);

  const allowed = recorder(db);
  assert.equal((await readPartnerBudget('berit', MONTH, TODAY, { db: allowed })).email, 'anna@example.se');
  assert.deepEqual(allowed.statements[0], [right, 1]);
  assert.equal(allowed.statements.length > 5, true);
  assert.deepEqual(allowed.statements.filter(([, depth]) => depth !== 1), [], 'allt läses i samma transaktion');
  assert.equal(allowed.statements.filter(([sql]) => sql.includes('partner_links')).length, 1);
});
