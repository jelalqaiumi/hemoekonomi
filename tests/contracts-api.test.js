import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NOT_LOGGED_IN_MESSAGE } from '../src/server/auth.js';
import { readRows } from '../src/server/db.js';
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
    endMonth: '2027-02', bindingUntil: null, history: [{ fromMonth: '2026-11', amountOre: 100000, interval: 'monthly' }], usage: null, startDate: '2026-11-01', isBill: false
  });
  assert.deepEqual(elen, {
    seriesId: el.seriesId, kind: 'expense', name: 'Elen', category: 'electricity', amountOre: 118000, interval: 'monthly',
    endMonth: null, bindingUntil: '2027-06-30',
    history: [{ fromMonth: '2026-01', amountOre: 110000, interval: 'monthly' }, { fromMonth: '2026-12', amountOre: 118000, interval: 'monthly' }],
    usage: null, startDate: '2026-01-01', isBill: false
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

test('(AB3) svaret på kvartalsfrågan sparas en gång per serie, och fel svar, dag och serie avvisas', async (t) => {
  const { call, cookie, db, skapa, avtal, som } = await rigga(t);
  const { seriesId } = await skapa('2026-01');
  // Eget namn: två avtal med samma namn sorteras på sitt slumpade id.
  const spar = await skapa('2026-01', { kind: 'saving', name: 'Öresparande', category: 'buffer' });
  const väg = `/api/avtal/${seriesId}/anvandning`;
  const rader = () => readRows(db, 'SELECT series_id, used, answered_on FROM subscription_checks');
  for (const [body, felet] of [
    [{ today: IDAG }, 'Kunde inte tolka anropet.'], [{ used: 1, today: IDAG }, 'Kunde inte tolka anropet.'], [{ used: 'true', today: IDAG }, 'Kunde inte tolka anropet.'],
    [undefined, 'Kunde inte tolka anropet.'], [null, 'Kunde inte tolka anropet.'],
    [{ used: true }, 'Dagens datum måste anges som ÅÅÅÅ-MM-DD.'], [{ used: true, today: '2026-02-30' }, 'Dagens datum måste anges som ÅÅÅÅ-MM-DD.']
  ]) {
    const res = await call('PUT', väg, { cookie, body });
    assert.deepEqual([res.statusCode, res.body], [400, { error: felet }], JSON.stringify(body));
  }
  for (const id of ['finns-inte', spar.seriesId]) {
    const res = await call('PUT', `/api/avtal/${id}/anvandning`, { cookie, body: { used: true, today: IDAG } });
    assert.deepEqual([res.statusCode, res.body], [404, { error: 'Posten finns inte.' }], id);
  }
  assert.deepEqual(await rader(), []);

  for (const [used, today] of [[true, '2026-09-30'], [true, '2026-09-30'], [false, IDAG]]) {
    await som(204, 'PUT', väg, { used, today });
    assert.deepEqual(await rader(), [{ series_id: seriesId, used: used ? 1 : 0, answered_on: today }]);
    assert.deepEqual((await avtal()).map(({ usage }) => usage), [{ used, answeredOn: today }, null]);
  }
  assert.deepEqual([(await call('GET', väg, { cookie })).statusCode, (await call('PUT', väg, { body: { used: true, today: IDAG } })).statusCode], [405, 401]);
});

test('(AB3) svaret står kvar när serien avslutas men har en version, och raderas med den sista', async (t) => {
  const { db, skapa, som } = await rigga(t);
  const el = await skapa('2026-01');
  const mobil = await skapa('2026-01', { name: 'Mobil', category: 'mobile' });
  for (const { seriesId } of [el, mobil]) {
    await som(204, 'PUT', `/api/avtal/${seriesId}/anvandning`, { used: true, today: IDAG });
  }
  const serier = async () => (await readRows(db, 'SELECT series_id FROM subscription_checks')).map((rad) => rad.series_id).sort();
  await som(204, 'DELETE', `/api/mallar/${el.seriesId}/2026-12`);
  assert.deepEqual(await serier(), [el.seriesId, mobil.seriesId].sort());
  await som(204, 'DELETE', `/api/mallar/${el.seriesId}/2026-01`);
  assert.deepEqual(await serier(), [mobil.seriesId]);
});
