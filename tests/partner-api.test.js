import assert from 'node:assert/strict';
import { test } from 'node:test';

import { deleteAccount, requestDeleteCode } from '../src/server/account.js';
import { AUTH_MESSAGES, NOT_LOGGED_IN_MESSAGE, requestPasswordReset, resetPassword } from '../src/server/auth.js';
import { readRows, write } from '../src/server/db.js';
import { PARTNER_MESSAGES } from '../src/server/partner.js';
import { TEST_PASSWORD, sessionFor, signIn } from './helpers/account.js';
import { openApi } from './helpers/api.js';

// (PA4)-(PA6) och (PA13) ARKITEKTUR.md, "Etapp 6.6a". Utan RESEND_API_KEY skrivs mejlet på
// terminalen, och testet läser länken där.

const NOW = '2026-12-30T10:00:00.000Z';
const TODAY = '2026-12-30';
const MONTH = '2026-12';
const FIRST_DAY = '2026-10-01';
const UNPARSABLE = 'Kunde inte tolka anropet.';
const OTHER_ACCOUNT = 'Sidan visar ett annat konto än det du är inloggad på. Inget har ändrats. Ladda om sidan.';
const PATH = '/api/partner';
const INVITE = '/api/partner/inbjudan';
const SHOW = '/api/partner/inbjudan/visa';
const ANSWER = '/api/partner/inbjudan/svar';
const budgetPath = (month = MONTH, today = TODAY) => `/api/partner/budget/${month}/${today}`;

// Konton med namnen som adress, och det terminalen och loggen visar.
async function open(t, names = ['anna', 'berit']) {
  const api = await openApi(t, NOW);
  for (const key of ['RESEND_API_KEY', 'APP_URL', 'NODE_ENV']) {
    const previous = process.env[key];
    delete process.env[key];
    t.after(() => {
      delete process.env[key];
      if (previous !== undefined) {
        process.env[key] = previous;
      }
    });
  }
  const terminal = [];
  const log = [];
  t.mock.method(console, 'log', (row) => terminal.push(row));
  t.mock.method(console, 'error', (row) => log.push(row));
  const accounts = {};
  for (const name of names) {
    const email = `${name}@example.se`;
    const { cookie } = await signIn(api.db, { email, now: NOW, today: FIRST_DAY });
    const [{ id }] = await readRows(api.db, 'SELECT id FROM users WHERE email = ?', [email]);
    accounts[name] = { email, id, cookie };
  }
  const as = (name) => ({ cookie: accounts[name].cookie, account: accounts[name].id });
  const send = (name, method, path, body) => api.call(method, path, { ...as(name), body });
  const ok = (name, status, method, path, body) => api.ok(status, method, path, { ...as(name), body });
  const invite = async (from, to) => {
    await ok(from, 202, 'POST', INVITE, { email: `${to}@example.se` });
    return terminal.at(-1).split('#partner=')[1];
  };
  return {
    ...api, terminal, log, accounts, send, ok, invite,
    // Taken prövas i partner.test.js, och här kopplas samma konton flera gånger.
    async link(first, second) {
      await write(api.db, 'DELETE FROM mail_requests');
      await ok(second, 204, 'POST', ANSWER, { token: await invite(first, second), accept: true });
      return (await ok(first, 200, 'GET', PATH)).partner.linkId;
    },
    share: (name, linkId, shares) => ok(name, 204, 'PUT', PATH, { linkId, shares }),
    budget: async (name, month) => (await ok(name, 200, 'GET', budgetPath(month))).budget
  };
}

