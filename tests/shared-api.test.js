import assert from 'node:assert/strict';
import { test } from 'node:test';

import { confirmEmailChange, deleteAccount, requestDeleteCode, requestEmailChange } from '../src/server/account.js';
import { readRows, write } from '../src/server/db.js';
import { PARTNER_MESSAGES } from '../src/server/partner.js';
import { readShared } from '../src/server/shared.js';
import { TEST_PASSWORD, sessionFor, signIn } from './helpers/account.js';
import { openApi } from './helpers/api.js';

// (GU4)-(GU7) och (GU10)-(GU12) ARKITEKTUR.md, "Etapp 6.6b", genom vägarna.

const NOW = '2026-12-30T10:00:00.000Z';
const PATH = '/api/partner/gemensamt';
const LISTS = '/api/partner/gemensamt/listor/';
const SAVE_ID = '11111111-1111-4111-8111-111111111111';
const ROW_GONE = { error: 'Raden går inte att ta bort längre.' };
const LIST_GONE = { error: 'Listan finns inte.' };
const LINK_GONE = { error: PARTNER_MESSAGES.linkGone };

// Konton och kopplingar direkt i databasen; vägarna för dem prövas i partner-api.test.js.
async function open(t, names = ['anna', 'berit']) {
  const api = await openApi(t, NOW);
  const accounts = {};
  for (const name of names) {
    const email = `${name}@example.se`;
    const { cookie } = await signIn(api.db, { email, now: NOW, today: '2026-10-01' });
    const [{ id }] = await readRows(api.db, 'SELECT id FROM users WHERE email = ?', [email]);
    accounts[name] = { email, id, cookie };
  }
  const as = (name, extra) => ({ cookie: accounts[name].cookie, account: accounts[name].id, ...extra });
  const send = (name, method, path, body, extra) => api.call(method, path, as(name, { body, ...extra }));
  const ok = (name, status, method, path, body, extra) => api.ok(status, method, path, as(name, { body, ...extra }));
  const get = (name) => ok(name, 200, 'GET', PATH);
  return {
    ...api, accounts, send, ok, get,
    async link(first, second, linkId) {
      for (const [own, partner] of [[first, second], [second, first]]) {
        await write(api.db, 'INSERT INTO partner_links (user_id, partner_id, link_id, created_at) VALUES (?, ?, ?, ?)', [accounts[own].id, accounts[partner].id, linkId, NOW]);
      }
      return linkId;
    },
    unlink: (name, linkId) => ok(name, 204, 'DELETE', '/api/partner', { linkId }),
    pay: async (name, linkId, amountSek, changes, extra) => (
      await ok(name, 201, 'POST', PATH, { linkId, kind: 'expense', name: `Köpt av ${name}`, amountSek, percent: 50, spentOn: '2026-12-05', ...changes }, extra)
    ).entry,
    settle: async (name, linkId, amountSek) => (await ok(name, 201, 'POST', PATH, { linkId, kind: 'payment', amountSek, spentOn: '2026-12-06' })).entry,
    rows: () => readRows(api.db, 'SELECT * FROM shared_entries ORDER BY entry_id, user_id')
  };
}

const balances = ({ shared, former }) => [shared?.summary.balanceOre ?? null, ...former.map(({ email, summary }) => [email, summary.balanceOre])];

// Båda ser samma rader och samma tal, med ombytt tecken.
async function assertMirrored(api) {
  const [anna, berit] = [(await api.get('anna')).shared, (await api.get('berit')).shared];
  assert.deepEqual(berit.entries, anna.entries.map((entry) => ({ ...entry, mine: !entry.mine })));
  assert.deepEqual(berit.summary, {
    paidByMeOre: anna.summary.paidByPartnerOre, paidByPartnerOre: anna.summary.paidByMeOre, balanceOre: 0 - anna.summary.balanceOre
  });
  assert.equal((await api.ok('anna', 200, 'GET', '/api/partner')).partner.balanceOre, anna.summary.balanceOre);
  assert.equal((await api.ok('berit', 200, 'GET', '/api/partner')).partner.balanceOre, berit.summary.balanceOre);
  return anna.summary;
}

