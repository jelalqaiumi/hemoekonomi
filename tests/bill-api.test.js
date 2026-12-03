import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';

import { monthOfIsoDate, todayIso } from '../src/core/dates.js';
import { NOT_LOGGED_IN_MESSAGE } from '../src/server/auth.js';
import { closeDatabase, getDatabase } from '../src/server/db.js';
import { insertAccount, prepare } from './helpers/sql.js';

// tests/bill-api.test.js: (RS13) och (RS14) i ARKITEKTUR.md del 13, spec 9:
// API-tabellen för räkningarna, kompatibilitetsvägen och PUT på en förfallen
// förekomst.

const NU = '2026-11-20T10:00:00.000Z';
const IP = '198.51.100.7';
const EPOST = 'anna@example.se';
const ANNAN_EPOST = 'berit@example.se';
const IDAG = '2026-11-20';
const LOSENORD = 'ett-langt-losenord';

const FEL_DATUM = 'Dagens datum måste anges som ÅÅÅÅ-MM-DD.';
const FINNS_INTE = 'Räkningen finns inte.';
const POSTEN_FINNS_INTE = 'Posten finns inte.';
const METOD = 'Metoden stöds inte.';
const OTOLKBART = 'Kunde inte tolka anropet.';
const FORFALLEN_LAST = 'En förfallen räkning kan inte ändras. Markera den som betald eller ta bort den.';
const B3 = 'En återkommande räkning måste ha en kategori för fasta kostnader.';
const B8 = 'En räkning måste ha ett datum: dagen den förfaller.';
const UTANFOR_MANADEN = 'Datumet för en räkning måste ligga i den månad posten gäller.';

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

  get cookie() {
    return this.headers?.['Set-Cookie'] ?? null;
  }
}

function makeRequest(method, body, { cookie } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.headers = {};
  if (typeof cookie === 'string') {
    req.headers.cookie = cookie;
  }
  req.socket = { remoteAddress: IP };
  setImmediate(() => {
    if (typeof body === 'string') {
      req.emit('data', Buffer.from(body, 'utf8'));
    }
    req.emit('end');
  });
  return req;
}

async function apiDatabase(t) {
  const { handleApiRequest } = await import('../src/server/api.js');
  const tidigare = process.env.HEMOCHEKONOMI_DB_FILE;
  process.env.HEMOCHEKONOMI_DB_FILE = ':memory:';
  await closeDatabase();
  t.after(async () => {
    await closeDatabase();
    if (tidigare === undefined) {
      delete process.env.HEMOCHEKONOMI_DB_FILE;
    } else {
      process.env.HEMOCHEKONOMI_DB_FILE = tidigare;
    }
  });
  return {
    db: getDatabase(),
    async call(method, pathname, { body, cookie, raw } = {}) {
      const res = new MockResponse();
      const text = raw ?? (body === undefined ? undefined : JSON.stringify(body));
      const handled = await handleApiRequest(makeRequest(method, text, { cookie }), res, pathname, NU);
      return { handled, res };
    }
  };
}

async function loggaIn(call, email = EPOST) {
  const { res } = await call('POST', '/api/auth/registrera', { body: { email, password: LOSENORD } });
  assert.equal(res.statusCode, 201, res.text);
  return res.cookie;
}

async function userId(db, email) {
  return (await prepare(db, 'SELECT id FROM users WHERE email = ?').get(email)).id;
}

// Två konton med var sin session.
async function tvåKonton(t) {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn(call);
  const annanCookie = await loggaIn(call, ANNAN_EPOST);
  return { db, call, cookie, annanCookie, anna: await userId(db, EPOST), berit: await userId(db, ANNAN_EPOST) };
}

