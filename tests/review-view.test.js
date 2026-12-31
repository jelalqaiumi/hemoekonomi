import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { accountViewHtml, createDom, createFetch, flush, loadApp } from './helpers/dom.js';

// (RV1)-(RV4) ARKITEKTUR.md, "Recensioner", "Appen": kontots egen recension och ägarens lista.

const TODAY = '2026-12-31';
const REVIEW = '/api/recension';
const LIST = '/api/recensioner';
const GENERAL_ERROR = 'Det gick inte att nå appens server. Försök igen.';
const CHANGED = 'Recensionen har ändrats eller tagits bort. Listan är hämtad på nytt.';
const WAITING = 'Recensionen väntar på att godkännas. Den visas inte än.';
const APPROVED = 'Recensionen är godkänd. Startsidan visar de tolv senast godkända.';
const DENIED = 'Recensionen godkändes inte och visas inte. Du kan ändra den och spara igen.';
const QUESTION = 'Ta bort din recension? Den försvinner från startsidan.';
const REJECTED = new TypeError('Failed to fetch');

const ok = (json) => ({ status: 200, json });
const failed = (status, error) => ({ status, json: { error } });
const review = (changes) => ({ stars: 4, name: 'Anna', body: 'Enkel att använda', status: 'waiting', updatedAt: '2026-12-30T10:00:00.000Z', ...changes });
const own = (changes) => ok({ review: review(changes) });
const NONE = ok({ review: null });
const listed = (id, status, changes) => ({ ...review(changes), id, status });
const list = (...reviews) => ok({ waiting: reviews.filter(({ status }) => status === 'waiting').length, reviews });
const NILS = ok({ email: 'nils@example.se', id: 'konto-nils' });
const OWNER = ok({ email: 'agaren@example.se', id: 'konto-agaren', reviewOwner: true });

// Sidan inloggad. Ett svar som är null hålls tills page.answer() ger det.
async function open(t, { me = NILS, mine = NONE, listing = list(), view = 'show-account' } = {}) {
  const dom = createDom();
  const state = { me, mine, listing, reply: null };
  const { fetch, anrop, recensionsanrop: calls } = createFetch((call) => {
    if (call.url === '/api/mig') {
      return state.me;
    }
    if (call.url.startsWith('/api/auth/')) {
      return { status: 204 };
    }
    if (call.url.startsWith('/api/manad/')) {
      return ok({ items: [], totals: { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 }, budgets: [] });
    }
    return ok({ bills: [], reminders: [], goals: [], months: [], rows: [], largest: null });
  }, { recension: ({ method, url }) => (method !== 'GET' ? state.reply : url === REVIEW ? state.mine : state.listing) });
  await loadApp(t, { document: dom.document, window: dom.window, fetch, idag: TODAY });
  await flush();
  const field = (id) => dom.falt(`review-${id}`);
  const page = {
    dom, state, anrop, field,
    calls: () => calls.map(({ method, url, body }) => [method, url, ...(body === undefined ? [] : [JSON.parse(body)])]),
    held: (method, url) => calls.filter((call) => call.svara !== null && call.method === method && call.url === url),
    // Som i webbläsaren får knappen man trycker på fokus.
    async press(button, event) {
      button.focus();
      button.utlos('click', event);
      await flush();
    },
    click: (id) => page.press(dom.falt(id)),
    async submit() {
      field('submit').focus();
      field('form').utlos('submit', { preventDefault() {} });
      await flush();
    },
    write(stars, name, body) {
      field('stars').value = stars;
      field('name').value = name;
      field('body').value = body;
    },
    async reopen() {
      await page.click('back-from-account');
      await page.click('show-account');
    },
    async logIn(answer) {
      await page.click('log-out');
      state.me = answer;
      dom.falt('login-form').utlos('submit', { preventDefault() {} });
      await flush();
    },
    form: () => ['stars', 'name', 'body'].map((id) => field(id).value),
    errors: () => [field('error').textContent, ...['stars', 'name', 'body'].map((id) => dom.falt(`error-review-${id}`).textContent)],
    status: () => (field('status').hidden ? null : field('status').textContent),
    focus: () => dom.document.activeElement.id,
    confirm: () => page.press(field('question').children[1]),
    rows: (status) => field(`admin-${status}`).children,
    // En rads texter, och knapparnas text och tillgängliga namn.
    row: (node) => node.children.map((child) => (child.tagName === 'button' ? [child.textContent, child.getAttribute('aria-label')] : child.textContent)),
    button: (label) => ['waiting', 'approved', 'denied'].flatMap((status) => page.rows(status)).flatMap(({ children }) => children)
      .find((child) => child.tagName === 'button' && child.getAttribute('aria-label') === label)
  };
  if (view !== null) {
    await page.click(view);
  }
  return page;
}