test('(GU4) båda har samma rader och samma skuld med ombytt tecken, efter varje rad och borttagning', async (t) => {
  const api = await open(t);
  const linkId = await api.link('anna', 'berit', 'k-1');
  assert.deepEqual(await api.get('anna'), { shared: { linkId, email: 'berit@example.se', summary: { paidByMeOre: 0, paidByPartnerOre: 0, balanceOre: 0 }, entries: [] }, former: [] });

  const first = await api.pay('anna', linkId, '1000,01', { name: 'Hyra' });
  assert.deepEqual(first, { id: first.id, mine: true, kind: 'expense', name: 'Hyra', amountOre: 100001, partnerShareOre: 50000, spentOn: '2026-12-05' });
  assert.equal((await assertMirrored(api)).balanceOre, 50000);
  const second = await api.pay('berit', linkId, '300', { name: 'Mat', spentOn: '2026-12-07' });
  assert.deepEqual(await assertMirrored(api), { paidByMeOre: 100001, paidByPartnerOre: 30000, balanceOre: 35000 });
  const paid = await api.settle('berit', linkId, '350');
  assert.deepEqual(paid, { id: paid.id, mine: true, kind: 'payment', name: null, amountOre: 35000, partnerShareOre: 35000, spentOn: '2026-12-06' });
  assert.deepEqual(await assertMirrored(api), { paidByMeOre: 100001, paidByPartnerOre: 30000, balanceOre: 0 });
  assert.deepEqual((await api.get('anna')).shared.entries.map(({ id }) => id), [second.id, paid.id, first.id], 'nyast först');

  const rows = await api.rows();
  assert.equal(rows.length, 6);
  for (let i = 0; i < rows.length; i += 2) {
    const [{ user_id: own, partner_id: ownPartner, mine, ...a }, { user_id: other, partner_id: otherPartner, mine: theirs, ...b }] = [rows[i], rows[i + 1]];
    assert.deepEqual(a, b);
    assert.deepEqual([own, other, mine + theirs], [otherPartner, ownPartner, 1]);
  }

  // Svaret om budgeten ändrar inget här.
  const before = [await api.get('anna'), await api.get('berit')];
  for (const [name, shares] of [['anna', true], ['berit', true], ['anna', false], ['berit', false]]) {
    await api.ok(name, 204, 'PUT', '/api/partner', { linkId, shares });
    assert.deepEqual([await api.get('anna'), await api.get('berit')], before);
  }
  await api.ok('anna', 204, 'DELETE', `${PATH}/${first.id}`);
  assert.equal((await assertMirrored(api)).balanceOre, -50000);
  assert.equal((await api.rows()).length, 4);
  await api.ok('berit', 204, 'DELETE', `${PATH}/${paid.id}`);
  await api.ok('berit', 204, 'DELETE', `${PATH}/${second.id}`);
  assert.equal((await assertMirrored(api)).balanceOre, 0);
  assert.deepEqual(await api.rows(), []);
});

test('(GU5) kopplingen är alltid sessionens egen, och partnern kommer aldrig ur kroppen', async (t) => {
  const api = await open(t, ['anna', 'berit', 'cecilia', 'david', 'erik']);
  const linkId = await api.link('anna', 'berit', 'k-1');
  const other = await api.link('cecilia', 'david', 'k-2');
  const body = { kind: 'expense', name: 'Kapad', amountSek: 5, percent: 50, spentOn: '2026-12-05' };
  for (const [name, wrong] of [['anna', other], ['anna', 'k-gammal'], ['erik', linkId], ['erik', other]]) {
    const res = await api.send(name, 'POST', PATH, { ...body, linkId: wrong });
    assert.deepEqual([res.statusCode, res.body], [404, LINK_GONE], `${name} ${wrong}`);
  }
  for (const wrong of [undefined, null, 5, [linkId]]) {
    assert.equal((await api.send('anna', 'POST', PATH, { ...body, linkId: wrong })).statusCode, 400);
  }
  assert.deepEqual(await api.rows(), []);
  assert.deepEqual(await api.get('erik'), { shared: null, former: [] });

  const foreign = api.accounts.cecilia.id;
  await api.pay('anna', linkId, 10, { userId: foreign, partnerId: foreign, partner_id: foreign, user_id: foreign, mine: false, entryId: 'x' });
  const ids = [api.accounts.anna.id, api.accounts.berit.id].sort();
  const rows = await api.rows();
  assert.deepEqual(rows.map((row) => row.user_id).sort(), ids);
  assert.deepEqual(rows.map((row) => row.partner_id).sort(), ids);
  assert.equal(rows.find((row) => row.mine === 1).user_id, api.accounts.anna.id);
  assert.deepEqual((await api.get('cecilia')).shared.entries, []);
});

