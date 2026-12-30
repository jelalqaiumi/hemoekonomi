import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';

import { UNPARSABLE_MESSAGE, handleApiRequest } from '../src/server/api.js';
import { closeDatabase, exec, getDatabase, readRows, write } from '../src/server/db.js';
import { addGoal, readGoal } from '../src/server/goals.js';
import { saveOnce } from '../src/server/save-requests.js';
import { signIn } from './helpers/account.js';

// (ID2)-(ID7) ARKITEKTUR.md, "Etapp 5". (ID8) står i tests/ownership.test.js.

const NOW = '2026-12-29T10:00:00.000Z';
const WEEK_AGO = '2026-12-22T10:00:00.000Z';
const OVER_A_WEEK_AGO = '2026-12-22T09:59:59.999Z';
const MONTH = '2026-12';
const CHANGED = 'Ditt förra försök är redan sparat, med det du skrev då. Ändra eller ta bort det i appen om det blev fel.';
const REMOVED = 'Det du sparade har tagits bort. Spara igen om du vill lägga till det på nytt.';

let idCounter = 0;
function newSaveId() {
  idCounter += 1;
  return `00000000-0000-4000-8000-${String(idCounter).padStart(12, '0')}`;
}

function makeRequest(method, body, headers) {
  const req = new EventEmitter();
  Object.assign(req, { method, headers, socket: { remoteAddress: '198.51.100.7' } });
  setImmediate(() => {
    if (body !== undefined) {
      req.emit('data', Buffer.from(JSON.stringify(body), 'utf8'));
    }
    req.emit('end');
  });
  return req;
}

// Ett inloggat konto med ett sparmål i en databas i minnet.
async function setUp(t) {
  const previous = ['HEMOCHEKONOMI_DB_FILE', 'DATABASE_URL'].map((name) => [name, process.env[name]]);
  delete process.env.DATABASE_URL;
  process.env.HEMOCHEKONOMI_DB_FILE = ':memory:';
  await closeDatabase();
  t.after(async () => {
    await closeDatabase();
    for (const [name, value] of previous) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  });
  const db = getDatabase();
  const { cookie } = await signIn(db, { email: 'anna@example.se', now: NOW });
  const userId = (await readRows(db, 'SELECT id FROM users'))[0].id;
  const goals = [];
  for (const name of ['Resa', 'Buffert']) {
    goals.push(await addGoal(userId, { name, targetOre: 100000, targetDate: null }, { db, now: NOW }));
  }
  const call = async (method, path, { body, saveId } = {}) => {
    const answer = { status: null, text: '' };
    const res = {
      writeHead(status) {
        answer.status = status;
        return this;
      },
      end(chunk = '') {
        answer.text += chunk;
      }
    };
    const headers = { cookie, ...(saveId !== undefined && { 'x-save-id': saveId }) };
    await handleApiRequest(makeRequest(method, body, headers), res, path, NOW);
    return answer;
  };
  return { db, call, userId, goals };
}

// De fem vägarna som skapar en rad: vägen, kroppen, tabellen, ett ändrat innehåll och
// samma innehåll på en annan sökväg.
function routes([goal, otherGoal]) {
  const item = { kind: 'expense', name: 'Mat', amountSek: '99,50', category: 'groceries', occurredOn: '2026-12-28', note: 'Veckan' };
  const template = { kind: 'expense', name: 'Hyra', amountSek: '9000', category: 'housing', interval: 'monthly' };
  const goalDraft = { name: 'Cykel', targetSek: '5000', targetDate: '2027-06-01' };
  const deposit = { amountSek: '250', madeOn: '2026-12-01' };
  const category = { name: 'Gym', type: 'fixed', icon: 'car', color: 'blue' };
  return [
    { path: `/api/manad/${MONTH}`, body: item, table: 'month_items', changed: { ...item, amountSek: '100' }, otherPath: '/api/manad/2026-11' },
    { path: `/api/mallar/${MONTH}`, body: template, table: 'templates', changed: { ...template, amountSek: '9001' }, otherPath: '/api/mallar/2026-11' },
    { path: '/api/sparmal', body: goalDraft, table: 'goals', changed: { ...goalDraft, targetSek: '5001' } },
    { path: `/api/sparmal/${goal.id}/insattning`, body: deposit, table: 'goal_deposits', changed: { ...deposit, amountSek: '251' }, otherPath: `/api/sparmal/${otherGoal.id}/insattning` },
    { path: '/api/kategorier', body: category, table: 'categories', changed: { ...category, name: 'Simning' } }
  ];
}