async function answer(call, given) {
  if (given instanceof Error) {
    call.kasta(given);
  } else {
    call.svara(given);
  }
  await flush();
}

const PARTS = Object.freeze(['card', 'intro', 'status', 'form', 'own', 'remove', 'question', 'retry', 'admin-card', 'admin-lists', 'waiting']);
const visible = (page) => PARTS.filter((id) => !page.field(id).hidden);
const isBusy = (page) => ['submit', 'remove'].map((id) => page.field(id).disabled);

test('(RV1) texterna och ordningen i korten är specens', () => {
  const html = accountViewHtml().replace(/\s*\n\s*/g, '\n');
  const parts = [
    '<button type="button" class="secondary" id="partner-retry" hidden>Försök igen</button>\n</div>\n<div class="card" id="review-card" hidden>\n<h3 id="review-title" tabindex="-1">Din recension</h3>',
    '>Berätta vad du tycker om appen. Beröm och kritik är lika välkomna.</p>',
    '<label for="review-stars">Stjärnor</label>',
    '<option value="">Välj</option>\n<option value="5">5 stjärnor</option>\n<option value="4">4 stjärnor</option>\n<option value="3">3 stjärnor</option>\n<option value="2">2 stjärnor</option>\n<option value="1">1 stjärna</option>',
    '<label for="review-name">Namn som visas</label>',
    '>Till exempel ditt förnamn. Högst 30 tecken.</p>',
    '<label for="review-body">Recension</label>',
    '>10 till 80 tecken, utan länkar.</p>',
    '<p class="field-hint">När vi har godkänt recensionen visas stjärnorna, namnet och texten öppet på startsidan. Din e-postadress visas aldrig. Ändrar du en godkänd recension döljs den tills vi har godkänt den igen.</p>',
    '<a href="/villkor#recensioner" target="_blank" rel="noopener">Så väljer vi recensioner (öppnas i ny flik)</a>',
    '<button type="submit" class="primary" id="review-submit">Spara recensionen</button>',
    '<p class="lead">Den här recensionen skrev du själv. Den visas inte, eftersom du godkänner recensionerna.</p>',
    'id="review-remove" hidden>Ta bort recensionen</button>',
    'id="review-error" role="alert"',
    'id="review-retry" hidden>Försök igen</button>',
    '<div class="card" id="review-admin-card" hidden>\n<h3 id="review-admin-title" tabindex="-1">Recensioner att granska</h3>',
    '<p class="lead">Godkänn både positiva och kritiska recensioner. Neka bara det som är kränkande, handlar om någon annan, är reklam eller inte handlar om appen.</p>',
    'id="review-admin-error" role="alert"',
    '<h4>Väntar</h4>\n<ul class="review-list" id="review-admin-waiting">',
    '<h4>Godkända</h4>\n<ul class="review-list" id="review-admin-approved">',
    '<h4>Nekade</h4>\n<ul class="review-list" id="review-admin-denied">',
    '<h3>Dina uppgifter</h3>'
  ];
  const places = parts.map((part) => {
    assert.equal(html.split(part).length, 2, part);
    return html.indexOf(part);
  });
  assert.deepEqual([...places].sort((a, b) => a - b), places);
});

