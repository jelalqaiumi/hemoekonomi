import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { NOT_LOGGED_IN_MESSAGE, hashToken } from '../src/server/auth.js';
import { requestDeleteCode, requestEmailChange } from '../src/server/account.js';
import { removeCategory } from '../src/server/categories.js';
import { closeDatabase, getDatabase, readRows, write } from '../src/server/db.js';
import { PARTNER_MESSAGES } from '../src/server/partner.js';
import { TEST_PASSWORD, sessionFor, signIn } from './helpers/account.js';
import { insertAccount } from './helpers/sql.js';

// Det samlade ägartestet (PLAN.md del 13, paket 36): varje väg i API:t prövas
// med konto B:s session mot konto A:s id:n och nycklar. Konto A:s rader jämförs
// i sin helhet före och efter varje anrop.

const NOW = '2026-11-20T10:00:00.000Z';
const TODAY = '2026-11-20';
const MONTH = '2026-11';
const COUNTING_START = '2026-10';
const SHARED_SERIES = 'delad-serie';

// Namnen och beloppen skiljer kontona åt, så att en läcka syns i svaret.
const ANNA = Object.freeze({ email: 'anna@example.se', prefix: 'Annas', id: 'a', sek: 7000 });
const BERIT = Object.freeze({ email: 'berit@example.se', prefix: 'Berits', id: 'b', sek: 400 });

const ITEM_NOT_FOUND = 'Posten finns inte.';
const CATEGORY_NOT_FOUND = 'Kategorin finns inte.';
const BILL_NOT_FOUND = 'Räkningen finns inte.';
const GOAL_NOT_FOUND = 'Sparmålet finns inte.';
const DEPOSIT_NOT_FOUND = 'Insättningen finns inte.';
const NOTICE_NOT_FOUND = 'Notisen finns inte.';
const CODE_GONE = 'Koden gäller inte längre. Börja om.';
const IMPORT_REJECTED = 'En av raderna går inte att spara. Kontrollera kategorierna och försök igen.';
const INVITE_GONE = Object.freeze({ status: 410, text: JSON.stringify({ error: PARTNER_MESSAGES.inviteGone }) });
const OVERLAP_NOT_FOUND = 'Sparposten eller sparmålet finns inte.';

// Vägarna utan data som hör till ett konto i adressen eller svaret. De prövas i
// tests/account.test.js, tests/api.test.js, tests/auth.test.js och tests/rates.test.js.
const SESSION_HANDLERS = Object.freeze([
  'POST handleRegister',
  'POST handleResendCode',
  'POST handleConfirmCode',
  'POST handleLogin',
  'POST handleLogout',
  'POST handleForgotPassword',
  'POST handleResetPassword',
  'POST handleRequestDeleteCode',
  'POST handleRequestEmailChange',
  'POST handleLogOutEverywhere',
  'POST handleUnsubscribe',
  'POST handleMailingJob',
  'POST handleInvitePartner',
  'DELETE handleCancelInvite',
  'POST handleSubscribe',
  'POST handleConfirmSubscription',
  'POST handleEndSubscription',
  'GET handleReadExchangeRates',
  // Ägarens lista prövas i tests/review-api.test.js.
  'GET handleReadReviewsToJudge'
]);

class MockResponse {
  constructor() {
    this.statusCode = null;
    this.headers = null;
    this.chunks = [];
  }

  writeHead(statusCode, headers) {
    this.statusCode = statusCode;
    this.headers = headers ?? null;
    return this;
  }

  end(chunk) {
    if (chunk !== undefined) {
      this.chunks.push(chunk);
    }
  }

  get text() {
    return this.chunks.join('');
  }

  get body() {
    return JSON.parse(this.text);
  }
}

function makeRequest(method, body, cookie, account, saveId) {
  const req = new EventEmitter();
  req.method = method;
  req.headers = { ...(cookie !== undefined && { cookie }), ...(account !== undefined && { 'x-account': account }), ...(saveId !== undefined && { 'x-save-id': saveId }) };
  req.socket = { remoteAddress: '198.51.100.7' };
  setImmediate(() => {
    if (body !== undefined) {
      req.emit('data', Buffer.from(JSON.stringify(body), 'utf8'));
    }
    req.emit('end');
  });
  return req;
}

async function openApi(t) {
  const { handleApiRequest } = await import('../src/server/api.js');
  const previous = process.env.HEMOCHEKONOMI_DB_FILE;
  const previousUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  process.env.HEMOCHEKONOMI_DB_FILE = ':memory:';
  await closeDatabase();
  t.after(async () => {
    await closeDatabase();
    if (previous === undefined) {
      delete process.env.HEMOCHEKONOMI_DB_FILE;
    } else {
      process.env.HEMOCHEKONOMI_DB_FILE = previous;
    }
    if (previousUrl !== undefined) {
      process.env.DATABASE_URL = previousUrl;
    }
  });
  return {
    db: getDatabase(),
    async call(method, pathname, { body, cookie, account, saveId } = {}) {
      const res = new MockResponse();
      assert.equal(await handleApiRequest(makeRequest(method, body, cookie, account, saveId), res, pathname, NOW), true);
      return res;
    }
  };
}

async function ok(promise, status) {
  const res = await promise;
  assert.equal(res.statusCode, status, res.text);
  return res.text === '' ? null : res.body;
}

function expense(account, category, extra = {}) {
  return { kind: 'expense', name: `${account.prefix} utgift`, amountSek: account.sek + 1, category, ...extra };
}

// Samma id:n för sparningarna i båda kontona, så att bara kontot skiljer dem åt.
const SAVE_IDS = Object.freeze(Object.fromEntries(
  ['category', 'bill', 'saving', 'itemBill', 'savingItem', 'goal', 'deposit', 'import'].map((name, index) => [name, `00000000-0000-4000-8000-00000000000${index}`])
));

const CODE = '123456';

// En kod för att radera kontot och en för att byta adress, med samma siffror i
// båda kontona, så att bara bindningen till kontot skiljer dem åt.
async function accountCodes(db, userId, account) {
  const options = { userId, sessionToken: await sessionFor(db, userId, NOW), ip: `10.0.0.${account.sek % 250}`, now: NOW, makeCode: () => CODE };
  const send = async () => 'sent';
  const remove = await requestDeleteCode(db, { ...options, password: TEST_PASSWORD, send });
  const change = await requestEmailChange(db, { ...options, email: `ny-${account.email}`, sendOld: send, sendNew: send });
  assert.deepEqual([remove.status, change.status], [202, 202]);
  return { remove: remove.token, change: change.token };
}

