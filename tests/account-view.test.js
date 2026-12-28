import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { accountViewHtml, createDom, createFetch, createSessionStorage, flush, loadApp } from './helpers/dom.js';

// Mitt konto (ARKITEKTUR.md, "Etapp 1", "Mitt konto"), (MK1)-(MK4). Kontobytet, (MK5), prövas i app.test.js.
const TODAY = '2026-12-28';
const KEY = 'hemochekonomi_konto';
const NILS = 'nils@example.se';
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
const ERRORS = Object.freeze(['email-new-error', 'email-old-code-error', 'email-new-code-error', 'email-error', 'logout-all-error', 'delete-error']);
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
    pending: { account: NILS, purpose: 'delete', token: 'token-1', newEmail: null, uncertain: false }
  })
});
const LOG_OUT_ALL = Object.freeze(['POST', '/api/mig/logga-ut-alla', {}]);

function stored(pending) {
  return createSessionStorage({ [KEY]: typeof pending === 'string' ? pending : JSON.stringify(pending) });
}

function pendingIn(storage) {
  return storage.varden.has(KEY) ? JSON.parse(storage.varden.get(KEY)) : null;
}

// Sidan inloggad som account. Varje anrop i Mitt konto hålls, så att testet svarar på det.
async function open(t, { storage = createSessionStorage(), account = NILS, view = true } = {}) {
  const dom = createDom();
  const state = { account };
  const { fetch, anrop } = createFetch((call) => {
    if (call.url === '/api/mig' && call.method === 'GET') {
      return { status: 200, json: { email: state.account } };
    }
    if (call.url.startsWith('/api/mig')) {
      return null;
    }
    if (call.url.startsWith('/api/auth/')) {
      return { status: 204 };
    }
    if (call.url.startsWith('/api/manad/')) {
      return { status: 200, json: { items: [], totals: { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 }, budgets: [] } };
    }
    return { status: 500, json: {} };
  });
  await loadApp(t, { document: dom.document, fetch, idag: TODAY, sessionStorage: storage });
  await flush();
  // Vart fokus gick, och om någon av knapparna då var avslagen.
  const focus = [];
  for (const id of dom.ids) {
    dom.falt(id).focus = () => focus.push([id, BUTTONS.some((button) => dom.falt(button).disabled)]);
  }
  const page = {
    dom, storage, state, focus,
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
            <p class="form-error" id="email-error" role="alert"></p>
            <button type="submit" class="primary" id="email-submit">Skicka koder</button>
            <button type="button" class="secondary" id="email-restart" hidden>Börja om</button>
          </form>
          <p class="lead" id="email-status" role="status" tabindex="-1"></p>
          <p class="field-hint">Kommer du inte åt din nuvarande e-post? Skriv till info@hemochekonomi.se.</p>
        </div>

        <div class="card">
          <h3>Inloggade enheter</h3>
          <p class="lead">Loggar ut dig i alla webbläsare och på alla enheter, också här.</p>
          <p class="form-error" id="logout-all-error" role="alert"></p>
          <button type="button" class="secondary" id="logout-all">Logga ut från alla enheter</button>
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
            <p class="form-error" id="delete-error" role="alert"></p>
            <button type="submit" class="danger" id="delete-submit">Skicka kod</button>
            <button type="button" class="secondary" id="delete-restart" hidden>Börja om</button>
          </form>
`;

test('(MK1) uppmärkningen är ordagrant den i specen, och korten står i ordning', () => {
  const html = accountViewHtml();
  assert.equal(html.split(EMAIL_CARD).length - 1, 1, 'Byt e-postadress och Inloggade enheter');
  assert.equal(html.split(DELETE_FORM).length - 1, 1, 'Ta bort kontot');
  assert.equal(html.indexOf('Inloggad som') < html.indexOf('<h3>'), true);
  assert.deepEqual([...html.matchAll(/<h3>([^<]*)<\/h3>/g)].map(([, title]) => title), [
    'Byt e-postadress', 'Inloggade enheter', 'Dina uppgifter', 'Ta bort kontot'
  ]);
});

test('(MK1) style.css bryter långa adresser och lägger Börja om rakt under', async () => {
  const css = (await fs.readFile(new URL('../src/web/style.css', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  for (const rule of [
    '#account-email,\n#email-note,\n#email-status,\n#delete-note {\n  overflow-wrap: anywhere;\n}',
    '#account-email {\n  white-space: normal;\n}',
    '#logout-all,\n#email-restart,\n#delete-restart {\n  margin-left: 0;\n}',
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
  ['ett avvisat anrop', REJECTED, GENERAL_ERROR]
]);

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
        assert.deepEqual(picture(page), { ...STEP[name], errors, values: flow.codes });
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
    assert.deepEqual(picture(page), { ...EMAIL_STEP, errors: { 'logout-all-error': message } });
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
    const page = await open(t, { storage: storage() });
    send(page);
    await flush();
    await answer(page, { status: 401, json: { error: 'Du är inte inloggad.' } });
    assert.deepEqual(visibleView(page), ['login-view']);
    assert.deepEqual(picture(page), START);
    assert.equal(page.dom.falt('login-note').textContent, '');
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
          page.state.account = 'berit@example.se';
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