async function ids(db, table) {
  return (await readRows(db, `SELECT id FROM ${table} ORDER BY id`)).map((row) => row.id);
}

const count = async (db, table) => (await readRows(db, `SELECT count(*) AS n FROM ${table}`))[0].n;

test('(ID2) samma anrop två gånger, i följd och samtidigt, ger 201 med samma kropp och en rad på varje väg', async (t) => {
  const { db, call, userId, goals } = await setUp(t);
  for (const { path, body, table, changed } of routes(goals)) {
    const before = await ids(db, table);
    const saveId = newSaveId();
    const first = await call('POST', path, { body, saveId });
    assert.equal(first.status, 201, `${path}: ${first.text}`);
    assert.deepEqual(await call('POST', path, { body, saveId }), first, path);

    const together = newSaveId();
    const answers = await Promise.all([0, 1].map(() => call('POST', path, { body: changed, saveId: together })));
    assert.equal(answers[0].status, 201, `${path}: ${answers[0].text}`);
    assert.deepEqual(answers[1], answers[0], path);
    assert.notEqual(answers[0].text, first.text);

    const added = (await ids(db, table)).filter((id) => !before.includes(id));
    const [created] = Object.values(JSON.parse(first.text));
    assert.equal(added.length, 2, path);
    assert.equal(added.includes(created.id ?? created.key), true, path);
    const saved = await readRows(db, 'SELECT user_id, row_id, created_at FROM save_requests WHERE save_id = ?', [saveId]);
    assert.deepEqual(saved, [{ user_id: userId, row_id: created.id ?? created.key, created_at: NOW }], path);
  }
});

test('(ID3) samma id med annat innehåll eller en annan sökväg ger 422, och en borttagen rad ger 410 tills ett nytt id skickas', async (t) => {
  const { db, call, goals } = await setUp(t);
  for (const { path, body, table, changed, otherPath } of routes(goals)) {
    const saveId = newSaveId();
    const first = await call('POST', path, { body, saveId });
    assert.equal(first.status, 201, path);
    const before = [await count(db, table), await count(db, 'save_requests')];
    for (const [target, draft] of [[path, changed], ...(otherPath === undefined ? [] : [[otherPath, body]])]) {
      assert.deepEqual(await call('POST', target, { body: draft, saveId }), { status: 422, text: JSON.stringify({ error: CHANGED }) }, target);
    }
    assert.deepEqual([await count(db, table), await count(db, 'save_requests')], before, path);

    const [created] = Object.values(JSON.parse(first.text));
    await write(db, `DELETE FROM ${table} WHERE id = ?`, [created.id ?? created.key]);
    for (let i = 0; i < 2; i += 1) {
      assert.deepEqual(await call('POST', path, { body, saveId }), { status: 410, text: JSON.stringify({ error: REMOVED }) }, path);
    }
    assert.deepEqual([await count(db, table), await count(db, 'save_requests')], [before[0] - 1, before[1]], path);
    assert.equal((await call('POST', path, { body, saveId: newSaveId() })).status, 201, path);
  }
});

test('(ID3) en rad som har ändrats sedan den sparades visas som den är nu', async (t) => {
  const { call, goals } = await setUp(t);
  const [{ path, body }] = routes(goals);
  const saveId = newSaveId();
  const { item } = JSON.parse((await call('POST', path, { body, saveId })).text);
  const changed = await call('PUT', `/api/poster/${item.id}`, { body: { ...body, amountSek: '120' } });
  assert.deepEqual(await call('POST', path, { body, saveId }), { status: 201, text: changed.text });
});