// En egen partner som har svarat Ja och har en post, och en väntande inbjudan till någon annan.
async function addPartner(db, userId, { id, prefix, sek }) {
  const partnerId = `partner-${id}`;
  await insertAccount(db, partnerId, `${partnerId}@example.se`, NOW);
  await write(
    db,
    "INSERT INTO month_items (id, user_id, month, kind, name, amount_ore, category, created_at) VALUES (?, ?, ?, 'income', ?, ?, 'salary', ?)",
    [`lon-${id}`, partnerId, MONTH, `${prefix} partners lön`, sek * 100 + 900, NOW]
  );
  const partner = { linkId: `koppling-${id}`, token: `inbjudan-${id}`, entryId: `gemensam-${id}`, formerLinkId: `avslutad-${id}` };
  await link(db, partner.linkId, userId, partnerId);
  await addShared(db, partner.entryId, partner.linkId, userId, partnerId, `${prefix} middag`, sek);
  await addShared(db, `gammal-${id}`, partner.formerLinkId, userId, partnerId, `${prefix} gamla hyra`, sek + 1);
  await write(
    db,
    'INSERT INTO partner_invites (user_id, email, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    [userId, `${prefix.toLowerCase()}-inbjudna@example.se`, hashToken(partner.token), NOW, '2026-11-27T10:00:00.000Z']
  );
  return partner;
}

// Två konton som är partner och båda har svarat Ja.
async function link(db, linkId, first, second) {
  for (const [own, other] of [[first, second], [second, first]]) {
    await write(db, 'INSERT INTO partner_links (user_id, partner_id, link_id, shares, created_at) VALUES (?, ?, ?, 1, ?)', [own, other, linkId, NOW]);
  }
}

// En gemensam utgift som payer har betalat: en rad i vars och ens konto.
async function addShared(db, entryId, linkId, payer, other, name, amountOre) {
  for (const [own, partnerId, mine] of [[payer, other, 1], [other, payer, 0]]) {
    await write(
      db,
      `INSERT INTO shared_entries (user_id, entry_id, link_id, partner_id, mine, kind, name, amount_ore, partner_share_ore, spent_on, created_at)
       VALUES (?, ?, ?, ?, ?, 'expense', ?, ?, 10, '2026-11-15', ?)`,
      [own, entryId, linkId, partnerId, mine, name, amountOre, NOW]
    );
  }
}

// Berit och Anna blir varandras partner i stället för dem de hade.
async function linkAccounts(db, anna, berit) {
  await write(db, 'DELETE FROM partner_links');
  await link(db, 'koppling-ab', anna.userId, berit.userId);
  await addShared(db, 'gemensam-ab', 'koppling-ab', anna.userId, berit.userId, 'Annas gemensamma', 5000);
}

// Ett konto med minst en rad i varje tabell som hör till ett konto. Allt som
// går att skapa genom API:t skapas så; notiserna och serien med samma series_id
// i båda kontona skrivs med SQL.
async function createAccount(api, account) {
  const { db, call } = api;
  const { cookie } = await signIn(getDatabase(), { email: account.email, now: NOW });
  const post = async (path, body, status = 201) => ok(call('POST', path, { body, cookie }), status);
  const save = async (name, path, body) => ok(call('POST', path, { body, cookie, saveId: SAVE_IDS[name] }), 201);
  const put = async (path, body) => ok(call('PUT', path, { body, cookie }), 200);
  const userId = (await readRows(db, 'SELECT id FROM users WHERE email = ?', [account.email]))[0].id;
  await write(db, 'UPDATE goal_counting_start SET from_month = ? WHERE user_id = ?', [COUNTING_START, userId]);

  const custom = (await save('category', '/api/kategorier', { name: `${account.prefix} garage`, type: 'fixed', icon: 'car', color: 'orange' })).category.key;
  await put('/api/kategorier/electricity', { name: `${account.prefix} ström` });

  const bill = (await save('bill', `/api/mallar/${COUNTING_START}`, expense(account, 'electricity', {
    interval: 'monthly', isBill: true, remindDays: 10, billReference: `${account.prefix} OCR`, dueDate: '2026-10-25'
  }))).template;
  const saving = (await save('saving', `/api/mallar/${COUNTING_START}`, {
    kind: 'saving', name: `${account.prefix} buffert`, amountSek: account.sek + 2, category: 'buffer', interval: 'monthly'
  })).template;
  await put(`/api/poster/${saving.id}/manad/2026-12`, { amountSek: account.sek + 3 });
  await put(`/api/poster/${bill.id}/manad/2026-12`, { skipped: true });
  await post(`/api/rakningar/series:${bill.seriesId}:2026-10/betald`, undefined, 204);

  const itemBill = (await save('itemBill', `/api/manad/${MONTH}`, expense(account, custom, {
    occurredOn: '2026-11-22', isBill: true, remindDays: 5, billReference: null, note: `${account.prefix} anteckning`
  }))).item;
  const savingItem = (await save('savingItem', `/api/manad/${MONTH}`, {
    kind: 'saving', name: `${account.prefix} sparpost`, amountSek: account.sek + 4, category: 'buffer'
  })).item;

  await put(`/api/budget/${MONTH}`, { category: 'electricity', amountSek: account.sek + 5 });
  await put(`/api/budget/${MONTH}`, { category: custom, amountSek: account.sek + 6 });

  const goal = (await save('goal', '/api/sparmal', { name: `${account.prefix} resa`, targetSek: account.sek * 10, targetDate: '2027-06-01' })).goal;
  const deposit = (await save('deposit', `/api/sparmal/${goal.id}/insattning`, { amountSek: account.sek + 7, madeOn: '2026-11-05' })).deposit;
  await post('/api/sparvarning', { postKey: `item:${savingItem.id}`, goalId: goal.id }, 204);

  await write(
    db,
    `INSERT INTO templates (id, user_id, series_id, kind, name, amount_ore, category, interval, start_date, from_month,
                            to_month, created_at, is_bill, remind_days)
     VALUES (?, ?, ?, 'expense', ?, ?, 'insurance', 'monthly', '2026-09-18', '2026-09', NULL, ?, 1, 3)`,
    [`shared-${account.id}`, userId, SHARED_SERIES, `${account.prefix} försäkring`, account.sek * 100 + 800, NOW]
  );
  await write(
    db,
    `INSERT INTO account_notices (id, user_id, kind, month, shown_at, created_at)
     VALUES (?, ?, 'other_budget_moved', '2026-11', NULL, ?)`,
    [`notice-${account.id}`, userId, NOW]
  );
  await write(
    db,
    `INSERT INTO migration_log (id, user_id, version, table_name, kind, from_value, to_value, row_count, created_at)
     VALUES (?, ?, 3, 'budgets', NULL, 'food', 'groceries', ?, ?)`,
    [`log-${account.id}`, userId, account.sek, NOW]
  );
  // Olika svar på samma serie, så att det ena kontots svar syns hos det andra.
  await ok(call('PUT', `/api/avtal/${SHARED_SERIES}/anvandning`, { cookie, body: { used: account === ANNA, today: account === ANNA ? '2026-11-19' : '2026-11-18' } }), 204);
  await put('/api/mig/utskick', { reminders: account === ANNA, monthlyReport: account === BERIT });
  await write(db, 'INSERT INTO mailings (user_id, item_key, created_at) VALUES (?, ?, ?)', [userId, `report:${account.prefix}`, NOW]);
  const codes = await accountCodes(db, userId, account);
  const partner = await addPartner(db, userId, account);
  await ok(call('PUT', '/api/recension', { cookie, account: userId, body: { stars: 4, name: account.prefix, body: `${account.prefix} recension av appen` } }), 200);
  const reviewId = (await readRows(db, 'SELECT id FROM reviews WHERE user_id = ?', [userId]))[0].id;
  return { ...account, cookie, userId, codes, partner, reviewId, custom, bill, saving, itemBill, savingItem, goal, deposit };
}