// Annas budget, där varje fält har ett eget värde.
async function fillAnna(api) {
  const post = async (path, body, status = 201) => api.ok('anna', status, 'POST', path, body);
  const put = async (path, body) => api.ok('anna', 200, 'PUT', path, body);
  const gym = (await post('/api/kategorier', { name: 'Annas gym', type: 'fixed', icon: 'car', color: 'orange' })).category.key;
  await put('/api/kategorier/electricity', { name: 'Annas el' });
  await post('/api/mallar/2026-10', { kind: 'income', name: 'Lön', amountSek: '30000,01', category: 'salary', interval: 'monthly' });
  const el = (await post('/api/mallar/2026-10', {
    kind: 'expense', name: 'Elräkning', amountSek: '700,02', category: 'electricity', interval: 'monthly', toMonth: '2027-05',
    isBill: true, remindDays: 10, billReference: 'OCR 111', dueDate: '2026-10-25', bindingUntil: '2027-03-31'
  })).template;
  await put(`/api/poster/${el.id}/manad/2026-12`, { amountSek: '812,34' });
  await post(`/api/rakningar/series:${el.seriesId}:2026-12/betald`, undefined, 204);
  await post(`/api/rakningar/series:${el.seriesId}:2026-10/betald`, undefined, 204);
  const card = (await post('/api/mallar/2026-10', { kind: 'expense', name: 'Gymkort', amountSek: '299,03', category: gym, interval: 'yearly' })).template;
  await put(`/api/poster/${card.id}/manad/2026-10`, { skipped: true });
  await post('/api/manad/2026-12', { kind: 'expense', name: 'Middag', amountSek: '123,45', category: 'groceries', occurredOn: '2026-12-05', note: 'Hemlig anteckning' });
  await post('/api/manad/2026-12', {
    kind: 'expense', name: 'Mobilen', amountSek: '249,06', category: 'mobile', occurredOn: '2026-12-31', isBill: true, remindDays: 3, billReference: 'OCR 222'
  });
  await put('/api/kategorier/mobile', { hidden: true });
  await post('/api/manad/2026-12', { kind: 'saving', name: 'Buffert', amountSek: '500,07', category: 'buffer' });
  await put('/api/budget/2026-12', { category: 'electricity', amountSek: '1000,08' });
  await put('/api/budget/2026-12', { category: gym, amountSek: '400,09' });
  const goal = (await post('/api/sparmal', { name: 'Resan', targetSek: '9000,10', targetDate: '2027-06-01' })).goal;
  await post(`/api/sparmal/${goal.id}/insattning`, { amountSek: '350,11', madeOn: '2026-12-11' });
  await post('/api/sparmal', { name: 'Utan datum', targetSek: '100', targetDate: null });
}

const item = (fields) => ({
  kind: 'expense', name: '', amountOre: 0, category: '', occurredOn: null, dueDate: null, note: null, recurring: false, interval: null, toMonth: null,
  bindingUntil: null, isBill: false, paid: false, billReference: null, deposit: false, ...fields
});
const el = (fields) => item({
  name: 'Elräkning', amountOre: 70002, category: 'Annas el', recurring: true, interval: 'monthly', toMonth: '2027-05', bindingUntil: '2027-03-31',
  isBill: true, billReference: 'OCR 111', ...fields
});
const BILLS = Object.freeze([
  { name: 'Elräkning', amountOre: 70002, category: 'Annas el', dueDate: '2026-11-25', status: 'forfallen', billReference: 'OCR 111' },
  { name: 'Mobilen', amountOre: 24906, category: 'Mobil', dueDate: '2026-12-31', status: 'paminnelse', billReference: 'OCR 222' },
  { name: 'Elräkning', amountOre: 70002, category: 'Annas el', dueDate: '2027-01-25', status: 'kommande', billReference: 'OCR 111' }
]);
const GOALS = Object.freeze([
  { name: 'Resan', targetOre: 900010, savedOre: 35011, targetDate: '2027-06-01' },
  { name: 'Utan datum', targetOre: 10000, savedOre: 0, targetDate: null }
]);

