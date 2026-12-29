import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NOT_LOGGED_IN_MESSAGE } from '../src/server/auth.js';
import { signIn } from './helpers/account.js';
import { openApi } from './helpers/api.js';

// (BT5) ARKITEKTUR.md, "5.4 Bindningstid och prishistorik", GET /api/avtal/<dag>.

const NU = '2026-12-29T10:00:00.000Z';
const IDAG = '2026-12-29';
const AVTAL = `/api/avtal/${IDAG}`;
const mall = (ändringar = {}) => ({ kind: 'expense', name: 'El', amountSek: 1000, category: 'electricity', interval: 'monthly', ...ändringar });

async function rigga(t) {
  const api = await openApi(t, NU);
  const { cookie } = await signIn(api.db, { email: 'anna@example.se', now: NU });
  const som = (status, method, path, body) => api.ok(status, method, path, { body, cookie });
  return {
    ...api,
    cookie,
    som,
    skapa: async (månad, ändringar) => (await som(201, 'POST', `/api/mallar/${månad}`, mall(ändringar))).template,
    avtal: async () => (await som(200, 'GET', AVTAL)).contracts
  };
}

test('(BT5) svaret har serierna med prishistoriken, och en rättelse samma månad ger ingen historik', async (t) => {
  const { skapa, avtal, som } = await rigga(t);
  assert.deepEqual(await avtal(), []);
  const el = await skapa('2026-01', { bindingUntil: '2027-06-30' });
  await skapa('2027-01', { name: 'Kommande' });
  const spar = await skapa('2026-11', { kind: 'saving', name: 'Buffert', category: 'buffer', toMonth: '2027-02' });

  await som(200, 'PUT', `/api/mallar/${el.seriesId}/2026-01`, mall({ amountSek: 1100 }));
  await som(200, 'PUT', `/api/mallar/${el.seriesId}/2026-12`, mall({ name: 'Elen', amountSek: 1180 }));
  await som(200, 'PUT', `/api/poster/${spar.id}/manad/2026-12`, { amountSek: 5 });
  const [buffert, elen, ...fler] = await avtal();
  assert.deepEqual(fler, []);
  assert.deepEqual(buffert, {
    seriesId: spar.seriesId, kind: 'saving', name: 'Buffert', category: 'buffer', amountOre: 100000, interval: 'monthly',
    endMonth: '2027-02', bindingUntil: null, history: [{ fromMonth: '2026-11', amountOre: 100000, interval: 'monthly' }]
  });
  assert.deepEqual(elen, {
    seriesId: el.seriesId, kind: 'expense', name: 'Elen', category: 'electricity', amountOre: 118000, interval: 'monthly',
    endMonth: null, bindingUntil: '2027-06-30',
    history: [{ fromMonth: '2026-01', amountOre: 110000, interval: 'monthly' }, { fromMonth: '2026-12', amountOre: 118000, interval: 'monthly' }]
  });
});

test('(BT5) fel dag ger 400, utan inloggning 401 och en annan metod 405', async (t) => {
  const { call, cookie } = await rigga(t);
  for (const dag of ['2026-02-30', '2026-12', 'x']) {
    const res = await call('GET', `/api/avtal/${dag}`, { cookie });
    assert.deepEqual([res.statusCode, res.body], [400, { error: 'Dagens datum måste anges som ÅÅÅÅ-MM-DD.' }], dag);
  }
  const utan = await call('GET', AVTAL);
  assert.deepEqual([utan.statusCode, utan.body], [401, { error: NOT_LOGGED_IN_MESSAGE }]);
  const post = await call('POST', AVTAL, { cookie, body: {} });
  assert.deepEqual([post.statusCode, post.body], [405, { error: 'Metoden stöds inte.' }]);
});