async function mall(db, userId, ändringar = {}) {
  const rad = {
    id: 't-el',
    kind: 'expense',
    name: 'El',
    amount_ore: 85000,
    category: 'electricity',
    interval: 'monthly',
    start_date: '2026-10-15',
    from_month: '2026-10',
    to_month: null,
    is_bill: 1,
    remind_days: 3,
    ...ändringar
  };
  rad.series_id = ändringar.series_id ?? rad.id;
  await prepare(db, `INSERT INTO templates
      (id, user_id, series_id, kind, name, amount_ore, category, interval, start_date, from_month, to_month,
       created_at, is_bill, remind_days)
      VALUES (:id, :user_id, :series_id, :kind, :name, :amount_ore, :category, :interval, :start_date,
              :from_month, :to_month, :created_at, :is_bill, :remind_days)`).run({ ...rad, user_id: userId, created_at: NU });
}

async function engångspost(db, userId, ändringar = {}) {
  const rad = {
    id: 'm-tand',
    month: '2026-11',
    kind: 'expense',
    name: 'Tandläkare',
    amount_ore: 95000,
    category: 'other_variable',
    occurred_on: '2026-11-25',
    is_bill: 1,
    remind_days: 3,
    original_due_on: null,
    ...ändringar
  };
  await prepare(db, `INSERT INTO month_items
      (id, user_id, month, kind, name, amount_ore, category, created_at, occurred_on, is_bill, remind_days,
       original_due_on)
      VALUES (:id, :user_id, :month, :kind, :name, :amount_ore, :category, :created_at, :occurred_on,
              :is_bill, :remind_days, :original_due_on)`).run({ ...rad, user_id: userId, created_at: NU });
}

async function radPåDisk(db, id) {
  return prepare(db, 'SELECT * FROM month_items WHERE id = ?').get(id);
}

// --- (RS13) ---

test('(RS13) GET /api/rakningar/<dag> ger 200 med bills och reminders, med fälten dagens gränssnitt läser', async (t) => {
  const { db, call, cookie, anna } = await tvåKonton(t);
  await mall(db, anna);
  await engångspost(db, anna, { id: 'm-snart', occurred_on: '2026-11-22' });

  const { handled, res } = await call('GET', `/api/rakningar/${IDAG}`, { cookie });
  assert.equal(handled, true);
  assert.equal(res.statusCode, 200, res.text);
  const { bills, reminders } = res.body;
  assert.deepEqual(
    bills.map((rad) => [rad.id, rad.name, rad.amountOre, rad.dueDate, rad.daysUntil, rad.status, rad.paidAt]),
    [
      ['series:t-el:2026-10', 'El', 85000, '2026-10-15', -36, 'forfallen', null],
      ['series:t-el:2026-11', 'El', 85000, '2026-11-15', -5, 'forfallen', null],
      ['item:m-snart', 'Tandläkare', 95000, '2026-11-22', 2, 'paminnelse', null],
      ['series:t-el:2026-12', 'El', 85000, '2026-12-15', 25, 'kommande', null]
    ]
  );
  assert.deepEqual(reminders, [
    { key: 'series:t-el:2026-10', name: 'El', amountOre: 85000, dueDate: '2026-10-15', status: 'forfallen', category: 'electricity' },
    { key: 'series:t-el:2026-11', name: 'El', amountOre: 85000, dueDate: '2026-11-15', status: 'forfallen', category: 'electricity' },
    { key: 'item:m-snart', name: 'Tandläkare', amountOre: 95000, dueDate: '2026-11-22', status: 'paminnelse', category: 'other_variable' }
  ]);
});

test('(RS13) GET /api/rakningar/<dag> skickar inget e-postanrop, också när listan har påminnelser', async (t) => {
  const { db, call, cookie, anna } = await tvåKonton(t);
  await mall(db, anna);
  const tidigare = globalThis.fetch;
  let anrop = 0;
  globalThis.fetch = async (url, ...rest) => {
    if (String(url).startsWith('https://api.resend.com')) {
      anrop += 1;
    }
    return tidigare(url, ...rest);
  };
  t.after(() => {
    globalThis.fetch = tidigare;
  });
  const { res } = await call('GET', `/api/rakningar/${IDAG}`, { cookie });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.reminders.length > 0, true);
  assert.equal(anrop, 0);
});