// Bara Anna har betalat serien som finns i båda kontona, har en senare version av
// den, har notisen om räkningarna, har ett tak på Mobil och räknar insättningarna
// först från december.
async function addOnlyForAnna({ db, call }, anna) {
  for (const month of ['2026-09', '2026-11', '2026-12']) {
    await ok(call('POST', `/api/rakningar/series:${SHARED_SERIES}:${month}/betald`, { cookie: anna.cookie }), 204);
  }
  await write(
    db,
    `INSERT INTO account_notices (id, user_id, kind, month, shown_at, created_at)
     VALUES ('notice-a2', ?, 'bills_counted', '2026-11', NULL, ?)`,
    [anna.userId, NOW]
  );
  await ok(call('PUT', `/api/budget/${MONTH}`, { cookie: anna.cookie, body: { category: 'mobile', amountSek: 7009 } }), 200);
  await ok(call('PUT', `/api/mallar/${SHARED_SERIES}/2027-01`, {
    cookie: anna.cookie,
    body: expense(ANNA, 'insurance', { interval: 'monthly' })
  }), 200);
  await write(db, "UPDATE goal_counting_start SET from_month = '2026-12' WHERE user_id = ?", [anna.userId]);
}

// Rader som appen aldrig skriver: de hör till Anna men pekar på Berits rader.
// Med dem avgör villkoret på user_id ensamt, också där id:t redan är unikt.
async function pointAtBeritsRows(db, anna, berit) {
  await write(
    db,
    "INSERT INTO overrides (id, user_id, template_id, month, amount_ore, skipped, created_at) VALUES ('cross-o', ?, ?, '2026-10', NULL, 1, ?)",
    [anna.userId, `shared-${berit.id}`, NOW]
  );
  await write(
    db,
    "INSERT INTO goal_deposits (id, user_id, goal_id, amount_ore, made_on, created_at) VALUES ('cross-d', ?, ?, 777, '2026-11-06', ?)",
    [anna.userId, berit.goal.id, NOW]
  );
}

async function useBeritsCategory(db, anna, berit) {
  await write(
    db,
    "INSERT INTO month_items (id, user_id, month, kind, name, amount_ore, category, created_at) VALUES ('cross-m', ?, ?, 'expense', 'Annas korspost', 777, ?, ?)",
    [anna.userId, MONTH, berit.custom, NOW]
  );
  await write(
    db,
    `INSERT INTO templates (id, user_id, series_id, kind, name, amount_ore, category, interval, start_date, from_month, created_at)
     VALUES ('cross-t', ?, 'cross-t', 'expense', 'Annas korsmall', 777, ?, 'monthly', '2026-11-01', '2026-11', ?)`,
    [anna.userId, berit.custom, NOW]
  );
  for (const month of [MONTH, '2026-12']) {
    await write(
      db,
      'INSERT INTO budgets (id, user_id, month, category, amount_ore, created_at) VALUES (?, ?, ?, ?, 777, ?)',
      [`cross-b-${month}`, anna.userId, month, berit.custom, NOW]
    );
  }
}

async function accountTables(db) {
  const rows = await readRows(
    db,
    `SELECT table_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND column_name = 'user_id'
      ORDER BY table_name`
  );
  return rows.map((row) => row.table_name);
}

// Varje rad som hör till kontot, i varje tabell med kolumnen user_id.
async function snapshot(db, tables, userId) {
  const rows = { users: await readRows(db, 'SELECT * FROM users WHERE id = ?', [userId]) };
  for (const table of tables) {
    const found = await readRows(db, `SELECT * FROM ${table} WHERE user_id = ?`, [userId]);
    rows[table] = found.map((row) => JSON.stringify(row)).sort();
  }
  return rows;
}

// De enda svaren som beror på vem som är partner.
const PARTNER_ROUTE = '/api/partner';
const SHARED_ROUTE = '/api/partner/gemensamt';
const PARTNER_BUDGET_ROUTE = `/api/partner/budget/${MONTH}/${TODAY}`;

const READ_ROUTES = Object.freeze([
  ['GET handleMe', '/api/mig'],
  ['GET handleExport', '/api/mig/export'],
  ['GET handleExportItemsCsv', '/api/mig/poster/2026/csv'],
  ['GET handleReadMailSettings', '/api/mig/utskick'],
  ['GET handleReadCategories', '/api/kategorier'],
  ['GET handleReadCategoryHistory', '/api/kategoriforslag'],
  ['GET handleReadNotices', '/api/notiser'],
  ['GET handleReadBills', `/api/rakningar/${TODAY}`],
  ['GET handleReadGoals', `/api/sparmal/${TODAY}`],
  ['GET handleReadContracts', `/api/avtal/${TODAY}`],
  ['GET handleReadCalendar', `/api/kalender/${MONTH}`],
  ['GET handleReadMonth', '/api/manad/2026-09'],
  ['GET handleReadMonth', '/api/manad/2026-10'],
  ['GET handleReadMonth', `/api/manad/${MONTH}`],
  ['GET handleReadMonth', '/api/manad/2026-12'],
  ['GET handleReadOverview', '/api/oversikt/2026-12'],
  ['GET handleReadReport', '/api/rapport/2026-12/12'],
  ['GET handleReadReport', '/api/rapport/2026-12/12/csv'],
  ['GET handleReadPartner', PARTNER_ROUTE],
  ['GET handleReadPartnerBudget', PARTNER_BUDGET_ROUTE],
  ['GET handleReadShared', SHARED_ROUTE],
  ['GET handleReadReview', '/api/recension']
]);