test('(RV1) ingressen syns under hämtningen, och varje läge har sin text', async (t) => {
  const page = await open(t, { mine: null });
  assert.deepEqual([visible(page), page.calls()], [['card', 'intro'], [['GET', REVIEW]]]);
  await answer(page.held('GET', REVIEW)[0], NONE);
  assert.deepEqual([visible(page), page.status(), page.form()], [['card', 'intro', 'form'], null, ['', '', '']]);
  for (const [status, text] of [['waiting', WAITING], ['approved', APPROVED], ['denied', DENIED]]) {
    page.state.mine = own({ status });
    await page.reopen();
    assert.deepEqual([visible(page), page.status(), page.form()], [['card', 'intro', 'status', 'form', 'remove'], text, ['4', 'Anna', 'Enkel att använda']]);
  }
  for (const [given, text] of [[failed(500, 'Uppgifterna kunde inte läsas.'), 'Uppgifterna kunde inte läsas.'], [REJECTED, GENERAL_ERROR], [ok({}), GENERAL_ERROR]]) {
    page.state.mine = given;
    await page.reopen();
    assert.deepEqual([visible(page), page.errors()[0]], [['card', 'intro', 'retry'], text]);
  }
  page.state.mine = own();
  await page.click('review-retry');
  assert.deepEqual([visible(page), page.errors()[0], page.focus()], [['card', 'intro', 'status', 'form', 'remove'], '', 'review-title']);
});

test('(RV1) Spara: fältfel, 500, avvisat anrop och 200, med ett anrop vid dubbelklick', async (t) => {
  const page = await open(t);
  await page.submit();
  assert.deepEqual([page.calls().at(-1), isBusy(page)], [['PUT', REVIEW, { stars: '', name: '', body: '' }], [true, true]]);
  await page.submit();
  assert.equal(page.calls().length, 2, 'ett dubbelklick skickar två');
  const fieldErrors = [{ field: 'stars', message: 'Fel stjärnor' }, { field: 'name', message: 'Fel namn' }, { field: 'body', message: 'Fel text' }];
  await answer(page.held('PUT', REVIEW)[0], { status: 400, json: { error: 'Fel stjärnor', fieldErrors } });
  assert.deepEqual([page.errors(), page.focus(), isBusy(page)], [['', 'Fel stjärnor', 'Fel namn', 'Fel text'], 'review-stars', [false, false]]);

  page.write('5', ' Anna ', 'Enkel att använda');
  await page.submit();
  assert.deepEqual(page.errors(), ['', '', '', '']);
  await answer(page.held('PUT', REVIEW)[1], { status: 400, json: { error: 'Fel namn', fieldErrors: fieldErrors.slice(1, 2) } });
  assert.deepEqual([page.errors(), page.focus()], [['', '', 'Fel namn', ''], 'review-name']);
  for (const [index, given, text] of [[2, failed(500, 'Uppgifterna kunde inte sparas.'), 'Uppgifterna kunde inte sparas.'], [3, REJECTED, GENERAL_ERROR]]) {
    await page.submit();
    await answer(page.held('PUT', REVIEW)[index], given);
    assert.deepEqual([page.errors(), page.form(), page.focus(), page.status()], [[text, '', '', ''], ['5', ' Anna ', 'Enkel att använda'], 'review-submit', null]);
  }
  await page.submit();
  await answer(page.held('PUT', REVIEW)[4], own({ stars: 5 }));
  assert.deepEqual([page.errors(), page.form(), page.focus(), page.status(), visible(page)], [
    ['', '', '', ''], ['5', 'Anna', 'Enkel att använda'], 'review-status', WAITING, ['card', 'intro', 'status', 'form', 'remove']
  ]);
});

test('(RV1) Ta bort frågar först, och både 204 och 404 räknas som gjort', async (t) => {
  for (const given of [{ status: 204 }, failed(404, 'Recensionen finns inte.')]) {
    await t.test(String(given.status), async (t2) => {
      const page = await open(t2, { mine: own() });
      await page.click('review-remove');
      const question = page.field('question');
      assert.deepEqual(question.children.map(({ textContent }) => textContent), [QUESTION, 'Ta bort', 'Avbryt']);
      assert.equal(page.dom.document.activeElement.textContent, 'Avbryt');
      await page.press(question.children[2]);
      assert.deepEqual([question.hidden, page.focus(), page.calls().length], [true, 'review-remove', 1]);

      await page.click('review-remove');
      await page.confirm();
      assert.deepEqual([question.hidden, page.calls().at(-1), isBusy(page)], [true, ['DELETE', REVIEW], [true, true]]);
      await answer(page.held('DELETE', REVIEW)[0], given);
      assert.deepEqual([visible(page), page.status(), page.form(), page.errors()[0], page.focus()], [['card', 'intro', 'form'], null, ['', '', ''], '', 'review-title']);
    });
  }
  await t.test('500', async (t2) => {
    const page = await open(t2, { mine: own() });
    await page.click('review-remove');
    await page.confirm();
    await answer(page.held('DELETE', REVIEW)[0], failed(500, 'Uppgifterna kunde inte sparas.'));
    assert.deepEqual([page.status(), page.form()[1], page.errors()[0], page.focus()], [WAITING, 'Anna', 'Uppgifterna kunde inte sparas.', 'review-remove']);
  });
});