test('(RS13) GET /api/rakningar/<dag> ger 400 för fel datum, 401 utan session och 500 när läsningen fallerar', async (t) => {
  const { db, call, cookie } = await tvåKonton(t);
  for (const dag of ['2026-02-30', 'idag', '20261120']) {
    const { res } = await call('GET', `/api/rakningar/${dag}`, { cookie });
    assert.equal(res.statusCode, 400, dag);
    assert.deepEqual(res.body, { error: FEL_DATUM }, dag);
  }
  const utan = await call('GET', `/api/rakningar/${IDAG}`);
  assert.equal(utan.res.statusCode, 401);
  assert.deepEqual(utan.res.body, { error: NOT_LOGGED_IN_MESSAGE });
  await prepare(db, 'ALTER TABLE bill_payments RENAME TO bill_payments_borta').run();
  const fel = await call('GET', `/api/rakningar/${IDAG}`, { cookie });
  assert.equal(fel.res.statusCode, 500);
  assert.deepEqual(fel.res.body, { error: 'Det gick inte att läsa dina uppgifter. Försök igen.' });
});

test('(RS13) POST /api/rakningar/<nyckel>/betald ger 204 utan kropp, också med dagens kropp { today }', async (t) => {
  const { db, call, cookie, anna } = await tvåKonton(t);
  await mall(db, anna);
  await engångspost(db, anna);

  const serie = await call('POST', '/api/rakningar/series:t-el:2026-10/betald', { cookie, body: { today: IDAG } });
  assert.equal(serie.res.statusCode, 204, serie.res.text);
  assert.equal(serie.res.text, '');
  const post = await call('POST', '/api/rakningar/item:m-tand/betald', { cookie });
  assert.equal(post.res.statusCode, 204, post.res.text);
  assert.equal(post.res.text, '');
  assert.deepEqual(
    await prepare(db, 'SELECT series_id, month_item_id, month, paid_at FROM bill_payments ORDER BY month').all(),
    [
      { series_id: 't-el', month_item_id: null, month: '2026-10', paid_at: NU },
      { series_id: null, month_item_id: 'm-tand', month: '2026-11', paid_at: NU }
    ]
  );
  // En gång till: fortfarande 204, och betaldatumet står kvar.
  assert.equal((await call('POST', '/api/rakningar/item:m-tand/betald', { cookie })).res.statusCode, 204);
});

test('(RS13) betald ger 404 för en okänd, felformad, annan användares nyckel, en månad utan förekomst och en post som inte är räkning', async (t) => {
  const { db, call, cookie, anna, berit } = await tvåKonton(t);
  await mall(db, anna);
  await mall(db, berit, { id: 't-hennes' });
  await engångspost(db, anna, { id: 'm-vanlig', is_bill: 0, remind_days: null });
  await engångspost(db, berit, { id: 'm-hennes' });
  for (const nyckel of ['series:t-finns-inte:2026-10', 'series:t-el:2026-1', 'nyckel', 'series:t-hennes:2026-10', 'item:m-hennes', 'series:t-el:2026-09', 'item:m-vanlig']) {
    const { res } = await call('POST', `/api/rakningar/${nyckel}/betald`, { cookie });
    assert.equal(res.statusCode, 404, `${nyckel}: ${res.text}`);
    assert.deepEqual(res.body, { error: FINNS_INTE }, nyckel);
  }
  assert.deepEqual(await prepare(db, 'SELECT id FROM bill_payments').all(), []);
});

