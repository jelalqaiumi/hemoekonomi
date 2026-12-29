import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NOT_LOGGED_IN_MESSAGE } from '../src/server/auth.js';
import { signIn } from './helpers/account.js';
import { openApi } from './helpers/api.js';

// (KL2) ARKITEKTUR.md, "5.6 Kalender", GET /api/kalender/<månad>.

const NU = '2026-12-29T10:00:00.000Z';
const mall = (name, amountSek, ändringar = {}) => ({ kind: 'expense', name, amountSek, category: 'housing', interval: 'monthly', ...ändringar });
const räkning = (dueDate) => ({ isBill: true, remindDays: 3, dueDate });

async function rigga(t) {
  const api = await openApi(t, NU);
  const { cookie } = await signIn(api.db, { email: 'anna@example.se', now: NU });
  const som = (status, method, path, body) => api.ok(status, method, path, { body, cookie });
  return { ...api, cookie, som, skapa: async (månad, body) => (await som(201, 'POST', `/api/mallar/${månad}`, body)).template };
}

test('(KL2) månadens räkningar och fasta kostnader, med undantag, betalningar och de elva följande månaderna', async (t) => {
  const { som, skapa } = await rigga(t);
  const el = await skapa('2026-12', mall('El', 500, räkning('2026-12-15')));
  const gym = await skapa('2026-12', mall('Gym', 300));
  await skapa('2026-12', mall('Försäkring', 900, { interval: 'quarterly', ...räkning('2027-01-10') }));
  await skapa('2026-12', mall('Bilskatt', 2000, { interval: 'yearly', ...räkning('2027-03-31') }));
  await skapa('2026-12', { ...mall('Lön', 30000), kind: 'income', category: 'salary' });
  await skapa('2026-12', { ...mall('Buffert', 1000), kind: 'saving', category: 'buffer' });
  const engång = { kind: 'expense', name: 'Tandläkare', amountSek: 950, category: 'health', occurredOn: '2026-12-20', isBill: true, remindDays: 3 };
  await som(201, 'POST', '/api/manad/2026-12', engång);
  await som(201, 'POST', '/api/manad/2026-12', { kind: 'expense', name: 'Bio', amountSek: 150, category: 'subscription' });
  await som(200, 'PUT', `/api/poster/${el.id}/manad/2027-01`, { skipped: true });
  await som(200, 'PUT', `/api/poster/${gym.id}/manad/2026-12`, { amountSek: 250 });
  await som(204, 'POST', `/api/rakningar/series:${el.seriesId}:2026-12/betald`);

  const svar = await som(200, 'GET', '/api/kalender/2026-12');
  assert.equal(svar.month, '2026-12');
  assert.deepEqual(svar.items.map(({ id, ...item }) => item), [
    { name: 'El', category: 'housing', amountOre: 50000, dueDate: '2026-12-15', isBill: true, interval: 'monthly', paid: true },
    { name: 'Gym', category: 'housing', amountOre: 25000, dueDate: null, isBill: false, interval: 'monthly', paid: false },
    { name: 'Tandläkare', category: 'health', amountOre: 95000, dueDate: '2026-12-20', isBill: true, interval: null, paid: false }
  ]);
  assert.deepEqual(svar.items.slice(0, 2).map(({ id }) => id), [el.id, gym.id]);
  const vanlig = 80000;
  const månad = (month, amountOre = vanlig, irregular = []) => ({ month, amountOre, irregular });
  assert.deepEqual(svar.months, [
    månad('2026-12', 170000, ['Tandläkare']), månad('2027-01', 120000, ['Försäkring']), månad('2027-02'),
    månad('2027-03', vanlig + 200000, ['Bilskatt']), månad('2027-04', vanlig + 90000, ['Försäkring']), månad('2027-05'), månad('2027-06'),
    månad('2027-07', vanlig + 90000, ['Försäkring']), månad('2027-08'), månad('2027-09'), månad('2027-10', vanlig + 90000, ['Försäkring']), månad('2027-11')
  ]);
});

test('(KL2) ett tomt konto ger tomma månader, och 9999-12 ger bara sig själv', async (t) => {
  const { som } = await rigga(t);
  const tomt = await som(200, 'GET', '/api/kalender/2026-12');
  assert.deepEqual([tomt.items, tomt.months.length, tomt.months.every(({ amountOre, irregular }) => amountOre === 0 && irregular.length === 0)], [[], 12, true]);
  assert.deepEqual((await som(200, 'GET', '/api/kalender/9999-12')).months, [{ month: '9999-12', amountOre: 0, irregular: [] }]);
  assert.deepEqual((await som(200, 'GET', '/api/kalender/9999-11')).months.map(({ month }) => month), ['9999-11', '9999-12']);
});

test('(KL2) fel månad ger 400, utan inloggning 401 och en annan metod 405', async (t) => {
  const { call, cookie } = await rigga(t);
  for (const månad of ['2026-13', '2026-12-01', 'x']) {
    const res = await call('GET', `/api/kalender/${månad}`, { cookie });
    assert.deepEqual([res.statusCode, res.body], [400, { error: 'Månaden måste anges som ÅÅÅÅ-MM.' }], månad);
  }
  const utan = await call('GET', '/api/kalender/2026-12');
  assert.deepEqual([utan.statusCode, utan.body], [401, { error: NOT_LOGGED_IN_MESSAGE }]);
  assert.equal((await call('POST', '/api/kalender/2026-12', { cookie, body: {} })).statusCode, 405);
});
