import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { resolveCategories } from '../src/core/category.js';
import { SAVE_ID_PATTERN } from '../src/server/save-requests.js';
import { accountViewHtml, createDom, createFetch, createSessionStorage, flush, KATEGORIER_200, loadApp, NOTISER_TOMMA } from './helpers/dom.js';

// Mitt konto (ARKITEKTUR.md, "Etapp 1", "Mitt konto"), (MK1)-(MK4), (SE2), (FK2), (AS1), (AV1) och (TS1). Kontobytet, (MK5), prövas i app.test.js.
const TODAY = '2026-12-28';
const KEY = 'hemochekonomi_konto';
const NILS = 'nils@example.se';
const BERIT = 'berit@example.se';
const NILS_ID = 'konto-nils';
const BERIT_ID = 'konto-berit';
const NEW = 'ny@example.se';
const PASSWORD = 'ett långt lösenord';
const GENERAL_ERROR = 'Det gick inte att nå appens server. Försök igen.';
const GONE = 'Koden gäller inte längre. Börja om.';
const REJECTED = new TypeError('Failed to fetch');

const EMAIL_NOTE = 'Vi mejlar en kod till din nuvarande adress och en till den nya. Adressen byts när du har skrivit in båda.';
const EMAIL_SENT = `Vi har skickat ett mejl till din nuvarande adress och ett till ${NEW}. Skriv in koderna. De gäller i 15 minuter. Titta också i skräpposten.`;
const EMAIL_UNCERTAIN = 'Mejltjänsten svarade inte, så vi vet inte om båda mejlen har skickats. Kommer de inom några minuter skriver du in koderna här. Annars klickar du på Börja om.';
const EMAIL_CHANGED = `Adressen är bytt till ${NEW}. Du är utloggad på alla andra enheter.`;
const DELETE_SENT = `Vi har skickat en kod till ${NILS}. Den gäller i 15 minuter. När du klickar på Ta bort kontot försvinner allt för gott.`;
const DELETE_UNCERTAIN = 'Mejltjänsten svarade inte, så vi vet inte om mejlet har skickats. Kommer det inom några minuter skriver du in koden här. Annars klickar du på Börja om.';

const BUTTONS = Object.freeze(['email-submit', 'email-restart', 'delete-submit', 'delete-restart', 'logout-all', 'log-out']);
const FIELDS = Object.freeze(['email-new', 'email-old-code', 'email-new-code', 'delete-password', 'delete-code']);
const ERRORS = Object.freeze(['email-new-error', 'email-old-code-error', 'email-new-code-error', 'email-error', 'logout-all-error', 'account-export-error', 'account-csv-error', 'delete-error']);
const PARTS = Object.freeze(['email-new-field', 'email-codes', 'email-restart', 'delete-password-field', 'delete-code-field', 'delete-restart']);

const FLOWS = Object.freeze({
  email: Object.freeze({
    form: 'email-form',
    error: 'email-error',
    start: 'email-new',
    code: 'email-old-code',
    fill: { 'email-new': NEW },
    ask: ['POST', '/api/mig/epost-kod', { email: NEW }],
    codes: { 'email-old-code': '123456', 'email-new-code': '654321' },
    confirm: ['PUT', '/api/mig/epost', { token: 'token-1', oldCode: '123456', newCode: '654321' }],
    done: { status: 200, json: { email: NEW } },
    kept: 'Anslutningen bröts. Adressen var inte bytt när vi kontrollerade. Försök igen.',
    pending: { account: NILS, purpose: 'email', token: 'token-1', newEmail: NEW, uncertain: false }
  }),
  delete: Object.freeze({
    form: 'delete-form',
    error: 'delete-error',
    start: 'delete-password',
    code: 'delete-code',
    fill: { 'delete-password': PASSWORD },
    ask: ['POST', '/api/mig/radera-kod', { password: PASSWORD }],
    codes: { 'delete-code': '123456' },
    confirm: ['DELETE', '/api/mig', { token: 'token-1', code: '123456' }],
    done: { status: 204 },
    kept: 'Anslutningen bröts. Kontot fanns kvar när vi kontrollerade. Försök igen.',
    pending: { account: NILS, purpose: 'delete', token: 'token-1', newEmail: null, uncertain: false }
  })
});
const LOGOUT_KEPT = 'Anslutningen bröts. Du var fortfarande inloggad när vi kontrollerade. Försök igen.';
const LOG_OUT_ALL = Object.freeze(['POST', '/api/mig/logga-ut-alla', {}]);

function stored(pending) {
  return createSessionStorage({ [KEY]: typeof pending === 'string' ? pending : JSON.stringify(pending) });
}

function pendingIn(storage) {
  return storage.varden.has(KEY) ? JSON.parse(storage.varden.get(KEY)) : null;
}

function monthReply(incomeOre = 0) {
  return { status: 200, json: { items: [], totals: { incomeOre, expenseOre: 0, savingOre: 0, leftOre: incomeOre }, budgets: [] } };
}

// Sidan inloggad som account. Varje anrop i Mitt konto hålls, så att testet svarar på det.
// me svarar på GET /api/mig, och route på varje annat anrop; undefined ger det vanliga svaret.
async function open(t, {
  storage = createSessionStorage(), account = NILS, view = true, me, route, categories = () => KATEGORIER_200, notices = () => NOTISER_TOMMA, createObjectURL
} = {}) {
  const dom = createDom();
  const state = { account, id: NILS_ID, me, route };
  const { fetch, anrop, notisanrop, kategorianrop } = createFetch((call) => {
    if (call.url === '/api/mig' && call.method === 'GET') {
      const own = state.me?.();
      return own === undefined ? { status: 200, json: { email: state.account, id: state.id } } : own;
    }
    const own = state.route?.(call);
    if (own !== undefined) {
      return own;
    }
    if (call.url.startsWith('/api/mig')) {
      return null;
    }
    if (call.url.startsWith('/api/auth/')) {
      return { status: 204 };
    }
    if (call.url.startsWith('/api/manad/')) {
      return monthReply();
    }
    if (call.method === 'GET') {
      return { status: 200, json: { bills: [], reminders: [], goals: [], months: [], rows: [], largest: null } };
    }
    return { status: 500, json: {} };
  }, { kategorier: categories, notiser: notices });
  await loadApp(t, { document: dom.document, fetch, idag: TODAY, sessionStorage: storage, ...(createObjectURL !== undefined && { createObjectURL }) });
  await flush();
  // Vart fokus gick, och om någon av knapparna då var avslagen.
  const focus = [];
  for (const id of dom.ids) {
    dom.falt(id).focus = () => focus.push([id, BUTTONS.some((button) => dom.falt(button).disabled)]);
  }
  const page = {
    dom, storage, state, focus,
    all: () => [...anrop, ...notisanrop, ...kategorianrop],
    to: (method, url) => [...anrop, ...notisanrop, ...kategorianrop].filter((call) => call.method === method && call.url.startsWith(url)),
    asked: () => anrop.filter(({ url, method }) => url === '/api/mig' && method === 'GET').length,
    calls: () => anrop.filter(({ url, method }) => url.startsWith('/api/mig') && method !== 'GET'),
    submit: (flow) => dom.falt(flow.form).utlos('submit', { preventDefault() {} }),
    fill(values) {
      for (const [id, value] of Object.entries(values)) {
        dom.falt(id).value = value;
      }
    }
  };
  if (view) {
    dom.falt('show-account').utlos('click');
  }
  return page;
}

function sent(page) {
  const call = page.calls().at(-1);
  return [call.method, call.url, JSON.parse(call.body)];
}

async function answer(page, reply, call = page.calls().at(-1)) {
  if (reply instanceof Error) {
    call.kasta(reply);
  } else {
    call.svara(reply);
  }
  await flush();
}

async function ask(page, flow, reply = { status: 202, json: { token: 'token-1' } }) {
  page.fill(flow.fill);
  page.submit(flow);
  await flush();
  assert.deepEqual(sent(page), flow.ask);
  await answer(page, reply);
}

async function confirm(page, flow, reply) {
  page.fill(flow.codes);
  page.submit(flow);
  await flush();
  assert.deepEqual(sent(page), flow.confirm);
  await answer(page, reply);
}

function lastFocus(page) {
  return page.focus.at(-1);
}

// Vyn: vilka delar som syns, texterna, felen och de ifyllda fälten.
function picture({ dom }) {
  const text = (id) => dom.falt(id).textContent;
  return {
    visible: PARTS.filter((id) => !dom.falt(id).hidden),
    buttons: [text('email-submit'), text('delete-submit')],
    notes: [text('email-note'), text('delete-note'), text('email-status')],
    errors: Object.fromEntries(ERRORS.map((id) => [id, text(id)]).filter(([, value]) => value !== '')),
    values: Object.fromEntries(FIELDS.map((id) => [id, dom.falt(id).value]).filter(([, value]) => value !== '')),
    disabled: BUTTONS.filter((id) => dom.falt(id).disabled)
  };
}

const START = Object.freeze({
  visible: ['email-new-field', 'delete-password-field'],
  buttons: ['Skicka koder', 'Skicka kod'],
  notes: [EMAIL_NOTE, '', ''],
  errors: {},
  values: {},
  disabled: []
});
const EMAIL_STEP = Object.freeze({
  ...START,
  visible: ['email-codes', 'email-restart', 'delete-password-field'],
  buttons: ['Byt adress', 'Skicka kod'],
  notes: [EMAIL_SENT, '', '']
});
const DELETE_STEP = Object.freeze({
  ...START,
  visible: ['email-new-field', 'delete-code-field', 'delete-restart'],
  buttons: ['Skicka koder', 'Ta bort kontot'],
  notes: [EMAIL_NOTE, DELETE_SENT, '']
});
const STEP = Object.freeze({ email: EMAIL_STEP, delete: DELETE_STEP });

function visibleView({ dom }) {
  return ['login-view', 'month-view', 'account-view'].filter((id) => !dom.falt(id).hidden);
}

// ---------------------------------------------------------------------------
// (MK1) uppmärkningen, stegen och händelserna
// ---------------------------------------------------------------------------