test('(RS13) betald ger 401 utan session och 500 när skrivningen fallerar', async (t) => {
  const { db, call, cookie, anna } = await tvåKonton(t);
  await mall(db, anna);
  const utan = await call('POST', '/api/rakningar/series:t-el:2026-10/betald');
  assert.equal(utan.res.statusCode, 401);
  assert.deepEqual(utan.res.body, { error: NOT_LOGGED_IN_MESSAGE });
  await prepare(db, 'ALTER TABLE bill_payments RENAME TO bill_payments_borta').run();
  const fel = await call('POST', '/api/rakningar/series:t-el:2026-10/betald', { cookie });
  assert.equal(fel.res.statusCode, 500);
  assert.deepEqual(fel.res.body, { error: 'Det gick inte att spara. Försök igen.' });
});

test('(RS13) varje metod som tabellen anger ger 405 Metoden stöds inte.', async (t) => {
  const { call, cookie } = await tvåKonton(t);
  for (const [method, pathname] of [
    ['GET', '/api/rakningar/series:t-el:2026-10/betald'],
    ['PUT', '/api/rakningar/series:t-el:2026-10/betald'],
    ['DELETE', '/api/rakningar/series:t-el:2026-10/betald'],
    ['PUT', '/api/rakningar/b-el'],
    ['DELETE', '/api/rakningar/b-el'],
    ['PUT', `/api/rakningar/${IDAG}`],
    ['GET', '/api/rakningar'],
    ['PUT', '/api/rakningar'],
    ['DELETE', '/api/rakningar'],
    ['PATCH', '/api/rakningar']
  ]) {
    const { handled, res } = await call(method, pathname, { cookie, body: {} });
    assert.equal(handled, true, `${method} ${pathname}`);
    assert.equal(res.statusCode, 405, `${method} ${pathname}: ${res.text}`);
    assert.deepEqual(res.body, { error: METOD }, `${method} ${pathname}`);
  }
});

test('(RS13) kompatibilitetsvägen: en engångsräkning blir en post i sin månad med växeln på', async (t) => {
  const { call, cookie } = await tvåKonton(t);
  const { res } = await call('POST', '/api/rakningar', {
    cookie,
    body: { name: 'Tandläkare', amountSek: '950', dueDate: '2027-02-03', interval: '', remindDays: '5' }
  });
  assert.equal(res.statusCode, 201, res.text);
  const { item } = res.body;
  assert.equal(item.isBill, true);
  assert.equal(item.category, 'other_variable');
  assert.equal(item.occurredOn, '2027-02-03');
  assert.equal(item.dueDate, '2027-02-03');
  assert.equal(item.remindDays, 5);
  assert.equal(item.amountOre, 95000);
  const vy = await call('GET', '/api/manad/2027-02', { cookie });
  assert.deepEqual(vy.res.body.items.map((rad) => [rad.name, rad.isBill]), [['Tandläkare', true]]);
  const lista = await call('GET', `/api/rakningar/${IDAG}`, { cookie });
  assert.deepEqual(lista.res.body.bills.map((rad) => [rad.id, rad.dueDate]), [[`item:${item.id}`, '2027-02-03']]);
});

test('(RS13) kompatibilitetsvägen: en återkommande räkning blir en mall i Övrig fast kostnad från innevarande månad', async (t) => {
  const { call, cookie } = await tvåKonton(t);
  const före = monthOfIsoDate(todayIso());
  const { res } = await call('POST', '/api/rakningar', {
    cookie,
    body: { name: 'Bredband', amountSek: '399', dueDate: '2030-06-12', interval: 'monthly', remindDays: '' }
  });
  const efter = monthOfIsoDate(todayIso());
  assert.equal(res.statusCode, 201, res.text);
  const { template } = res.body;
  assert.equal(template.category, 'other_fixed');
  assert.equal(template.isBill, true);
  assert.equal(template.remindDays, 3);
  assert.equal(template.billReference, null);
  assert.equal(template.startDate, '2030-06-12');
  assert.equal(template.interval, 'monthly');
  assert.equal([före, efter].includes(template.fromMonth), true, template.fromMonth);
});

