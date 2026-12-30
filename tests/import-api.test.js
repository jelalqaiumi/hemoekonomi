import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NOT_LOGGED_IN_MESSAGE } from '../src/server/auth.js';
import { readRows, write } from '../src/server/db.js';
import { importItems } from '../src/server/statement-import.js';
import { signIn } from './helpers/account.js';
import { openApi } from './helpers/api.js';

// (KU6) ARKITEKTUR.md, "Etapp 6.4: hämta in ett kontoutdrag", vägarna.

const NU = '2026-12-29T10:00:00.000Z';
const VÄG = '/api/manad/2026-12/import';
const SPAR_ID = '6e1f0c1e-7a52-4d0b-9c3a-000000000001';
const NYTT_ID = '6e1f0c1e-7a52-4d0b-9c3a-000000000002';
const OTOLKBART = 'Kunde inte tolka anropet.';
const AVVISAD = 'En av raderna går inte att spara. Kontrollera kategorierna och försök igen.';
const ÄNDRAT = 'Ditt förra försök är redan sparat, med det du skrev då. Ändra eller ta bort det i appen om det blev fel.';

const rad = (ändringar = {}) => ({ kind: 'expense', name: 'ICA', amountSek: 123.45, category: 'groceries', occurredOn: '2026-12-05', ...ändringar });
const lista = (antal, ändringar) => Array.from({ length: antal }, (_, index) => rad({ name: `Köp ${index}`, ...ändringar }));

async function rigga(t) {
  const api = await openApi(t, NU);
  const { cookie } = await signIn(api.db, { email: 'anna@example.se', now: NU });
  const importera = (items, { saveId = SPAR_ID, väg = VÄG, kropp = { items } } = {}) => api.call('POST', väg, { cookie, body: kropp, ...(saveId !== null && { saveId }) });
  const antal = async () => (await readRows(api.db, 'SELECT id FROM month_items')).length;
  return { ...api, cookie, importera, antal };
}

test('(KU6) raderna sparas som vanliga engångsposter i månaden', async (t) => {
  const { cookie, importera, ok, db } = await rigga(t);
  const res = await importera([rad(), rad({ kind: 'income', name: 'Lön', amountSek: 30000, category: 'salary', occurredOn: '2026-12-31' }), rad({ kind: 'saving', name: 'Buffert', amountSek: 0.01, category: 'buffer', occurredOn: '2026-12-01' })]);
  assert.deepEqual([res.statusCode, res.body], [201, { saved: 3 }]);
  const { items } = await ok(200, 'GET', '/api/manad/2026-12', { cookie });
  assert.deepEqual(items.map(({ kind, name, amountOre, category, occurredOn, recurring, isBill, note }) => [kind, name, amountOre, category, occurredOn, recurring, isBill, note]).sort(), [
    ['expense', 'ICA', 12345, 'groceries', '2026-12-05', false, false, null],
    ['income', 'Lön', 3000000, 'salary', '2026-12-31', false, false, null],
    ['saving', 'Buffert', 1, 'buffer', '2026-12-01', false, false, null]
  ]);
  const [{ id }] = items;
  await ok(204, 'DELETE', `/api/poster/${id}`, { cookie });
  // Den första är borttagen, men samma anrop igen är fortfarande sparat.
  await write(db, 'DELETE FROM month_items');
  const igen = await importera([rad(), rad({ kind: 'income', name: 'Lön', amountSek: 30000, category: 'salary', occurredOn: '2026-12-31' }), rad({ kind: 'saving', name: 'Buffert', amountSek: 0.01, category: 'buffer', occurredOn: '2026-12-01' })]);
  assert.deepEqual([igen.statusCode, igen.body], [201, { saved: 3 }]);
  assert.equal((await readRows(db, 'SELECT id FROM month_items')).length, 0);
});

test('(KU6) samma anrop två gånger eller samtidigt ger en uppsättning, och annat innehåll ger 422', async (t) => {
  const { importera, antal } = await rigga(t);
  const svar = await Promise.all([importera(lista(5)), importera(lista(5))]);
  assert.deepEqual(svar.map(({ statusCode, body }) => [statusCode, body.saved]), [[201, 5], [201, 5]]);
  assert.equal((await importera(lista(5))).statusCode, 201);
  assert.equal(await antal(), 5);
  const ändrat = await importera(lista(4));
  assert.deepEqual([ändrat.statusCode, ändrat.body], [422, { error: ÄNDRAT }]);
  assert.equal(await antal(), 5);
  assert.equal((await importera(lista(5), { saveId: NYTT_ID })).statusCode, 201);
  assert.equal(await antal(), 10);
});

test('(KU6) 200 rader med de längsta namnen ryms, 201 gör det inte', async (t) => {
  const { importera, antal, cookie, ok } = await rigga(t);
  const { category } = await ok(201, 'POST', '/api/kategorier', { cookie, body: { name: 'Hobby', type: 'variable', icon: 'car', color: 'blue' } });
  const items = lista(200, { name: '\u{1f600}'.repeat(60), amountSek: 9999999.99, category: category.key });
  assert.equal(Buffer.byteLength(JSON.stringify({ items })) < 100000, true);
  const för = await importera(lista(201));
  assert.deepEqual([för.statusCode, för.body, await antal()], [400, { error: OTOLKBART }, 0]);
  assert.equal((await importera(items)).body.saved, 200);
  assert.equal(await antal(), 200);
});