const EMAIL_CARD = `        <div class="card" id="email-card">
          <h3>Byt e-postadress</h3>
          <p class="lead" id="email-note">${EMAIL_NOTE}</p>
          <form id="email-form" novalidate>
            <div class="field" id="email-new-field">
              <label for="email-new">Ny e-postadress</label>
              <input id="email-new" name="email" type="email" inputmode="email" autocomplete="email" />
              <p class="field-error" id="email-new-error" role="alert"></p>
            </div>
            <div id="email-codes" hidden>
              <div class="field">
                <label for="email-old-code">Kod från din nuvarande adress</label>
                <input id="email-old-code" name="oldCode" type="text" inputmode="numeric" autocomplete="off" />
                <p class="field-error" id="email-old-code-error" role="alert"></p>
              </div>
              <div class="field">
                <label for="email-new-code">Kod från den nya adressen</label>
                <input id="email-new-code" name="newCode" type="text" inputmode="numeric" autocomplete="off" />
                <p class="field-error" id="email-new-code-error" role="alert"></p>
              </div>
            </div>
            <button type="submit" class="primary" id="email-submit">Skicka koder</button>
            <button type="button" class="secondary" id="email-restart" hidden>Börja om</button>
            <p class="form-error" id="email-error" role="alert"></p>
          </form>
          <p class="lead" id="email-status" role="status" tabindex="-1"></p>
          <p class="field-hint">Kommer du inte åt din nuvarande e-post? Skriv till info@hemochekonomi.se.</p>
        </div>

        <div class="card">
          <h3>Inloggade enheter</h3>
          <p class="lead">Loggar ut dig i alla webbläsare och på alla enheter, också här. Koder för att byta adress eller ta bort kontot slutar gälla, och en inbjudan till en partner som väntar på svar dras tillbaka.</p>
          <button type="button" class="secondary" id="logout-all">Logga ut från alla enheter</button>
          <p class="form-error" id="logout-all-error" role="alert"></p>
        </div>
`;
const DELETE_FORM = `          <form id="delete-form" novalidate>
            <div class="field" id="delete-password-field">
              <label for="delete-password">Ditt lösenord</label>
              <input id="delete-password" name="password" type="password" autocomplete="current-password" />
            </div>
            <div class="field" id="delete-code-field" hidden>
              <label for="delete-code">Kod från mejlet</label>
              <input id="delete-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" />
            </div>
            <p class="lead" id="delete-note" role="status"></p>
            <button type="submit" class="danger" id="delete-submit">Skicka kod</button>
            <button type="button" class="secondary" id="delete-restart" hidden>Börja om</button>
            <p class="form-error" id="delete-error" role="alert"></p>
          </form>
`;
const EXPORT_BUTTON = `          <button type="button" class="secondary" id="account-export">Ladda ner mina uppgifter</button>
          <div class="field" id="account-csv-field">
            <label for="account-csv-year">Poster för ett år, till kalkylprogram</label>
            <select id="account-csv-year"></select>
          </div>
          <button type="button" class="secondary" id="account-csv">Ladda ner som CSV</button>
          <p class="form-error" id="account-export-error" role="alert"></p>
          <p class="form-error" id="account-csv-error" role="alert"></p>
`;

test('(MK1) uppmärkningen är ordagrant den i specen, och korten står i ordning', () => {
  const html = accountViewHtml();
  assert.equal(html.split(EMAIL_CARD).length - 1, 1, 'Byt e-postadress och Inloggade enheter');
  assert.equal(html.split(DELETE_FORM).length - 1, 1, 'Ta bort kontot');
  assert.equal(html.split(EXPORT_BUTTON).length - 1, 1, 'Dina uppgifter');
  assert.equal(html.indexOf('Inloggad som') < html.indexOf('<h3>'), true);
  assert.deepEqual([...html.matchAll(/<h3>([^<]*)<\/h3>/g)].map(([, title]) => title), [
    'Byt e-postadress', 'Inloggade enheter', 'Mejl från appen', 'Partner', 'Dina uppgifter', 'Kontoutdrag', 'Ta bort kontot'
  ]);
});