test('(ID4) utan huvudet ger två anrop två rader, och ett id i fel form ger 400 på varje väg', async (t) => {
  const { db, call, goals } = await setUp(t);
  const valid = 'abcdef01-2345-4678-9abc-def012345678';
  const invalid = [
    '', valid.toUpperCase(), valid.slice(1), valid.slice(0, -1), `${valid}0`, `0${valid}`, 'abcdef01-2345-1678-9abc-def012345678',
    'abcdef01-2345-4678-7abc-def012345678', `${valid}, ${valid}`
  ];
  for (const { path, body, table, changed } of routes(goals)) {
    const before = await count(db, table);
    for (const saveId of invalid) {
      assert.deepEqual(await call('POST', path, { body, saveId }), { status: 400, text: JSON.stringify({ error: UNPARSABLE_MESSAGE }) }, `${path} ${saveId}`);
    }
    assert.equal(await count(db, table), before, path);
    // En kategori måste ha ett eget namn, så den andra får ett annat innehåll.
    for (const draft of [body, table === 'categories' ? changed : body]) {
      assert.equal((await call('POST', path, { body: draft })).status, 201, path);
    }
    assert.equal(await count(db, table), before + 2, path);
  }
  assert.equal(await count(db, 'save_requests'), 0);
});

test('(ID5) ett avvisat försök förbrukar inte id:t', async (t) => {
  const { db, call, goals } = await setUp(t);
  const [item, , , deposit, category] = routes(goals);
  assert.equal((await call('POST', category.path, { body: category.body })).status, 201);
  for (const [path, body, status, fixedPath, fixedBody] of [
    [item.path, { ...item.body, amountSek: 'x' }, 400, item.path, item.body],
    [category.path, category.body, 400, category.path, category.changed],
    ['/api/sparmal/finns-inte/insattning', deposit.body, 404, deposit.path, deposit.body]
  ]) {
    const saveId = newSaveId();
    const refused = await call('POST', path, { body, saveId });
    assert.equal(refused.status, status, `${path}: ${refused.text}`);
    const fixed = await call('POST', fixedPath, { body: fixedBody, saveId });
    assert.equal(fixed.status, 201, `${path}: ${fixed.text}`);
  }
});

test('(ID5) går id:t inte att spara finns ingen post kvar', async (t) => {
  const { db, call, goals } = await setUp(t);
  t.mock.method(console, 'error', () => {});
  await exec(db, 'ALTER TABLE save_requests ADD CONSTRAINT stopp CHECK (length(row_id) = 0)');
  for (const { path, body, table } of routes(goals)) {
    const before = await count(db, table);
    assert.equal((await call('POST', path, { body, saveId: newSaveId() })).status, 500, path);
    assert.equal(await count(db, table), before, path);
  }
});