test('(RV2) det som skrivs medan svaret väntar står kvar, och fokus flyttas inte från den som gått vidare', async (t) => {
  const page = await open(t);
  page.write('5', 'Anna  B', 'Enkel att använda');
  await page.submit();
  page.dom.window.utlos('keydown');
  page.field('body').focus();
  page.field('body').value = 'Något helt annat';
  await answer(page.held('PUT', REVIEW)[0], own({ stars: 5, name: 'Anna B' }));
  assert.deepEqual([page.form(), page.status(), page.focus()], [['5', 'Anna B', 'Något helt annat'], WAITING, 'review-body']);

  await page.click('review-remove');
  await page.confirm();
  page.field('name').value = 'Nytt namn';
  await answer(page.held('DELETE', REVIEW)[0], { status: 204 });
  assert.deepEqual(page.form(), ['', 'Nytt namn', '']);
});

test('(RV2) ett svar till en stängd och öppnad vy skrivs inte, men en ändring hämtas om utan att skriva över', async (t) => {
  const page = await open(t, { mine: null });
  await page.reopen();
  const [first, second] = page.held('GET', REVIEW);
  await answer(first, own({ name: 'Gammalt' }));
  assert.deepEqual([visible(page), page.form()], [['card', 'intro'], ['', '', '']]);
  await answer(second, NONE);

  page.write('5', 'Första', 'Den första texten');
  await page.submit();
  await page.reopen();
  await answer(page.held('GET', REVIEW)[2], NONE);
  page.field('name').value = 'Pågående';
  await answer(page.held('PUT', REVIEW)[0], own({ name: 'Första' }));
  assert.deepEqual([page.form(), page.status(), page.held('GET', REVIEW).length], [['', 'Pågående', ''], null, 4]);
  await answer(page.held('GET', REVIEW)[3], own({ name: 'Första', body: 'Den första texten' }));
  assert.deepEqual([page.form(), page.status()], [['4', 'Pågående', 'Den första texten'], WAITING]);
});

test('(RV2) ett äldre svar på hämtningen skrivs inte över ett nyare, och inte över en sparning', async (t) => {
  const start = async (t2, answerSecond) => {
    const page = await open(t2);
    page.write('5', 'Första', 'Den första texten');
    await page.submit();
    page.state.mine = null;
    await page.reopen();
    if (answerSecond) {
      await answer(page.held('GET', REVIEW)[0], NONE);
    }
    await answer(page.held('PUT', REVIEW)[0], own({ name: 'Första' }));
    return page;
  };
  await t.test('två hämtningar', async (t2) => {
    const page = await start(t2, false);
    const [older, newer] = page.held('GET', REVIEW);
    await answer(newer, own({ status: 'approved' }));
    await answer(older, NONE);
    assert.deepEqual([page.status(), page.form()[1]], [APPROVED, 'Anna']);
  });
  await t.test('en sparning efter hämtningen', async (t2) => {
    const page = await start(t2, true);
    page.write('1', 'Andra', 'Den andra texten');
    await page.submit();
    await answer(page.held('PUT', REVIEW)[1], own({ stars: 1, name: 'Andra', body: 'Den andra texten' }));
    await answer(page.held('GET', REVIEW)[1], own({ stars: 5, name: 'Första', status: 'denied' }));
    assert.deepEqual([page.status(), page.form()], [WAITING, ['1', 'Andra', 'Den andra texten']]);
  });
});