test('(GU5) fälten valideras, och inget skrivs vid ett fel', async (t) => {
  const api = await open(t);
  const linkId = await api.link('anna', 'berit', 'k-1');
  const res = await api.send('anna', 'POST', PATH, { linkId, kind: 'expense', name: '', amountSek: 'x', percent: 101, spentOn: '2026-02-30' });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body.fieldErrors.map(({ field }) => field), ['name', 'amountSek', 'percent', 'spentOn']);
  assert.equal(res.body.error, res.body.fieldErrors[0].message);
  assert.deepEqual(await api.rows(), []);
});

test('(GU7) samma sparning två gånger ger en rad i varje konto, 422 för ett annat innehåll och 410 när raden är borta', async (t) => {
  const api = await open(t);
  const linkId = await api.link('anna', 'berit', 'k-1');
  const save = { saveId: SAVE_ID };
  const entry = await api.pay('anna', linkId, 100, {}, save);
  assert.deepEqual(await api.pay('anna', linkId, 100, {}, save), entry);
  assert.equal((await api.rows()).length, 2);
  const body = { linkId, kind: 'expense', name: 'Köpt av anna', amountSek: 100, percent: 50, spentOn: '2026-12-05' };
  assert.equal((await api.send('anna', 'POST', PATH, { ...body, amountSek: 101 }, save)).statusCode, 422);
  assert.equal((await api.send('anna', 'POST', PATH, { ...body, linkId: 'k-9' }, save)).statusCode, 422, 'kopplingen är en del av innehållet');
  // Berit har sitt eget id för samma tal.
  await api.pay('berit', linkId, 100, {}, save);
  assert.equal((await api.rows()).length, 4);
  // Också när kopplingen har tagits bort under tiden får det omskickade anropet sitt svar.
  await api.unlink('berit', linkId);
  assert.deepEqual((await api.send('anna', 'POST', PATH, body, save)).body, { entry });
  await api.ok('anna', 204, 'DELETE', `${LISTS}${linkId}`);
  assert.equal((await api.send('anna', 'POST', PATH, body, save)).statusCode, 410);
  assert.equal((await api.rows()).length, 2);
});

test('(GU7) sparningen och borttagningen låser båda kontona i ordning före allt annat', async (t) => {
  const api = await open(t);
  const linkId = await api.link('anna', 'berit', 'k-1');
  const real = await api.db;
  const begin = real.engine.transaction.bind(real.engine);
  let statements = [];
  t.mock.method(real.engine, 'transaction', (work) => begin((query) => work((sql, params) => {
    statements.push([sql.trim(), params]);
    return query(sql, params);
  })));
  const { anna, berit } = api.accounts;
  const lock = 'SELECT id FROM users WHERE id IN ($1, $2) ORDER BY id FOR UPDATE';
  const entry = await api.pay('anna', linkId, 100, {}, { saveId: SAVE_ID });
  assert.deepEqual(statements[0], [lock, [anna.id, berit.id]]);
  statements = [];
  await api.ok('anna', 204, 'DELETE', `${PATH}/${entry.id}`);
  const locks = statements.findIndex(([sql]) => sql === lock);
  assert.deepEqual(statements[locks][1], [anna.id, berit.id]);
  assert.equal(statements.findIndex(([sql]) => sql.startsWith('DELETE')) > locks, true);
});