test('(RS13) kompatibilitetsvägen ger dagens fältfel med den första texten i error', async (t) => {
  const { db, call, cookie } = await tvåKonton(t);
  for (const body of [
    { name: '', amountSek: 'abc', dueDate: 'nej', interval: '', remindDays: '3' },
    { name: '', amountSek: 'abc', dueDate: 'nej', interval: 'monthly', remindDays: '99' },
    { name: 'El', amountSek: '100', dueDate: '', interval: null, remindDays: '3' },
    { name: 'El', amountSek: '100', dueDate: '2026-12-01', interval: 'weekly', remindDays: '3' }
  ]) {
    const { res } = await call('POST', '/api/rakningar', { cookie, body });
    assert.equal(res.statusCode, 400, JSON.stringify(body));
    assert.equal(Array.isArray(res.body.fieldErrors) && res.body.fieldErrors.length > 0, true, JSON.stringify(body));
    assert.equal(res.body.error, res.body.fieldErrors[0].message, JSON.stringify(body));
  }
  const oklart = await call('POST', '/api/rakningar', { cookie, raw: '{' });
  assert.equal(oklart.res.statusCode, 400);
  assert.deepEqual(oklart.res.body, { error: OTOLKBART });
  assert.equal((await prepare(db, 'SELECT COUNT(*) AS n FROM templates').get()).n, 0);
  assert.equal((await prepare(db, 'SELECT COUNT(*) AS n FROM month_items').get()).n, 0);
  assert.equal((await call('POST', '/api/rakningar', { body: {} })).res.statusCode, 401);
});

test('(RS13) POST /api/manad/<månad> sparar räkningsfälten och ger checkBillMonth och B-felen', async (t) => {
  const { db, call, cookie } = await tvåKonton(t);
  const ok = await call('POST', '/api/manad/2026-12', {
    cookie,
    body: { kind: 'expense', name: 'Tandläkare', amountSek: '950', category: 'other_variable', occurredOn: '2026-12-03', isBill: true, remindDays: 4, billReference: ' OCR 7 ' }
  });
  assert.equal(ok.res.statusCode, 201, ok.res.text);
  assert.equal(ok.res.body.item.isBill, true);
  assert.equal(ok.res.body.item.remindDays, 4);
  assert.equal(ok.res.body.item.billReference, 'OCR 7');
  const utan = await call('POST', '/api/manad/2026-12', {
    cookie,
    body: { kind: 'expense', name: 'Mat', amountSek: '100', category: 'other_variable' }
  });
  assert.equal(utan.res.body.item.isBill, false);
  const fel = await call('POST', '/api/manad/2026-12', {
    cookie,
    body: { kind: 'expense', name: 'Tandläkare', amountSek: '950', category: 'other_variable', occurredOn: '2027-01-03', isBill: true }
  });
  assert.equal(fel.res.statusCode, 400);
  assert.deepEqual(fel.res.body, { error: UTANFOR_MANADEN, fieldErrors: [{ field: 'occurredOn', message: UTANFOR_MANADEN }] });
  const b8 = await call('POST', '/api/manad/2026-12', {
    cookie,
    body: { kind: 'expense', name: 'Tandläkare', amountSek: '950', category: 'other_variable', isBill: true }
  });
  assert.equal(b8.res.statusCode, 400);
  assert.deepEqual(b8.res.body.fieldErrors, [{ field: 'occurredOn', message: B8 }]);
  assert.equal((await call('POST', '/api/manad/2026-1', { cookie, body: {} })).res.statusCode, 400);
  assert.equal((await call('POST', '/api/manad/2026-12', { cookie, raw: '{' })).res.statusCode, 400);
  assert.equal((await call('POST', '/api/manad/2026-12', { body: {} })).res.statusCode, 401);
  assert.equal((await prepare(db, 'SELECT COUNT(*) AS n FROM month_items').get()).n, 2);
  await prepare(db, 'ALTER TABLE month_items RENAME TO month_items_borta').run();
  const trasig = await call('POST', '/api/manad/2026-12', {
    cookie,
    body: { kind: 'expense', name: 'Mat', amountSek: '100', category: 'other_variable' }
  });
  assert.equal(trasig.res.statusCode, 500);
});