test('(KU6) kroppen, id:t, månaden och sessionen', async (t) => {
  const { importera, antal, call, cookie } = await rigga(t);
  for (const kropp of [{}, { items: [] }, { items: null }, { items: { 0: rad(), length: 1 } }, [rad()], null, 'x']) {
    const res = await importera(null, { kropp });
    assert.deepEqual([res.statusCode, res.body], [400, { error: OTOLKBART }], JSON.stringify(kropp));
  }
  for (const saveId of [null, '', 'x', SPAR_ID.toUpperCase()]) {
    const res = await importera([rad()], { saveId });
    assert.deepEqual([res.statusCode, res.body], [400, { error: OTOLKBART }], String(saveId));
  }
  for (const månad of ['2026-13', '2026', 'x']) {
    const res = await importera([rad()], { väg: `/api/manad/${månad}/import` });
    assert.deepEqual([res.statusCode, res.body], [400, { error: 'Månaden måste anges som ÅÅÅÅ-MM.' }], månad);
  }
  for (const väg of ['/api/manad//import', '/api/manad/2026-12/import/', '/api/manad/2026-12/annat', '/api/manad/2026-12/12/import']) {
    assert.equal((await importera([rad()], { väg })).statusCode, 404, väg);
  }
  assert.equal((await call('GET', VÄG, { cookie })).statusCode, 405);
  assert.equal((await call('POST', '/api/kategoriforslag', { cookie, body: {} })).statusCode, 405);
  for (const [method, väg] of [['POST', VÄG], ['GET', '/api/kategoriforslag']]) {
    const res = await call(method, väg, { body: { items: [rad()] }, saveId: SPAR_ID });
    assert.deepEqual([res.statusCode, res.body], [401, { error: NOT_LOGGED_IN_MESSAGE }], väg);
  }
  assert.equal(await antal(), 0);
});

test('(KU6) en rad som inte går att spara stoppar alla, också när den är sist', async (t) => {
  const { importera, antal } = await rigga(t);
  for (const ogiltig of [
    null, 'x', [], {},
    rad({ occurredOn: '2026-11-30' }), rad({ occurredOn: '2027-01-01' }), rad({ occurredOn: '2026-12-32' }), rad({ occurredOn: null }), rad({ occurredOn: undefined }),
    rad({ name: '' }), rad({ name: 'x'.repeat(61) }), rad({ amountSek: 0 }), rad({ amountSek: -5 }), rad({ amountSek: 1.234 }), rad({ amountSek: 10000000 }),
    rad({ category: 'finns-inte' }), rad({ category: 'salary' }), rad({ kind: 'income' }), rad({ kind: 'x' }),
    rad({ note: 'x' }), rad({ isBill: false }), rad({ iban: 'SE12' })
  ]) {
    const res = await importera([rad(), ogiltig]);
    assert.deepEqual([res.statusCode, res.body], [400, { error: AVVISAD }], JSON.stringify(ogiltig));
  }
  assert.equal(await antal(), 0);
});

test('(KU6) ett fel mitt i sparar inget, och id:t går att använda igen', async (t) => {
  const { db, importera, antal } = await rigga(t);
  const [{ id: userId }] = await readRows(db, 'SELECT id FROM users');
  const giltig = { kind: 'expense', name: 'A', amountOre: 1, category: 'groceries', occurredOn: '2026-12-01', note: null, isBill: false };
  await assert.rejects(importItems(userId, '2026-12', [giltig, { ...giltig, amountOre: 0 }], { db, now: NU }));
  assert.equal(await antal(), 0);

  t.mock.method(console, 'error', () => {});
  await write(db, "ALTER TABLE month_items ADD CONSTRAINT prov CHECK (name <> 'Köp 4')");
  assert.equal((await importera(lista(5))).statusCode, 500);
  assert.equal(await antal(), 0);
  await write(db, 'ALTER TABLE month_items DROP CONSTRAINT prov');
  assert.equal((await importera(lista(5))).statusCode, 201);
  assert.equal(await antal(), 5);
});

test('(KU6) historiken är kontots tusen senaste poster, den senaste först', async (t) => {
  const { db, cookie, ok } = await rigga(t);
  const läs = async () => (await ok(200, 'GET', '/api/kategoriforslag', { cookie })).history;
  assert.deepEqual(await läs(), []);
  const [{ id: userId }] = await readRows(db, 'SELECT id FROM users');
  await write(db, `INSERT INTO month_items (id, user_id, month, kind, name, amount_ore, category, created_at)
    SELECT 'p' || n, ?, '2020-01', 'expense', 'Post ' || n, 100, 'groceries', '2026-01-01T00:00:00.' || lpad((n / 2)::text, 3, '0') || 'Z' FROM generate_series(1, 1001) AS n`, [userId]);
  const history = await läs();
  assert.equal(history.length, 1000);
  assert.deepEqual(history.slice(0, 2), [{ name: 'Post 1001', kind: 'expense', category: 'groceries' }, { name: 'Post 1000', kind: 'expense', category: 'groceries' }]);
  assert.equal(history.some(({ name }) => name === 'Post 1'), false);
});