test('(RV2) konto A:s svar skrivs inte hos konto B, också när kroppen dröjer, och ger inget anrop', async (t) => {
  for (const [name, given] of [['svaret', undefined], ['kroppen', null]]) {
    await t.test(name, async (t2) => {
      const page = await open(t2, { mine: own() });
      await page.submit();
      const call = page.held('PUT', REVIEW)[0];
      let giveBody;
      if (given === null) {
        await answer(call, { status: 200, json: new Promise((resolve) => { giveBody = resolve; }) });
      }
      await page.logIn(ok({ email: 'berit@example.se', id: 'konto-berit' }));
      assert.deepEqual(page.form(), ['', '', '']);
      page.state.mine = NONE;
      await page.click('show-account');
      const before = page.calls().length;
      if (given === null) {
        giveBody({ review: review({ name: 'Annas svar' }) });
        await flush();
      } else {
        await answer(call, own({ name: 'Annas svar' }));
      }
      assert.deepEqual([page.form(), page.status(), page.calls().length], [['', '', ''], null, before]);
    });
  }
  await t.test('ett sent 401 loggar inte ut konto B', async (t2) => {
    const page = await open(t2, { mine: null });
    const [call] = page.held('GET', REVIEW);
    await page.logIn(ok({ email: 'berit@example.se', id: 'konto-berit' }));
    await answer(call, failed(401, 'Logga in.'));
    assert.equal(page.dom.falt('month-view').hidden, false);
  });
});

test('(RV2) ett fel som kommer när vyn är stängd står i månaden', async (t) => {
  const page = await open(t, { me: OWNER, listing: list(listed('r1', 'waiting', { name: 'Siv' })) });
  await page.press(page.button('Neka recension 1 av Siv'));
  await page.click('back-from-account');
  await answer(page.held('PUT', `${LIST}/r1`)[0], failed(500, 'Uppgifterna kunde inte sparas.'));
  assert.equal(page.dom.falt('month-error').textContent, 'Recensionen av Siv: Uppgifterna kunde inte sparas.');
  assert.equal(page.focus(), 'show-account');
  await page.logIn(NILS);
  await page.click('show-account');
  await page.submit();
  await page.click('back-from-account');
  await answer(page.held('PUT', REVIEW)[0], REJECTED);
  assert.equal(page.dom.falt('month-error').textContent, `Recensionen sparades inte: ${GENERAL_ERROR}`);
});

test('(RV3) den som inte är ägare ser inget av ägarens delar och hämtar aldrig listan', async (t) => {
  for (const reviewOwner of [undefined, 'true', 1]) {
    await t.test(String(reviewOwner), async (t2) => {
      const page = await open(t2, { me: ok({ ...NILS.json, reviewOwner }), listing: list(listed('r1', 'waiting')) });
      assert.deepEqual([visible(page), page.calls()], [['card', 'intro', 'form'], [['GET', REVIEW]]]);
      assert.deepEqual(['waiting', 'approved', 'denied'].map((status) => page.rows(status).length), [0, 0, 0]);
    });
  }
});

test('(RV3) ägaren ser listorna med knapparna per lista och unika namn, och aldrig formuläret', async (t) => {
  const page = await open(t, {
    me: OWNER,
    listing: list(
      listed('r1', 'waiting', { name: 'Siv', stars: 1, body: 'Kritisk men sann' }),
      listed('r2', 'waiting', { name: 'Siv', stars: 5 }),
      listed('r3', 'approved', { name: '<b>Bo</b>', body: '<img src=x onerror=alert(1)>', updatedAt: '2026-11-02T23:59:00.000Z' }),
      listed('r4', 'denied', { name: 'Eva' })
    )
  });
  assert.deepEqual(visible(page), ['admin-card', 'admin-lists', 'waiting']);
  assert.deepEqual(page.rows('waiting').map(page.row), [
    ['1 av 5 stjärnor', 'Siv', 'Kritisk men sann', 'Skriven 2026-12-30', ['Godkänn', 'Godkänn recension 1 av Siv'], ['Neka', 'Neka recension 1 av Siv']],
    ['5 av 5 stjärnor', 'Siv', 'Enkel att använda', 'Skriven 2026-12-30', ['Godkänn', 'Godkänn recension 2 av Siv'], ['Neka', 'Neka recension 2 av Siv']]
  ]);
  assert.deepEqual(page.rows('approved').map(page.row), [
    ['4 av 5 stjärnor', '<b>Bo</b>', '<img src=x onerror=alert(1)>', 'Skriven 2026-11-02', ['Ångra', 'Ångra recension 3 av <b>Bo</b>'], ['Neka', 'Neka recension 3 av <b>Bo</b>']]
  ]);
  assert.deepEqual(page.rows('denied').map(page.row), [
    ['4 av 5 stjärnor', 'Eva', 'Enkel att använda', 'Skriven 2026-12-30', ['Ångra', 'Ångra recension 4 av Eva'], ['Godkänn', 'Godkänn recension 4 av Eva']]
  ]);
  assert.deepEqual(['waiting', 'approved', 'denied'].map((status) => page.field(`admin-${status}-empty`).textContent), ['', '', '']);
  assert.doesNotMatch(await readFile(new URL('../src/web/recension.js', import.meta.url), 'utf8'), /innerHTML|outerHTML|insertAdjacentHTML/);

  page.state.listing = list();
  await page.reopen();
  assert.deepEqual(['waiting', 'approved', 'denied'].map((status) => page.field(`admin-${status}-empty`).textContent), ['Inga.', 'Inga.', 'Inga.']);
  for (const [given, text] of [[failed(500, 'Uppgifterna kunde inte läsas.'), 'Uppgifterna kunde inte läsas.'], [REJECTED, GENERAL_ERROR], [ok({ reviews: [] }), GENERAL_ERROR]]) {
    page.state.listing = given;
    await page.reopen();
    assert.deepEqual([visible(page), page.field('admin-error').textContent], [['admin-card'], text]);
  }
});