test('(RS13) POST /api/mallar/<månad> med växeln på sätter start_date till dueDate; isBill saknas sparas som av', async (t) => {
  const { db, call, cookie } = await tvåKonton(t);
  const på = await call('POST', '/api/mallar/2026-12', {
    cookie,
    body: { kind: 'expense', name: 'El', amountSek: '850', category: 'electricity', interval: 'monthly', isBill: true, dueDate: '2026-12-28' }
  });
  assert.equal(på.res.statusCode, 201, på.res.text);
  assert.equal(på.res.body.template.startDate, '2026-12-28');
  assert.equal(på.res.body.template.isBill, true);
  const av = await call('POST', '/api/mallar/2026-12', {
    cookie,
    body: { kind: 'expense', name: 'Hyra', amountSek: '8500', category: 'housing', interval: 'monthly' }
  });
  assert.equal(av.res.body.template.startDate, '2026-12-01');
  assert.equal(av.res.body.template.isBill, false);
  const b3 = await call('POST', '/api/mallar/2026-12', {
    cookie,
    body: { kind: 'expense', name: 'Mat', amountSek: '850', category: 'groceries', interval: 'monthly', isBill: true, dueDate: '2026-12-28' }
  });
  assert.equal(b3.res.statusCode, 400);
  assert.deepEqual(b3.res.body.fieldErrors, [{ field: 'isBill', message: B3 }]);
  assert.equal((await call('POST', '/api/mallar/2026-12', { body: {} })).res.statusCode, 401);
  await prepare(db, 'ALTER TABLE templates RENAME TO templates_borta').run();
  const trasig = await call('POST', '/api/mallar/2026-12', {
    cookie,
    body: { kind: 'expense', name: 'Hyra', amountSek: '8500', category: 'housing', interval: 'monthly' }
  });
  assert.equal(trasig.res.statusCode, 500);
});

test('(RS13) PUT /api/mallar/<serie>/<månad> behåller räkningsfälten utan isBill och ger 404 för en annan användares serie', async (t) => {
  const { db, call, cookie, anna, berit } = await tvåKonton(t);
  await mall(db, anna, { remind_days: 7 });
  await mall(db, berit, { id: 't-hennes' });
  const ändring = { kind: 'expense', name: 'El', amountSek: '900', category: 'electricity', interval: 'monthly' };
  const { res } = await call('PUT', '/api/mallar/t-el/2026-12', { cookie, body: ändring });
  assert.equal(res.statusCode, 200, res.text);
  assert.equal(res.body.template.isBill, true);
  assert.equal(res.body.template.remindDays, 7);
  assert.equal(res.body.template.startDate, '2026-10-15');
  const annans = await call('PUT', '/api/mallar/t-hennes/2026-12', { cookie, body: ändring });
  assert.equal(annans.res.statusCode, 404);
  assert.deepEqual(annans.res.body, { error: POSTEN_FINNS_INTE });
  assert.equal((await call('PUT', '/api/mallar/t-el/2026-12', { body: ändring })).res.statusCode, 401);
  await prepare(db, 'ALTER TABLE templates RENAME TO templates_borta').run();
  assert.equal((await call('PUT', '/api/mallar/t-el/2026-12', { cookie, body: ändring })).res.statusCode, 500);
});