test('(MK1) style.css bryter långa adresser och lägger Börja om rakt under', async () => {
  const css = (await fs.readFile(new URL('../src/web/style.css', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  for (const rule of [
    '#login-note,\n#month-error,\n#account-email,\n#email-note,\n#email-status,\n#delete-note {\n  overflow-wrap: anywhere;\n}',
    '#account-email {\n  white-space: normal;\n}',
    '#logout-all,\n#account-export,\n#account-csv,\n#show-import,\n#email-restart,\n#delete-restart {\n  margin-left: 0;\n}',
    '#email-submit,\n#delete-submit {\n  margin: 0 0.5rem 0.5rem 0;\n}'
  ]) {
    assert.equal(css.split(rule).length - 1, 1, rule);
  }
});

test('(MK1) Mitt konto öppnas i steg 1 med fokus på Tillbaka, som ger fokus på Mitt konto', async (t) => {
  const page = await open(t);
  assert.deepEqual(visibleView(page), ['account-view']);
  assert.equal(page.dom.falt('account-email').textContent, NILS);
  assert.deepEqual(picture(page), START);
  assert.deepEqual(page.focus, [['back-from-account', false]]);
  page.dom.falt('back-from-account').utlos('click');
  assert.deepEqual(visibleView(page), ['month-view']);
  assert.deepEqual(lastFocus(page), ['show-account', false]);
});

test('(MK1) byt adress hela vägen', async (t) => {
  const page = await open(t);
  const { email } = FLOWS;
  page.dom.falt('email-new').value = ` ${NEW} `;
  page.submit(email);
  await flush();
  assert.deepEqual(sent(page), ['POST', '/api/mig/epost-kod', { email: ` ${NEW} ` }]);
  await answer(page, { status: 202, json: { token: 'token-1' } });
  assert.deepEqual(picture(page), EMAIL_STEP);
  assert.deepEqual(lastFocus(page), ['email-old-code', false]);
  assert.deepEqual(pendingIn(page.storage), email.pending);

  await confirm(page, email, email.done);
  assert.deepEqual(picture(page), { ...START, notes: [EMAIL_NOTE, '', EMAIL_CHANGED] });
  assert.deepEqual([page.dom.falt('user-email').textContent, page.dom.falt('account-email').textContent], [NEW, NEW]);
  assert.deepEqual(lastFocus(page), ['email-status', false]);
  assert.equal(pendingIn(page.storage), null);
  assert.deepEqual(visibleView(page), ['account-view']);

  // Beskedet är borta nästa gång någon ber om koder.
  await ask(page, email);
  assert.equal(page.dom.falt('email-status').textContent, '');
});

test('(MK1) radera kontot hela vägen', async (t) => {
  const page = await open(t);
  const { delete: removal } = FLOWS;
  await ask(page, removal);
  assert.deepEqual(picture(page), DELETE_STEP);
  assert.deepEqual(lastFocus(page), ['delete-code', false]);
  assert.deepEqual(pendingIn(page.storage), removal.pending);

  await confirm(page, removal, removal.done);
  assert.deepEqual(visibleView(page), ['login-view']);
  assert.equal(page.dom.falt('login-note').textContent, 'Kontot är borttaget.');
  assert.deepEqual(lastFocus(page), ['login-email', false]);
  assert.equal(pendingIn(page.storage), null);
  assert.deepEqual(picture(page), START);
});

test('(MK1) ett osäkert utskick har sin egen text i båda flödena', async (t) => {
  for (const [name, notes] of [['email', [EMAIL_UNCERTAIN, '', '']], ['delete', [EMAIL_NOTE, DELETE_UNCERTAIN, '']]]) {
    await t.test(name, async (t2) => {
      const page = await open(t2);
      await ask(page, FLOWS[name], { status: 202, json: { token: 'token-1', uncertain: true } });
      assert.deepEqual(picture(page), { ...STEP[name], notes });
      assert.deepEqual(pendingIn(page.storage), { ...FLOWS[name].pending, uncertain: true });
      // Texten är sann också när vyn öppnas igen.
      page.dom.falt('show-account').utlos('click');
      assert.deepEqual(picture(page), { ...STEP[name], notes });
    });
  }
});

test('(MK1) Börja om ger steg 1 med tomma fält utan anrop, och rör inte det andra kortet', async (t) => {
  for (const [name, other] of [['email', { 'delete-password': 'halvskrivet' }], ['delete', { 'email-new': 'halvskrivet' }]]) {
    await t.test(name, async (t2) => {
      const page = await open(t2);
      const flow = FLOWS[name];
      await ask(page, flow);
      await confirm(page, flow, { status: 400, json: { error: 'Fel.' } });
      page.fill(other);
      const calls = page.calls().length;
      page.dom.falt(`${name}-restart`).utlos('click');
      assert.deepEqual(picture(page), { ...START, values: other });
      assert.deepEqual(lastFocus(page), [flow.start, false]);
      assert.equal(pendingIn(page.storage), null);
      await flush();
      assert.equal(page.calls().length, calls);
      // Nästa anrop är det i steg 1.
      await ask(page, flow);
      assert.deepEqual(pendingIn(page.storage), flow.pending);
    });
  }
});

test('(MK1) bara ett flöde i taget: ett 202 ersätter det andra, som går till steg 1 utan sina koder', async (t) => {
  for (const [first, second] of [['email', 'delete'], ['delete', 'email']]) {
    await t.test(`${first}, sedan ${second}`, async (t2) => {
      const page = await open(t2);
      await ask(page, FLOWS[first]);
      page.fill(FLOWS[first].codes);
      await ask(page, FLOWS[second], { status: 202, json: { token: 'token-2' } });
      assert.deepEqual(picture(page), STEP[second]);
      assert.deepEqual(pendingIn(page.storage), { ...FLOWS[second].pending, token: 'token-2' });
    });
  }
});

test('(MK1) 410 ger steg 1 med serverns text, i båda stegen', async (t) => {
  const reply = { status: 410, json: { error: GONE } };
  for (const [name, flow] of Object.entries(FLOWS)) {
    await t.test(name, async (t2) => {
      const page = await open(t2);
      const expected = { ...START, errors: { [flow.error]: GONE } };
      await ask(page, flow, reply);
      assert.deepEqual(picture(page), expected);
      assert.deepEqual(lastFocus(page), [flow.start, false]);
      await ask(page, flow);
      assert.deepEqual(picture(page), STEP[name]);
      await confirm(page, flow, reply);
      assert.deepEqual(picture(page), expected);
      assert.deepEqual(lastFocus(page), [flow.start, false]);
      assert.equal(pendingIn(page.storage), null);
    });
  }
});

test('(MK1) ett 410 i det ena kortets steg 1 rör inte det andra kortets koder', async (t) => {
  const page = await open(t);
  await ask(page, FLOWS.email);
  await ask(page, FLOWS.delete, { status: 410, json: { error: GONE } });
  assert.deepEqual(picture(page), { ...EMAIL_STEP, errors: { 'delete-error': GONE } });
  assert.deepEqual(pendingIn(page.storage), FLOWS.email.pending);
});

test('(MK1) fel med fält står vid sitt fält, och fokus går till det första', async (t) => {
  const cases = [
    ['email', 'ask', ['email'], { 'email-new-error': 'fel i email' }, 'email-new'],
    ['email', 'confirm', ['oldCode'], { 'email-old-code-error': 'fel i oldCode' }, 'email-old-code'],
    ['email', 'confirm', ['newCode'], { 'email-new-code-error': 'fel i newCode' }, 'email-new-code'],
    ['email', 'confirm', ['newCode', 'oldCode'], { 'email-old-code-error': 'fel i oldCode', 'email-new-code-error': 'fel i newCode' }, 'email-old-code'],
    ['delete', 'ask', ['password'], { 'delete-error': 'fel i password' }, 'delete-password'],
    ['delete', 'confirm', ['code'], { 'delete-error': 'fel i code' }, 'delete-code']
  ];
  for (const [name, step, fields, errors, focused] of cases) {
    await t.test(`${name} ${step} ${fields.join(' och ')}`, async (t2) => {
      const page = await open(t2);
      const flow = FLOWS[name];
      const reply = { status: 400, json: { error: 'Allmänt.', fieldErrors: fields.map((field) => ({ field, message: `fel i ${field}` })) } };
      if (step === 'confirm') {
        await ask(page, flow);
        await confirm(page, flow, { status: 500, json: { error: 'Förra felet.' } });
        await confirm(page, flow, reply);
        assert.deepEqual(picture(page), { ...STEP[name], errors, values: flow.codes });
        assert.deepEqual(pendingIn(page.storage), flow.pending);
      } else {
        await ask(page, flow, { status: 500, json: { error: 'Förra felet.' } });
        await ask(page, flow, reply);
        assert.deepEqual(picture(page), { ...START, errors, values: flow.fill });
      }
      assert.deepEqual(lastFocus(page), [focused, false]);
    });
  }
});

const GENERAL_REPLIES = Object.freeze([
  ...[400, 413, 429, 500, 502].map((status) => [String(status), { status, json: { error: `Text ${status}.` } }, `Text ${status}.`]),
  ['ett okänt fält', { status: 400, json: { error: 'Okänt.', fieldErrors: [{ field: 'annat', message: 'x' }] } }, 'Okänt.'],
  ['en kropp som inte är JSON', { status: 500 }, GENERAL_ERROR],
  ['ett avvisat anrop', REJECTED, 'Anslutningen bröts. Har du fått ett mejl gäller koden i det inte. Försök igen.']
]);
// Svaren som kan ha kommit bort efter att ändringen gjordes; då frågar sidan först (AS1).
const isLost = (reply) => reply instanceof Error || reply.status >= 500;

test('(MK1) varje annat fel står i kortets felrad, och fälten och steget är kvar', async (t) => {
  for (const [name, flow] of Object.entries(FLOWS)) {
    for (const [what, reply, message] of GENERAL_REPLIES) {
      await t.test(`${name}: ${what}`, async (t2) => {
        const page = await open(t2);
        await ask(page, flow, reply);
        const errors = { [flow.error]: message };
        assert.deepEqual(picture(page), { ...START, errors, values: flow.fill });
        assert.deepEqual(lastFocus(page), [flow.start, false]);
        await ask(page, flow);
        await confirm(page, flow, reply);
        assert.deepEqual(picture(page), { ...STEP[name], errors: { [flow.error]: isLost(reply) ? flow.kept : message }, values: flow.codes });
        assert.deepEqual(lastFocus(page), [flow.code, false]);
        assert.deepEqual(pendingIn(page.storage), flow.pending);
      });
    }
  }
});

test('(MK1) Logga ut från alla enheter ger inloggningsvyn vid 204 och annars texten vid knappen', async (t) => {
  const page = await open(t, { storage: stored(FLOWS.email.pending) });
  for (const [, reply, message] of GENERAL_REPLIES) {
    page.dom.falt('logout-all').utlos('click');
    await flush();
    assert.deepEqual(sent(page), LOG_OUT_ALL);
    await answer(page, reply);
    assert.deepEqual(picture(page), { ...EMAIL_STEP, errors: { 'logout-all-error': isLost(reply) ? LOGOUT_KEPT : message } });
    assert.deepEqual(lastFocus(page), ['logout-all', false]);
  }
  page.dom.falt('logout-all').utlos('click');
  await flush();
  await answer(page, { status: 204 });
  assert.deepEqual(visibleView(page), ['login-view']);
  assert.equal(page.dom.falt('login-note').textContent, 'Du är utloggad från alla enheter.');
  assert.deepEqual(lastFocus(page), ['login-email', false]);
  assert.equal(pendingIn(page.storage), null);
  assert.deepEqual(picture(page), START);
});

// Varje anrop i Mitt konto: hur det skickas, och hur det svarar när det går bra.
const REQUESTS = Object.freeze([
  ...Object.entries(FLOWS).flatMap(([name, flow]) => [
    {
      name: `${name} steg 1`,
      storage: () => createSessionStorage(),
      send: (page) => { page.fill(flow.fill); page.submit(flow); },
      good: { status: 202, json: { token: 'token-1' } },
      error: flow.error
    },
    {
      name: `${name} steg 2`,
      storage: () => stored(flow.pending),
      send: (page) => { page.fill(flow.codes); page.submit(flow); },
      good: flow.done,
      error: flow.error
    }
  ]),
  { name: 'logga ut överallt', storage: () => createSessionStorage(), send: (page) => page.dom.falt('logout-all').utlos('click'), good: { status: 204 }, error: 'logout-all-error' }
]);

for (const { name, storage, send, good, error } of REQUESTS) {
  test(`(MK1) ${name}: 401 ger inloggningsvyn`, async (t) => {
    // De tre anropen som ändrar kontot frågar först; texterna prövas i (AS1).
    const isFinal = good.status !== 202;
    const page = await open(t, { storage: storage() });
    page.state.me = () => ({ status: 401, json: { error: 'Du är inte inloggad.' } });
    send(page);
    await flush();
    await answer(page, { status: 401, json: { error: 'Du är inte inloggad.' } });
    assert.deepEqual(visibleView(page), ['login-view']);
    assert.deepEqual(picture(page), START);
    assert.equal(page.dom.falt('login-note').textContent !== '', isFinal);
    assert.equal(page.asked(), isFinal ? 2 : 1);
    // (TS1): steget ligger inte kvar för nästa person vid datorn.
    assert.equal(pendingIn(page.storage), null);
  });

  test(`(MK3) ${name}: alla knappar är avslagna under anropet, ett dubbelklick ger ett anrop, och felet står kvar tills svaret kommer`, async (t) => {
    const page = await open(t, { storage: storage() });
    for (const reply of [{ status: 400, json: { error: 'Första felet.' } }, REJECTED, good]) {
      const before = picture(page).errors;
      const calls = page.calls().length;
      send(page);
      send(page);
      // Inte heller de andra formulären skickar något, också med Retur i ett fält.
      page.submit(FLOWS.email);
      page.submit(FLOWS.delete);
      await flush();
      assert.equal(page.calls().length, calls + 1);
      assert.deepEqual(picture(page).disabled, BUTTONS);
      assert.deepEqual(picture(page).errors, before);
      await answer(page, reply);
      assert.deepEqual(picture(page).disabled, []);
      assert.equal(lastFocus(page)[1], false, 'fokus sattes medan en knapp var avslagen');
    }
    assert.equal(page.dom.falt(error).textContent, '');
  });
}

// ---------------------------------------------------------------------------
// (MK2) det sparade steget
// ---------------------------------------------------------------------------

test('(MK2) en omladdning mitt i ger steg 2 när Mitt konto öppnas, och steget går att använda', async (t) => {
  for (const [name, flow] of Object.entries(FLOWS)) {
    await t.test(name, async (t2) => {
      const page = await open(t2, { storage: stored(flow.pending) });
      assert.deepEqual(picture(page), STEP[name]);
      assert.deepEqual(lastFocus(page), ['back-from-account', false]);
      await confirm(page, flow, flow.done);
      assert.equal(pendingIn(page.storage), null);
    });
  }
});

test('(MK2) att öppna Mitt konto igen tömmer fält, fel och besked men behåller steget', async (t) => {
  const page = await open(t);
  await ask(page, FLOWS.email);
  await confirm(page, FLOWS.email, { status: 500, json: { error: 'Fel.' } });
  await ask(page, FLOWS.delete, { status: 500, json: { error: 'Fel.' } });
  page.dom.falt('logout-all').utlos('click');
  await flush();
  await answer(page, REJECTED);
  page.dom.falt('email-status').textContent = 'gammalt';
  page.dom.falt('back-from-account').utlos('click');
  page.dom.falt('show-account').utlos('click');
  assert.deepEqual(picture(page), EMAIL_STEP);
});

test('(MK2) ett steg för ett annat konto visas inte och tas bort', async (t) => {
  for (const flow of Object.values(FLOWS)) {
    await t.test(flow.form, async (t2) => {
      const page = await open(t2, { storage: stored(flow.pending), account: 'berit@example.se' });
      assert.deepEqual(picture(page), START);
      assert.equal(pendingIn(page.storage), null);
    });
  }
});

test('(MK2) ett oläsligt eller ofullständigt steg ger steg 1', async (t) => {
  const { email, delete: removal } = FLOWS;
  const broken = [
    'inte json', 'null', '42', '[]', '{}',
    { ...email.pending, account: '' }, { ...email.pending, account: 7 }, { ...email.pending, token: '' }, { ...email.pending, token: null },
    { ...email.pending, purpose: 'annat' }, { ...email.pending, newEmail: null }, { ...email.pending, newEmail: '' },
    { ...email.pending, uncertain: 'ja' }, { ...removal.pending, newEmail: NEW }, { ...removal.pending, purpose: 'annat' }
  ];
  for (const pending of broken) {
    await t.test(JSON.stringify(pending), async (t2) => {
      const page = await open(t2, { storage: stored(pending) });
      assert.deepEqual(picture(page), START);
      await ask(page, email);
      assert.deepEqual(picture(page), EMAIL_STEP);
    });
  }
});

test('(MK2) en sessionStorage som kastar hindrar inget, och steget finns i minnet', async (t) => {
  const refuse = () => {
    throw new Error('nekad');
  };
  for (const [name, flow] of Object.entries(FLOWS)) {
    await t.test(name, async (t2) => {
      const page = await open(t2, { storage: { varden: new Map(), getItem: refuse, setItem: refuse, removeItem: refuse } });
      await ask(page, flow);
      page.dom.falt('back-from-account').utlos('click');
      page.dom.falt('show-account').utlos('click');
      assert.deepEqual(picture(page), STEP[name]);
      await confirm(page, flow, flow.done);
      assert.deepEqual(visibleView(page), [name === 'email' ? 'account-view' : 'login-view']);
    });
  }
});

test('(MK2) Logga ut tar bort steget', async (t) => {
  const page = await open(t, { storage: stored(FLOWS.delete.pending), view: false });
  page.dom.falt('log-out').utlos('click');
  await flush();
  assert.deepEqual(visibleView(page), ['login-view']);
  assert.equal(pendingIn(page.storage), null);
});

test('(MK2) varken lösenordet eller koderna skrivs någonsin till sessionStorage', async (t) => {
  const written = [];
  const storage = createSessionStorage();
  const { setItem } = storage;
  storage.setItem = (key, value) => {
    written.push(value);
    setItem(key, value);
  };
  const page = await open(t, { storage });
  await ask(page, FLOWS.email);
  await confirm(page, FLOWS.email, { status: 500, json: {} });
  await ask(page, FLOWS.delete);
  await confirm(page, FLOWS.delete, { status: 500, json: {} });
  assert.deepEqual(written.map((value) => JSON.parse(value)), [FLOWS.email.pending, FLOWS.delete.pending]);
});

// ---------------------------------------------------------------------------
// (MK4) sena svar
// ---------------------------------------------------------------------------

const LATE = Object.freeze({
  'ett fel': { status: 400, json: { error: 'Sent fel.' } },
  '410': { status: 410, json: { error: GONE } },
  '401': { status: 401, json: { error: 'Du är inte inloggad.' } },
  'ett avvisat anrop': REJECTED
});

// Kroppen kommer för sig, efter det som händer däremellan.
function heldBody({ status, json }) {
  let release;
  return { reply: { status, json: new Promise((resolve) => { release = () => resolve(json); }) }, release: () => release() };
}

for (const { name, storage, send, good } of REQUESTS) {
  test(`(MK4) ${name}: ett svar efter ett kontobyte skrivs inte`, async (t) => {
    for (const [what, reply] of Object.entries({ ...LATE, 'det som går bra': good })) {
      for (const held of reply instanceof Error ? [false] : [false, true]) {
        await t.test(`${what}${held ? ', med hållen kropp' : ''}`, async (t2) => {
          const page = await open(t2, { storage: storage() });
          send(page);
          await flush();
          const call = page.calls().at(-1);
          const body = held ? heldBody(reply) : null;
          if (held) {
            await answer(page, body.reply, call);
          }
          Object.assign(page.state, { account: BERIT, id: BERIT_ID });
          globalThis.window.utlos('pageshow', { persisted: true });
          await flush();
          page.dom.falt('show-account').utlos('click');
          const before = [picture(page).notes, picture(page).errors, picture(page).visible, visibleView(page), pendingIn(page.storage)];
          if (held) {
            body.release();
            await flush();
          } else {
            await answer(page, reply, call);
          }
          assert.deepEqual([picture(page).notes, picture(page).errors, picture(page).visible, visibleView(page), pendingIn(page.storage)], before);
          assert.equal(page.dom.falt('user-email').textContent, 'berit@example.se');
          assert.deepEqual(picture(page).disabled, []);
          assert.deepEqual(lastFocus(page)[0], 'back-from-account');
        });
      }
    }
  });

  test(`(MK4) ${name}: ett svar efter att Mitt konto öppnats igen skrivs bara om något har hänt på servern`, async (t) => {
    const late = { ...LATE, ...(good.status === 202 ? { 202: good } : {}) };
    for (const [what, reply] of Object.entries(late)) {
      for (const held of reply instanceof Error ? [false] : [false, true]) {
        await t.test(`${what}${held ? ', med hållen kropp' : ''}`, async (t2) => {
          const page = await open(t2, { storage: storage() });
          send(page);
          await flush();
          const body = held ? heldBody(reply) : null;
          if (held) {
            await answer(page, body.reply);
          }
          page.dom.falt('back-from-account').utlos('click');
          page.dom.falt('show-account').utlos('click');
          const before = [{ ...picture(page), disabled: [] }, visibleView(page), pendingIn(page.storage)];
          assert.deepEqual(picture(page).disabled, BUTTONS);
          if (held) {
            body.release();
            await flush();
          } else {
            await answer(page, reply);
          }
          assert.deepEqual([picture(page), visibleView(page), pendingIn(page.storage)], before);
          assert.deepEqual(lastFocus(page)[0], 'back-from-account');
        });
      }
    }
  });
}

test('(MK4) ett bekräftat byte gäller också när Mitt konto har öppnats igen, utan besked', async (t) => {
  const page = await open(t, { storage: stored(FLOWS.email.pending) });
  page.fill(FLOWS.email.codes);
  page.submit(FLOWS.email);
  await flush();
  page.dom.falt('show-account').utlos('click');
  await answer(page, FLOWS.email.done);
  assert.deepEqual(picture(page), START);
  assert.deepEqual([page.dom.falt('user-email').textContent, pendingIn(page.storage)], [NEW, null]);
  assert.deepEqual(lastFocus(page)[0], 'back-from-account');
});

test('(MK4) en borttagning och en utloggning överallt gäller också när Mitt konto har öppnats igen', async (t) => {
  for (const [name, send, note] of [
    ['raderingen', (page) => { page.fill(FLOWS.delete.codes); page.submit(FLOWS.delete); }, 'Kontot är borttaget.'],
    ['utloggningen', (page) => page.dom.falt('logout-all').utlos('click'), 'Du är utloggad från alla enheter.']
  ]) {
    await t.test(name, async (t2) => {
      const page = await open(t2, { storage: stored(FLOWS.delete.pending) });
      send(page);
      await flush();
      page.dom.falt('show-account').utlos('click');
      await answer(page, { status: 204 });
      assert.deepEqual(visibleView(page), ['login-view']);
      assert.equal(page.dom.falt('login-note').textContent, note);
      assert.equal(pendingIn(page.storage), null);
    });
  }
});

// ---------------------------------------------------------------------------
// (SE2) ett 401 medan kakan byts
// ---------------------------------------------------------------------------

const UNAUTHORIZED = Object.freeze({ status: 401, json: { error: 'Du är inte inloggad.' } });
const MONTH = '/api/manad/2027-01';
const text = (page, id) => page.dom.falt(id).textContent;
const isVisible = (page, id) => !page.dom.falt(id).hidden;

function nextMonth(page) {
  page.dom.falt('back-from-account').utlos('click');
  page.dom.falt('month-next').utlos('click');
}

// Sidan med steg 2 i bytet framme, och varje anrop som börjar med url hållet.
async function openHolding(t, url, options = {}) {
  return open(t, {
    storage: stored(FLOWS.email.pending),
    route: (call) => (call.url.startsWith(url) ? null : undefined),
    ...options
  });
}

function changeEmail(page) {
  page.dom.falt('show-account').utlos('click');
  page.fill(FLOWS.email.codes);
  page.submit(FLOWS.email);
}

const FETCHES = Object.freeze([
  {
    name: 'månaden', url: MONTH, reply: monthReply(1234500), start: nextMonth,
    shown: (page) => text(page, 'total-income').includes('345,00')
  },
  { name: 'rapporten', url: '/api/rapport/', reply: { status: 200, json: { months: [], rows: [], largest: null } }, shown: (page) => isVisible(page, 'report-card') },
  { name: 'räkningarna', url: '/api/rakningar/', reply: { status: 200, json: { bills: [], reminders: [] } }, shown: (page) => text(page, 'bill-empty') !== '' },
  { name: 'sparmålen', url: '/api/sparmal/', reply: { status: 200, json: { goals: [] } }, shown: (page) => isVisible(page, 'goal-card') },
  {
    name: 'notiserna', url: '/api/notiser', reply: { status: 200, json: { notices: [{ kind: 'x', text: 'En notis.' }] } },
    options: { notices: (call) => (call.method === 'GET' ? null : { status: 204 }) }, shown: (page) => isVisible(page, 'notice-card')
  }
]);

for (const { name, url, reply, start = () => {}, options, shown } of FETCHES) {
  test(`(SE2) ${name}: ett 401 under bytet av adress ger samma anrop en gång till och ingen inloggningsvy`, async (t) => {
    for (const order of ['före svaret på bytet', 'efter svaret på bytet']) {
      await t.test(order, async (t2) => {
        const page = await openHolding(t2, url, options);
        start(page);
        await flush();
        changeEmail(page);
        await flush();
        const [first] = page.to('GET', url);
        assert.equal(shown(page), false);
        if (order.startsWith('före')) {
          await answer(page, UNAUTHORIZED, first);
          assert.equal(page.to('GET', url).length, 1, 'omtaget väntade inte');
          await answer(page, FLOWS.email.done);
        } else {
          await answer(page, FLOWS.email.done);
          await answer(page, UNAUTHORIZED, first);
        }
        assert.deepEqual(visibleView(page), ['account-view']);
        const calls = page.to('GET', url);
        assert.deepEqual([calls.length, calls[1].url, calls[1].headers], [2, first.url, { 'X-Account': NILS_ID }]);
        await answer(page, reply, calls[1]);
        assert.equal(shown(page), true);
        assert.deepEqual(visibleView(page), ['account-view']);
        assert.equal(text(page, 'account-email'), NEW);
      });
    }
  });
}

test('(SE2) ett anrop som skickades under bytet tas också om, och ett andra 401 ger inloggningsvyn utan ett tredje anrop', async (t) => {
  const page = await openHolding(t, MONTH);
  changeEmail(page);
  await flush();
  const put = page.calls().at(-1);
  nextMonth(page);
  await flush();
  await answer(page, UNAUTHORIZED, page.to('GET', MONTH)[0]);
  await answer(page, FLOWS.email.done, put);
  assert.equal(page.to('GET', MONTH).length, 2);
  assert.deepEqual(visibleView(page), ['month-view']);
  await answer(page, UNAUTHORIZED, page.to('GET', MONTH)[1]);
  assert.equal(page.to('GET', MONTH).length, 2);
  assert.deepEqual(visibleView(page), ['login-view']);
});

test('(SE2) en ny post sparas med samma kropp, och formuläret är öppet tills den är sparad', async (t) => {
  const page = await open(t, { storage: stored(FLOWS.email.pending), view: false, route: (call) => (call.method === 'POST' ? null : undefined) });
  page.dom.falt('add-variable').utlos('click');
  page.fill({ 'item-name': 'Mat', 'item-amount': '99', 'item-category': 'groceries' });
  page.dom.form.utlos('submit', { preventDefault() {} });
  await flush();
  const [first] = page.to('POST', '/api/manad/');
  changeEmail(page);
  await flush();
  await answer(page, UNAUTHORIZED, first);
  await answer(page, FLOWS.email.done);
  const [, second] = page.to('POST', '/api/manad/');
  assert.deepEqual([second.url, second.body, second.headers], [first.url, first.body, first.headers]);
  const { 'X-Save-Id': saveId, ...headers } = first.headers;
  assert.deepEqual(headers, { 'Content-Type': 'application/json', 'X-Account': NILS_ID });
  assert.match(saveId, SAVE_ID_PATTERN);
  assert.equal(JSON.parse(first.body).name, 'Mat');
  assert.deepEqual([isVisible(page, 'item-form-card'), page.dom.falt('item-name').value], [true, 'Mat']);
  await answer(page, { status: 201, json: { item: {} } }, second);
  assert.equal(isVisible(page, 'item-form-card'), false);
  assert.equal(page.to('POST', '/api/manad/').length, 2);
});

function fillSaving(page) {
  page.dom.falt('show-calc').utlos('click');
  page.fill({ 'calc-goal-target': '10000', 'calc-goal-date': '2027-06-01', 'calc-goal-name': 'Resa' });
  page.dom.falt('calc-goal-form').utlos('input', { target: page.dom.falt('calc-goal-date') });
}
const submitSaving = (page) => page.dom.falt('calc-goal-budget-form').utlos('submit', { preventDefault() {} });

test('(SE2) sparposten i Räkna tas om med samma kropp', async (t) => {
  const page = await openHolding(t, '/api/mallar/', { view: false });
  fillSaving(page);
  submitSaving(page);
  await flush();
  const [first] = page.to('POST', '/api/mallar/');
  changeEmail(page);
  await flush();
  await answer(page, FLOWS.email.done);
  await answer(page, UNAUTHORIZED, first);
  const [, second] = page.to('POST', '/api/mallar/');
  assert.deepEqual([second.url, second.body, second.headers], [first.url, first.body, first.headers]);
  assert.equal(first.headers['X-Account'], NILS_ID);
  await answer(page, { status: 201, json: {} }, second);
  assert.notEqual(text(page, 'calc-goal-budget-done'), '');
});

test('(SE2) avvisas bytet frågar sidan först vad som hände, och tar om bara om användaren är inloggad', async (t) => {
  for (const [name, reply, calls, view] of [
    ['inloggad', { status: 200, json: { email: NILS, id: NILS_ID } }, 2, 'account-view'],
    ['utloggad', UNAUTHORIZED, 1, 'login-view']
  ]) {
    await t.test(name, async (t2) => {
      const page = await openHolding(t2, MONTH);
      nextMonth(page);
      await flush();
      changeEmail(page);
      await flush();
      await answer(page, UNAUTHORIZED, page.to('GET', MONTH)[0]);
      page.state.me = () => null;
      await answer(page, REJECTED);
      assert.equal(page.to('GET', MONTH).length, 1, 'omtaget väntade inte på frågan');
      await answer(page, reply, page.to('GET', '/api/mig').at(-1));
      assert.equal(page.to('GET', MONTH).length, calls);
      assert.deepEqual(visibleView(page), [view]);
    });
  }
});

test('(SE2) ett byte som ger 400 ger ett omtag och sedan inloggningsvyn, också när Mitt konto har öppnats igen', async (t) => {
  for (const reopened of [false, true]) {
    await t.test(String(reopened), async (t2) => {
      const page = await openHolding(t2, MONTH);
      nextMonth(page);
      await flush();
      changeEmail(page);
      await flush();
      const put = page.calls().at(-1);
      await answer(page, UNAUTHORIZED, page.to('GET', MONTH)[0]);
      if (reopened) {
        page.dom.falt('show-account').utlos('click');
      }
      await answer(page, { status: 400, json: { error: 'Fel kod.' } }, put);
      assert.equal(page.to('GET', MONTH).length, 2);
      await answer(page, UNAUTHORIZED, page.to('GET', MONTH)[1]);
      assert.equal(page.to('GET', MONTH).length, 2);
      assert.deepEqual(visibleView(page), ['login-view']);
    });
  }
});

test('(SE2) ett 401 utan ett samtidigt anrop i Mitt konto ger inloggningsvyn direkt', async (t) => {
  for (const [name, before] of [['inget anrop', async () => {}], ['ett som var färdigt', (page) => ask(page, FLOWS.delete, { status: 429, json: { error: 'Vänta.' } })]]) {
    await t.test(name, async (t2) => {
      const page = await openHolding(t2, MONTH);
      await before(page);
      nextMonth(page);
      await flush();
      await answer(page, UNAUTHORIZED, page.to('GET', MONTH)[0]);
      assert.equal(page.to('GET', MONTH).length, 1);
      assert.deepEqual(visibleView(page), ['login-view']);
    });
  }
});

test('(SE2) ett kontobyte under väntan ger inget omtag', async (t) => {
  const page = await openHolding(t, MONTH);
  nextMonth(page);
  await flush();
  changeEmail(page);
  await flush();
  const put = page.calls().at(-1);
  await answer(page, UNAUTHORIZED, page.to('GET', MONTH)[0]);
  Object.assign(page.state, { account: BERIT, id: BERIT_ID });
  globalThis.window.utlos('pageshow', { persisted: true });
  await flush();
  await answer(page, FLOWS.email.done, put);
  assert.equal(page.to('GET', MONTH).length, 1);
  assert.deepEqual([visibleView(page), text(page, 'user-email')], [['month-view'], BERIT]);
});

test('(SE2) beskedet efter Ta bort kontot och Logga ut överallt visas också när ett 401 kom före', async (t) => {
  for (const [name, send, note] of [
    ['radering', (page) => { page.fill(FLOWS.delete.codes); page.submit(FLOWS.delete); }, 'Kontot är borttaget.'],
    ['utloggning', (page) => page.dom.falt('logout-all').utlos('click'), 'Du är utloggad från alla enheter.']
  ]) {
    await t.test(name, async (t2) => {
      const page = await openHolding(t2, MONTH, { storage: stored(FLOWS.delete.pending) });
      nextMonth(page);
      await flush();
      page.dom.falt('show-account').utlos('click');
      send(page);
      await flush();
      const call = page.calls().at(-1);
      await answer(page, UNAUTHORIZED, page.to('GET', MONTH)[0]);
      assert.deepEqual(visibleView(page), ['account-view']);
      await answer(page, { status: 204 }, call);
      assert.deepEqual([visibleView(page), text(page, 'login-note')], [['login-view'], note]);
      assert.equal(page.to('GET', MONTH).length, 1);
    });
  }
});

test('(SE2) varje fetch i app.js går genom sendWithSession, utom de undantagna, och i rakna.js hämtar bara kursen själv', async () => {
  const source = async (name) => (await fs.readFile(new URL(`../src/web/${name}`, import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  const functionsWithFetch = (code) => [...new Set([...code.matchAll(/\bfetch\b(?=\()/g)].map(({ index }) => (
    [...code.slice(0, index).matchAll(/^(?:export )?(?:async )?function (\w+)/gm)].at(-1)[1]
  )))];
  const strip = (code) => code.replace(/^\s*\/\/.*$/gm, '');
  const app = strip(await source('app.js'));
  assert.deepEqual(functionsWithFetch(app).sort(), ['askAccount', 'logOut', 'sendJson', 'sendWithSession', 'unsubscribeFromMail']);
  assert.equal([...app.matchAll(/\bfetch\b/g)].length, [...app.matchAll(/\bfetch\(/g)].length, 'fetch används utan att anropas');
  assert.equal([...app.matchAll(/\bsendJson\(/g)].length, 3, 'sendJson används av något annat än inloggningen och Mitt konto');
  const rakna = strip(await source('rakna.js'));
  assert.deepEqual([...rakna.matchAll(/\bfetch\b.*/g)].map(([match]) => match), ['fetch(RATES_PATH);']);
  for (const name of ['artikel.js', 'raknesida.js', 'rakneregler.js']) {
    assert.deepEqual([...strip(await source(name)).matchAll(/\bfetch\b/g)], [], name);
  }
  // Nyhetsbrevet hör inte till något konto.
  assert.deepEqual([...strip(await source('nyhetsbrev.js')).matchAll(/\bfetch\b.*/g)].map(([match]) => match), ['fetch(path, {']);
});

// ---------------------------------------------------------------------------
// (FK2) fel konto i en gammal flik
// ---------------------------------------------------------------------------

const OTHER_ACCOUNT = Object.freeze({ status: 409, json: { error: 'Sidan visar ett annat konto än det du är inloggad på. Inget har ändrats. Ladda om sidan.' } });
const SWITCHED = `Den här fliken visade ett annat konto. Du är inloggad som ${BERIT}, och det kontot visas nu. Det du höll på med sparades inte.`;
const GYM = { ...resolveCategories([], []).find((category) => category.key === 'electricity'), key: 'egen-gym', name: 'Annas gym', standard: false };
const GOAL = { id: 'mal-1', name: 'Annas resa', targetOre: 100000, targetDate: null, savedOre: 0, leftOre: 100000, reached: false, monthsLeft: null, perMonthOre: null, deposits: [{ id: 'ins-1', amountOre: 500, madeOn: TODAY }] };

// Där sidan kan få ett 409: hur anropet skickas, och vilket det är.
const SWITCHES = Object.freeze([
  { name: 'en hämtning', call: ['GET', MONTH], send: (page) => page.dom.falt('month-next').utlos('click') },
  {
    name: 'en ny post', call: ['POST', '/api/manad/'], send: (page) => {
      page.dom.falt('add-variable').utlos('click');
      page.fill({ 'item-name': 'Annas mat', 'item-amount': '99', 'item-category': 'groceries' });
      page.dom.form.utlos('submit', { preventDefault() {} });
    }
  },
  {
    name: 'ett tak', call: ['PUT', '/api/budget/'], send: (page) => {
      page.dom.falt('add-budget').utlos('click');
      page.fill({ 'budget-category': 'groceries', 'budget-amount': '9000' });
      page.dom.falt('budget-form').utlos('submit', { preventDefault() {} });
    }
  },
  {
    name: 'ett sparmål', call: ['POST', '/api/sparmal'], send: (page) => {
      page.dom.falt('add-goal').utlos('click');
      page.fill({ 'goal-name': 'Annas resa', 'goal-target': '1000' });
      page.dom.falt('goal-form').utlos('submit', { preventDefault() {} });
    }
  },
  {
    name: 'en insättning', call: ['POST', '/api/sparmal/mal-1/insattning'], send: (page) => {
      page.dom.rader('goal-list')[0].attlingar().find(({ className }) => className === 'goal-deposit').utlos('click');
      page.fill({ 'deposit-amount': '5', 'deposit-date': TODAY });
      page.dom.falt('deposit-form').utlos('submit', { preventDefault() {} });
    }
  },
  {
    name: 'en borttagen insättning', call: ['DELETE', '/api/insattningar/ins-1'], send: (page) => {
      const row = page.dom.rader('goal-list')[0].attlingar().find(({ className }) => className === 'deposit-row');
      for (const name of ['remove', 'danger confirm-remove']) {
        row.attlingar().find(({ className }) => className === name).utlos('click');
      }
    }
  },
  {
    name: 'en kategori', call: ['PUT', '/api/kategorier/egen-gym'], send: async (page) => {
      page.dom.falt('show-settings').utlos('click');
      await flush();
      const row = page.dom.falt('category-groups').attlingar().find((element) => element.className === 'category-row' && element.attlingar().some(({ textContent }) => textContent === GYM.name));
      row.attlingar().find(({ className }) => className === 'category-toggle').utlos('click');
    }
  },
  { name: 'CSV-filen', call: ['GET', '/api/rapport/'], send: (page) => page.dom.falt('report-download').utlos('click') },
  {
    name: 'exporten', call: ['GET', '/api/mig/export'], send: (page) => {
      page.dom.falt('show-account').utlos('click');
      page.dom.falt('account-export').utlos('click');
    }
  },
  {
    name: 'årets poster', call: ['GET', '/api/mig/poster/'], send: (page) => {
      page.dom.falt('show-account').utlos('click');
      page.dom.falt('account-csv').utlos('click');
    }
  },
  { name: 'sparposten i Räkna', call: ['POST', '/api/mallar/'], send: (page) => { fillSaving(page); submitSaving(page); } },
  ...REQUESTS.map(({ name, send, storage }) => ({ name, storage, call: ['', '/api/mig'], send: (page) => { page.dom.falt('show-account').utlos('click'); send(page); } }))
]);

function allTexts(dom) {
  return dom.ids.flatMap((id) => {
    const root = dom.falt(id);
    return [root, ...root.attlingar()].flatMap((element) => [element.textContent, String(element.value ?? '')]);
  }).join('\n');
}

const goalsOf = (state) => ({ status: 200, json: { goals: state.id === NILS_ID ? [GOAL] : [] } });

async function openForSwitch(t, storage = () => stored(FLOWS.delete.pending)) {
  let page = null;
  let held = false;
  const route = (call) => {
    if (held && !call.url.startsWith('/api/mig')) {
      return null;
    }
    if (call.url.startsWith('/api/sparmal/')) {
      return goalsOf(page?.state ?? { id: NILS_ID });
    }
    return call.url.startsWith('/api/manad/') && page?.state.id === BERIT_ID ? monthReply(7700) : undefined;
  };
  const categories = () => {
    const custom = (page?.state.id ?? NILS_ID) === NILS_ID ? [GYM] : [];
    const list = [...resolveCategories([], []), ...custom];
    return { status: 200, json: { categories: list, usage: Object.fromEntries(list.map(({ key }) => [key, { posts: 0, budgetMonths: [] }])) } };
  };
  page = await open(t, { storage: storage(), view: false, route, categories });
  return { page, hold: (value) => { held = value; } };
}

function heldCall(page, [method, url]) {
  const call = page.all().filter((candidate) => candidate.svara !== null && candidate.url.startsWith(url) && (method === '' || candidate.method === method)).at(-1);
  assert.notEqual(call, undefined, `${method} ${url} skickades inte`);
  return call;
}

async function becomesBerit(page, hold, call) {
  hold(false);
  Object.assign(page.state, { account: BERIT, id: BERIT_ID });
  await answer(page, OTHER_ACCOUNT, call);
}

for (const { name, call, send, storage } of SWITCHES) {
  test(`(FK2) ${name}: 409 byter till det inloggade kontot, och inget av det förra syns`, async (t) => {
    const { page, hold } = await openForSwitch(t, storage);
    hold(true);
    await send(page);
    await flush();
    const held = heldCall(page, call);
    assert.equal(held.headers['X-Account'], NILS_ID);
    const asked = page.asked();
    await becomesBerit(page, hold, held);
    assert.deepEqual([visibleView(page), text(page, 'user-email'), text(page, 'month-error')], [['month-view'], BERIT, SWITCHED]);
    assert.equal(text(page, 'total-income'), '77,00\u00a0kr');
    assert.equal(page.asked(), asked + 1);
    assert.equal(pendingIn(page.storage), null);
    const texts = allTexts(page.dom);
    for (const gone of [NILS, 'Annas']) {
      assert.equal(texts.includes(gone), false, gone);
    }
    // Nästa anrop bär det nya kontots id.
    page.dom.falt('month-next').utlos('click');
    await flush();
    assert.equal(page.to('GET', '/api/manad/').at(-1).headers['X-Account'], BERIT_ID);
  });
}

test('(FK2) bara det första av två 409 byter konto, och ett 401 på frågan ger inloggningsvyn', async (t) => {
  await t.test('två 409', async (t2) => {
    const { page, hold } = await openForSwitch(t2);
    hold(true);
    page.dom.falt('month-next').utlos('click');
    page.dom.falt('report-download').utlos('click');
    await flush();
    const [first, second] = [heldCall(page, ['GET', MONTH]), heldCall(page, ['GET', '/api/rapport/'])];
    const asked = page.asked();
    await becomesBerit(page, hold, first);
    await answer(page, OTHER_ACCOUNT, second);
    assert.equal(page.asked(), asked + 1);
    assert.deepEqual([visibleView(page), text(page, 'month-error')], [['month-view'], SWITCHED]);
  });
  await t.test('409 och sedan 401', async (t2) => {
    const { page, hold } = await openForSwitch(t2);
    hold(true);
    page.dom.falt('month-next').utlos('click');
    await flush();
    const held = heldCall(page, ['GET', MONTH]);
    hold(false);
    page.state.me = () => UNAUTHORIZED;
    await answer(page, OTHER_ACCOUNT, held);
    assert.deepEqual([visibleView(page), text(page, 'month-error')], [['login-view'], '']);
    assert.equal(allTexts(page.dom).includes(NILS), false);
  });
});

test('(FK2) texten om kontobytet står kvar när det nya kontots månad har kommit', async (t) => {
  const { page, hold } = await openForSwitch(t);
  hold(true);
  page.dom.falt('month-next').utlos('click');
  await flush();
  const held = heldCall(page, ['GET', MONTH]);
  Object.assign(page.state, { account: BERIT, id: BERIT_ID });
  await answer(page, OTHER_ACCOUNT, held);
  assert.equal(text(page, 'month-error'), '');
  hold(false);
  await answer(page, monthReply(), heldCall(page, ['GET', '/api/manad/2026-12']));
  assert.equal(text(page, 'month-error'), SWITCHED);
});

test('(FK2) frågan om kontot och inloggningen bär inget id, och efter en utloggning finns inget kvar', async (t) => {
  const page = await open(t, { view: false });
  assert.deepEqual(page.to('GET', '/api/mig')[0].headers, {});
  assert.deepEqual([...page.to('GET', '/api/kategorier'), ...page.to('GET', '/api/notiser')].map(({ headers }) => headers), [{ 'X-Account': NILS_ID }, { 'X-Account': NILS_ID }]);
  page.dom.falt('log-out').utlos('click');
  await flush();
  page.fill({ 'login-email': BERIT, 'login-password': PASSWORD });
  Object.assign(page.state, { account: BERIT, id: BERIT_ID });
  page.dom.falt('login-form').utlos('submit', { preventDefault() {} });
  await flush();
  assert.deepEqual(page.to('POST', '/api/auth/logga-in')[0].headers, { 'Content-Type': 'application/json' });
  assert.deepEqual(page.to('GET', '/api/mig').at(-1).headers, {});
  assert.equal(page.to('GET', '/api/manad/').at(-1).headers['X-Account'], BERIT_ID);
});

test('(FK2) den som loggar in medan frågan om det förra kontot väntar får sitt eget konto, oavsett ordning', async (t) => {
  for (const order of ['frågan svarar före inloggningen', 'frågan svarar sist']) {
    await t.test(order, async (t2) => {
      const { page } = await openForSwitch(t2, () => createSessionStorage());
      const { route } = page.state;
      page.state.route = (call) => (call.url === '/api/auth/logga-in' ? null : route(call));
      page.state.me = () => null;
      globalThis.window.utlos('pageshow', { persisted: true });
      await flush();
      const question = page.to('GET', '/api/mig').at(-1);
      page.fill({ 'login-email': BERIT, 'login-password': PASSWORD });
      page.dom.falt('login-form').utlos('submit', { preventDefault() {} });
      await flush();
      const [login] = page.to('POST', '/api/auth/logga-in');
      const nils = { status: 200, json: { email: NILS, id: NILS_ID } };
      page.state.me = undefined;
      if (order.includes('före')) {
        await answer(page, nils, question);
        assert.equal(text(page, 'user-email'), NILS);
      }
      Object.assign(page.state, { account: BERIT, id: BERIT_ID });
      await answer(page, { status: 204 }, login);
      if (order.includes('sist')) {
        await answer(page, nils, question);
      }
      assert.deepEqual(page.to('GET', '/api/mig').at(-1).headers, {});
      assert.deepEqual([visibleView(page), text(page, 'user-email'), text(page, 'total-income'), text(page, 'login-error')], [['month-view'], BERIT, '77,00\u00a0kr', '']);
      assert.equal(allTexts(page.dom).includes('Annas'), false);
    });
  }
});

test('(FK2) exporten sparas som en fil, och knappen är avslagen medan den hämtas', async (t) => {
  const files = [];
  const page = await open(t, { createObjectURL: (blob) => { files.push(blob); return 'blob:export'; } });
  const button = page.dom.falt('account-export');
  const file = new Blob(['{"account":{}}'], { type: 'application/json' });
  const click = async (reply) => {
    button.utlos('click');
    await flush();
    assert.equal(button.disabled, true);
    const held = page.to('GET', '/api/mig/export').at(-1);
    assert.equal(held.headers['X-Account'], NILS_ID);
    await answer(page, reply, held);
    assert.equal(button.disabled, false);
  };
  for (const [reply, message] of [
    [{ status: 500, json: { error: 'Databasen svarar inte.' } }, 'Databasen svarar inte.'],
    [REJECTED, GENERAL_ERROR],
    [{ status: 200 }, GENERAL_ERROR]
  ]) {
    await click(reply);
    assert.equal(text(page, 'account-export-error'), message);
  }
  assert.equal(files.length, 0);
  await click({ status: 200, blob: file });
  assert.deepEqual(files, [file]);
  assert.deepEqual(page.dom.klick.map(({ href, download }) => [href, download]), [['blob:export', 'hem-och-ekonomi.json']]);
  assert.equal(text(page, 'account-export-error'), '');
  await click(UNAUTHORIZED);
  assert.deepEqual(visibleView(page), ['login-view']);
  assert.equal(files.length, 1);
});

test('(FK2) en export som blir klar efter ett kontobyte sparas inte', async (t) => {
  for (const [name, reply] of [['filen', { status: 200, blob: new Blob(['A']) }], ['felet', { status: 500, json: { error: 'Annas fel.' } }], ['avvisat', REJECTED]]) {
    await t.test(name, async (t2) => {
      const page = await open(t2);
      page.dom.falt('account-export').utlos('click');
      await flush();
      const held = page.to('GET', '/api/mig/export')[0];
      Object.assign(page.state, { account: BERIT, id: BERIT_ID });
      globalThis.window.utlos('pageshow', { persisted: true });
      await flush();
      await answer(page, reply, held);
      assert.deepEqual([page.dom.klick, text(page, 'account-export-error')], [[], '']);
    });
  }
});

test('(CP5) CSV-filen hämtas för det valda året, med sitt namn, och ett fel står vid knappen', async (t) => {
  const files = [];
  const page = await open(t, { createObjectURL: (blob) => { files.push(blob); return 'blob:csv'; } });
  const button = page.dom.falt('account-csv');
  const year = page.dom.falt('account-csv-year');
  const held = () => page.to('GET', '/api/mig/poster/').at(-1);
  assert.deepEqual([year.value, year.children.map(({ value, textContent }) => [value, textContent])], ['2026', ['2026', '2025', '2024', '2023', '2022'].map((ar) => [ar, ar])]);
  const click = async (reply) => {
    button.utlos('click');
    button.utlos('click');
    await flush();
    assert.equal(button.disabled, true);
    await answer(page, reply, held());
    assert.equal(button.disabled, false);
  };
  year.value = '2024';
  for (const [reply, message] of [[{ status: 500, json: { error: 'Databasen svarar inte.' } }, 'Databasen svarar inte.'], [REJECTED, GENERAL_ERROR], [{ status: 200 }, GENERAL_ERROR]]) {
    await click(reply);
    assert.deepEqual([text(page, 'account-csv-error'), text(page, 'account-export-error')], [message, '']);
  }
  assert.equal(files.length, 0);
  const file = new Blob(['Månad;Datum']);
  await click({ status: 200, blob: file });
  year.value = '2026';
  await click({ status: 200, blob: file });
  assert.equal(files.length, 2);
  assert.deepEqual(page.dom.klick.map(({ href, download }) => [href, download]), [['blob:csv', 'hemochekonomi-poster-2024.csv'], ['blob:csv', 'hemochekonomi-poster-2026.csv']]);
  assert.deepEqual(page.to('GET', '/api/mig/poster/').map(({ url, headers }) => [url, headers['X-Account']]), [
    ...Array(4).fill(['/api/mig/poster/2024/csv', NILS_ID]), ['/api/mig/poster/2026/csv', NILS_ID]
  ]);
  assert.equal(text(page, 'account-csv-error'), '');

  // Kontot byts medan filen hämtas: filen hör till det förra kontot och sparas inte.
  year.value = '2023';
  button.utlos('click');
  await flush();
  const [late] = page.to('GET', '/api/mig/poster/2023');
  Object.assign(page.state, { account: BERIT, id: BERIT_ID });
  globalThis.window.utlos('pageshow', { persisted: true });
  await flush();
  await answer(page, { status: 200, blob: new Blob(['Annas']) }, late);
  assert.deepEqual([files.length, year.value], [2, '2026']);
});

test('(FK2) omtaget efter ett 401 bär kontot från det första försöket', async (t) => {
  const page = await openHolding(t, MONTH);
  nextMonth(page);
  await flush();
  changeEmail(page);
  await flush();
  const [first] = page.to('GET', MONTH);
  await answer(page, UNAUTHORIZED, first);
  Object.assign(page.state, { account: BERIT, id: BERIT_ID });
  await answer(page, FLOWS.email.done);
  const [, second] = page.to('GET', MONTH);
  assert.equal(second.headers['X-Account'], NILS_ID);
  page.state.route = undefined;
  await answer(page, OTHER_ACCOUNT, second);
  assert.deepEqual([text(page, 'user-email'), text(page, 'month-error')], [BERIT, SWITCHED]);
});

// ---------------------------------------------------------------------------
// (AS1) ett avbrutet svar
// ---------------------------------------------------------------------------

const USED_CODE = Object.freeze({ status: 410, json: { error: GONE } });
const OTHER_NOW = `Du är nu inloggad som ${BERIT}. Vi vet inte om ändringen av det förra kontot gjordes.`;
const FINALS = Object.freeze({
  radering: {
    send: (page) => { page.fill(FLOWS.delete.codes); page.submit(FLOWS.delete); }, flow: 'delete', error: 'delete-error', focus: 'delete-code',
    kept: FLOWS.delete.kept,
    gone: `Du är inte inloggad längre. Kontot kan vara borttaget. Går det att logga in med ${NILS} finns det kvar.`,
    unknown: 'Anslutningen bröts, så vi vet inte om kontot togs bort. Kontrollera anslutningen och ladda om sidan.'
  },
  byte: {
    send: (page) => { page.fill(FLOWS.email.codes); page.submit(FLOWS.email); }, flow: 'email', error: 'email-error', focus: 'email-old-code',
    kept: FLOWS.email.kept,
    gone: `Du är inte inloggad längre. Adressen kan vara bytt. Logga in med ${NEW}, eller med ${NILS} om det inte går.`,
    unknown: 'Anslutningen bröts, så vi vet inte om adressen byttes. Kontrollera anslutningen och ladda om sidan.'
  },
  'logga ut överallt': {
    send: (page) => page.dom.falt('logout-all').utlos('click'), flow: 'delete', error: 'logout-all-error', focus: 'logout-all',
    kept: LOGOUT_KEPT,
    gone: 'Du är inte inloggad här längre. Vi vet inte om de andra enheterna loggades ut. Logga in och klicka på knappen igen om du är osäker.',
    unknown: 'Anslutningen bröts, så vi vet inte om du loggades ut. Kontrollera anslutningen och ladda om sidan.'
  }
});
const BROKEN = Object.freeze({ avvisat: REJECTED, 500: { status: 500, json: { error: 'Serverns text.' } }, '503 med HTML': { status: 503 }, 401: { status: 401, json: { error: 'Du är inte inloggad.' } } });

for (const [name, final] of Object.entries(FINALS)) {
  const broken = name === 'byte' ? { ...BROKEN, '200 utan läsbar kropp': { status: 200 }, '200 utan adress': { status: 200, json: {} } } : BROKEN;
  const values = name === 'logga ut överallt' ? {} : FLOWS[final.flow].codes;
  // Sidan där anropet är skickat och svaret bortkommet, medan frågan om kontot väntar.
  const interrupt = async (t, reply) => {
    const page = await open(t, { storage: stored(FLOWS[final.flow].pending) });
    final.send(page);
    await flush();
    const asked = page.asked();
    page.state.me = () => null;
    await answer(page, reply);
    assert.equal(page.asked(), asked + 1, 'sidan frågade inte om kontot');
    const question = page.to('GET', '/api/mig').at(-1);
    assert.deepEqual(question.headers, {});
    // Inget är sagt än, och inget annat går att skicka.
    assert.deepEqual(picture(page), { ...STEP[final.flow], values, disabled: BUTTONS });
    page.state.me = undefined;
    return { page, question };
  };

  test(`(AS1) ${name}: är kontot kvar står det i felraden, och steget och fälten är kvar`, async (t) => {
    for (const [what, reply] of Object.entries(broken)) {
      await t.test(what, async (t2) => {
        const { page, question } = await interrupt(t2, reply);
        await answer(page, { status: 200, json: { email: NILS, id: NILS_ID } }, question);
        assert.deepEqual(picture(page), { ...STEP[final.flow], values, errors: { [final.error]: final.kept } });
        assert.deepEqual(lastFocus(page), [final.focus, false]);
        assert.deepEqual(pendingIn(page.storage), FLOWS[final.flow].pending);
      });
    }
  });

  test(`(AS1) ${name}: 401 ger inloggningsvyn utan att påstå vad som hände`, async (t) => {
    for (const [what, reply] of Object.entries(broken)) {
      await t.test(what, async (t2) => {
        const { page, question } = await interrupt(t2, reply);
        await answer(page, UNAUTHORIZED, question);
        assert.deepEqual([visibleView(page), text(page, 'login-note')], [['login-view'], final.gone]);
        assert.deepEqual(lastFocus(page), ['login-email', false]);
        assert.equal(pendingIn(page.storage), null);
        assert.deepEqual(picture(page), START);
      });
    }
  });

  test(`(AS1) ${name}: ett annat konto visas med sin egen text`, async (t) => {
    const { page, question } = await interrupt(t, REJECTED);
    Object.assign(page.state, { account: BERIT, id: BERIT_ID });
    await answer(page, { status: 200, json: { email: BERIT, id: BERIT_ID } }, question);
    assert.deepEqual([visibleView(page), text(page, 'user-email'), text(page, 'month-error')], [['month-view'], BERIT, OTHER_NOW]);
    assert.equal(pendingIn(page.storage), null);
    assert.equal(allTexts(page.dom).includes(NILS), false);
  });

  test(`(AS1) ${name}: ett 401 när webbläsaren skickat om anropet, också när Mitt konto har öppnats igen eller en hämtning väntar`, async (t) => {
    for (const reopened of [false, true]) {
      await t.test(String(reopened), async (t2) => {
        const page = await openHolding(t2, MONTH, { storage: stored(FLOWS[final.flow].pending) });
        nextMonth(page);
        page.dom.falt('show-account').utlos('click');
        await flush();
        final.send(page);
        await flush();
        const call = page.calls().at(-1);
        const sentCalls = page.calls().length;
        await answer(page, UNAUTHORIZED, page.to('GET', MONTH)[0]);
        if (reopened) {
          page.dom.falt('show-account').utlos('click');
        }
        page.state.me = () => null;
        await answer(page, UNAUTHORIZED, call);
        assert.deepEqual([page.asked(), visibleView(page), page.to('GET', MONTH).length], [2, ['account-view'], 1]);
        await answer(page, UNAUTHORIZED, page.to('GET', '/api/mig').at(-1));
        assert.deepEqual([visibleView(page), text(page, 'login-note')], [['login-view'], final.gone]);
        assert.deepEqual([page.to('GET', MONTH).length, page.calls().length], [1, sentCalls]);
      });
    }
  });

  test(`(AS1) ${name}: går frågan inte heller fram säger sidan att den inte vet`, async (t) => {
    for (const [what, reply] of Object.entries({
      avvisad: REJECTED, 500: { status: 500, json: { error: 'x', email: NILS, id: NILS_ID } }, '200 utan läsbar kropp': { status: 200 }, '200 utan id': { status: 200, json: { email: NILS } }
    })) {
      await t.test(what, async (t2) => {
        const { page, question } = await interrupt(t2, REJECTED);
        await answer(page, reply, question);
        assert.deepEqual(picture(page), { ...STEP[final.flow], values, errors: { [final.error]: final.unknown } });
        assert.deepEqual(lastFocus(page), [final.focus, false]);
        assert.deepEqual(pendingIn(page.storage), FLOWS[final.flow].pending);
      });
    }
  });

  test(`(AS1) ${name}: byts kontot medan frågan väntar skrivs inget`, async (t) => {
    for (const reply of [UNAUTHORIZED, { status: 200, json: { email: NILS, id: NILS_ID } }, REJECTED]) {
      await t.test(String(reply.status), async (t2) => {
        const { page, question } = await interrupt(t2, REJECTED);
        Object.assign(page.state, { account: BERIT, id: BERIT_ID });
        globalThis.window.utlos('pageshow', { persisted: true });
        await flush();
        await answer(page, reply, question);
        assert.deepEqual([visibleView(page), text(page, 'user-email'), text(page, 'month-error'), text(page, 'login-note')], [['month-view'], BERIT, '', '']);
        assert.deepEqual(picture(page), START);
      });
    }
  });

  test(`(AS1) ${name}: har Mitt konto öppnats igen skrivs ingen text i kortet`, async (t) => {
    const { page, question } = await interrupt(t, REJECTED);
    page.dom.falt('show-account').utlos('click');
    await answer(page, { status: 200, json: { email: NILS, id: NILS_ID } }, question);
    assert.deepEqual(picture(page), STEP[final.flow]);
    assert.deepEqual(lastFocus(page)[0], 'back-from-account');
  });
}

test('(AS1) är adressen bytt fast svaret kom bort visas det som efter ett 200', async (t) => {
  for (const [reopened, reply] of [false, true].flatMap((value) => [REJECTED, UNAUTHORIZED, USED_CODE].map((lost) => [value, lost]))) {
    await t.test(`${reply.status ?? 'avvisat'}, ${reopened}`, async (t2) => {
      const page = await open(t2, { storage: stored(FLOWS.email.pending) });
      changeEmail(page);
      await flush();
      page.state.account = NEW;
      if (reopened) {
        page.dom.falt('show-account').utlos('click');
      }
      await answer(page, reply);
      assert.deepEqual(picture(page), { ...START, notes: [EMAIL_NOTE, '', reopened ? '' : EMAIL_CHANGED] });
      assert.deepEqual([text(page, 'user-email'), text(page, 'account-email')], [NEW, NEW]);
      // Mitt konto öppnades igen medan knapparna var avslagna; då flyttas fokus inte.
      assert.deepEqual(lastFocus(page), reopened ? ['back-from-account', true] : ['email-status', false]);
      assert.equal(pendingIn(page.storage), null);
    });
  }
});

test('(AS1) 410 på bytet: utan en ny adress i svaret står serverns text i steg 1', async (t) => {
  for (const [name, reply] of [['samma adress', { status: 200, json: { email: NILS, id: NILS_ID } }], ['500', { status: 500 }], ['avvisad', REJECTED]]) {
    for (const reopened of [false, true]) {
      await t.test(`${name}, ${reopened}`, async (t2) => {
        const page = await open(t2, { storage: stored(FLOWS.email.pending) });
        page.state.me = () => null;
        await confirm(page, FLOWS.email, USED_CODE);
        assert.deepEqual(picture(page), { ...EMAIL_STEP, values: FLOWS.email.codes, disabled: BUTTONS });
        if (reopened) {
          page.dom.falt('show-account').utlos('click');
        }
        await answer(page, reply, page.to('GET', '/api/mig').at(-1));
        assert.deepEqual(picture(page), reopened ? EMAIL_STEP : { ...START, errors: { 'email-error': GONE } });
      });
    }
  }
});

test('(AS1) 410 på bytet: ett annat konto och ett 401 på frågan följer tabellen', async (t) => {
  for (const [name, reply, view, note, error] of [
    ['annat konto', { status: 200, json: { email: BERIT, id: BERIT_ID } }, 'month-view', '', OTHER_NOW],
    ['401', UNAUTHORIZED, 'login-view', FINALS.byte.gone, '']
  ]) {
    await t.test(name, async (t2) => {
      const page = await open(t2, { storage: stored(FLOWS.email.pending) });
      page.state.me = () => null;
      await confirm(page, FLOWS.email, USED_CODE);
      const question = page.to('GET', '/api/mig').at(-1);
      Object.assign(page.state, { account: BERIT, id: BERIT_ID, me: undefined });
      await answer(page, reply, question);
      assert.deepEqual([visibleView(page), text(page, 'login-note'), text(page, 'month-error')], [[view], note, error]);
    });
  }
});

test('(AS1) 410 på raderingen och 401 på en begäran om kod frågar inget', async (t) => {
  await t.test('410 på raderingen', async (t2) => {
    const page = await open(t2, { storage: stored(FLOWS.delete.pending) });
    await confirm(page, FLOWS.delete, USED_CODE);
    assert.equal(page.asked(), 1);
    assert.deepEqual(picture(page), { ...START, errors: { 'delete-error': GONE } });
  });
  for (const flow of Object.values(FLOWS)) {
    await t.test(flow.form, async (t2) => {
      const page = await open(t2);
      await ask(page, flow, UNAUTHORIZED);
      assert.deepEqual([page.asked(), visibleView(page), text(page, 'login-note')], [1, ['login-view'], '']);
    });
  }
});

test('(AS1) en avvisad begäran om kod frågar inget', async (t) => {
  for (const flow of Object.values(FLOWS)) {
    await t.test(flow.form, async (t2) => {
      const page = await open(t2);
      await ask(page, flow, REJECTED);
      assert.equal(page.asked(), 1);
      assert.equal(text(page, flow.error), 'Anslutningen bröts. Har du fått ett mejl gäller koden i det inte. Försök igen.');
    });
  }
});

// ---------------------------------------------------------------------------
// (TS1) steget efter ett 401, och (AV1) felradens plats
// ---------------------------------------------------------------------------

test('(TS1) ett 401 tar bort det sparade steget, i varje vy och när sidan öppnas', async (t) => {
  const views = {
    månaden: (page) => page.dom.falt('month-next').utlos('click'),
    översikten: (page) => page.dom.falt('show-overview').utlos('click'),
    räkna: (page) => { fillSaving(page); submitSaving(page); },
    inställningar: async (page) => {
      page.dom.falt('show-settings').utlos('click');
      await flush();
      page.dom.falt('category-groups').attlingar().find(({ className }) => className === 'category-toggle').utlos('click');
    },
    'mitt konto': (page) => {
      page.dom.falt('show-account').utlos('click');
      page.dom.falt('account-export').utlos('click');
    }
  };
  for (const [name, send] of Object.entries(views)) {
    await t.test(name, async (t2) => {
      const page = await open(t2, { storage: stored(FLOWS.email.pending), view: false });
      page.state.route = (call) => (call.url === '/api/mig/export' || !call.url.startsWith('/api/mig') ? UNAUTHORIZED : undefined);
      await send(page);
      await flush();
      assert.deepEqual(visibleView(page), ['login-view']);
      assert.equal(pendingIn(page.storage), null);
    });
  }
  await t.test('när sidan öppnas', async (t2) => {
    const page = await open(t2, { storage: stored(FLOWS.email.pending), view: false, me: () => UNAUTHORIZED });
    assert.deepEqual([visibleView(page), pendingIn(page.storage)], [['login-view'], null]);
  });
  await t.test('inte när frågan misslyckas', async (t2) => {
    const page = await open(t2, { storage: stored(FLOWS.email.pending), view: false, me: () => REJECTED });
    assert.deepEqual([visibleView(page), pendingIn(page.storage)], [['login-view'], FLOWS.email.pending]);
  });
});

test('(TS1) bakåtknappen behåller steget för samma konto', async (t) => {
  const page = await open(t, { storage: stored(FLOWS.email.pending), view: false });
  globalThis.window.utlos('pageshow', { persisted: true });
  await flush();
  page.dom.falt('show-account').utlos('click');
  assert.deepEqual(picture(page), EMAIL_STEP);
});

test('(AV1) kortets felrad står efter knapparna i alla fyra korten', () => {
  const html = accountViewHtml();
  for (const [button, error] of [['email-restart', 'email-error'], ['logout-all', 'logout-all-error'], ['account-csv', 'account-export-error'], ['account-csv', 'account-csv-error'], ['delete-restart', 'delete-error']]) {
    const between = html.slice(html.indexOf(`id="${button}"`), html.indexOf(`id="${error}"`));
    assert.equal(between.length > 0 && !between.includes('<h3>'), true, error);
    assert.equal(html.slice(html.indexOf(`id="${error}"`)).split('</div>')[0].includes('<button'), false, error);
  }
});