test('(PA4) partnern ser hela budgeten, fält för fält, för den här månaden, en tidigare och en kommande', async (t) => {
  const api = await open(t);
  await fillAnna(api);
  await api.ok('berit', 201, 'POST', '/api/manad/2026-12', { kind: 'expense', name: 'Berits egen', amountSek: '1', category: 'groceries' });
  await api.ok('berit', 200, 'PUT', '/api/kategorier/groceries', { name: 'Berits mat' });
  const linkId = await api.link('anna', 'berit');
  assert.equal(await api.budget('berit'), null, 'Nej är förvalt');
  await api.share('anna', linkId, true);

  const budget = await api.budget('berit');
  assert.deepEqual(Object.keys(budget), ['email', 'month', 'totals', 'items', 'budgets', 'bills', 'goals']);
  assert.deepEqual([budget.email, budget.month], ['anna@example.se', '2026-12']);
  assert.deepEqual(budget.totals, { incomeOre: 3000001, expenseOre: 81234 + 12345 + 24906, savingOre: 50007 + 35011, leftOre: 3000001 - 118485 - 85018 });
  const byName = Object.fromEntries(budget.items.map((row) => [row.name, row]));
  assert.deepEqual(byName, {
    Lön: item({ kind: 'income', name: 'Lön', amountOre: 3000001, category: 'Lön', dueDate: '2026-12-01', recurring: true, interval: 'monthly' }),
    Elräkning: el({ amountOre: 81234, dueDate: '2026-12-25', paid: true }),
    Middag: item({ name: 'Middag', amountOre: 12345, category: 'Mat & dagligvaror', occurredOn: '2026-12-05', note: 'Hemlig anteckning' }),
    Mobilen: item({ name: 'Mobilen', amountOre: 24906, category: 'Mobil', occurredOn: '2026-12-31', dueDate: '2026-12-31', isBill: true, billReference: 'OCR 222' }),
    Buffert: item({ kind: 'saving', name: 'Buffert', amountOre: 50007, category: 'Buffert' }),
    Resan: item({ kind: 'saving', name: 'Resan', amountOre: 35011, category: 'Sparmål', occurredOn: '2026-12-11', deposit: true })
  });
  assert.equal(budget.items.length, 6);
  assert.deepEqual(budget.budgets, [
    { category: 'Annas el', amountOre: 100008, spentOre: 81234, leftOre: 18774 },
    { category: 'Annas gym', amountOre: 40009, spentOre: 0, leftOre: 40009 }
  ]);
  assert.deepEqual(budget.bills, BILLS);
  assert.deepEqual(budget.goals, GOALS);

  const october = await api.budget('berit', '2026-10');
  assert.deepEqual(october.items.map(({ name }) => name).sort(), ['Elräkning', 'Lön'], 'gymkortet är hoppat över');
  const may = await api.budget('berit', '2027-05');
  assert.deepEqual(may.items.find(({ name }) => name === 'Elräkning'), el({ dueDate: '2027-05-25' }));
  const nextOctober = await api.budget('berit', '2027-10');
  assert.deepEqual(nextOctober.items.find(({ name }) => name === 'Gymkort'), item({
    name: 'Gymkort', amountOre: 29903, category: 'Annas gym', dueDate: '2027-10-01', recurring: true, interval: 'yearly'
  }));
  assert.deepEqual([nextOctober.month, nextOctober.totals.incomeOre, nextOctober.budgets, nextOctober.bills], ['2027-10', 3000001, [], BILLS]);
});

test('(PA4) en kategori som inte finns hos ägaren heter Okänd kategori, också när läsaren har den', async (t) => {
  const api = await open(t);
  const { category } = await api.ok('berit', 201, 'POST', '/api/kategorier', { name: 'Berits kategori', type: 'fixed', icon: 'car', color: 'orange' });
  await write(
    api.db,
    "INSERT INTO month_items (id, user_id, month, kind, name, amount_ore, category, created_at) VALUES ('m', ?, '2026-12', 'expense', 'Korspost', 5, ?, ?)",
    [api.accounts.anna.id, category.key, NOW]
  );
  await api.share('anna', await api.link('anna', 'berit'), true);
  const { items } = await api.budget('berit');
  assert.deepEqual(items.map((row) => [row.name, row.category]), [['Korspost', 'Okänd kategori']]);
});

// Kolumnerna vars värden partnern ska se, och de som bär samma slags ord som svaret.
const SHOWN = Object.freeze(['email', 'name', 'note', 'bill_reference', 'month', 'from_month', 'to_month', 'start_date', 'due_date', 'occurred_on', 'made_on', 'target_date', 'binding_until']);