async function readAll(call, cookie) {
  const answers = {};
  for (const [, path] of READ_ROUTES) {
    const res = await call('GET', path, { cookie });
    assert.equal(res.statusCode, 200, `${path}: ${res.text}`);
    answers[path] = res.text;
  }
  return answers;
}

const SHARED_GONE = 'Raden går inte att ta bort längre.';

// Anropen med Annas id eller nyckel. unknown är samma anrop med ett id som inte
// finns alls: svaret ska vara detsamma, så att det inte röjer att id:t finns.
function attacks(anna, berit) {
  const item = expense(BERIT, 'electricity');
  const template = { ...item, interval: 'monthly' };
  const goal = { name: 'Nytt namn', targetSek: 5, targetDate: null };
  const missing = 'finns-inte';
  return [
    ['PUT handleChangeCategory', (id) => [`/api/kategorier/${id}`, { name: 'Kapad' }], anna.custom, 404, CATEGORY_NOT_FOUND],
    ['DELETE handleRemoveCategory', (id) => [`/api/kategorier/${id}`, { target: 'other_fixed' }], anna.custom, 404, CATEGORY_NOT_FOUND],
    ['DELETE handleRemoveCategory', (id) => [`/api/kategorier/${berit.custom}`, { target: id }], anna.custom, 400, null],
    ['POST handleMarkNoticeShown', (id) => [`/api/notiser/${id}/visad`], 'bills_counted', 404, NOTICE_NOT_FOUND],
    ['POST handleDismissSavingOverlap', (id) => ['/api/sparvarning', { postKey: `item:${berit.savingItem.id}`, goalId: id }], anna.goal.id, 404, OVERLAP_NOT_FOUND],
    ['POST handleDismissSavingOverlap', (id) => ['/api/sparvarning', { postKey: `item:${id}`, goalId: berit.goal.id }], anna.savingItem.id, 404, OVERLAP_NOT_FOUND],
    ['POST handleDismissSavingOverlap', (id) => ['/api/sparvarning', { postKey: `series:${id}`, goalId: berit.goal.id }], anna.saving.seriesId, 404, OVERLAP_NOT_FOUND],
    ['POST handleMarkOccurrencePaid', (id) => [`/api/rakningar/series:${id}:${MONTH}/betald`], anna.bill.seriesId, 404, BILL_NOT_FOUND],
    ['POST handleMarkOccurrencePaid', (id) => [`/api/rakningar/item:${id}/betald`], anna.itemBill.id, 404, BILL_NOT_FOUND],
    ['PUT handleSetUsage', (id) => [`/api/avtal/${id}/anvandning`, { used: true, today: TODAY }], anna.bill.seriesId, 404, ITEM_NOT_FOUND],
    ['PUT handleUpdateGoal', (id) => [`/api/sparmal/${id}`, goal], anna.goal.id, 404, GOAL_NOT_FOUND],
    ['DELETE handleDeleteGoal', (id) => [`/api/sparmal/${id}`], anna.goal.id, 404, GOAL_NOT_FOUND],
    ['POST handleCreateDeposit', (id) => [`/api/sparmal/${id}/insattning`, { amountSek: 5, madeOn: TODAY }], anna.goal.id, 404, GOAL_NOT_FOUND],
    ['PUT handleUpdateDeposit', (id) => [`/api/insattningar/${id}`, { amountSek: 5, madeOn: TODAY }], anna.deposit.id, 404, DEPOSIT_NOT_FOUND],
    ['DELETE handleDeleteDeposit', (id) => [`/api/insattningar/${id}`], anna.deposit.id, 404, DEPOSIT_NOT_FOUND],
    ['PUT handleSetBudget', (id) => [`/api/budget/${MONTH}`, { category: id, amountSek: 5 }], anna.custom, 400, null],
    ['DELETE handleDeleteBudget', (id) => [`/api/budget/${MONTH}/${id}`], anna.custom, 404, ITEM_NOT_FOUND],
    ['DELETE handleDeleteBudget', (id) => [`/api/budget/${MONTH}/${id}`], 'mobile', 404, ITEM_NOT_FOUND],
    ['POST handleCreateMonthItem', (id) => [`/api/manad/${MONTH}`, { ...item, category: id }], anna.custom, 400, null],
    ['POST handleImportItems', (id) => [`/api/manad/${MONTH}/import`, { items: [{ ...item, occurredOn: TODAY, category: id }] }, SAVE_IDS.import], anna.custom, 400, IMPORT_REJECTED],
    ['PUT handleUpdateMonthItem', (id) => [`/api/poster/${id}`, item], anna.savingItem.id, 404, ITEM_NOT_FOUND],
    ['PUT handleUpdateMonthItem', (id) => [`/api/poster/${berit.savingItem.id}`, { ...item, category: id }], anna.custom, 400, null],
    ['DELETE handleDeleteMonthItem', (id) => [`/api/poster/${id}`], anna.savingItem.id, 404, ITEM_NOT_FOUND],
    ['PUT handleSetMonthOverride', (id) => [`/api/poster/${id}/manad/${MONTH}`, { amountSek: 5 }], anna.bill.id, 404, ITEM_NOT_FOUND],
    ['PUT handleSetMonthOverride', (id) => [`/api/poster/${id}/manad/2026-12`, { skipped: true }], anna.saving.id, 404, ITEM_NOT_FOUND],
    ['POST handleCreateTemplate', (id) => [`/api/mallar/${MONTH}`, { ...template, category: id }], anna.custom, 400, null],
    ['PUT handleChangeTemplate', (id) => [`/api/mallar/${id}/${MONTH}`, template], anna.bill.seriesId, 404, ITEM_NOT_FOUND],
    ['PUT handleChangeTemplate', (id) => [`/api/mallar/${berit.bill.seriesId}/${MONTH}`, { ...template, category: id }], anna.custom, 400, null],
    ['DELETE handleEndTemplate', (id) => [`/api/mallar/${id}/${COUNTING_START}`], anna.bill.seriesId, 404, ITEM_NOT_FOUND],
    ['DELETE handleDeleteAccount', (token) => ['/api/mig', { token, code: CODE }], anna.codes.remove, 410, CODE_GONE],
    ['PUT handleChangeEmail', (token) => ['/api/mig/epost', { token, oldCode: CODE, newCode: CODE }], anna.codes.change, 410, CODE_GONE],
    ['PUT handleSetSharing', (linkId) => ['/api/partner', { linkId, shares: false }], anna.partner.linkId, 404, PARTNER_MESSAGES.linkGone],
    ['DELETE handleRemovePartner', (linkId) => ['/api/partner', { linkId }], anna.partner.linkId, 404, PARTNER_MESSAGES.linkGone],
    ['POST handleCreateShared', (linkId) => [SHARED_ROUTE, { linkId, kind: 'expense', name: 'Kapad', amountSek: 5, percent: 50, spentOn: TODAY }], anna.partner.linkId, 404, PARTNER_MESSAGES.linkGone],
    ['DELETE handleDeleteShared', (id) => [`${SHARED_ROUTE}/${id}`], anna.partner.entryId, 404, SHARED_GONE],
    ['DELETE handleDeleteShared', (id) => [`${SHARED_ROUTE}/${id}`], 'gemensam-ab', 404, SHARED_GONE],
    ['DELETE handleDeleteSharedList', (linkId) => [`${SHARED_ROUTE}/listor/${linkId}`], anna.partner.formerLinkId, 404, 'Listan finns inte.'],
    ...['approved', 'denied', 'waiting'].map((status) => (
      ['PUT handleJudgeReview', (id) => [`/api/recensioner/${id}`, { status }], anna.reviewId, 404, 'Okänd adress.']
    )),
    // Den som har länken vet redan att inbjudan finns, så svaret får skilja sig från ett okänt token.
    ['POST handleReadInvite', (token) => ['/api/partner/inbjudan/visa', { token }], anna.partner.token, 403, PARTNER_MESSAGES.inviteOtherAddress, INVITE_GONE],
    ...[true, false].map((accept) => (
      ['POST handleAnswerInvite', (token) => ['/api/partner/inbjudan/svar', { token, accept }], anna.partner.token, 403, PARTNER_MESSAGES.inviteOtherAddress, INVITE_GONE]
    ))
  ].map(([route, request, id, status, message, unknownAnswer]) => ({ route, request, id, status, message, missing, unknownAnswer }));
}