test('(RV3) varje knapp skickar sitt val, listan hämtas på nytt och fokus går till rubriken', async (t) => {
  const reviews = [listed('r1', 'waiting', { name: 'A' }), listed('r2', 'approved', { name: 'B' }), listed('r/3', 'denied', { name: 'C' })];
  const page = await open(t, { me: OWNER, listing: list(...reviews) });
  for (const [label, path, status] of [
    ['Godkänn recension 1 av A', 'r1', 'approved'], ['Neka recension 1 av A', 'r1', 'denied'],
    ['Ångra recension 2 av B', 'r2', 'waiting'], ['Neka recension 2 av B', 'r2', 'denied'],
    ['Ångra recension 3 av C', 'r%2F3', 'waiting'], ['Godkänn recension 3 av C', 'r%2F3', 'approved']
  ]) {
    const before = page.calls().length;
    await page.press(page.button(label), { detail: 2 });
    assert.equal(page.calls().length, before, 'det andra klicket i ett dubbelklick räknas');
    await page.press(page.button(label), { detail: 1 });
    const buttons = ['waiting', 'approved', 'denied'].flatMap((list_) => page.rows(list_)).flatMap(({ children }) => children).filter(({ tagName }) => tagName === 'button');
    assert.deepEqual(buttons.map(({ disabled }) => disabled), Array(6).fill(true));
    assert.deepEqual(page.calls().at(-1), ['PUT', `${LIST}/${path}`, { status }]);
    await answer(page.held('PUT', `${LIST}/${path}`).at(-1), { status: 204 });
    assert.deepEqual([page.calls().slice(before + 1), page.focus(), page.button(label).disabled], [[['GET', LIST]], 'review-admin-title', false]);
  }
  await page.press(page.button('Neka recension 1 av A'));
  page.dom.window.utlos('pointerdown');
  await answer(page.held('PUT', `${LIST}/r1`).at(-1), { status: 204 });
  assert.notEqual(page.focus(), 'review-admin-title');
});

test('(RV3) 409 hämtar om och texten står kvar, 404 tömmer listan och 500 lämnar den', async (t) => {
  const page = await open(t, { me: OWNER, listing: list(listed('r1', 'waiting', { name: 'Siv' })) });
  const press = () => page.press(page.button('Godkänn recension 1 av Siv'));
  const last = () => page.held('PUT', `${LIST}/r1`).at(-1);
  await press();
  await answer(last(), failed(500, 'Uppgifterna kunde inte sparas.'));
  assert.deepEqual([page.field('admin-error').textContent, page.rows('waiting').length, page.dom.document.activeElement], ['Uppgifterna kunde inte sparas.', 1, page.button('Godkänn recension 1 av Siv')]);
  await press();
  assert.equal(page.field('admin-error').textContent, '');
  page.state.listing = list(listed('r9', 'waiting', { name: 'Siv', body: 'Ny text av Siv' }));
  await answer(last(), failed(409, CHANGED));
  assert.deepEqual([page.field('admin-error').textContent, page.rows('waiting')[0].children[2].textContent, page.dom.falt('account-view').hidden], [CHANGED, 'Ny text av Siv', false]);

  page.state.listing = failed(500, 'Uppgifterna kunde inte läsas.');
  await page.press(page.button('Godkänn recension 1 av Siv'));
  await answer(page.held('PUT', `${LIST}/r9`)[0], failed(409, CHANGED));
  assert.deepEqual([page.field('admin-error').textContent, visible(page)], ['Uppgifterna kunde inte läsas.', ['admin-card']]);

  page.state.listing = list(listed('r1', 'waiting', { name: 'Siv' }));
  await page.reopen();
  await press();
  await answer(last(), failed(404, 'Okänd adress.'));
  assert.deepEqual([page.field('admin-error').textContent, page.rows('waiting').length, visible(page)], ['Okänd adress.', 0, ['admin-card']]);

  await page.reopen();
  await press();
  await answer(last(), failed(401, 'Logga in.'));
  assert.equal(page.dom.falt('login-view').hidden, false);
});