test('(PA5) svaret saknar id:n, tider, koder, sessioner, notiser, svar om abonnemang och kopplingens id', async (t) => {
  const api = await open(t, ['anna', 'berit']);
  await fillAnna(api);
  const { id } = api.accounts.anna;
  await requestDeleteCode(api.db, { userId: id, sessionToken: await sessionFor(api.db, id, NOW), password: TEST_PASSWORD, now: NOW, send: async () => 'sent' });
  await write(api.db, "INSERT INTO account_notices (id, user_id, kind, month, shown_at, created_at) VALUES ('notisens-id', ?, 'bills_counted', '2026-11', NULL, ?)", [id, NOW]);
  await write(api.db, "INSERT INTO subscription_checks (user_id, series_id, used, answered_on, created_at) VALUES (?, 'svarets-serie', 1, '2026-12-28', ?)", [id, NOW]);
  await write(api.db, "INSERT INTO mailings (user_id, item_key, created_at) VALUES (?, 'mejlets-nyckel', ?)", [id, NOW]);
  await api.ok('anna', 200, 'PUT', '/api/mig/utskick', { reminders: true, monthlyReport: true });
  await api.share('anna', await api.link('anna', 'berit'), true);
  const { text } = await api.send('berit', 'GET', budgetPath());

  const tables = await readRows(
    api.db,
    "SELECT DISTINCT table_name FROM information_schema.columns WHERE table_schema = current_schema() AND column_name = 'user_id' ORDER BY 1"
  );
  const secrets = new Map();
  const names = new Set();
  for (const { table_name: table } of tables) {
    for (const row of await readRows(api.db, `SELECT * FROM ${table} WHERE user_id = ?`, [id])) {
      for (const [column, value] of Object.entries(row)) {
        if (typeof value === 'string' && value.length >= 8 && !SHOWN.includes(column)) {
          secrets.set(value, `${table}.${column}`);
          names.add(`${table}.${column}`);
        }
      }
    }
  }
  const [user] = await readRows(api.db, 'SELECT * FROM users WHERE id = ?', [id]);
  for (const column of ['id', 'password_hash', 'password_salt']) {
    secrets.set(user[column], `users.${column}`);
  }
  for (const expected of [
    'sessions.token_hash', 'account_codes.token_hash', 'partner_links.link_id', 'account_notices.kind', 'subscription_checks.series_id', 'mailings.item_key',
    'mail_settings.unsubscribe_key', 'templates.id', 'month_items.id', 'goals.id', 'categories.id', 'bill_payments.id', 'overrides.template_id'
  ]) {
    assert.equal(names.has(expected), true, `${expected} prövas inte`);
  }
  for (const [value, column] of secrets) {
    assert.equal(text.includes(`"${value}"`), false, `${column} ${value}`);
  }
  assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-/.test(text), false, 'ett id står i svaret');
  assert.equal(/linkId|token|overlap|seriesId|goalId|paidAt|remindDays|"id"/.test(text), false);
});

test('(PA6) ett Nej och en borttagen koppling gäller från nästa anrop, åt båda hållen', async (t) => {
  const api = await open(t, ['anna', 'berit', 'cecilia']);
  let linkId = await api.link('anna', 'berit');
  const reads = async () => [(await api.budget('berit'))?.email ?? null, (await api.budget('anna'))?.email ?? null, await api.budget('cecilia')];
  const [ANNA, BERIT] = ['anna@example.se', 'berit@example.se'];
  assert.deepEqual(await reads(), [null, null, null]);
  await api.share('anna', linkId, true);
  assert.deepEqual(await reads(), [ANNA, null, null]);
  await api.share('berit', linkId, true);
  assert.deepEqual(await reads(), [ANNA, BERIT, null]);
  await api.share('anna', linkId, false);
  assert.deepEqual(await reads(), [null, BERIT, null]);
  await api.share('anna', linkId, true);

  // Utloggning och en ny adress ändrar inte rätten.
  await api.ok('anna', 204, 'POST', '/api/mig/logga-ut-alla', {});
  await write(api.db, "UPDATE users SET email = 'nya-anna@example.se' WHERE id = ?", [api.accounts.anna.id]);
  assert.equal((await api.budget('berit')).email, 'nya-anna@example.se');
  await write(api.db, 'UPDATE users SET email = ? WHERE id = ?', [ANNA, api.accounts.anna.id]);
  const signedIn = await signIn(api.db, { email: ANNA, now: NOW });
  api.accounts.anna.cookie = signedIn.cookie;

  for (const remover of ['anna', 'berit']) {
    await api.ok(remover, 204, 'DELETE', PATH, { linkId });
    assert.deepEqual(await reads(), [null, null, null], `borttagen av ${remover}`);
    for (const name of ['anna', 'berit']) {
      assert.deepEqual(await api.ok(name, 200, 'GET', PATH), { partner: null, invite: null });
    }
    linkId = await api.link('anna', 'berit');
    assert.deepEqual(await reads(), [null, null, null], 'en ny koppling börjar med Nej');
    await api.share('anna', linkId, true);
    await api.share('berit', linkId, true);
    assert.deepEqual(await reads(), [ANNA, BERIT, null]);
  }

  // Berit kopplas till Cecilia: Annas gamla Ja ger inget.
  await api.ok('berit', 204, 'DELETE', PATH, { linkId });
  const next = await api.link('cecilia', 'berit');
  assert.deepEqual(await reads(), [null, null, null]);
  await api.share('cecilia', next, true);
  assert.equal((await api.budget('berit')).email, 'cecilia@example.se');
});