test('(GU10) efter en borttagen koppling har båda kvar sin egen lista, rad för rad i facit', async (t) => {
  const api = await open(t, ['anna', 'berit', 'cecilia']);
  const linkId = await api.link('anna', 'berit', 'k-1');
  await api.pay('anna', linkId, '1000,01');
  await api.pay('berit', linkId, '300');
  const [before, beritBefore] = [(await api.get('anna')).shared, (await api.get('berit')).shared];
  await api.unlink('berit', linkId);
  assert.deepEqual(await api.get('anna'), { shared: null, former: [before] });
  assert.deepEqual(await api.get('berit'), { shared: null, former: [beritBefore] });
  assert.deepEqual([before.summary.balanceOre, beritBefore.summary.balanceOre], [35000, -35000]);

  // Anna får en ny partner: den gamla listan räknas aldrig med i den nya.
  const next = await api.link('anna', 'cecilia', 'k-2');
  await api.pay('anna', next, 100, { spentOn: '2026-01-01' });
  assert.deepEqual(balances(await api.get('anna')), [5000, ['berit@example.se', 35000]]);
  assert.deepEqual(balances(await api.get('cecilia')), [-5000]);
  assert.deepEqual(balances(await api.get('berit')), [null, ['anna@example.se', -35000]]);
  assert.equal((await api.ok('anna', 200, 'GET', '/api/partner')).partner.balanceOre, 5000);

  // Samma två igen får en ny lista.
  await api.unlink('anna', next);
  const again = await api.link('anna', 'berit', 'k-3');
  await write(api.db, "UPDATE shared_entries SET created_at = '2026-12-31T10:00:00.000Z' WHERE link_id = 'k-1'");
  assert.deepEqual(balances(await api.get('anna')), [0, ['berit@example.se', 35000], ['cecilia@example.se', 5000]], 'senast tillagda rad först');
  assert.deepEqual(balances(await api.get('berit')), [0, ['anna@example.se', -35000]]);
  assert.equal((await api.get('anna')).shared.linkId, again);

  await api.ok('berit', 204, 'DELETE', `${LISTS}${linkId}`);
  assert.deepEqual(await api.get('berit'), { shared: { ...(await api.get('berit')).shared, entries: [] }, former: [] });
  assert.deepEqual((await api.get('anna')).former[0], before);
});

test('(GU11) en avslutad lista går bara att ta bort hel, och en öppen lista inte alls som lista', async (t) => {
  const api = await open(t, ['anna', 'berit', 'cecilia']);
  const linkId = await api.link('anna', 'berit', 'k-1');
  const entry = await api.pay('anna', linkId, 100);
  const theirs = await api.pay('berit', linkId, 40);
  const refused = async (name, method, path, expected, body) => {
    const before = await api.rows();
    const res = await api.send(name, method, path, body);
    assert.deepEqual([res.statusCode, res.body], [404, expected], `${name} ${method} ${path}`);
    assert.deepEqual(await api.rows(), before);
  };
  const post = { linkId, kind: 'expense', name: 'Sent', amountSek: 5, percent: 50, spentOn: '2026-12-05' };
  await refused('anna', 'DELETE', `${LISTS}${linkId}`, LIST_GONE);
  await refused('anna', 'DELETE', `${PATH}/${theirs.id}`, ROW_GONE);
  await refused('cecilia', 'DELETE', `${LISTS}${linkId}`, LIST_GONE);
  await api.unlink('anna', linkId);
  for (const next of [null, 'k-2']) {
    if (next !== null) {
      await api.link('anna', 'cecilia', next);
      await api.pay('anna', next, 70);
    }
    await refused('anna', 'POST', PATH, LINK_GONE, post);
    await refused('anna', 'DELETE', `${PATH}/${entry.id}`, ROW_GONE);
    await refused('berit', 'DELETE', `${PATH}/${theirs.id}`, ROW_GONE);
    await refused('cecilia', 'DELETE', `${LISTS}${linkId}`, LIST_GONE);
  }
  const berit = await api.get('berit');
  await api.ok('anna', 204, 'DELETE', `${LISTS}${linkId}`);
  assert.deepEqual(balances(await api.get('anna')), [3500], 'bara den avslutade listan försvann');
  assert.deepEqual(await api.get('berit'), berit);
  await refused('anna', 'DELETE', `${LISTS}${linkId}`, LIST_GONE);

  // Av två avslutade listor försvinner bara den valda.
  await api.unlink('anna', 'k-2');
  await api.link('anna', 'cecilia', 'k-3');
  await api.pay('anna', 'k-3', 20);
  await api.unlink('anna', 'k-3');
  await api.ok('anna', 204, 'DELETE', `${LISTS}k-2`);
  assert.deepEqual((await api.get('anna')).former.map((list) => list.linkId), ['k-3']);
});