test('(RS13) DELETE /api/mallar/<serie>/<månad> tar bort seriens rader i bill_payments från månaden men inte före', async (t) => {
  const { db, call, cookie, anna, berit } = await tvåKonton(t);
  await mall(db, anna);
  await mall(db, berit, { id: 't-hennes' });
  for (const nyckel of ['series:t-el:2026-10', 'series:t-el:2026-11', 'series:t-el:2026-12']) {
    assert.equal((await call('POST', `/api/rakningar/${nyckel}/betald`, { cookie })).res.statusCode, 204);
  }
  const { res } = await call('DELETE', '/api/mallar/t-el/2026-11', { cookie });
  assert.equal(res.statusCode, 204, res.text);
  assert.deepEqual(await prepare(db, 'SELECT month FROM bill_payments ORDER BY month').all(), [{ month: '2026-10' }]);
  assert.equal((await call('DELETE', '/api/mallar/t-hennes/2026-11', { cookie })).res.statusCode, 404);
});

test('(RS13) PUT /api/poster/<id> ger 404 för en annan användares post', async (t) => {
  const { db, call, cookie, berit } = await tvåKonton(t);
  await engångspost(db, berit, { id: 'm-hennes' });
  const { res } = await call('PUT', '/api/poster/m-hennes', {
    cookie,
    body: { kind: 'expense', name: 'Kapad', amountSek: '1', category: 'other_variable', occurredOn: '2026-11-25' }
  });
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: POSTEN_FINNS_INTE });
  assert.equal((await radPåDisk(db, 'm-hennes')).name, 'Tandläkare');
});

test('(RS13) GET /api/notiser ger texten för bills_counted med notisens månad', async (t) => {
  const { db, call, cookie, anna } = await tvåKonton(t);
  await prepare(db, `INSERT INTO account_notices (id, user_id, kind, month, shown_at, created_at)
      VALUES ('n1', ?, 'bills_counted', '2026-12', NULL, ?)`).run(anna, NU);
  const { res } = await call('GET', '/api/notiser', { cookie });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { notices: [{ kind: 'bills_counted', text: 'Dina räkningar räknas nu in i månadens budget från och med december.' }] });
});

// --- (RS14) ---

const ÄNDRING = Object.freeze({ kind: 'expense', name: 'Ändrad', amountSek: '1', category: 'other_variable', occurredOn: '2026-11-03' });

test('(RS14) PUT /api/poster/<id> på en förfallen förekomst ger 400 och ändrar ingen kolumn; DELETE lyckas', async (t) => {
  const { db, call, cookie, anna } = await tvåKonton(t);
  await engångspost(db, anna, { id: 'm-fall', occurred_on: '2026-11-01', original_due_on: '2026-09-20' });
  const före = await radPåDisk(db, 'm-fall');
  for (const body of [ÄNDRING, { ...ÄNDRING, isBill: true }, { ...ÄNDRING, isBill: false }]) {
    const { res } = await call('PUT', '/api/poster/m-fall', { cookie, body });
    assert.equal(res.statusCode, 400, res.text);
    assert.deepEqual(res.body, { error: FORFALLEN_LAST });
    assert.deepEqual(await radPåDisk(db, 'm-fall'), före);
  }
  assert.equal((await call('DELETE', '/api/poster/m-fall', { cookie })).res.statusCode, 204);
  assert.equal(await radPåDisk(db, 'm-fall'), undefined);
});

test('(RS14) PUT utan isBill på en mall som är räkning och byter till en kategori av typen variable ger B3', async (t) => {
  const { db, call, cookie, anna } = await tvåKonton(t);
  await mall(db, anna);
  const { res } = await call('PUT', '/api/mallar/t-el/2026-12', {
    cookie,
    body: { kind: 'expense', name: 'El', amountSek: '850', category: 'groceries', interval: 'monthly' }
  });
  assert.equal(res.statusCode, 400, res.text);
  assert.deepEqual(res.body, { error: B3, fieldErrors: [{ field: 'isBill', message: B3 }] });
  assert.deepEqual(
    await prepare(db, 'SELECT id, category, is_bill FROM templates ORDER BY id').all(),
    [{ id: 't-el', category: 'electricity', is_bill: 1 }]
  );
});