test('(ID6) kontots rad låses först i transaktionen, och bara kontots rader äldre än sju dygn rensas', async (t) => {
  const { db, userId } = await setUp(t);
  await write(db, "INSERT INTO users (id, email, password_hash, password_salt, created_at) VALUES ('berit', 'berit@example.se', '', '', ?)", [NOW]);
  const [exact, older, others] = [newSaveId(), newSaveId(), newSaveId()];
  for (const [owner, saveId, createdAt] of [[userId, exact, WEEK_AGO], [userId, older, OVER_A_WEEK_AGO], ['berit', others, OVER_A_WEEK_AGO]]) {
    await write(db, 'INSERT INTO save_requests (user_id, save_id, content_hash, row_id, created_at) VALUES (?, ?, ?, ?, ?)', [owner, saveId, 'annan hash', 'x', createdAt]);
  }
  const real = await db;
  const statements = [];
  const recorder = {
    run: (sql, params) => {
      statements.push([sql.trim().replace(/\s+/g, ' '), params]);
      return real.run(sql, params);
    },
    transaction: (work) => {
      statements.push(['BEGIN']);
      return real.transaction(work);
    }
  };
  const save = (saveId) => saveOnce(recorder, { userId, saveId, pathname: '/api/sparmal', value: { name: 'Bil' }, now: NOW }, {
    create: async () => {
      const goal = await addGoal(userId, { name: 'Bil', targetOre: 100, targetDate: null }, { db: recorder, now: NOW });
      return { id: goal.id, result: goal };
    },
    find: (id) => readGoal(userId, id, { db: recorder })
  });
  assert.deepEqual(await save(exact), { rejected: 'changed' }, 'raden på sju dygn');
  const { result } = await save(older);
  assert.equal(result.name, 'Bil', 'raden som är äldre');
  const second = statements.slice(statements.findLastIndex(([sql]) => sql === 'BEGIN'));
  assert.deepEqual(second.map(([sql]) => sql.split(' ').slice(0, 3).join(' ')), [
    'BEGIN', 'SELECT id FROM', 'DELETE FROM save_requests', 'SELECT content_hash, row_id', 'INSERT INTO goals', 'SELECT id, name,', 'INSERT INTO save_requests'
  ]);
  assert.deepEqual(second[1], ['SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]]);
  assert.deepEqual(await readRows(db, 'SELECT save_id FROM save_requests ORDER BY save_id'), [exact, older, others].map((id) => ({ save_id: id })));

  // Utan id skapas raden utan transaktion och utan att tabellen läses.
  statements.length = 0;
  await save(null);
  assert.deepEqual(statements.map(([sql]) => sql.split(' ').slice(0, 3).join(' ')), ['INSERT INTO goals', 'SELECT id, name,']);
});

test('(GU7) med ett andra konto låses båda i ordning före allt annat, och utan det bara det egna', async (t) => {
  const { db, userId } = await setUp(t);
  const real = await db;
  const statements = [];
  const recorder = {
    run(sql, params) {
      statements.push([sql.trim(), params]);
      return real.run(sql, params);
    },
    transaction: (work) => real.transaction(work)
  };
  const save = (alsoLock) => {
    statements.length = 0;
    return saveOnce(recorder, { userId, saveId: newSaveId(), pathname: '/x', value: {}, now: NOW, ...alsoLock }, {
      create: async () => ({ id: 'rad', result: 'ny' }), find: async () => null
    });
  };
  await save({ alsoLock: 'partner' });
  assert.deepEqual(statements[0], ['SELECT id FROM users WHERE id IN (?, ?) ORDER BY id FOR UPDATE', [userId, 'partner']]);
  assert.equal(statements.filter(([sql]) => sql.includes('users')).length, 1);
  for (const none of [{}, { alsoLock: null }]) {
    await save(none);
    assert.deepEqual(statements[0], ['SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]]);
  }
});

test('(ID6) skapandet av en kategori och en insättning går in i samma transaktion', async (t) => {
  const { db, call, goals } = await setUp(t);
  const real = await db;
  const engineTransaction = t.mock.method(real.engine, 'transaction');
  for (const { path, body } of routes(goals)) {
    const before = engineTransaction.mock.callCount();
    assert.equal((await call('POST', path, { body, saveId: newSaveId() })).status, 201, path);
    assert.equal(engineTransaction.mock.callCount(), before + 1, path);
  }
});

test('(ID7) de övriga skrivande vägarna ger en rad också när samma anrop görs två gånger', async (t) => {
  const { db, call, goals } = await setUp(t);
  const bill = { kind: 'expense', name: 'El', amountSek: '500', category: 'electricity', interval: 'monthly', isBill: true, remindDays: 3, dueDate: '2026-12-28' };
  const { template } = JSON.parse((await call('POST', `/api/mallar/${MONTH}`, { body: bill })).text);
  const single = { kind: 'expense', name: 'Tandläkare', amountSek: '900', category: 'health', occurredOn: '2026-12-30', isBill: true, remindDays: 3 };
  const { item } = JSON.parse((await call('POST', `/api/manad/${MONTH}`, { body: single })).text);
  const saving = { kind: 'saving', name: 'Sparande', amountSek: '100', category: 'buffer' };
  const { item: savingItem } = JSON.parse((await call('POST', `/api/manad/${MONTH}`, { body: saving })).text);
  for (const [method, path, body, status, table, rows] of [
    ['POST', `/api/rakningar/series:${template.seriesId}:${MONTH}/betald`, undefined, 204, 'bill_payments', 1],
    ['POST', `/api/rakningar/item:${item.id}/betald`, undefined, 204, 'bill_payments', 1],
    ['PUT', `/api/budget/${MONTH}`, { category: 'groceries', amountSek: '500' }, 200, 'budgets', 1],
    ['PUT', `/api/poster/${template.id}/manad/${MONTH}`, { amountSek: '510' }, 200, 'overrides', 1],
    ['POST', '/api/sparvarning', { postKey: `item:${savingItem.id}`, goalId: goals[0].id }, 204, 'saving_overlap_dismissals', 1],
    ['PUT', `/api/mallar/${template.seriesId}/2027-01`, { ...bill, amountSek: '600', dueDate: '2027-01-28' }, 200, 'templates', 1]
  ]) {
    const before = await count(db, table);
    for (let i = 0; i < 2; i += 1) {
      const answer = await call(method, path, { body });
      assert.equal(answer.status, status, `${path}: ${answer.text}`);
    }
    assert.equal(await count(db, table), before + rows, path);
  }
});