test('(PA6) ägarens nya lösenord ger null, och ett raderat konto lämnar ingen partner', async (t) => {
  const api = await open(t);
  const linkId = await api.link('anna', 'berit');
  await api.share('anna', linkId, true);
  await api.share('berit', linkId, true);
  let link;
  const { finish } = await requestPasswordReset(api.db, { email: 'anna@example.se', now: NOW, appUrl: '', send: async (_, sent) => { link = sent; return 'sent'; } });
  await finish();
  assert.notEqual(await api.budget('berit'), null, 'en begäran ändrar inget');
  const reset = await resetPassword(api.db, { token: link.split('aterstall=')[1], password: 'ett nytt långt lösenord', now: NOW });
  assert.equal(reset.status, 204);
  assert.equal(await api.budget('berit'), null);
  assert.deepEqual((await api.ok('berit', 200, 'GET', PATH)).partner, { linkId, email: 'anna@example.se', shares: true, partnerShares: false, balanceOre: 0 });

  await write(api.db, 'UPDATE partner_links SET shares = 1');
  assert.notEqual(await api.budget('berit'), null);
  const sessionToken = await sessionFor(api.db, api.accounts.anna.id, NOW);
  const { token } = await requestDeleteCode(api.db, {
    userId: api.accounts.anna.id, sessionToken, password: 'ett nytt långt lösenord', now: NOW, makeCode: () => '123456', send: async () => 'sent'
  });
  assert.equal((await deleteAccount(api.db, { userId: api.accounts.anna.id, sessionToken, token, code: '123456', now: NOW })).status, 204);
  assert.equal(await api.budget('berit'), null);
  assert.deepEqual(await api.ok('berit', 200, 'GET', PATH), { partner: null, invite: null });
});