test('(RV3) ett äldre svar på listan skrivs inte över ett nyare', async (t) => {
  const page = await open(t, { me: OWNER, listing: list(listed('r1', 'waiting', { name: 'Siv' })) });
  await page.press(page.button('Godkänn recension 1 av Siv'));
  page.state.listing = null;
  await page.reopen();
  await answer(page.held('PUT', `${LIST}/r1`)[0], { status: 204 });
  const [older, newer] = page.held('GET', LIST);
  await answer(newer, list(listed('r1', 'approved', { name: 'Siv' })));
  await answer(older, list(listed('r1', 'waiting', { name: 'Siv' })));
  assert.deepEqual([page.rows('waiting').length, page.rows('approved').length, page.field('waiting').hidden], [0, 1, true]);
});

test('(RV3) ägarens egen recension visas bara som text med borttagning', async (t) => {
  const page = await open(t, { me: OWNER, mine: own({ status: 'approved', name: '<i>Jag</i>' }) });
  assert.deepEqual(visible(page), ['card', 'own', 'remove', 'admin-card', 'admin-lists']);
  assert.deepEqual(['stars', 'name', 'body'].map((id) => page.field(`own-${id}`).textContent), ['4 av 5 stjärnor', '<i>Jag</i>', 'Enkel att använda']);
  await page.click('review-remove');
  assert.equal(page.field('question').children[0].textContent, 'Ta bort din recension?');
  await page.confirm();
  await answer(page.held('DELETE', REVIEW)[0], { status: 204 });
  assert.deepEqual([visible(page), page.field('own-body').textContent, page.focus()], [['admin-card', 'admin-lists'], '', 'review-admin-title']);

  page.state.mine = failed(500, 'Uppgifterna kunde inte läsas.');
  await page.reopen();
  assert.deepEqual([visible(page), page.errors()[0]], [['card', 'retry', 'admin-card', 'admin-lists'], 'Uppgifterna kunde inte läsas.']);
  page.state.mine = NONE;
  await page.click('review-retry');
  assert.deepEqual(visible(page), ['admin-card', 'admin-lists']);
});

test('(RV4) antalet som väntar i månadsvyn', async (t) => {
  const page = await open(t, { me: OWNER, listing: list(listed('r1', 'waiting', { name: 'A' }), listed('r2', 'waiting', { name: 'B' })), view: null });
  const shown = () => [page.field('waiting').hidden, page.field('waiting').textContent];
  const TWO = [false, '2 recensioner väntar på dig under Mitt konto.'];
  assert.deepEqual([page.calls(), shown()], [[['GET', LIST]], TWO]);
  await page.click('show-account');
  await page.press(page.button('Neka recension 1 av A'));
  page.state.listing = list(listed('r2', 'waiting', { name: 'B' }), listed('r1', 'denied', { name: 'A' }));
  await answer(page.held('PUT', `${LIST}/r1`)[0], { status: 204 });
  assert.deepEqual(shown(), [false, '1 recension väntar på dig under Mitt konto.']);
  page.state.listing = failed(500, 'Uppgifterna kunde inte läsas.');
  await page.reopen();
  assert.deepEqual(shown(), [true, '']);
  page.state.listing = list(listed('r2', 'waiting', { name: 'B' }));
  await page.reopen();
  assert.equal(shown()[0], false);
  page.state.listing = list();
  await page.reopen();
  assert.deepEqual(shown(), [true, '']);
  page.state.listing = list(listed('r2', 'waiting', { name: 'B' }));
  await page.reopen();
  await page.logIn(NILS);
  assert.deepEqual([shown(), page.rows('waiting').length, visible(page)], [[true, ''], 0, []]);
});