// Anropen där Berit skriver med samma standardnyckel, månad, notisslag eller
// series_id som Anna också har rader för.
function sharedKeyWrites(berit) {
  const item = expense(BERIT, 'electricity');
  return [
    ['PUT handleSaveReview', '/api/recension', { stars: 1, name: 'Annas', body: 'Annas recension av appen' }, 200],
    ['DELETE handleRemoveReview', '/api/recension', undefined, 204],
    ['PUT handleSaveMailSettings', '/api/mig/utskick', { reminders: false, monthlyReport: false }, 200],
    ['PUT handleChangeCategory', '/api/kategorier/electricity', { name: 'Elen', hidden: true }, 200],
    ['POST handleCreateCategory', '/api/kategorier', { name: 'Annas garage', type: 'fixed', icon: 'car', color: 'blue' }, 201],
    ['POST handleMarkNoticeShown', '/api/notiser/other_budget_moved/visad', undefined, 204],
    ['PUT handleSetBudget', `/api/budget/${MONTH}`, { category: 'electricity', amountSek: 1 }, 200],
    ['DELETE handleDeleteBudget', `/api/budget/${MONTH}/electricity`, undefined, 204],
    ['POST handleMarkOccurrencePaid', `/api/rakningar/series:${SHARED_SERIES}:2026-10/betald`, undefined, 204],
    ['PUT handleSetUsage', `/api/avtal/${SHARED_SERIES}/anvandning`, { used: true, today: TODAY }, 204],
    ['PUT handleChangeTemplate', `/api/mallar/${SHARED_SERIES}/${MONTH}`, { ...item, interval: 'monthly' }, 200],
    ['PUT handleChangeTemplate', `/api/mallar/${SHARED_SERIES}/${MONTH}`, { ...item, amountSek: 9, interval: 'monthly' }, 200],
    ['DELETE handleEndTemplate', `/api/mallar/${SHARED_SERIES}/${MONTH}`, undefined, 204],
    ['DELETE handleEndTemplate', `/api/mallar/${SHARED_SERIES}/2026-09`, undefined, 204],
    ['POST handleCreateMonthItem', `/api/manad/${MONTH}`, item, 201],
    ['POST handleImportItems', `/api/manad/${MONTH}/import`, { items: [{ ...item, occurredOn: TODAY }] }, 201, SAVE_IDS.import],
    ['POST handleCreateTemplate', `/api/mallar/${MONTH}`, { ...item, interval: 'monthly' }, 201],
    ['POST handleCreateGoal', '/api/sparmal', { name: 'Annas resa', targetSek: 10, targetDate: null }, 201],
    ['DELETE handleRemoveCategory', `/api/kategorier/${berit.custom}`, { target: 'mobile' }, 200]
  ];
}

function methodOf(route) {
  return route.split(' ')[0];
}