test('(RS14) PUT /api/poster/<id> utan isBill på en räkning med tomt datum ger B8, samma svar som med isBill true, och raden är oförändrad', async (t) => {
  const { db, call, cookie, anna } = await tvåKonton(t);
  await engångspost(db, anna);
  const före = await radPåDisk(db, 'm-tand');
  const tomt = { kind: 'expense', name: 'Tandläkare', amountSek: '950', category: 'other_variable', occurredOn: '' };
  const utan = await call('PUT', '/api/poster/m-tand', { cookie, body: tomt });
  const med = await call('PUT', '/api/poster/m-tand', { cookie, body: { ...tomt, isBill: true } });
  assert.equal(utan.res.statusCode, 400, utan.res.text);
  assert.deepEqual(utan.res.body, { error: B8, fieldErrors: [{ field: 'occurredOn', message: B8 }] });
  assert.deepEqual(utan.res.body, med.res.body);
  assert.deepEqual(await radPåDisk(db, 'm-tand'), före);
});

test('(RS14) PUT /api/poster/<id> utan isBill behåller räkningsfälten och prövar månaden mot radens månad', async (t) => {
  const { db, call, cookie, anna } = await tvåKonton(t);
  await engångspost(db, anna, { remind_days: 9 });
  const ny = await call('PUT', '/api/poster/m-tand', {
    cookie,
    body: { kind: 'expense', name: 'Tandläkare', amountSek: '1000', category: 'other_variable', occurredOn: '2026-11-28' }
  });
  assert.equal(ny.res.statusCode, 200, ny.res.text);
  assert.equal(ny.res.body.item.isBill, true);
  assert.equal(ny.res.body.item.remindDays, 9);
  const fel = await call('PUT', '/api/poster/m-tand', {
    cookie,
    body: { kind: 'expense', name: 'Tandläkare', amountSek: '1000', category: 'other_variable', occurredOn: '2026-12-01' }
  });
  assert.equal(fel.res.statusCode, 400);
  assert.deepEqual(fel.res.body, { error: UTANFOR_MANADEN, fieldErrors: [{ field: 'occurredOn', message: UTANFOR_MANADEN }] });
  const av = await call('PUT', '/api/poster/m-tand', {
    cookie,
    body: { kind: 'expense', name: 'Tandläkare', amountSek: '1000', category: 'other_variable', occurredOn: '', isBill: false }
  });
  assert.equal(av.res.statusCode, 200, av.res.text);
  const rad = await radPåDisk(db, 'm-tand');
  assert.deepEqual([rad.is_bill, rad.remind_days, rad.bill_reference, rad.occurred_on], [0, null, null, null]);
  assert.equal((await call('PUT', '/api/poster/m-tand', { body: ÄNDRING })).res.statusCode, 401);
  await prepare(db, 'ALTER TABLE bill_payments RENAME TO bill_payments_borta').run();
  assert.equal((await call('PUT', '/api/poster/m-tand', { cookie, body: ÄNDRING })).res.statusCode, 500);
});

test('(RS13) en annan användares id ger 401 och 404, och insertAccount-konton finns kvar orörda', async (t) => {
  const { db, call, cookie } = await tvåKonton(t);
  await insertAccount(db, 'u-sql', 'sql@example.se', NU);
  await mall(db, 'u-sql', { id: 't-sql' });
  assert.equal((await call('POST', '/api/rakningar/series:t-sql:2026-10/betald', { cookie })).res.statusCode, 404);
  assert.equal((await call('GET', `/api/rakningar/${IDAG}`, { cookie })).res.body.bills.length, 0);
  assert.deepEqual(await prepare(db, 'SELECT id FROM bill_payments').all(), []);
});