const NEW = 'nyanna@example.se';

async function changeAddress(api, userId) {
  const codes = ['111111', '222222'];
  const sent = async () => 'sent';
  const sessionToken = await sessionFor(api.db, userId, NOW);
  const { token } = await requestEmailChange(api.db, { userId, sessionToken, email: NEW, now: NOW, makeCode: () => codes.shift(), sendOld: sent, sendNew: sent, sendTaken: sent });
  assert.equal((await confirmEmailChange(api.db, { userId, sessionToken, token, oldCode: '111111', newCode: '222222', now: NOW })).status, 200);
}

test('(GU12) en ny adress visas för partnern men aldrig för en tidigare partner', async (t) => {
  const api = await open(t, ['anna', 'berit', 'cecilia', 'david', 'erik']);
  await api.pay('anna', await api.link('anna', 'berit', 'k-1'), 100);
  await api.unlink('anna', 'k-1');
  await api.pay('anna', await api.link('anna', 'cecilia', 'k-2'), 60);
  // Ett par som inte har något med Anna att göra.
  await api.pay('david', await api.link('david', 'erik', 'k-3'), 60);
  await api.unlink('david', 'k-3');
  await changeAddress(api, api.accounts.anna.id);
  assert.equal((await api.get('cecilia')).shared.email, NEW);
  assert.deepEqual(balances(await api.get('berit')), [null, [null, -5000]]);
  // Bytet avslutade Annas session, så hennes listor läses direkt.
  assert.deepEqual(balances(await readShared(api.db, api.accounts.anna.id)), [3000, ['berit@example.se', 5000]], 'Annas egen lista är orörd');
  assert.deepEqual(balances(await api.get('erik')), [null, ['david@example.se', -3000]]);
  await api.unlink('cecilia', 'k-2');
  assert.deepEqual(balances(await api.get('cecilia')), [null, [NEW, -3000]], 'bytet var före borttagningen');
});

test('(GU12) efter ett raderat konto finns varken adressen eller konto-id:t i någon rad, och listan finns kvar', async (t) => {
  const api = await open(t);
  await api.pay('anna', await api.link('anna', 'berit', 'k-1'), 100, { name: 'Hyra' });
  await api.pay('berit', 'k-1', 30);
  const { id } = api.accounts.anna;
  const sessionToken = await sessionFor(api.db, id, NOW);
  const { token } = await requestDeleteCode(api.db, { userId: id, sessionToken, password: TEST_PASSWORD, now: NOW, makeCode: () => '123456', send: async () => 'sent' });
  const before = (await api.get('berit')).shared;
  assert.equal((await deleteAccount(api.db, { userId: id, sessionToken, token, code: '123456', now: NOW })).status, 204);
  assert.deepEqual(await api.get('berit'), { shared: null, former: [{ ...before, email: null }] });
  assert.deepEqual(await api.ok('berit', 200, 'GET', '/api/partner'), { partner: null, invite: null });

  // Det som får finnas kvar är räknarna för antal mejl, som inte går att följa till kontot.
  const tables = await readRows(api.db, "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'");
  const left = {};
  for (const { table_name: table } of tables) {
    const text = JSON.stringify(await readRows(api.db, `SELECT * FROM ${table}`));
    if (text.includes(id) || text.includes('anna@example.se')) {
      left[table] = text;
    }
  }
  assert.deepEqual(Object.keys(left).filter((table) => !['login_attempts', 'mail_requests', 'login_codes'].includes(table)), []);
});