test('(OW1) varje väg i handleApiRequest finns i ägartestet', async () => {
  const source = (await fs.readFile(new URL('../src/server/api.js', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  const start = source.indexOf('async function routeApiRequest(');
  const body = source.slice(start, source.indexOf('\n}\n', start));
  const routes = [...body.matchAll(/req\.method === '([A-Z]+)'\) \{\s*await (\w+)\(/g)].map((match) => `${match[1]} ${match[2]}`);
  const calls = [...body.matchAll(/\bhandle[A-Z]\w*\(/g)].length;
  assert.equal(routes.length, calls, 'en hanterare anropas utanför formen req.method === … { await handle…(');
  // En väg får inte svara själv i handleApiRequest, förbi hanteraren och dess session.
  assert.equal([...body.matchAll(/\bawait\b/g)].length, routes.length, 'handleApiRequest väntar på något annat än en hanterare');
  assert.equal(/\bgetDatabase\s*\(/.test(body), false, 'handleApiRequest anropar getDatabase');
  assert.equal(/\breadRows\s*\(/.test(body), false, 'handleApiRequest anropar readRows');

  const account = { bill: {}, saving: {}, itemBill: {}, savingItem: {}, goal: {}, deposit: {}, codes: {}, partner: {} };
  const covered = new Set([
    ...SESSION_HANDLERS,
    ...READ_ROUTES.map(([route]) => route),
    ...attacks(account, account).map(({ route }) => route),
    ...sharedKeyWrites(account).map(([route]) => route)
  ]);
  assert.deepEqual([...covered].sort(), [...new Set(routes)].sort());
});

test('konto B:s läsningar är desamma med och utan konto A:s data', async (t) => {
  const api = await openApi(t);
  const berit = await createAccount(api, BERIT);
  const alone = await readAll(api.call, berit.cookie);
  const anna = await createAccount(api, ANNA);
  await addOnlyForAnna(api, anna);
  await pointAtBeritsRows(api.db, anna, berit);
  const together = await readAll(api.call, berit.cookie);
  for (const [, path] of READ_ROUTES) {
    assert.equal(together[path], alone[path], path);
  }

  await write(api.db, "DELETE FROM goal_deposits WHERE id = 'cross-d'");

  // Annas egna svar har hennes data, så jämförelsen ovan kunde ha fallit.
  const own = await readAll(api.call, anna.cookie);
  for (const [, path] of READ_ROUTES) {
    assert.notEqual(own[path], together[path], path);
  }
  assert.equal(own[`/api/manad/${MONTH}`].includes('Annas'), true);

  // Insättningarna räknas från det egna kontots startmånad.
  const depositCount = (answers) => JSON.parse(answers[`/api/manad/${MONTH}`]).items.filter((item) => item.goalId !== null).length;
  assert.equal(depositCount(together), 1);
  assert.equal(depositCount(own), 0);

  // Annas överhoppning hindrar inte Berit från att betala sin räkning.
  await ok(api.call('POST', `/api/rakningar/series:${SHARED_SERIES}:2026-10/betald`, { cookie: berit.cookie }), 204);
});

async function tryAttacks(t, { linked }) {
  const api = await openApi(t);
  const { db, call } = api;
  const anna = await createAccount(api, ANNA);
  const berit = await createAccount(api, BERIT);
  await addOnlyForAnna(api, anna);
  if (linked) {
    await linkAccounts(db, anna, berit);
  }
  const tables = await accountTables(db);
  const annaBefore = await snapshot(db, tables, anna.userId);
  const beritBefore = await snapshot(db, tables, berit.userId);
  for (const table of tables.filter((name) => !['bills', 'password_resets'].includes(name))) {
    assert.notEqual(annaBefore[table].length, 0, `Anna saknar rader i ${table}`);
  }

  for (const { route, request, id, status, message, missing, unknownAnswer } of attacks(anna, berit)) {
    const send = async (value, cookie) => {
      const [path, body, saveId] = request(value);
      return call(methodOf(route), path, { body, cookie, account: berit.userId, saveId });
    };
    const label = `${route} ${request(id)[0]}`;
    const res = await send(id, berit.cookie);
    assert.equal(res.statusCode, status, `${label}: ${res.text}`);
    if (message !== null) {
      assert.deepEqual(res.body, { error: message }, label);
    }
    assert.deepEqual(await snapshot(db, tables, anna.userId), annaBefore, `${label} ändrade Annas rader`);
    assert.deepEqual(await snapshot(db, tables, berit.userId), beritBefore, `${label} ändrade Berits rader`);

    const unknown = await send(missing, berit.cookie);
    assert.equal(unknown.statusCode, unknownAnswer?.status ?? res.statusCode, label);
    assert.equal(unknown.text, unknownAnswer?.text ?? res.text, `${label}: svaret röjer att id:t finns`);

    const anonymous = await send(id, undefined);
    assert.equal(anonymous.statusCode, 401, label);
    assert.deepEqual(anonymous.body, { error: NOT_LOGGED_IN_MESSAGE }, label);
    assert.deepEqual(await snapshot(db, tables, anna.userId), annaBefore, `${label} utan session`);
  }
}

test('konto B:s session kan varken läsa, ändra eller ta bort något med konto A:s id:n och nycklar', (t) => tryAttacks(t, { linked: false }));

test('(PA7) detsamma när kontona är partner och båda har svarat Ja', (t) => tryAttacks(t, { linked: true }));

async function trySharedKeyWrites(t, { linked }) {
  const api = await openApi(t);
  const { db, call } = api;
  const anna = await createAccount(api, ANNA);
  const berit = await createAccount(api, BERIT);
  await addOnlyForAnna(api, anna);
  const tables = await accountTables(db);
  await useBeritsCategory(db, anna, berit);
  if (linked) {
    await linkAccounts(db, anna, berit);
  }
  const annaBefore = await snapshot(db, tables, anna.userId);
  const annaReads = await readAll(call, anna.cookie);

  for (const [route, path, body, status, saveId] of sharedKeyWrites(berit)) {
    const anonymous = await call(methodOf(route), path, { body, saveId });
    assert.equal(anonymous.statusCode, 401, `${route} ${path}`);
    const beritBefore = await snapshot(db, tables, berit.userId);
    const res = await call(methodOf(route), path, { body, cookie: berit.cookie, account: berit.userId, saveId });
    assert.equal(res.statusCode, status, `${route} ${path}: ${res.text}`);
    assert.equal(res.text.includes('Annas försäkring'), false, `${route} ${path}`);
    assert.notDeepEqual(await snapshot(db, tables, berit.userId), beritBefore, `${route} ${path} skrev inget`);
    assert.deepEqual(await snapshot(db, tables, anna.userId), annaBefore, `${route} ${path} ändrade Annas rader`);
  }
  const annaReadsAfter = await readAll(call, anna.cookie);
  if (linked) {
    // Annas partner är Berit, så hennes ändringar syns där, och bara där.
    assert.notEqual(annaReadsAfter[PARTNER_BUDGET_ROUTE], annaReads[PARTNER_BUDGET_ROUTE]);
    annaReadsAfter[PARTNER_BUDGET_ROUTE] = annaReads[PARTNER_BUDGET_ROUTE];
  }
  assert.deepEqual(annaReadsAfter, annaReads);

  // Annas tak på Mobil får inte ta bort Berits tak när hennes kategori flyttas dit.
  assert.deepEqual(
    await readRows(db, 'SELECT month, category, amount_ore FROM budgets WHERE user_id = ? ORDER BY month', [berit.userId]),
    [{ month: MONTH, category: 'mobile', amount_ore: 40600 }]
  );
  // Hela serien är borta för Berit, också betalningen hon gjorde och svaret om den används.
  assert.deepEqual(await readRows(db, 'SELECT used FROM subscription_checks WHERE user_id = ? AND series_id = ?', [berit.userId, SHARED_SERIES]), []);
  assert.deepEqual(await readRows(db, 'SELECT id FROM templates WHERE user_id = ? AND series_id = ?', [berit.userId, SHARED_SERIES]), []);
  assert.deepEqual(await readRows(db, 'SELECT id FROM bill_payments WHERE user_id = ? AND series_id = ?', [berit.userId, SHARED_SERIES]), []);
}

test('två konton med samma standardnyckel, månad och series_id: konto B:s skrivningar rör inte konto A:s rader', (t) => trySharedKeyWrites(t, { linked: false }));

test('(PA7) detsamma för skrivningarna när kontona är partner och båda har svarat Ja', (t) => trySharedKeyWrites(t, { linked: true }));

test('(PA7) med en partner som svarat Ja ändras bara partnerns budget av läsningarna', async (t) => {
  const api = await openApi(t);
  const { db, call } = api;
  const anna = await createAccount(api, ANNA);
  const berit = await createAccount(api, BERIT);
  await addOnlyForAnna(api, anna);
  const before = await readAll(call, berit.cookie);
  const annaBefore = await readAll(call, anna.cookie);
  await linkAccounts(db, anna, berit);
  const after = await readAll(call, berit.cookie);
  const annaAfter = await readAll(call, anna.cookie);
  // Exporten har kontots egen rad i den gemensamma listan.
  const changed = (first, second) => READ_ROUTES.map(([, path]) => path).filter((path) => first[path] !== second[path]);
  assert.deepEqual(changed(before, after), ['/api/mig/export', PARTNER_ROUTE, PARTNER_BUDGET_ROUTE, SHARED_ROUTE]);
  assert.deepEqual(changed(annaBefore, annaAfter), ['/api/mig/export', PARTNER_ROUTE, PARTNER_BUDGET_ROUTE, SHARED_ROUTE]);
  assert.equal(JSON.parse(after[PARTNER_BUDGET_ROUTE]).budget.email, ANNA.email);
  assert.equal(after[PARTNER_BUDGET_ROUTE].includes('Annas ström'), true);
  assert.equal(after[PARTNER_BUDGET_ROUTE].includes('Berits'), false);
});

// (PA8) Rätten att läsa avgörs på ett ställe, och kopplingen läses bara där den ska.
test('(PA8) källtexten: budgetOwnerFor, partner_links och budgetvägen står bara där de ska', async () => {
  const root = new URL('../src/', import.meta.url);
  const found = { budgetOwnerFor: [], partner_links: [], readPartnerBudget: [] };
  for (const name of await fs.readdir(root, { recursive: true })) {
    if (name.endsWith('.js')) {
      const file = name.replaceAll('\\', '/');
      const source = await fs.readFile(new URL(file, root), 'utf8');
      for (const [word, files] of Object.entries(found)) {
        const count = source.split(new RegExp(`\\b${word}\\b`)).length - 1;
        if (count > 0) {
          files.push(`${file} ${count}`);
        }
      }
    }
  }
  // I partner.js importen och ett anrop; i api.js importen och ett anrop.
  assert.deepEqual(found.budgetOwnerFor.sort(), ['server/partner-access.js 1', 'server/partner.js 2']);
  assert.deepEqual(found.readPartnerBudget.sort(), ['server/api.js 2', 'server/partner.js 1']);
  assert.deepEqual(found.partner_links.map((row) => row.split(' ')[0]).sort(), [
    'server/api.js', 'server/migration-partner.js', 'server/partner-access.js', 'server/partner.js', 'server/shared.js'
  ]);
  assert.equal(found.partner_links.includes('server/api.js 1'), true, 'api.js har partner_links bara i EXPORT_TABLES');
  const api = (await fs.readFile(new URL('server/api.js', root), 'utf8')).replaceAll('\r\n', '\n');
  assert.equal(api.includes("\n  ['partner_links', 'shares, created_at', 'created_at'],\n"), true);
  assert.equal(api.split(`  if (partnerBudget !== null) {
    if (req.method === 'GET') {
      await handleReadPartnerBudget(req, res, now, partnerBudget);
      return true;
    }
    sendJson(res, 405,`).length, 2);
  assert.equal(api.split('partnerBudgetFromPath(').length, 3);
});

test('(OW2) konto A:s tak syns inte i konto B:s budgetNotice', async (t) => {
  const api = await openApi(t);
  const { db, call } = api;
  const anna = await createAccount(api, ANNA);
  const berit = await createAccount(api, BERIT);
  await addOnlyForAnna(api, anna);
  await useBeritsCategory(db, anna, berit);
  const tables = await accountTables(db);
  const removed = { status: 'removed', budgetNotice: null };

  // Båda taken i konflikten är Annas: på Mobil och på Berits nyckel.
  let annaBefore = await snapshot(db, tables, anna.userId);
  assert.deepEqual(await removeCategory(berit.userId, berit.custom, 'mobile', TODAY, { db }), removed);
  assert.deepEqual(await snapshot(db, tables, anna.userId), annaBefore);

  // Taket på målet är Berits, och bara Anna har ett tak på den borttagna nyckeln i månaden.
  const second = await ok(call('POST', '/api/kategorier', {
    cookie: berit.cookie,
    body: { name: 'Berits båt', type: 'fixed', icon: 'car', color: 'blue' }
  }), 201);
  const setBudget = (month, category) => ok(call('PUT', `/api/budget/${month}`, { cookie: berit.cookie, body: { category, amountSek: 11 } }), 200);
  await setBudget('2026-12', 'mobile');
  await setBudget('2027-01', second.category.key);
  await write(
    db,
    "INSERT INTO budgets (id, user_id, month, category, amount_ore, created_at) VALUES ('cross-second', ?, '2026-12', ?, 777, ?)",
    [anna.userId, second.category.key, NOW]
  );
  annaBefore = await snapshot(db, tables, anna.userId);
  assert.deepEqual(await removeCategory(berit.userId, second.category.key, 'mobile', '2026-12-20', { db }), removed);
  assert.deepEqual(await snapshot(db, tables, anna.userId), annaBefore);
});

test('(ID8) samma id för en sparning i två konton: varje konto får sin egen rad och aldrig det andras', async (t) => {
  const { db, call } = await openApi(t);
  const accounts = {};
  for (const account of [ANNA, BERIT]) {
    const { cookie } = await signIn(getDatabase(), { email: account.email, now: NOW });
    const [{ id }] = await readRows(db, 'SELECT id FROM users WHERE email = ?', [account.email]);
    accounts[account.id] = { cookie, userId: id, answers: [] };
  }
  const { a: anna, b: berit } = accounts;
  const item = expense(ANNA, 'electricity');
  const routes = (goalId) => [
    ['goal', '/api/sparmal', { name: 'Annas resa', targetSek: 10, targetDate: null }],
    ['deposit', `/api/sparmal/${goalId}/insattning`, { amountSek: 7007, madeOn: TODAY }],
    ['itemBill', `/api/manad/${MONTH}`, item],
    ['bill', `/api/mallar/${MONTH}`, { ...item, interval: 'monthly' }],
    ['category', '/api/kategorier', { name: 'Annas garage', type: 'fixed', icon: 'car', color: 'blue' }]
  ];
  const tables = await accountTables(db);
  let annaBefore;
  for (const account of [anna, berit]) {
    for (let index = 0; index < 5; index += 1) {
      const [name, path, body] = routes(account.answers[0]?.goal.id)[index];
      const send = () => ok(call('POST', path, { body, cookie: account.cookie, saveId: SAVE_IDS[name] }), 201);
      account.answers.push(await send());
      assert.deepEqual(await send(), account.answers[index], name);
    }
    if (account === anna) {
      annaBefore = await snapshot(db, tables, anna.userId);
    }
  }
  assert.deepEqual(await snapshot(db, tables, anna.userId), annaBefore);
  const rowIds = async (userId) => (await readRows(db, 'SELECT save_id, row_id FROM save_requests WHERE user_id = ? ORDER BY save_id', [userId]));
  const [annas, berits] = [await rowIds(anna.userId), await rowIds(berit.userId)];
  assert.deepEqual([annas.length, berits.length], [5, 5]);

  // Rader som appen aldrig skriver: Berits id:n pekar på Annas rader.
  for (const { save_id: saveId, row_id: rowId } of annas) {
    assert.equal(berits.some((row) => row.row_id === rowId), false);
    await write(db, 'UPDATE save_requests SET row_id = ? WHERE user_id = ? AND save_id = ?', [rowId, berit.userId, saveId]);
  }
  for (const [name, path, body] of routes(berit.answers[0].goal.id)) {
    const res = await call('POST', path, { body, cookie: berit.cookie, saveId: SAVE_IDS[name] });
    assert.equal(res.statusCode, 410, `${name}: ${res.text}`);
    assert.deepEqual(res.body, { error: 'Det du sparade har tagits bort. Spara igen om du vill lägga till det på nytt.' }, name);
  }
  assert.deepEqual(await snapshot(db, tables, anna.userId), annaBefore);
});

test('DELETE /api/mig tar bort bara det egna kontot', async (t) => {
  const api = await openApi(t);
  const { db, call } = api;
  const anna = await createAccount(api, ANNA);
  const berit = await createAccount(api, BERIT);
  const tables = await accountTables(db);
  const annaBefore = await snapshot(db, tables, anna.userId);
  await ok(call('DELETE', '/api/mig', { cookie: berit.cookie, account: berit.userId, body: { token: berit.codes.remove, code: CODE } }), 204);
  assert.deepEqual(await snapshot(db, tables, anna.userId), annaBefore);
  for (const [table, rows] of Object.entries(await snapshot(db, tables, berit.userId))) {
    assert.equal(rows.length, 0, table);
  }
});

// Fälten som inget annat test skickar fel genom API:t. Valideringen i kärnan har
// egna tester i tests/item.test.js, tests/goal.test.js och tests/category.test.js.
test('räkningsfälten, datum, kommentar, sparmålets och kategorins ändring valideras av servern, och inget skrivs', async (t) => {
  const api = await openApi(t);
  const { db, call } = api;
  const berit = await createAccount(api, BERIT);
  const tables = await accountTables(db);
  const before = await snapshot(db, tables, berit.userId);

  const item = expense(BERIT, 'electricity', { occurredOn: '2026-11-22', isBill: true, remindDays: 3 });
  const itemErrors = [
    [{ occurredOn: '2026-02-30' }, ['occurredOn']],
    [{ occurredOn: 20261122 }, ['occurredOn']],
    [{ note: 'a'.repeat(201) }, ['note']],
    [{ note: 42 }, ['note']],
    [{ isBill: 1 }, ['isBill']],
    [{ kind: 'saving', category: 'buffer' }, ['isBill']],
    [{ remindDays: 31 }, ['remindDays']],
    [{ remindDays: -1 }, ['remindDays']],
    [{ billReference: 'a'.repeat(61) }, ['billReference']],
    [{ occurredOn: '2026-02-30', note: 42, remindDays: 'tre', billReference: 42 }, ['occurredOn', 'note', 'remindDays', 'billReference']]
  ];
  const template = expense(BERIT, 'electricity', { interval: 'monthly', isBill: true, remindDays: 3, dueDate: '2026-11-25' });
  const templateErrors = [
    [{ isBill: 'true' }, ['isBill']],
    [{ category: 'groceries' }, ['isBill']],
    [{ remindDays: 31 }, ['remindDays']],
    [{ billReference: 'a'.repeat(61) }, ['billReference']],
    [{ dueDate: '2026-02-30' }, ['dueDate']],
    [{ dueDate: undefined }, ['dueDate']],
    [{ remindDays: 'tre', billReference: 42, dueDate: 42 }, ['remindDays', 'billReference', 'dueDate']]
  ];
  const cases = [];
  for (const [change, fields] of itemErrors) {
    cases.push(['POST', `/api/manad/${MONTH}`, { ...item, ...change }, fields]);
    cases.push(['PUT', `/api/poster/${berit.itemBill.id}`, { ...item, ...change }, fields]);
  }
  for (const [change, fields] of templateErrors) {
    cases.push(['POST', `/api/mallar/${MONTH}`, { ...template, ...change }, fields]);
    cases.push(['PUT', `/api/mallar/${berit.bill.seriesId}/${MONTH}`, { ...template, ...change }, fields]);
  }
  cases.push(['PUT', `/api/sparmal/${berit.goal.id}`, { name: '', targetSek: '0', targetDate: '2026-02-30' }, ['name', 'targetSek', 'targetDate']]);
  for (const key of ['electricity', berit.custom]) {
    cases.push(['PUT', `/api/kategorier/${key}`, { name: 'a'.repeat(41), icon: 'gym', color: 'red', hidden: 1 }, ['name', 'icon', 'color', 'hidden']]);
  }

  for (const [method, path, body, fields] of cases) {
    const label = `${method} ${path} ${JSON.stringify(body)}`;
    const res = await call(method, path, { body, cookie: berit.cookie });
    assert.equal(res.statusCode, 400, `${label}: ${res.text}`);
    assert.deepEqual(res.body.fieldErrors.map((error) => error.field), fields, label);
    assert.equal(res.body.error, res.body.fieldErrors[0].message, label);
  }
  assert.deepEqual(await snapshot(db, tables, berit.userId), before);

  // Samma kroppar utan felet godtas, så felen ovan kommer ur de ändrade fälten.
  await ok(call('PUT', `/api/poster/${berit.itemBill.id}`, { body: item, cookie: berit.cookie }), 200);
  await ok(call('PUT', `/api/mallar/${berit.bill.seriesId}/${MONTH}`, { body: template, cookie: berit.cookie }), 200);
});