test('(PA13) hela flödet genom vägarna, med inbjudans svar och kortets läge', async (t) => {
  const api = await open(t);
  const EXPIRES = '2027-01-06T10:00:00.000Z';
  assert.deepEqual(await api.ok('anna', 202, 'POST', INVITE, { email: ' Berit@Example.se ' }), { invite: { email: 'berit@example.se', expiresAt: EXPIRES } });
  assert.match(api.terminal.at(-1), /^Inbjudan till berit@example\.se: http:\/\/127\.0\.0\.1:3000\/app#partner=[\w-]{43}$/);
  assert.deepEqual(await api.ok('anna', 200, 'GET', PATH), { partner: null, invite: { email: 'berit@example.se', expiresAt: EXPIRES } });
  assert.deepEqual(await api.ok('berit', 200, 'GET', PATH), { partner: null, invite: null }, 'utan länken syns inbjudan inte');
  await api.ok('anna', 204, 'DELETE', INVITE);
  await api.ok('anna', 204, 'DELETE', INVITE);
  assert.deepEqual(await api.ok('anna', 200, 'GET', PATH), { partner: null, invite: null });
  const token = await api.invite('anna', 'berit');
  assert.deepEqual(await api.ok('berit', 200, 'POST', SHOW, { token }), { email: 'anna@example.se' });
  await api.ok('berit', 204, 'POST', ANSWER, { token, accept: true });
  const { partner } = await api.ok('berit', 200, 'GET', PATH);
  assert.deepEqual(partner, { linkId: partner.linkId, email: 'anna@example.se', shares: false, partnerShares: false, balanceOre: 0 });
  assert.match(partner.linkId, /^[0-9a-f-]{36}$/);
});

test('(PA13) varje nekat anrop har sin status och text, och kroppen prövas', async (t) => {
  const api = await open(t, ['anna', 'berit', 'cecilia', 'doris']);
  const token = await api.invite('anna', 'berit');
  const linkId = await api.link('cecilia', 'doris');
  const before = await readRows(api.db, 'SELECT * FROM partner_links ORDER BY user_id');
  const rows = [];
  for (const body of [undefined, [], null, 'x', { linkId }, { linkId, shares: 1 }, { linkId, shares: 'ja' }, { linkId, shares: null }, { shares: true }, { linkId: 1, shares: true }]) {
    rows.push(['cecilia', 'PUT', PATH, body, 400, { error: UNPARSABLE }]);
  }
  for (const body of [undefined, [], {}, { linkId: 1 }, { linkId: null }]) {
    rows.push(['cecilia', 'DELETE', PATH, body, 400, { error: UNPARSABLE }]);
  }
  for (const body of [undefined, [], { token }, { token, accept: 1 }, { token, accept: 'true' }]) {
    rows.push(['berit', 'POST', ANSWER, body, 400, { error: UNPARSABLE }]);
  }
  const field = (message) => ({ error: message, fieldErrors: [{ field: 'email', message }] });
  rows.push(
    ['berit', 'POST', SHOW, undefined, 400, { error: UNPARSABLE }],
    ['anna', 'POST', INVITE, undefined, 400, { error: UNPARSABLE }],
    ['anna', 'POST', INVITE, {}, 400, field(AUTH_MESSAGES.invalidEmail)],
    ['anna', 'POST', INVITE, { email: 7 }, 400, field(AUTH_MESSAGES.invalidEmail)],
    ['anna', 'POST', INVITE, { email: 'anna@example.se' }, 400, field(PARTNER_MESSAGES.ownAddress)],
    ['cecilia', 'POST', INVITE, { email: 'x@example.se' }, 422, { error: PARTNER_MESSAGES.alreadyLinked }],
    ['cecilia', 'POST', SHOW, { token }, 403, { error: PARTNER_MESSAGES.inviteOtherAddress }],
    ['berit', 'POST', SHOW, { token: 7 }, 410, { error: PARTNER_MESSAGES.inviteGone }],
    ['cecilia', 'POST', ANSWER, { token, accept: true }, 403, { error: PARTNER_MESSAGES.inviteOtherAddress }],
    ['berit', 'POST', ANSWER, { token: 'okänd', accept: false }, 410, { error: PARTNER_MESSAGES.inviteGone }],
    ['cecilia', 'PUT', PATH, { linkId: 'okänd', shares: true }, 404, { error: PARTNER_MESSAGES.linkGone }],
    ['anna', 'DELETE', PATH, { linkId }, 404, { error: PARTNER_MESSAGES.linkGone }],
    ['cecilia', 'GET', budgetPath('2026-13'), undefined, 400, { error: 'Månaden måste anges som ÅÅÅÅ-MM.' }],
    ['cecilia', 'GET', budgetPath(MONTH, '2026-02-30'), undefined, 400, { error: 'Dagens datum måste anges som ÅÅÅÅ-MM-DD.' }]
  );
  for (const [name, method, path, body, status, expected] of rows) {
    const res = await api.send(name, method, path, body);
    const label = `${method} ${path} ${JSON.stringify(body)}`;
    assert.equal(res.statusCode, status, `${label}: ${res.text}`);
    assert.deepEqual(res.body, expected, label);
  }
  assert.deepEqual(await readRows(api.db, 'SELECT * FROM partner_links ORDER BY user_id'), before);
  assert.deepEqual((await readRows(api.db, 'SELECT user_id FROM partner_invites')).map((row) => row.user_id), [api.accounts.anna.id]);
});

test('(PA13) utan session ger varje väg 401, och de sex som ändrar något kräver X-Account', async (t) => {
  const api = await open(t);
  const token = await api.invite('anna', 'berit');
  const { cookie } = api.accounts.berit;
  const body = { linkId: 'x', shares: true, email: 'x@example.se', token, accept: true };
  for (const [method, path, needsAccount] of [
    ['GET', PATH, false], ['GET', budgetPath(), false], ['PUT', PATH, true], ['DELETE', PATH, true], ['POST', INVITE, true], ['DELETE', INVITE, true], ['POST', SHOW, true], ['POST', ANSWER, true]
  ]) {
    const anonymous = await api.call(method, path, { body });
    assert.deepEqual([anonymous.statusCode, anonymous.body], [401, { error: NOT_LOGGED_IN_MESSAGE }], `${method} ${path}`);
    const without = await api.call(method, path, { body, cookie });
    assert.equal(without.statusCode, needsAccount ? 409 : 200, `${method} ${path}`);
    const wrong = await api.call(method, path, { body, cookie, account: api.accounts.anna.id });
    assert.deepEqual([wrong.statusCode, wrong.body], [409, { error: OTHER_ACCOUNT }], `${method} ${path}`);
  }
  assert.equal((await readRows(api.db, 'SELECT user_id FROM partner_invites')).length, 1);
  assert.deepEqual(await readRows(api.db, 'SELECT user_id FROM partner_links'), []);
  for (const [method, path] of [
    ['POST', PATH], ['PATCH', PATH], ['GET', INVITE], ['PUT', INVITE], ['GET', SHOW], ['GET', ANSWER],
    ['PUT', budgetPath()], ['POST', budgetPath()], ['DELETE', budgetPath()], ['HEAD', budgetPath()]
  ]) {
    assert.equal((await api.send('berit', method, path, body)).statusCode, 405, `${method} ${path}`);
  }
  for (const path of ['/api/partner/', '/api/partner/budget', '/api/partner/budget/2026-12', `${budgetPath()}/x`, `/api/partner/inbjudan/${token}`]) {
    assert.equal((await api.send('berit', 'GET', path)).statusCode, 404, path);
  }
});

test('(PA13) mejlet som nekas ger 502, inget svar ger uncertain, och utan basadress skickas inget', async (t) => {
  const api = await open(t);
  process.env.RESEND_API_KEY = 're_prov';
  process.env.RESEND_FROM = 'prov@example.se';
  t.after(() => {
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM;
  });
  let reply = async () => new Response('{}', { status: 500 });
  const fetch = t.mock.method(globalThis, 'fetch', (...args) => reply(...args));
  const refused = await api.send('anna', 'POST', INVITE, { email: 'berit@example.se' });
  assert.deepEqual([refused.statusCode, refused.body], [502, { error: AUTH_MESSAGES.mailSendFailed }]);
  reply = async () => { throw new TypeError('Failed to fetch'); };
  const uncertain = await api.ok('anna', 202, 'POST', INVITE, { email: 'berit@example.se' });
  assert.deepEqual(uncertain, { invite: { email: 'berit@example.se', expiresAt: '2027-01-06T10:00:00.000Z' }, uncertain: true });
  assert.equal(fetch.mock.callCount(), 2);
  process.env.NODE_ENV = 'production';
  const missing = await api.send('anna', 'POST', INVITE, { email: 'cecilia@example.se' });
  assert.deepEqual([missing.statusCode, missing.body], [500, { error: 'Servern saknar sin adress (APP_URL). Kontakta den som driftar appen.' }]);
  assert.equal(fetch.mock.callCount(), 2);
});

test('(PA13) taket gäller IP-adressen i anropet', async (t) => {
  const api = await open(t);
  await api.invite('anna', 'berit');
  assert.deepEqual((await readRows(api.db, 'SELECT request_ip FROM mail_requests')).map((row) => row.request_ip), ['198.51.100.7']);
});

test('(PA13) tokenet, adresserna och kroppen står aldrig i loggen', async (t) => {
  const api = await open(t);
  const token = await api.invite('anna', 'berit');
  await write(api.db, 'DROP TABLE partner_links');
  await write(api.db, 'DROP TABLE partner_invites');
  for (const [method, path, body] of [
    ['POST', SHOW, { token }], ['POST', ANSWER, { token, accept: true }], ['POST', INVITE, { email: 'berit@example.se' }], ['DELETE', INVITE, undefined],
    ['PUT', PATH, { linkId: 'hemlig-koppling', shares: true }], ['DELETE', PATH, { linkId: 'hemlig-koppling' }], ['GET', PATH, undefined], ['GET', budgetPath(), undefined]
  ]) {
    const res = await api.send('berit', method, path, body);
    assert.equal(res.statusCode, path === INVITE && method === 'POST' ? 400 : 500, `${method} ${path}: ${res.text}`);
  }
  assert.equal(api.log.length, 7);
  assert.deepEqual(api.log.map((row) => row.split(' (')[0]), [
    'Fel: POST /api/partner/inbjudan/visa', 'Fel: POST /api/partner/inbjudan/svar', 'Fel: DELETE /api/partner/inbjudan',
    'Fel: PUT /api/partner', 'Fel: DELETE /api/partner', 'Fel: GET /api/partner', 'Fel: GET /api/partner/budget/*/*'
  ]);
  const text = api.log.join('\n');
  for (const secret of [token, '@example.se', 'hemlig-koppling']) {
    assert.equal(text.includes(secret), false, secret);
  }
});
