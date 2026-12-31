import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { accountViewHtml, createDom, createFetch, createSessionStorage, flush, loadApp, partnerViewHtml } from './helpers/dom.js';

// (PA15)-(PA17) ARKITEKTUR.md, "Etapp 6.6a": kortet i Mitt konto, länken i mejlet och vyn.

const TODAY = '2026-12-30';
const PATH = '/api/partner';
const INVITE = `${PATH}/inbjudan`;
const SHOW = `${INVITE}/visa`;
const ANSWER = `${INVITE}/svar`;
const KEY = 'hemochekonomi_partner';
const TOKEN = 'inbjudans-token';
const HASH = `#partner=${TOKEN}`;
const BERIT = 'berit@example.se';
const GENERAL_ERROR = 'Det gick inte att nå appens server. Försök igen.';
const INTERRUPTED = 'Anslutningen bröts. Det som visas här är det som gäller. Försök igen om det inte blev som du ville.';
const NOTE = 'Logga in eller skapa ett konto med adressen som fick inbjudan, så kan du svara.';
const PENDING = `Vi har skickat en inbjudan till ${BERIT}. Den gäller till och med 2027-01-06.`;
const INVITED = `${BERIT} vill bli din partner. Att tacka ja visar ingenting av din budget.`;
const OTHER = 'Inbjudan gäller en annan e-postadress än den du är inloggad med. Logga ut och logga in med adressen som fick mejlet.';
const GONE = 'Inbjudan gäller inte längre. Be om en ny.';
const REMOVE = `Ta bort kopplingen till ${BERIT}? Ni kan inte längre se varandras budgetar. De gemensamma utgifterna finns kvar hos er båda men går inte längre att ändra. ${BERIT} är skyldig dig 350,00\u00a0kr.`;
const REJECTED = new TypeError('Failed to fetch');

const SHARED = `${PATH}/gemensamt`;
const isShared = (url) => url === SHARED || url.startsWith(`${SHARED}/`);

const ok = (json) => ({ status: 200, json });
const failed = (status, error) => ({ status, json: { error } });
const EMPTY = Object.freeze({ partner: null, invite: null });
const invited = (fields) => ({ partner: null, invite: { email: BERIT, expiresAt: '2027-01-06T10:00:00.000Z', ...fields } });
const linked = (fields) => ({ partner: { linkId: 'koppling-1', email: BERIT, shares: false, partnerShares: false, balanceOre: 35000, ...fields }, invite: null });

const EMPTY_MONTH = Object.freeze({ items: [], totals: { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 }, budgets: [] });

// Sidan inloggad. state.card är det GET /api/partner svarar, och state.reply varje annat
// anrop om partnern; null håller svaret. state.shared svarar på de gemensamma utgifterna, och
// state.month på kontots egen månad.
async function open(t, { card = EMPTY, reply = () => null, hash = '', search = '', storage = createSessionStorage(), me = () => ok({ email: 'nils@example.se', id: 'konto-nils' }), view = 'show-account', shared = () => ok({ shared: null, former: [] }), month = () => ok(EMPTY_MONTH) } = {}) {
  const dom = createDom();
  const state = { card, reply, me, shared, month };
  // Allt sidan gör i ordning: anropen och bytena av adress.
  const events = [];
  const { fetch, anrop, partneranrop } = createFetch((call) => {
    events.push(call.url);
    if (call.url === '/api/mig') {
      return state.me();
    }
    if (call.url.startsWith('/api/auth/registrera')) {
      return { status: 202, json: { token: 'kodens-token' } };
    }
    if (call.url.startsWith('/api/auth/')) {
      return { status: 204 };
    }
    if (call.url.startsWith('/api/manad/')) {
      return state.month(call);
    }
    return ok({ bills: [], reminders: [], goals: [], months: [], rows: [], largest: null });
  }, {
    partner: (call) => {
      if (isShared(call.url)) {
        return state.shared(call);
      }
      events.push(call.url);
      if (call.method === 'GET' && call.url === PATH) {
        return typeof state.card === 'function' ? state.card() : 'status' in Object(state.card) || state.card instanceof Error || state.card === null ? state.card : ok(state.card);
      }
      return state.reply(call);
    }
  });
  const { historik } = await loadApp(t, { document: dom.document, window: dom.window, fetch, idag: TODAY, hash, search, sessionStorage: storage });
  await flush();
  const page = {
    dom, window: dom.window, state, anrop, historik, storage, events,
    field: (id) => dom.falt(`partner-${id}`),
    sharedCalls: () => partneranrop.filter(({ url }) => isShared(url)),
    calls: () => partneranrop.filter(({ url }) => !isShared(url)).map((call) => [call.method, call.url, ...(call.body === undefined ? [] : [JSON.parse(call.body)])]),
    last: () => partneranrop.filter(({ url }) => !isShared(url)).at(-1),
    held: () => partneranrop.filter((call) => call.svara !== null && !isShared(call.url)).at(-1),
    // Som i webbläsaren får knappen man trycker på fokus, i ett formulär dess skicka-knapp.
    async click(id) {
      dom.falt(id).focus();
      dom.falt(id).utlos('click');
      await flush();
    },
    async submit(id) {
      dom.falt({ 'partner-invite-form': 'partner-invite-submit', 'partner-share-form': 'partner-share-save', 'login-form': 'login-submit' }[id]).focus();
      dom.falt(id).utlos('submit', { preventDefault() {} });
      await flush();
    },
    // Svarar på det senaste hållna anropet och låter kortet hämtas igen med next.
    async answer(svar, next) {
      if (next !== undefined) {
        state.card = next;
      }
      const call = page.held();
      if (svar instanceof Error) {
        call.kasta(svar);
      } else {
        call.svara(svar);
      }
      await flush();
    },
    focus: () => dom.document.activeElement.id,
    texts: () => ({ status: page.field('status').textContent, error: page.field('error').textContent })
  };
  if (view !== null) {
    await page.click(view);
  }
  return page;
}

const PARTS = Object.freeze(['invitation', 'invite-form', 'pending', 'linked', 'question', 'retry']);
const visible = (page) => PARTS.filter((id) => !page.field(id).hidden);
const CARD_BUTTONS = Object.freeze(['accept', 'decline', 'close', 'invite-submit', 'cancel', 'share-save', 'show', 'remove', 'retry']);
const isBusy = (page) => {
  const off = CARD_BUTTONS.filter((id) => page.field(id).disabled);
  assert.equal(off.length === 0 || off.length === CARD_BUTTONS.length, true, `bara ${off} är avslagna`);
  return off.length > 0;
};

test('(PA15) frågan är ordagrant den i specen, och kortet står mellan Inloggade enheter och Dina uppgifter', () => {
  const html = accountViewHtml().replace(/\s*\n\s*/g, '\n');
  assert.equal(html.split(`<form id="partner-share-form" novalidate>
<fieldset>
<legend>Får din partner se hela din budget?</legend>
<label><input type="radio" name="shares" id="partner-share-yes" value="ja" /> Ja</label>
<label><input type="radio" name="shares" id="partner-share-no" value="nej" /> Nej</label>
</fieldset>
<p class="field-hint">Ja: partnern ser allt i din budget, också tidigare månader. Det är inkomster, utgifter och sparande med kommentarer och OCR-nummer, räkningar, bindningstider, budgettak och sparmål. Partnern kan aldrig ändra något.</p>
<p class="field-hint">Nej: partnern ser inget av det. Du kan ändra dig när du vill, och det gäller från nästa gång partnern hämtar något. Byter du lösenord med Glömt lösenordet? blir svaret Nej.</p>
<button type="submit" class="primary" id="partner-share-save" aria-label="Spara valet för partnern">Spara</button>
</form>`).length, 2);
  const places = ['<h3>Inloggade enheter</h3>', '<div class="card" id="partner-card">\n<h3>Partner</h3>', '<h3>Dina uppgifter</h3>'].map((part) => html.indexOf(part));
  assert.equal(places.includes(-1), false);
  assert.deepEqual([...places].sort((a, b) => a - b), places);
  for (const part of [
    '<p class="lead">Bjud in din partner med e-post. Att ni är partner visar ingenting av din budget. Det väljer du själv sedan.</p>',
    '<label for="partner-email">Din partners e-postadress</label>', '>Skicka inbjudan</button>', '>Dra tillbaka inbjudan</button>', '>Visa partnerns budget</button>',
    '>Ta bort kopplingen</button>', '>Tacka ja</button>', '>Tacka nej</button>', 'id="partner-retry" hidden>Försök igen</button>',
    'id="partner-status" role="status" tabindex="-1"', 'id="partner-error" role="alert"', 'id="partner-email-error" role="alert"'
  ]) {
    assert.equal(html.split(part).length, 2, part);
  }
});

test('(PA15) varje läge i kortet, och bara en del i taget', async (t) => {
  const page = await open(t, { card: null });
  const reopen = async (card) => {
    page.state.card = card;
    await page.click('back-from-account');
    await page.click('show-account');
  };
  assert.deepEqual([visible(page), page.texts()], [[], { status: 'Hämtar …', error: '' }], 'hämtningen väntar');
  assert.deepEqual(page.calls(), [['GET', PATH]]);

  // (PU9): ett svar på en tidigare öppning tar inte bort texten i den nya.
  const first = page.held();
  await reopen(null);
  first.svara(ok(EMPTY));
  await flush();
  assert.deepEqual([visible(page), page.texts()], [[], { status: 'Hämtar …', error: '' }]);
  await page.answer(ok(EMPTY));
  assert.deepEqual([visible(page), page.texts()], [['invite-form'], { status: '', error: '' }]);
  await reopen(invited());
  assert.deepEqual([visible(page), page.field('pending-text').textContent], [['pending'], PENDING]);
  await reopen(linked());
  assert.deepEqual([visible(page), page.field('linked-text').textContent, page.field('theirs').textContent, page.field('show').hidden], [
    ['linked'], `Du och ${BERIT} är partner.`, `${BERIT} har inte valt att visa sin budget för dig.`, true
  ]);
  assert.deepEqual([page.field('share-yes').checked, page.field('share-no').checked], [false, true]);
  await reopen(linked({ shares: true, partnerShares: true }));
  assert.deepEqual([page.field('theirs').textContent, page.field('show').hidden], [`${BERIT} låter dig se sin budget.`, false]);
  assert.deepEqual([page.field('share-yes').checked, page.field('share-no').checked], [true, false]);

  for (const [card, error] of [[failed(500, 'Databasen svarar inte.'), 'Databasen svarar inte.'], [REJECTED, GENERAL_ERROR], [{ status: 200 }, GENERAL_ERROR]]) {
    await reopen(card);
    assert.deepEqual([visible(page), page.texts()], [['retry'], { status: '', error }]);
  }
  page.state.card = EMPTY;
  await page.click('partner-retry');
  assert.deepEqual([visible(page), page.texts().error, page.focus()], [['invite-form'], '', 'partner-status']);
});

test('(PA15) inbjudan: skickad, osäker, fältfel, tak och ett eget nekande', async (t) => {
  const page = await open(t);
  page.field('email').value = ' Berit@Example.se ';
  await page.submit('partner-invite-form');
  assert.deepEqual(page.calls().slice(1), [['POST', INVITE, { email: ' Berit@Example.se ' }]]);
  assert.equal(isBusy(page), true);
  await page.submit('partner-invite-form');
  assert.equal(page.calls().length, 2, 'ett dubbelklick skickar två');
  await page.answer({ status: 202, json: { invite: invited().invite } }, invited());
  assert.deepEqual([visible(page), page.texts(), page.focus(), page.field('email').value, isBusy(page)], [
    ['pending'], { status: 'Inbjudan är skickad.', error: '' }, 'partner-status', '', false
  ]);

  await page.click('partner-cancel');
  assert.deepEqual(page.calls().at(-1), ['DELETE', INVITE]);
  await page.answer({ status: 204 }, EMPTY);
  assert.deepEqual([visible(page), page.texts(), page.focus()], [['invite-form'], { status: 'Inbjudan är tillbakadragen.', error: '' }, 'partner-status']);

  await page.submit('partner-invite-form');
  await page.answer({ status: 202, json: { invite: invited().invite, uncertain: true } }, invited());
  assert.equal(page.field('pending-text').textContent, `Mejltjänsten svarade inte, så vi vet inte om mejlet till ${BERIT} har skickats. Kommer det inte inom några minuter drar du tillbaka inbjudan och skickar en ny.`);
  assert.deepEqual(page.texts(), { status: '', error: '' });
  await page.click('partner-cancel');
  await page.answer({ status: 204 }, EMPTY);

  page.field('email').value = 'nils@example.se';
  await page.submit('partner-invite-form');
  const message = 'Det är din egen adress. Skriv din partners.';
  await page.answer({ status: 400, json: { error: message, fieldErrors: [{ field: 'email', message }] } });
  assert.deepEqual([page.field('email-error').textContent, page.texts(), page.focus(), page.field('email').value], [message, { status: '', error: '' }, 'partner-email', 'nils@example.se']);

  await page.submit('partner-invite-form');
  assert.equal(page.field('email-error').textContent, '');
  await page.answer(failed(429, 'För många inbjudningar har skickats. Vänta en stund och försök igen.'));
  assert.deepEqual([page.texts().error, page.focus(), visible(page)], ['För många inbjudningar har skickats. Vänta en stund och försök igen.', 'partner-invite-submit', ['invite-form']]);
});

test('(PA15) svaret Ja och Nej: inget anrop förrän Spara, och beskedet säger vad som gäller', async (t) => {
  const page = await open(t, { card: linked() });
  const choose = (shares) => {
    page.field('share-yes').checked = shares;
    page.field('share-no').checked = !shares;
  };
  assert.deepEqual(['share-yes', 'share-no', 'share-form'].map((id) => [...page.field(id).listeners.keys()]), [[], [], ['submit']], 'rutan skickar något själv');
  for (const [shares, status] of [[true, `Sparat. ${BERIT} kan se hela din budget.`], [false, `Sparat. ${BERIT} kan inte se din budget.`]]) {
    const before = page.calls().length;
    choose(shares);
    await flush();
    assert.equal(page.calls().length, before);
    await page.submit('partner-share-form');
    assert.deepEqual(page.calls().at(-1), ['PUT', PATH, { linkId: 'koppling-1', shares }]);
    assert.equal(isBusy(page), true);
    await page.submit('partner-share-form');
    assert.equal(page.calls().length, before + 1);
    await page.answer({ status: 204 }, linked({ shares }));
    assert.deepEqual([page.texts(), page.focus(), page.field('share-yes').checked, page.field('share-no').checked], [{ status, error: '' }, 'partner-status', shares, !shares]);
  }
  // Ett nekat Ja visar serverns svar, som är Nej.
  choose(true);
  await page.submit('partner-share-form');
  await page.answer(failed(400, 'Kunde inte tolka anropet.'));
  assert.deepEqual([page.texts(), page.focus(), page.field('share-yes').checked, page.field('share-no').checked], [
    { status: '', error: 'Kunde inte tolka anropet.' }, 'partner-share-save', false, true
  ]);
});

test('(PA15) Ta bort kopplingen frågar först, med fokus på Avbryt och tillbaka', async (t) => {
  const page = await open(t, { card: linked() });
  await page.click('partner-remove');
  const question = page.field('question');
  assert.deepEqual([question.hidden, question.children.map(({ textContent }) => textContent)], [false, [REMOVE, 'Ta bort', 'Avbryt']]);
  assert.equal(page.dom.document.activeElement.textContent, 'Avbryt');
  assert.equal(page.calls().length, 2, 'skulden hämtades');
  question.children[2].utlos('click');
  assert.deepEqual([question.hidden, page.focus()], [true, 'partner-remove']);
  await page.click('partner-remove');
  question.children[1].utlos('click');
  await flush();
  assert.deepEqual(page.calls().at(-1), ['DELETE', PATH, { linkId: 'koppling-1' }]);
  await page.answer({ status: 204 }, EMPTY);
  assert.deepEqual([visible(page), page.texts(), page.focus()], [['invite-form'], { status: 'Kopplingen är borttagen.', error: '' }, 'partner-status']);
});

test('(PA15) frågan om kopplingen har skulden som den är nu, och inget belopp när den inte går att hämta', async (t) => {
  const page = await open(t, { card: linked() });
  const question = page.field('question');
  const text = () => question.children[0].textContent;
  page.state.card = null;
  await page.click('partner-remove');
  assert.deepEqual([question.hidden, isBusy(page)], [true, true], 'frågan väntar på skulden');
  await page.answer(ok(linked({ balanceOre: -20000 })));
  assert.deepEqual([question.hidden, isBusy(page)], [false, false]);
  assert.equal(text().endsWith(`går inte längre att ändra. Du är skyldig ${BERIT} ${kr('200,00')}.`), true, text());

  for (const svar of [REJECTED, failed(500, 'Databasen svarar inte.'), ok({ invite: null }), ok(linked({ balanceOre: undefined }))]) {
    page.state.card = svar;
    await page.click('partner-remove');
    assert.deepEqual([question.hidden, text().endsWith('går inte längre att ändra.'), page.texts()], [false, true, { status: '', error: '' }]);
  }
  page.state.card = null;
  await page.click('partner-remove');
  assert.equal(question.hidden, true, 'en gammal fråga står inte kvar');
  page.dom.falt('email-new').focus();
  await page.answer(ok(linked()));
  assert.deepEqual([question.hidden, page.focus()], [false, 'email-new'], 'fokus i ett annat kort');

  for (const next of [EMPTY, linked({ linkId: 'koppling-2', email: 'cilla@example.se' })]) {
    page.state.card = linked();
    await page.click('back-from-account');
    await page.click('show-account');
    page.state.card = next;
    await page.click('partner-remove');
    assert.deepEqual([visible(page), page.texts(), page.focus()], [[next === EMPTY ? 'invite-form' : 'linked'], { status: 'Kopplingen finns inte längre.', error: '' }, 'partner-status']);
  }
});

test('(PA15) öppnas kortet igen medan det ritas om efter en borttagen koppling står inget gammalt besked där', async (t) => {
  const page = await open(t, { card: linked() });
  const next = [ok(EMPTY), null, ok(linked({ linkId: 'koppling-2' }))];
  page.state.card = () => next.shift();
  await page.click('partner-remove');
  const waiting = page.held();
  await page.click('back-from-account');
  await page.click('show-account');
  waiting.svara(ok(EMPTY));
  await flush();
  assert.equal(next.length, 0);
  assert.deepEqual([visible(page), page.texts(), page.focus()], [['linked'], { status: '', error: '' }, 'back-from-account']);
});

// Varje anrop: hur det skickas, kortet före, kortet när det önskade är gjort och beskedet då.
const FLOWS = Object.freeze({
  inbjudan: { card: EMPTY, done: invited(), text: 'Inbjudan är skickad.', button: 'invite-submit', send: async (page) => { page.field('email').value = 'Berit@example.se'; await page.submit('partner-invite-form'); } },
  tillbaka: { card: invited(), done: EMPTY, text: 'Inbjudan är tillbakadragen.', button: 'cancel', send: (page) => page.click('partner-cancel') },
  ja: { card: linked(), done: linked({ shares: true }), text: `Sparat. ${BERIT} kan se hela din budget.`, button: 'share-save', send: async (page) => { page.field('share-yes').checked = true; await page.submit('partner-share-form'); } },
  nej: { card: linked({ shares: true }), done: linked(), text: `Sparat. ${BERIT} kan inte se din budget.`, button: 'share-save', send: async (page) => { page.field('share-yes').checked = false; await page.submit('partner-share-form'); } },
  borttagen: { card: linked(), done: EMPTY, text: 'Kopplingen är borttagen.', button: 'remove', send: async (page) => { await page.click('partner-remove'); page.field('question').children[1].utlos('click'); await flush(); } }
});

test('(PA15) efter ett avbrutet svar avgör det servern säger, inte felet', async (t) => {
  for (const [name, { card, done, text, button, send }] of Object.entries(FLOWS)) {
    for (const [reply, error] of [
      [REJECTED, INTERRUPTED], [{ status: 502 }, INTERRUPTED], [failed(500, 'Databasen svarar inte.'), 'Databasen svarar inte.'],
      [failed(404, 'Kopplingen finns inte längre.'), 'Kopplingen finns inte längre.']
    ]) {
      await t.test(`${name} ${reply.status ?? 'avvisat'}`, async (t2) => {
        const page = await open(t2, { card });
        await send(page);
        await page.answer(reply, card);
        assert.deepEqual([page.texts(), page.focus(), isBusy(page)], [{ status: '', error }, `partner-${button}`, false], 'inte gjort');
        await send(page);
        await page.answer(reply, done);
        assert.deepEqual([page.texts(), page.focus(), isBusy(page)], [{ status: text, error: '' }, 'partner-status', false], 'redan gjort');
        await page.click('back-from-account');
        page.state.card = card;
        await page.click('show-account');
        await send(page);
        await page.answer(reply, REJECTED);
        assert.deepEqual([page.texts(), visible(page)], [{ status: '', error: GENERAL_ERROR }, ['retry']], 'okänt');
      });
    }
  }
});

test('(PA15) 401 och 409 går till inloggningen och hämtningen av kontot, och inget sent svar skrivs', async (t) => {
  await t.test('401', async (t2) => {
    const page = await open(t2, { card: linked() });
    page.state.me = () => ({ status: 401, json: {} });
    await page.submit('partner-share-form');
    await page.answer({ status: 401, json: {} });
    assert.equal(page.dom.falt('login-view').hidden, false);
    assert.equal(page.field('linked-text').textContent, '');
  });
  await t.test('ett svar efter utloggningen', async (t2) => {
    const page = await open(t2, { card: linked() });
    await page.submit('partner-share-form');
    const before = page.calls().length;
    page.state.me = () => ({ status: 401, json: {} });
    await page.click('log-out');
    await page.answer({ status: 204 }, linked({ shares: true }));
    assert.deepEqual([page.texts(), visible(page), page.calls().length], [{ status: '', error: '' }, [], before]);
  });
  await t.test('kortet öppnat igen under tiden hämtas en gång till', async (t2) => {
    const page = await open(t2, { card: linked() });
    page.field('share-yes').checked = true;
    await page.submit('partner-share-form');
    const save = page.held();
    await page.click('back-from-account');
    await page.click('show-account');
    assert.equal(page.field('share-yes').checked, false);
    page.state.card = linked({ shares: true });
    save.svara({ status: 204 });
    await flush();
    assert.deepEqual([page.field('share-yes').checked, page.texts()], [true, { status: '', error: '' }]);
  });
});

test('(PA15) ett fel när Mitt konto har lämnats syns i månaden, och ett klart besked gör det inte', async (t) => {
  for (const [name, reply, text] of [
    ['fel', failed(500, 'Databasen svarar inte.'), 'Ändringen för din partner blev inte klar: Databasen svarar inte.'],
    ['klart', { status: 204 }, '']
  ]) {
    await t.test(name, async (t2) => {
      const page = await open(t2, { card: linked({ shares: true }) });
      page.field('share-yes').checked = false;
      page.field('share-no').checked = true;
      await page.submit('partner-share-form');
      await page.click('back-from-account');
      await page.answer(reply, name === 'klart' ? linked() : undefined);
      assert.deepEqual([page.dom.falt('month-error').textContent, page.dom.document.activeElement.id], [text, 'show-account']);
    });
  }
});

test('(PA15) beskedet flyttar inte fokus när användaren har rullat eller skrivit under tiden', async (t) => {
  for (const [type, id] of [[null, 'partner-status'], ['wheel', 'partner-share-save']]) {
    await t.test(String(type), async (t2) => {
      const page = await open(t2, { card: linked() });
      await page.submit('partner-share-form');
      if (type !== null) {
        page.window.utlos(type);
      }
      await page.answer({ status: 204 });
      assert.equal(page.dom.document.activeElement.id, id);
    });
  }
});

test('(PA15) beskedet tar inte fokus från ett annat kort', async (t) => {
  const page = await open(t, { card: linked() });
  await page.submit('partner-share-form');
  page.dom.falt('email-new').focus();
  await page.answer({ status: 204 });
  assert.equal(page.focus(), 'email-new');
});

const show = (svar) => (call) => (call.url === SHOW ? svar : null);

test('(PA16) länken för den som är inloggad: ren adress före första anropet, frågan med fokus, och svaret först vid klicket', async (t) => {
  for (const [button, accept, next, status] of [['accept', true, linked(), 'Ni är partner nu.'], ['decline', false, EMPTY, 'Du har tackat nej.']]) {
    await t.test(button, async (t2) => {
      const page = await open(t2, { hash: HASH, view: null, reply: show(ok({ email: BERIT })) });
      assert.deepEqual(page.historik, ['/app']);
      assert.equal(globalThis.location.hash, '');
      assert.equal(page.dom.falt('account-view').hidden, false);
      assert.deepEqual(page.calls(), [['GET', PATH], ['POST', SHOW, { token: TOKEN }]]);
      assert.deepEqual([visible(page), page.field('invitation-text').textContent, page.focus()], [['invitation', 'invite-form'], INVITED, 'partner-invitation']);
      assert.deepEqual(['accept', 'decline', 'close'].map((id) => page.field(id).hidden), [false, false, true]);
      assert.equal(page.storage.varden.get(KEY), TOKEN);

      await page.click(`partner-${button}`);
      assert.deepEqual(page.calls().at(-1), ['POST', ANSWER, { token: TOKEN, accept }]);
      assert.equal(isBusy(page), true);
      await page.answer({ status: 204 }, next);
      assert.deepEqual([page.texts(), page.focus(), visible(page), page.storage.varden.has(KEY)], [
        { status, error: '' }, 'partner-status', [accept ? 'linked' : 'invite-form'], false
      ]);
      assert.equal(page.calls().filter(([, url]) => url === SHOW).length, 1);
    });
  }
});

test('(PA16) adressen är ren innan det första anropet, och den övriga sökdelen står kvar', async (t) => {
  let atFirstCall;
  const page = await open(t, {
    hash: HASH, search: '?rakna', view: null, reply: show(ok({ email: BERIT })),
    me: () => {
      atFirstCall ??= globalThis.location.hash;
      return ok({ email: 'nils@example.se', id: 'konto-nils' });
    }
  });
  assert.equal(atFirstCall, '');
  assert.equal(page.historik[0], '/app?rakna');
});

test('(PA16) den utloggade ser beskedet, och inbjudan visas efter inloggningen och efter ett nytt konto', async (t) => {
  for (const mode of ['login', 'register']) {
    await t.test(mode, async (t2) => {
      const page = await open(t2, { hash: HASH, view: null, me: () => ({ status: 401, json: {} }), reply: show(ok({ email: BERIT })) });
      assert.equal(page.dom.falt('login-note').textContent, NOTE);
      assert.deepEqual(page.calls(), []);
      await page.click(`tab-${mode}`);
      assert.equal(page.dom.falt('login-note').textContent, NOTE);
      page.state.me = () => ok({ email: 'nils@example.se', id: 'konto-nils' });
      page.dom.falt('login-email').value = 'nils@example.se';
      page.dom.falt('login-password').value = 'ett långt lösenord';
      await page.submit('login-form');
      if (mode === 'register') {
        assert.deepEqual(page.calls(), []);
        page.dom.falt('login-code').value = '123456';
        await page.submit('login-form');
      }
      assert.deepEqual([visible(page), page.focus()], [['invitation', 'invite-form'], 'partner-invitation']);
      await page.click('partner-decline');
      await page.answer({ status: 204 });
      page.state.me = () => ({ status: 401, json: {} });
      await page.click('log-out');
      assert.equal(page.dom.falt('login-note').textContent, '');
    });
  }
  await t.test('utan inbjudan, och i läget Glömt lösenord', async (t2) => {
    const page = await open(t2, { view: null, me: () => ({ status: 401, json: {} }) });
    assert.equal(page.dom.falt('login-note').textContent, '');
  });
  await t.test('glömt lösenord', async (t2) => {
    const page = await open(t2, { hash: HASH, view: null, me: () => ({ status: 401, json: {} }) });
    await page.click('forgot-link');
    assert.equal(page.dom.falt('login-note').textContent, '');
  });
});

test('(PA16) fel adress visar texten och Stäng, som glömmer inbjudan', async (t) => {
  const page = await open(t, { hash: HASH, view: null, reply: show(failed(403, OTHER)) });
  assert.deepEqual([visible(page), page.field('invitation-text').textContent, page.texts().error, page.focus()], [['invitation', 'invite-form'], OTHER, '', 'partner-invitation']);
  assert.deepEqual(['accept', 'decline', 'close'].map((id) => page.field(id).hidden), [true, true, false]);
  assert.equal(page.storage.varden.get(KEY), TOKEN, 'nyckeln behövs efter bytet av konto');
  await page.click('partner-close');
  assert.deepEqual([visible(page), page.storage.varden.has(KEY), page.focus(), page.calls().length], [['invite-form'], false, 'partner-status', 2]);
});

test('(PA16) 410 glömmer inbjudan och säger varför, och ett fel går att försöka igen', async (t) => {
  await t.test('410', async (t2) => {
    const page = await open(t2, { hash: HASH, view: null, reply: show(failed(410, GONE)) });
    assert.deepEqual([visible(page), page.texts().error, page.storage.varden.has(KEY), page.focus()], [['invite-form'], GONE, false, 'partner-status']);
  });
  for (const [name, svar, error] of [['500', failed(500, 'Databasen svarar inte.'), 'Databasen svarar inte.'], ['avvisat', REJECTED, GENERAL_ERROR]]) {
    await t.test(name, async (t2) => {
      const page = await open(t2, { hash: HASH, view: null, reply: show(svar) });
      assert.deepEqual([visible(page), page.texts().error, page.storage.varden.get(KEY), page.focus()], [['invite-form', 'retry'], error, TOKEN, 'partner-retry']);
      page.state.reply = show(ok({ email: BERIT }));
      await page.click('partner-retry');
      assert.deepEqual([visible(page), page.texts().error, page.focus()], [['invitation', 'invite-form'], '', 'partner-invitation']);
    });
  }
});

test('(PA16) svaret som nekas eller tappas: kortet säger vad som gäller', async (t) => {
  for (const [name, button, svar, next, shown, expected] of [
    ['har redan en partner', 'accept', failed(422, 'Du har redan en partner. Ta bort den kopplingen först.'), linked({ email: 'cecilia@example.se' }), ok({ email: BERIT }), ['', 'Du har redan en partner. Ta bort den kopplingen först.', ['invitation', 'linked'], 'partner-accept', true]],
    ['omskickat ja', 'accept', failed(410, GONE), linked(), ok({ email: BERIT }), ['Ni är partner nu.', '', ['linked'], 'partner-status', false]],
    ['410 utan koppling', 'accept', failed(410, GONE), EMPTY, ok({ email: BERIT }), ['', GONE, ['invite-form'], 'partner-status', false]],
    ['tappat ja', 'accept', REJECTED, linked(), failed(410, GONE), ['Ni är partner nu.', '', ['linked'], 'partner-status', false]],
    ['tappat ja med en annan partner', 'accept', REJECTED, linked({ email: 'cecilia@example.se' }), ok({ email: BERIT }), ['', INTERRUPTED, ['invitation', 'linked'], 'partner-accept', true]],
    ['ja som inte kom fram', 'accept', REJECTED, EMPTY, ok({ email: BERIT }), ['', INTERRUPTED, ['invitation', 'invite-form'], 'partner-accept', true]],
    ['omskickat nej', 'decline', failed(410, GONE), EMPTY, ok({ email: BERIT }), ['Du har tackat nej.', '', ['invite-form'], 'partner-status', false]],
    ['tappat nej', 'decline', REJECTED, EMPTY, failed(410, GONE), ['Du har tackat nej.', '', ['invite-form'], 'partner-status', false]],
    ['nej som inte kom fram', 'decline', REJECTED, EMPTY, ok({ email: BERIT }), ['', INTERRUPTED, ['invitation', 'invite-form'], 'partner-decline', true]],
    ['ett nytt konto i sessionen', 'accept', failed(403, OTHER), EMPTY, failed(403, OTHER), ['', '', ['invitation', 'invite-form'], 'partner-status', true]]
  ]) {
    await t.test(name, async (t2) => {
      const page = await open(t2, { hash: HASH, view: null, reply: show(ok({ email: BERIT })) });
      page.state.reply = show(null);
      await page.click(`partner-${button}`);
      const answer = page.held();
      page.state.reply = show(shown);
      page.state.card = next;
      if (svar instanceof Error) {
        answer.kasta(svar);
      } else {
        answer.svara(svar);
      }
      await flush();
      const { status, error } = page.texts();
      assert.deepEqual([status, error, visible(page), page.focus(), page.storage.varden.has(KEY)], expected);
    });
  }
});

test('(PA15) kortet som öppnas igen under Tacka ja visar kopplingen utan att säga att inbjudan är borta', async (t) => {
  const show = (svar) => ({ url }) => (url === SHOW ? svar : null);
  // Svaret på Tacka ja har inte kommit, men servern har kopplat ihop dem.
  const reopen = async (t2, card) => {
    const page = await open(t2, { hash: HASH, view: null, reply: show(ok({ email: BERIT })) });
    await page.click('partner-accept');
    const accept = page.held();
    page.state.reply = show(failed(410, GONE));
    page.state.card = card;
    await page.click('back-from-account');
    await page.click('show-account');
    return { page, accept };
  };
  const LINKED = [{ status: '', error: '' }, ['linked']];
  await t.test('kopplingen syns direkt', async (t2) => {
    const { page, accept } = await reopen(t2, linked());
    assert.deepEqual([page.texts(), visible(page)], LINKED);
    accept.svara({ status: 204 });
    await flush();
    assert.deepEqual([page.texts(), visible(page)], LINKED);
  });
  await t.test('kortet hämtades före kopplingen och rättas av det sena svaret', async (t2) => {
    const { page, accept } = await reopen(t2, EMPTY);
    assert.deepEqual([page.texts(), visible(page)], [{ status: '', error: GONE }, ['invite-form']]);
    page.state.card = linked();
    accept.svara({ status: 204 });
    await flush();
    assert.deepEqual([page.texts(), visible(page)], LINKED);
  });
});

test('(PA17) bandet ligger kvar överst när vyn rullas, med ogenomskinlig bakgrund', async () => {
  const css = (await readFile(new URL('../src/web/style.css', import.meta.url), 'utf8')).replaceAll('\r\n', '\n').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) => /partner-owner/.test(selector));
  assert.equal(rules.length, 1, 'en annan regel kan ta över');
  const [[, selector, body]] = rules;
  const declarations = body.split(';').map((line) => line.trim()).filter((line) => line !== '');
  assert.equal(selector.trim(), '.partner-owner');
  for (const declaration of ['position: sticky', 'top: 0', 'z-index: 1']) {
    assert.equal(declarations.filter((line) => line.startsWith(`${declaration.split(':')[0]}:`)).join(), declaration);
  }
  // Bakgrunden är kortets, som är en hel färg.
  assert.equal(/background|opacity/.test(body), false);
  assert.equal(partnerViewHtml().split('<p class="card partner-owner" id="partner-owner"').length, 2);
  assert.equal(/(^|\n)\.card \{[^}]*background: var\(--yta\);/.test(css), true);
  // En förälder med egen rullning skulle hålla kvar bandet i den.
  for (const [, rule, text] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/#partner-view\b/.test(rule)) {
      assert.equal(/overflow(-[xy])?:/.test(text), false, rule);
    }
  }
});

test('(PA16) när webbläsaren nekar sessionStorage finns inbjudan kvar i sidan', async (t) => {
  const nekar = () => { throw new DOMException('nekad', 'SecurityError'); };
  const page = await open(t, { hash: HASH, view: null, storage: { getItem: nekar, setItem: nekar, removeItem: nekar }, reply: show(ok({ email: BERIT })) });
  assert.deepEqual(page.calls().at(-1), ['POST', SHOW, { token: TOKEN }]);
  await page.click('partner-decline');
  await page.answer({ status: 204 });
  await page.click('back-from-account');
  await page.click('show-account');
  assert.equal(page.calls().filter(([, url]) => url === SHOW).length, 1);
});

test('(PA16) en länk som öppnas i en flik där appen redan visas läses också', async (t) => {
  const follow = async (page, hash) => {
    globalThis.location.hash = hash;
    page.window.utlos('hashchange');
    await flush();
  };
  const reply = () => ok({ email: BERIT });
  await t.test('inloggad', async (t2) => {
    const page = await open(t2, { reply, view: null });
    const calls = page.anrop.length;
    await follow(page, '#annat');
    await follow(page, '#partner=');
    assert.deepEqual([page.anrop.length, page.calls().length, page.dom.falt('account-view').hidden], [calls, 0, true]);
    await follow(page, HASH);
    assert.deepEqual([page.historik.at(-1), globalThis.location.hash], ['/app', '']);
    assert.equal(page.dom.falt('account-view').hidden, false);
    assert.deepEqual([page.field('invitation-text').textContent, page.dom.document.activeElement.id], [INVITED, 'partner-invitation']);
  });
  await t.test('utloggad', async (t2) => {
    const page = await open(t2, { reply, view: null, me: () => failed(401, 'Du behöver logga in.') });
    assert.equal(page.dom.falt('login-note').textContent, '');
    await follow(page, HASH);
    assert.deepEqual([page.dom.falt('login-note').textContent, page.storage.getItem(KEY)], [NOTE, TOKEN]);
  });
});

// Länken klistras in i den öppna fliken: webbläsaren byter bara det som står efter #.
async function paste(page, hash) {
  globalThis.location.hash = hash;
  globalThis.window.utlos('hashchange');
  await flush();
}

test('(PA16) länken i en öppen flik: ren adress, och den nya inbjudan visas för den som är inloggad', async (t) => {
  const page = await open(t, { view: null, reply: show(ok({ email: BERIT })) });
  await page.click('show-calc');
  await paste(page, HASH);
  assert.deepEqual([globalThis.location.hash, page.historik.at(-1), page.historik.some((address) => address.includes('partner'))], ['', '/app', false]);
  assert.deepEqual(page.calls(), [['GET', PATH], ['POST', SHOW, { token: TOKEN }]]);
  assert.deepEqual([page.dom.falt('account-view').hidden, page.dom.falt('calc-view').hidden, page.focus()], [false, true, 'partner-invitation']);

  // En andra länk medan svaret på den första väntar.
  await page.click('partner-accept');
  const first = page.held();
  await paste(page, '#partner=nasta');
  assert.deepEqual(page.calls().at(-1), ['POST', SHOW, { token: 'nasta' }]);
  first.svara({ status: 204 });
  await flush();
  assert.equal(page.storage.varden.get(KEY), 'nasta', 'svaret på den första länken glömde den andra');

  const before = page.calls().length;
  const addresses = page.historik.length;
  await paste(page, '#partner=');
  await paste(page, '#annat');
  assert.deepEqual([page.calls().length, page.storage.varden.get(KEY), page.historik.length, globalThis.location.hash], [before, 'nasta', addresses + 1, '#annat']);
});

test('(PA16) länken i en öppen flik utan inloggning ger beskedet, och inbjudan visas efter inloggningen', async (t) => {
  const page = await open(t, { view: null, me: () => ({ status: 401, json: {} }), reply: show(ok({ email: BERIT })) });
  page.dom.falt('login-email').value = 'nils@example.se';
  page.dom.falt('login-password').value = 'ett långt lösenord';
  await paste(page, HASH);
  assert.deepEqual([page.dom.falt('login-note').textContent, page.calls(), page.dom.falt('login-email').value], [NOTE, [], 'nils@example.se']);
  page.state.me = () => ok({ email: 'nils@example.se', id: 'konto-nils' });
  await page.submit('login-form');
  assert.deepEqual([visible(page), page.focus()], [['invitation', 'invite-form'], 'partner-invitation']);
});

test('(PA16) beskedet i kodsteget står kvar när en länk klistras in', async (t) => {
  const page = await open(t, { view: null, search: '?registrera', me: () => ({ status: 401, json: {} }) });
  page.dom.falt('login-email').value = 'nils@example.se';
  page.dom.falt('login-password').value = 'ett långt lösenord';
  await page.submit('login-form');
  const note = page.dom.falt('login-note').textContent;
  assert.notEqual(note, '');
  await paste(page, HASH);
  assert.deepEqual([page.dom.falt('login-note').textContent, page.storage.varden.get(KEY)], [note, TOKEN]);
});

test('(PA16) en länk utan nyckel gör inget', async (t) => {
  const page = await open(t, { hash: '#partner=', view: null });
  assert.deepEqual([page.calls(), page.storage.varden.size, page.dom.falt('month-view').hidden, page.historik], [[], 0, false, ['/app']]);
});

const post = (fields) => ({
  kind: 'expense', name: '', amountOre: 0, category: 'Boende', occurredOn: null, dueDate: null, note: null, recurring: false, interval: null, toMonth: null,
  bindingUntil: null, isBill: false, paid: false, billReference: null, deposit: false, ...fields
});
const budgetOf = (email, month = '2026-12', fields = {}) => ({
  email, month, totals: { incomeOre: 3000000, expenseOre: 120000, savingOre: 50000, leftOre: 2830000 }, items: [], budgets: [], bills: [], goals: [], ...fields
});
const FULL = budgetOf(BERIT, '2026-12', {
  items: [
    post({ kind: 'income', name: 'Lön', amountOre: 3000000, category: 'Lön', dueDate: '2026-12-01', recurring: true, interval: 'monthly' }),
    post({ name: 'El', amountOre: 70000, category: 'El', dueDate: '2026-12-25', recurring: true, interval: 'quarterly', toMonth: '2027-05', bindingUntil: '2027-03-31', isBill: true, paid: true, billReference: 'OCR 111' }),
    post({ name: 'Mobilen', amountOre: 25000, category: 'Mobil', occurredOn: '2026-12-31', dueDate: '2026-12-31', isBill: true }),
    post({ name: 'Middag', amountOre: 25000, category: 'Mat', occurredOn: '2026-12-05', note: 'Med familjen' }),
    post({ kind: 'saving', name: 'Resan', amountOre: 50000, category: 'Sparmål', occurredOn: '2026-12-11', deposit: true })
  ],
  budgets: [
    { category: 'El', amountOre: 100000, spentOre: 70000, leftOre: 30000 },
    { category: 'Mat', amountOre: 20000, spentOre: 25000, leftOre: -5000 }
  ],
  bills: [
    { name: 'Tandläkaren', amountOre: 90000, category: 'Hälsa', dueDate: '2026-12-10', status: 'forfallen', billReference: 'OCR 9' },
    { name: 'Bredband', amountOre: 40000, category: 'Boende', dueDate: '2027-01-02', status: 'paminnelse', billReference: null }
  ],
  goals: [
    { name: 'Resan', targetOre: 900000, savedOre: 50000, targetDate: '2027-06-01' },
    { name: 'Buffert', targetOre: 100000, savedOre: 0, targetDate: null }
  ]
});
const kr = (text) => `${text.replace(/ /g, '\u00a0')}\u00a0kr`;
const rows = (page, id) => page.field(id).children.map((row) => row.children.map(({ textContent }) => textContent));
const LISTS = Object.freeze(['income-list', 'expense-list', 'saving-list', 'bill-list', 'budget-list', 'goal-list']);
// Allt vyn kan visa: rubriken, bandet, summorna, listorna och texterna.
const shown = (page) => ({
  label: page.field('label').textContent, owner: page.field('owner').hidden ? null : page.field('owner').textContent, content: !page.field('content').hidden,
  error: page.field('view-error').textContent, empty: page.field('view-empty').hidden ? null : page.field('view-empty').textContent,
  months: ['prev', 'next'].map((id) => !page.field(id).hidden)
});
const nothingLeft = (page) => {
  for (const id of [...LISTS.map((list) => `${list}-empty`), 'owner', 'income', 'expense', 'saving', 'left']) {
    assert.equal(page.field(id).textContent, '', id);
  }
  for (const id of LISTS) {
    assert.equal(page.field(id).children.length, 0, id);
  }
};
const WAITING = (label) => ({ label, owner: null, content: false, error: '', empty: null, months: [true, true] });
const budgetPath = (month) => `${PATH}/budget/${month}/${TODAY}`;

test('(PA17) vyn visar varje fält ur partnerns budget, som text', async (t) => {
  const page = await open(t, { view: 'show-partner', reply: () => ok({ budget: FULL }) });
  assert.deepEqual(page.calls(), [['GET', budgetPath('2026-12')]]);
  assert.deepEqual([page.dom.falt('partner-view').hidden, page.dom.falt('month-view').hidden, page.focus()], [false, true, 'back-from-partner']);
  assert.deepEqual(shown(page), {
    label: 'December 2026', owner: `Budgeten tillhör ${BERIT}. Du kan titta men inte ändra något.`, content: true, error: '', empty: null, months: [true, true]
  });
  assert.deepEqual(['left', 'income', 'expense', 'saving'].map((id) => page.field(id).textContent), [kr('28 300,00'), kr('30 000,00'), kr('1 200,00'), kr('500,00')]);
  assert.deepEqual(rows(page, 'income-list'), [['Lön', kr('30 000,00'), 'Lön', 'Månadsvis']]);
  assert.deepEqual(rows(page, 'expense-list'), [
    ['El', kr('700,00'), 'El', 'Kvartalsvis till och med maj 2027', 'Räkning, förfallodag 2026-12-25, betald', 'OCR-nummer eller bankgiro: OCR 111', 'Bindningstid till 2027-03-31'],
    ['Mobilen', kr('250,00'), 'Mobil', 'Räkning, förfallodag 2026-12-31, inte betald'],
    ['Middag', kr('250,00'), 'Mat', '2026-12-05', 'Med familjen']
  ]);
  assert.deepEqual(rows(page, 'saving-list'), [['Resan', kr('500,00'), 'Sparmål', 'Insättning på sparmålet', '2026-12-11']]);
  assert.deepEqual(rows(page, 'bill-list'), [
    ['Tandläkaren', kr('900,00'), 'Hälsa', 'Förfallen sedan 2026-12-10', 'OCR-nummer eller bankgiro: OCR 9'],
    ['Bredband', kr('400,00'), 'Boende', 'Förfaller 2027-01-02']
  ]);
  assert.deepEqual(rows(page, 'budget-list'), [
    ['El', kr('1 000,00'), `${kr('700,00')} använt, ${kr('300,00')} kvar`],
    ['Mat', kr('200,00'), `${kr('250,00')} använt, ${kr('50,00')} över taket`]
  ]);
  assert.deepEqual(rows(page, 'goal-list'), [
    ['Resan', kr('9 000,00'), `${kr('500,00')} sparat av ${kr('9 000,00')}`, 'Klart till 2027-06-01'],
    ['Buffert', kr('1 000,00'), `${kr('0,00')} sparat av ${kr('1 000,00')}`]
  ]);
  assert.deepEqual(LISTS.map((id) => page.field(`${id}-empty`).textContent), Array(6).fill(''));
});

test('(PA17) partnerns budget har bara knapparna för månaden och inget formulär, i uppmärkningen och i raderna', async (t) => {
  const html = partnerViewHtml();
  // De gemensamma utgifterna har egna knappar och ett formulär, ovanför bandet.
  const buttons = (part) => [...part.matchAll(/<button[^>]*id="([^"]+)"[^>]*>([^<]*)</g)].map(([, id, label]) => [id, label]);
  const [above, below] = html.split('id="partner-owner"');
  assert.deepEqual(buttons(above), [
    ['back-from-partner', 'Tillbaka till månaden'], ['shared-add', '+ Ny gemensam utgift'], ['shared-settle', 'Jag har betalat min partner'],
    ['shared-submit', 'Spara'], ['shared-cancel', 'Avbryt']
  ]);
  assert.deepEqual(buttons(below), [['partner-prev', 'Föregående'], ['partner-next', 'Nästa']]);
  assert.deepEqual([above.split('<button').length, below.split('<button').length], [6, 3]);
  assert.equal(/<(form|input|select|textarea|a)\b/.test(below), false);
  assert.deepEqual([...html.matchAll(/<h3>([^<]*)</g)].map(([, title]) => title), ['Gemensamma utgifter', 'Tidigare gemensamma utgifter', 'Inkomster', 'Utgifter', 'Sparande', 'Kommande räkningar', 'Budget', 'Sparmål']);
  const page = await open(t, { view: 'show-partner', reply: () => ok({ budget: FULL }) });
  const built = LISTS.flatMap((id) => page.field(id).attlingar());
  assert.deepEqual([...new Set(built.map(({ tagName }) => tagName))].sort(), ['li', 'p', 'span']);
  assert.equal(built.some(({ listeners }) => listeners.size > 0), false);
});

test('(PA17) tomma listor, ingen budget och fel har sina texter', async (t) => {
  const page = await open(t, { view: 'show-partner', reply: () => ok({ budget: budgetOf(BERIT) }) });
  assert.deepEqual(LISTS.map((id) => page.field(`${id}-empty`).textContent), [
    ...Array(3).fill('Inget här den månaden.'), 'Inga obetalda räkningar.', 'Inga budgettak den månaden.', 'Inga sparmål.'
  ]);
  for (const [svar, error] of [[failed(500, 'Databasen svarar inte.'), 'Databasen svarar inte.'], [REJECTED, GENERAL_ERROR], [ok({ budget: { email: BERIT } }), GENERAL_ERROR], [ok({}), GENERAL_ERROR]]) {
    page.state.reply = () => svar;
    await page.click('partner-next');
    assert.deepEqual(shown(page), { ...WAITING(page.field('label').textContent), error });
    nothingLeft(page);
  }
  assert.equal(page.field('label').textContent, 'April 2027');
  page.field('prev').focus();
  page.state.reply = () => ok({ budget: null });
  await page.click('partner-prev');
  assert.deepEqual(shown(page), {
    ...WAITING('Mars 2027'), months: [false, false],
    empty: 'Ingen budget att visa. Du har ingen partner i appen. Du bjuder in under Mitt konto.'
  });
  nothingLeft(page);
  assert.equal(page.focus(), 'back-from-partner', 'knappen som doldes hade fokus');
  await page.click('back-from-partner');
  page.state.reply = () => ok({ budget: budgetOf(BERIT) });
  await page.click('show-partner');
  assert.deepEqual([shown(page).months, shown(page).label], [[true, true], 'December 2026']);
});

test('(PA17) texten utan budget säger bara det som är känt om partnern, i vilken ordning svaren än kommer', async (t) => {
  const none = 'Ingen budget att visa. Du har ingen partner i appen. Du bjuder in under Mitt konto.';
  const unknown = 'Ingen budget att visa. Du har ingen partner i appen, eller så har din partner svarat Nej. Du bjuder in under Mitt konto.';
  const kept = `${BERIT} har inte valt att visa sin budget för dig. Era gemensamma utgifter finns här.`;
  for (const [svar, text] of [[both(null)(), none], [both(listOf([]))(), kept], [failed(500, 'Databasen svarar inte.'), unknown], [REJECTED, unknown]]) {
    for (const first of ['budgeten', 'listan']) await t.test(`${svar.status ?? 'avvisat'}, ${first} först`, async (t2) => {
      const page = await openShared(t2, () => null, { reply: () => null });
      const answers = { budgeten: () => page.held().svara(ok({ budget: null })), listan: () => (svar instanceof Error ? page.sharedCalls()[0].kasta(svar) : page.sharedCalls()[0].svara(svar)) };
      answers[first]();
      await flush();
      if (first === 'budgeten') {
        assert.equal(shown(page).empty, unknown);
      }
      answers[first === 'budgeten' ? 'listan' : 'budgeten']();
      await flush();
      assert.equal(shown(page).empty, text, first);
      await page.click('back-from-partner');
      page.state.reply = () => ok({ budget: null });
      await page.click('show-partner');
      assert.equal(shown(page).empty, unknown, 'den förra partnern är glömd');
    });
  }
});

test('(PA17) ett månadsbyte tömmer vyn direkt, och bara det senaste svaret skrivs', async (t) => {
  const page = await open(t, { view: 'show-partner', reply: () => ok({ budget: FULL }) });
  page.state.reply = () => null;
  await page.click('partner-prev');
  assert.deepEqual(shown(page), WAITING('November 2026'));
  nothingLeft(page);
  const november = page.held();
  await page.click('partner-prev');
  const october = page.held();
  assert.deepEqual(page.calls().slice(-2).map(([, url]) => url), [budgetPath('2026-11'), budgetPath('2026-10')]);
  october.svara(ok({ budget: budgetOf('ny-adress@example.se', '2026-10', { items: [post({ name: 'Oktobers' })] }) }));
  await flush();
  november.svara(ok({ budget: budgetOf(BERIT, '2026-11', { items: [post({ name: 'Novembers' })] }) }));
  await flush();
  assert.equal(rows(page, 'expense-list')[0][0], 'Oktobers');
  assert.equal(page.field('owner').textContent, 'Budgeten tillhör ny-adress@example.se. Du kan titta men inte ändra något.', 'adressen är inte svarets');

  // Ett Nej mellan två månader.
  page.state.reply = () => ok({ budget: null });
  await page.click('partner-next');
  assert.equal(shown(page).owner, null);
  nothingLeft(page);
});

test('(PA17) vyn töms när den lämnas, och ett svar efteråt skrivs inte', async (t) => {
  const page = await open(t, { view: 'show-partner', reply: () => ok({ budget: FULL }) });
  await page.click('back-from-partner');
  assert.deepEqual([page.dom.falt('month-view').hidden, page.dom.falt('partner-view').hidden, page.focus()], [false, true, 'show-partner']);
  nothingLeft(page);
  assert.equal(page.field('label').textContent, '');
  page.state.reply = () => null;
  await page.click('show-partner');
  const late = page.held();
  await page.click('back-from-partner');
  late.svara(ok({ budget: FULL }));
  await flush();
  nothingLeft(page);
});

test('(PA17) Visa partnerns budget i kortet öppnar vyn, och 401 går till inloggningen', async (t) => {
  const page = await open(t, { card: linked({ partnerShares: true }), reply: () => ok({ budget: FULL }) });
  await page.click('partner-show');
  assert.deepEqual([page.dom.falt('partner-view').hidden, page.dom.falt('account-view').hidden, shown(page).content], [false, true, true]);
  page.state.me = () => ({ status: 401, json: {} });
  page.state.reply = () => ({ status: 401, json: {} });
  await page.click('partner-next');
  assert.equal(page.dom.falt('login-view').hidden, false);
  nothingLeft(page);
});

// (GU8) och (GU14) ARKITEKTUR.md, "Etapp 6.6b": gemensamma utgifter i vyn.

const expenseRow = (fields) => ({ id: 'e-1', mine: true, kind: 'expense', name: 'Hyra', amountOre: 100001, partnerShareOre: 50000, spentOn: '2026-12-05', ...fields });
const listOf = (entries, balanceOre = 0, fields = {}) => ({ linkId: 'koppling-1', email: BERIT, summary: { paidByMeOre: 100001, paidByPartnerOre: 30000, balanceOre }, entries, ...fields });
const ENTRIES = Object.freeze([
  expenseRow(),
  expenseRow({ id: 'e-2', mine: false, name: 'Mat', amountOre: 30000, partnerShareOre: 15001, spentOn: '2026-12-04' }),
  expenseRow({ id: 'e-3', kind: 'payment', name: null, amountOre: 7000, partnerShareOre: 7000, spentOn: '2026-12-03' }),
  expenseRow({ id: 'e-4', mine: false, kind: 'payment', name: null, amountOre: 8000, partnerShareOre: 8000, spentOn: '2026-12-02' })
]);
const both = (sharedList, former = []) => () => ok({ shared: sharedList, former });
const sharedText = (page, id) => page.dom.falt(`shared-${id}`).textContent;
const rowTexts = (list) => list.children.map((row) => row.children.filter(({ tagName }) => tagName !== 'div').map(({ textContent }) => textContent));
const sharedRows = (page) => rowTexts(page.dom.falt('shared-list'));
const cards = (page) => ['shared-card', 'former-card', 'shared-form'].map((id) => !page.dom.falt(id).hidden);
const openShared = (t, answer, options) => open(t, { view: 'show-partner', reply: () => ok({ budget: null }), shared: answer, ...options });
const posts = (page) => page.sharedCalls().filter(({ method }) => method === 'POST');
const button = (root, label) => root.attlingar().find(({ tagName, textContent }) => tagName === 'button' && textContent === label);
const press = async (node) => {
  node.focus();
  node.utlos('click');
  await flush();
};
const fill = (page, values) => {
  for (const [name, value] of Object.entries(values)) {
    page.dom.falt(`shared-${name}`).value = value;
    if (name === 'amount' || name === 'percent') {
      page.dom.falt(`shared-${name}`).utlos('input');
    }
  }
};
const save = async (page) => {
  page.dom.falt('shared-submit').focus();
  page.dom.falt('shared-form').utlos('submit', { preventDefault() {} });
  await flush();
};

test('(GU8) skulden, det betalda och raderna, synliga också när partnern har svarat Nej', async (t) => {
  const page = await openShared(t, both(listOf(ENTRIES, 35000)));
  assert.deepEqual(cards(page), [true, false, false]);
  assert.equal(page.field('view-empty').hidden, false);
  assert.equal(sharedText(page, 'debt'), `${BERIT} är skyldig dig ${kr('350,00')}.`);
  assert.equal(sharedText(page, 'paid'), `Du har betalat ${kr('1 000,01')}. ${BERIT} har betalat ${kr('300,00')}.`);
  assert.deepEqual(sharedRows(page), [
    ['Hyra', kr('1 000,01'), '2026-12-05', 'Du betalade', `Din partners del: ${kr('500,00')}`, 'Ta bort'],
    ['Mat', kr('300,00'), '2026-12-04', `${BERIT} betalade`, `Din del: ${kr('150,01')}`],
    [`Betalning till ${BERIT}`, kr('70,00'), '2026-12-03', 'Du betalade', 'Ta bort'],
    [`Betalning från ${BERIT}`, kr('80,00'), '2026-12-02', `${BERIT} betalade`]
  ]);
  const labels = page.dom.falt('shared-list').attlingar().filter(({ tagName }) => tagName === 'button').map((node) => node.getAttribute('aria-label'));
  assert.deepEqual(labels, ['Ta bort Hyra', `Ta bort Betalning till ${BERIT}`]);
  assert.equal(sharedText(page, 'list-empty'), '');

  for (const [balance, text] of [[-35000, `Du är skyldig ${BERIT} ${kr('350,00')}.`], [0, 'Ni är kvitt.']]) {
    page.state.shared = both(listOf([], balance));
    await page.click('back-from-partner');
    assert.deepEqual([cards(page), sharedText(page, 'debt'), sharedRows(page)], [[false, false, false], '', []]);
    await page.click('show-partner');
    assert.deepEqual([sharedText(page, 'debt'), sharedText(page, 'list-empty')], [text, 'Inga gemensamma utgifter än.']);
  }
});

test('(GU8) uppmärkningen har etiketterna, och kortet Ta bort kontot säger vad som finns kvar', () => {
  const html = partnerViewHtml();
  for (const [id, label] of [['budget', 'Hämta från min budget (valfritt)'], ['name', 'Vad'], ['amount', 'Belopp (kr)'], ['date', 'Datum'], ['percent', 'Din partners del (%)']]) {
    assert.equal(html.split(`<label for="shared-${id}">${label}</label>`).length, 2, id);
  }
  assert.equal(accountViewHtml().split('Kontot och allt du har sparat tas bort för gott. Det går inte att ångra. Har du gemensamma utgifter med en partner finns de kvar hos partnern, men utan din e-postadress.</p>').length, 2);
});

test('(GU8) en ny utgift: förvalen, delarna, budgeten som hämtas och sparningen', async (t) => {
  const months = [];
  const page = await openShared(t, both(listOf(ENTRIES)), {
    reply: () => ok({ budget: budgetOf(BERIT, '2026-11', { items: [post({ name: 'Partnerns egen' })] }) }),
    month: (call) => {
      months.push(call.url);
      return ok({ ...EMPTY_MONTH, items: [
        post({ kind: 'income', name: 'Lön' }), post({ name: 'El', amountOre: 70050, dueDate: '2026-11-25', isBill: true, paidAt: null, remindDays: 3 }),
        post({ name: 'Middag', amountOre: 25000, occurredOn: '2026-11-05' }), post({ name: 'Hyran', amountOre: 900000 }), post({ kind: 'saving', name: 'Spar' })
      ] });
    }
  });
  await page.click('partner-prev');
  await page.click('shared-add');
  const value = (id) => page.dom.falt(`shared-${id}`).value;
  const values = () => ['name', 'amount', 'date', 'percent'].map(value);
  const budget = page.dom.falt('shared-budget');
  assert.deepEqual([cards(page), page.focus(), values()], [[true, false, true], 'shared-name', ['', '', TODAY, '50']]);
  assert.equal(sharedText(page, 'note'), 'Lägg in det du själv har betalat. Din partner ser raden, också om du har svarat Nej om budgeten.');
  assert.deepEqual(['budget-field', 'name-field', 'percent-field'].map((id) => page.dom.falt(`shared-${id}`).hidden), [false, false, false]);
  assert.equal(months.at(-1), '/api/manad/2026-11', 'månaden som visas');
  assert.deepEqual(budget.children.map(({ textContent }) => textContent), ['Välj en utgift i november 2026', `El, ${kr('700,50')}`, `Middag, ${kr('250,00')}`, `Hyran, ${kr('9 000,00')}`]);
  assert.equal(budget.disabled, false);
  for (const [index, expected] of [['0', ['El', '700.5', '2026-11-25', '50']], ['1', ['Middag', '250', '2026-11-05', '50']], ['2', ['Hyran', '9000', TODAY, '50']]]) {
    budget.value = index;
    budget.utlos('change');
    assert.deepEqual(values(), expected);
  }
  budget.value = '';
  budget.utlos('change');
  assert.deepEqual(values(), ['Hyran', '9000', TODAY, '50'], 'det tomma alternativet ändrar inget');
  assert.equal(sharedText(page, 'split'), `Din partners del: ${kr('4 500,00')}. Din del: ${kr('4 500,00')}.`);
  fill(page, { amount: '1000,01', percent: '33' });
  assert.equal(sharedText(page, 'split'), `Din partners del: ${kr('330,00')}. Din del: ${kr('670,01')}.`);
  for (const wrong of [{ percent: '0' }, { percent: '33', amount: 'x' }]) {
    fill(page, wrong);
    assert.equal(sharedText(page, 'split'), '');
  }

  fill(page, { name: 'Ny soffa', amount: '1000', date: '2026-11-07', percent: '40' });
  page.state.shared = () => null;
  await save(page);
  await save(page);
  assert.equal(posts(page).length, 1, 'ett dubbelklick sparar en gång');
  assert.equal(page.dom.falt('shared-submit').disabled, true);
  const [call] = posts(page);
  assert.deepEqual([call.url, JSON.parse(call.body)], [SHARED, { linkId: 'koppling-1', kind: 'expense', name: 'Ny soffa', amountSek: '1000', spentOn: '2026-11-07', percent: '40' }]);
  assert.equal(call.headers['X-Account'], 'konto-nils');
  assert.match(call.headers['X-Save-Id'], /^[0-9a-f-]{36}$/);
  page.state.shared = both(listOf([expenseRow({ id: 'e-9', name: 'Ny soffa' })], 60000));
  call.svara({ status: 201, json: { entry: {} } });
  await flush();
  assert.deepEqual([cards(page), page.focus(), sharedRows(page)[0][0]], [[true, false, false], 'shared-add', 'Ny soffa']);
  assert.equal(sharedText(page, 'debt'), `${BERIT} är skyldig dig ${kr('600,00')}.`);
  await page.click('shared-add');
  assert.deepEqual([values(), sharedText(page, 'split'), page.dom.falt('shared-submit').disabled], [['', '', TODAY, '50'], '', false]);
});

test('(GU8) budgeten: hämtas, tom, fel och ett sent svar', async (t) => {
  let held = null;
  const page = await openShared(t, both(listOf([])));
  const label = () => [page.dom.falt('shared-budget').children.map(({ textContent }) => textContent), page.dom.falt('shared-budget').disabled];
  await page.click('shared-add');
  assert.deepEqual(label(), [['Inga utgifter i december 2026'], true]);
  for (const svar of [failed(500, 'Nej.'), REJECTED, ok({})]) {
    page.state.month = () => svar;
    await page.click('shared-add');
    assert.deepEqual(label(), [['Din budget gick inte att hämta'], true]);
    assert.equal(sharedText(page, 'form-error'), '');
  }
  page.state.month = () => null;
  await page.click('shared-add');
  held = page.anrop.at(-1);
  assert.deepEqual(label(), [['Hämtar utgifterna'], true]);
  await page.click('shared-settle');
  held.svara(ok({ ...EMPTY_MONTH, items: [post({ name: 'Sen' })] }));
  await flush();
  assert.deepEqual(label()[0], []);
  assert.equal(page.anrop.at(-1), held, 'en betalning hämtar ingen budget');
});

test('(GU8) en betalning har bara belopp och datum, med det man är skyldig ifyllt', async (t) => {
  const page = await openShared(t, both(listOf(ENTRIES, -35050)));
  await page.click('shared-settle');
  assert.equal(sharedText(page, 'note'), 'Appen flyttar inga pengar. Raden visar bara att du har betalat.');
  assert.deepEqual(['budget-field', 'name-field', 'percent-field'].map((id) => page.dom.falt(`shared-${id}`).hidden), [true, true, true]);
  assert.deepEqual(['amount', 'date'].map((id) => page.dom.falt(`shared-${id}`).value), ['350.5', TODAY]);
  assert.equal(page.focus(), 'shared-amount');
  fill(page, { amount: '100' });
  assert.equal(sharedText(page, 'split'), '');
  page.state.shared = ({ method }) => (method === 'POST' ? { status: 201, json: {} } : ok({ shared: listOf([]), former: [] }));
  await save(page);
  assert.deepEqual(JSON.parse(posts(page)[0].body), { linkId: 'koppling-1', kind: 'payment', amountSek: '100', spentOn: TODAY });
  for (const balance of [0, 100]) {
    page.state.shared = both(listOf([], balance));
    await page.click('back-from-partner');
    await page.click('show-partner');
    await page.click('shared-settle');
    assert.equal(page.dom.falt('shared-amount').value, '');
  }
  await page.click('shared-cancel');
  assert.deepEqual([cards(page), page.focus()], [[true, false, false], 'shared-settle']);
  page.state.shared = both(listOf([], -100));
  await page.click('back-from-partner');
  await page.click('show-partner');
  await page.click('shared-add');
  assert.equal(page.dom.falt('shared-amount').value, '', 'skulden fylls bara i för en betalning');
});

test('(GU8) fel vid sparningen: texten står i formuläret, id:t behålls tills det är förbrukat', async (t) => {
  const page = await openShared(t, both(listOf([])));
  await page.click('shared-add');
  fill(page, { name: 'Middag', amount: '10' });
  const ids = [];
  for (const [svar, text, isNew] of [
    [REJECTED, GENERAL_ERROR, false], [failed(500, 'Databasen svarar inte.'), 'Databasen svarar inte.', false], [failed(400, 'Beloppet måste vara ett tal.'), 'Beloppet måste vara ett tal.', false],
    [failed(422, 'Redan sparat.'), 'Redan sparat.', true], [failed(410, 'Borttaget.'), 'Borttaget.', true]
  ]) {
    const before = page.sharedCalls().length;
    page.state.shared = ({ method }) => (method === 'POST' ? svar : ok({ shared: listOf(ENTRIES), former: [] }));
    await save(page);
    ids.push(posts(page).at(-1).headers['X-Save-Id']);
    assert.deepEqual([sharedText(page, 'form-error'), cards(page), page.dom.falt('shared-name').value, page.dom.falt('shared-submit').disabled], [text, [true, false, true], 'Middag', false]);
    assert.equal(page.sharedCalls().length - before, isNew ? 2 : 1, 'listan hämtas om bara när något är sparat');
  }
  assert.deepEqual([ids[0] === ids[1], ids[1] === ids[2], ids[2] === ids[3], ids[3] === ids[4]], [true, true, true, false]);
  page.state.shared = () => null;
  await save(page);
  assert.notEqual(posts(page).at(-1).headers['X-Save-Id'], ids[4]);
  assert.equal(sharedText(page, 'form-error'), '', 'felet töms när ett nytt anrop går');

  // 404: kopplingen är borttagen. Texten står kvar, och listan har flyttat till de avslutade.
  page.state.shared = both(null, [listOf(ENTRIES)]);
  posts(page).at(-1).svara(failed(404, 'Kopplingen finns inte.'));
  await flush();
  assert.deepEqual([cards(page), sharedText(page, 'error'), sharedText(page, 'form-error'), page.dom.falt('shared-name').value], [[true, true, true], '', LOST, 'Middag']);
  assert.deepEqual([page.focus(), page.dom.falt('shared-add').hidden, page.dom.falt('shared-settle').hidden], ['shared-form-error', true, true]);
  await page.click('shared-cancel');
  assert.deepEqual([cards(page), page.focus()], [[false, true, false], 'back-from-partner']);
});

const LOST = `Du och ${BERIT} är inte längre partner. Utgiften sparades inte.`;
const CILLA = { linkId: 'koppling-2', email: 'cilla@example.se' };

test('(GU8) formuläret hör till partnern det öppnades för, också när en annan har kommit till', async (t) => {
  const page = await openShared(t, both(listOf(ENTRIES)));
  await page.click('shared-add');
  fill(page, { name: 'Till Bert', amount: '70' });
  // Listan hämtas om efter en borttagen rad, och partnern är en annan.
  page.state.shared = (sent) => (sent.method === 'GET' ? both(listOf([], 0, CILLA))() : sent.method === 'POST' ? failed(404, 'Kopplingen finns inte.') : { status: 204 });
  const row = page.dom.falt('shared-list').children[0];
  await press(button(row, 'Ta bort'));
  await press(button(row.children.at(-1), 'Ta bort'));
  assert.deepEqual([cards(page), page.dom.falt('shared-name').value, sharedText(page, 'form-error'), sharedText(page, 'debt')], [[true, false, true], 'Till Bert', LOST, 'Ni är kvitt.']);
  await save(page);
  assert.equal(JSON.parse(posts(page).at(-1).body).linkId, 'koppling-1');
  assert.deepEqual([page.dom.falt('shared-name').value, sharedText(page, 'form-error'), page.focus()], ['Till Bert', LOST, 'shared-form-error']);
  await page.click('shared-cancel');
  assert.deepEqual([cards(page), page.focus(), page.dom.falt('shared-add').hidden], [[true, false, false], 'shared-add', false]);
  // Ett nytt formulär går till den nya.
  await page.click('shared-settle');
  fill(page, { amount: '5' });
  await save(page);
  assert.equal(JSON.parse(posts(page).at(-1).body).linkId, 'koppling-2');
  assert.equal(sharedText(page, 'form-error'), 'Du och cilla@example.se är inte längre partner. Betalningen sparades inte.');
  // Samma adress men en ny koppling.
  page.state.shared = (sent) => (sent.method === 'GET' ? both(listOf([], 0, { ...CILLA, linkId: 'koppling-3' }))() : failed(404, 'Kopplingen finns inte.'));
  await save(page);
  assert.equal(sharedText(page, 'form-error'), 'Kopplingen till cilla@example.se har gjorts om sedan du började. Betalningen sparades inte.');
});

test('(GU8) medan sparningen väntar säger en ny koppling inget i formuläret', async (t) => {
  const page = await openShared(t, both(listOf(ENTRIES)));
  await page.click('shared-add');
  fill(page, { name: 'På väg', amount: '70' });
  page.state.shared = ({ method }) => (method === 'GET' ? both(listOf([], 0, CILLA))() : method === 'POST' ? null : { status: 204 });
  const row = page.dom.falt('shared-list').children[0];
  await save(page);
  await press(button(row, 'Ta bort'));
  await press(button(row.children.at(-1), 'Ta bort'));
  assert.deepEqual([sharedText(page, 'debt'), sharedText(page, 'form-error'), page.dom.falt('shared-form').hidden], ['Ni är kvitt.', '', false]);
  posts(page).at(-1).svara({ status: 201, json: {} });
  await flush();
  assert.deepEqual([page.dom.falt('shared-form').hidden, sharedText(page, 'error')], [true, '']);
});

test('(GU8) Avbryt efter en misslyckad hämtning lämnar kortet och fokus på + Ny utgift', async (t) => {
  const page = await openShared(t, both(listOf(ENTRIES)));
  await page.click('shared-add');
  fill(page, { name: 'Kvar', amount: '5' });
  page.state.shared = ({ method }) => (method === 'POST' ? failed(422, 'Redan sparat.') : failed(500, 'Databasen svarar inte.'));
  await save(page);
  await page.click('shared-cancel');
  assert.deepEqual([cards(page), page.focus(), page.dom.falt('shared-add').hidden], [[true, false, false], 'shared-add', false]);
});

test('(GU8) efter ett 404 tas inte fokus från den som har gått vidare', async (t) => {
  const page = await openShared(t, both(listOf([])));
  await page.click('shared-add');
  fill(page, { name: 'Middag', amount: '10' });
  page.state.shared = (sent) => (sent.method === 'GET' ? both(null)() : null);
  await save(page);
  page.window.utlos('wheel');
  posts(page).at(-1).svara(failed(404, 'Kopplingen finns inte.'));
  await flush();
  assert.deepEqual([sharedText(page, 'form-error'), page.focus() === 'shared-form-error'], [LOST, false]);
});

test('(GU8) konto A:s fel skrivs inte hos konto B när omhämtningen efter 404 väntade', async (t) => {
  const page = await openShared(t, both(listOf([])));
  await page.click('shared-add');
  fill(page, { name: 'Hemlig', amount: '10' });
  page.state.shared = () => null;
  await save(page);
  await page.click('shared-cancel');
  posts(page).at(-1).svara(failed(404, 'Kopplingen finns inte.'));
  await flush();
  const reload = page.sharedCalls().at(-1);
  assert.equal(reload.method, 'GET');
  await page.click('log-out');
  page.state.shared = both(listOf([]));
  await page.submit('login-form');
  await page.click('show-partner');
  reload.svara(both(null)());
  await flush();
  assert.deepEqual([sharedText(page, 'error'), page.dom.falt('month-error').textContent], ['', '']);
});

test('(GU8) en borttagning som blir klar när vyn är stängd hämtar inget', async (t) => {
  const page = await openShared(t, both(listOf(ENTRIES)));
  page.state.shared = () => null;
  const row = page.dom.falt('shared-list').children[0];
  await press(button(row, 'Ta bort'));
  await press(button(row.children.at(-1), 'Ta bort'));
  const call = page.sharedCalls().at(-1);
  await page.click('back-from-partner');
  const before = page.sharedCalls().length;
  call.svara({ status: 204 });
  await flush();
  assert.deepEqual([page.sharedCalls().length, sharedText(page, 'status')], [before, '']);
});

test('(GU8) ett sent svar stänger inte ett nytt formulär, och felet säger vad det gäller', async (t) => {
  const page = await openShared(t, both(listOf([])));
  const start = async (values, opener = 'shared-add') => {
    page.state.shared = ({ method }) => (method === 'POST' ? null : ok({ shared: listOf([]), former: [] }));
    await page.click(opener);
    fill(page, values);
    await save(page);
    return posts(page).at(-1);
  };
  let call = await start({ name: 'Första', amount: '10', date: '2026-10-09' });
  await page.click('shared-cancel');
  await page.click('shared-add');
  fill(page, { name: 'Andra' });
  call.svara(failed(500, 'Databasen svarar inte.'));
  await flush();
  assert.deepEqual([sharedText(page, 'error'), sharedText(page, 'form-error'), page.dom.falt('shared-name').value], ['Första, oktober 2026: Databasen svarar inte.', '', 'Andra']);

  call = await start({ amount: '10', date: '' }, 'shared-settle');
  await page.click('shared-add');
  call.kasta(REJECTED);
  await flush();
  assert.equal(sharedText(page, 'error'), `Betalningen: ${GENERAL_ERROR}`);

  call = await start({ name: 'Tredje', amount: '10' });
  await page.click('shared-cancel');
  const before = page.sharedCalls().length;
  call.svara({ status: 201, json: {} });
  await flush();
  assert.deepEqual([cards(page), page.sharedCalls().length - before, sharedText(page, 'error')], [[true, false, false], 1, '']);

  // Vyn är stängd: felet står i månaden och inget hämtas.
  call = await start({ name: 'Fjärde', amount: '10', date: '2026-12-01' });
  await page.click('back-from-partner');
  const closed = page.sharedCalls().length;
  call.svara(failed(500, 'Databasen svarar inte.'));
  await flush();
  assert.deepEqual([page.dom.falt('month-error').textContent, page.sharedCalls().length, sharedText(page, 'error')], ['Fjärde, december 2026: Databasen svarar inte.', closed, '']);
  await page.click('show-partner');
  call = await start({ name: 'Femte', amount: '10' });
  await page.click('back-from-partner');
  const before2 = page.sharedCalls().length;
  call.svara({ status: 201, json: {} });
  await flush();
  assert.deepEqual([page.sharedCalls().length - before2, cards(page)], [0, [false, false, false]]);
});

test('(GU8) Ta bort en rad frågar först, och listan hämtas om', async (t) => {
  const page = await openShared(t, both(listOf(ENTRIES, 35000)));
  const row = () => page.dom.falt('shared-list').children[0];
  const ask = () => press(button(row(), 'Ta bort'));
  const question = () => row().children.at(-1);
  const opener = button(row(), 'Ta bort');
  await ask();
  assert.equal(question().children[0].textContent, 'Ta bort raden? Den försvinner för er båda, och det ni är skyldiga räknas om.');
  assert.equal(page.dom.document.activeElement.textContent, 'Avbryt');
  await press(button(question(), 'Avbryt'));
  assert.deepEqual([question().hidden, page.dom.document.activeElement === opener, page.sharedCalls().length], [true, true, 1]);

  const confirm = async () => {
    await ask();
    await press(button(question(), 'Ta bort'));
  };
  page.state.shared = () => null;
  await confirm();
  const call = page.sharedCalls().at(-1);
  assert.deepEqual([call.method, call.url, call.headers['X-Account'], opener.disabled, question().hidden], ['DELETE', `${SHARED}/e-1`, 'konto-nils', true, true]);
  page.state.shared = both(listOf(ENTRIES.slice(1), -15000));
  call.svara({ status: 204 });
  await flush();
  assert.deepEqual([sharedRows(page).length, sharedText(page, 'status'), sharedText(page, 'error'), page.focus()], [3, 'Raden är borttagen.', '', 'shared-status']);
  assert.equal(sharedText(page, 'debt'), `Du är skyldig ${BERIT} ${kr('150,00')}.`);

  // Finns raden kvar visas felet, och är den borta visas inget fel, vad svaret än säger.
  for (const [svar, after, status, error] of [
    [failed(500, 'Databasen svarar inte.'), both(listOf(ENTRIES)), '', 'Databasen svarar inte.'],
    [REJECTED, both(listOf(ENTRIES)), '', GENERAL_ERROR],
    [failed(404, 'Raden går inte att ta bort längre.'), both(null, [listOf(ENTRIES)]), '', 'Raden går inte att ta bort längre.'],
    [REJECTED, both(listOf([])), 'Raden är borttagen.', ''],
    [failed(404, 'Raden går inte att ta bort längre.'), both(listOf([])), 'Raden är borttagen.', '']
  ]) {
    page.state.shared = both(listOf(ENTRIES));
    await page.click('back-from-partner');
    await page.click('show-partner');
    page.state.shared = (sent) => (sent.method === 'DELETE' ? svar : after());
    await confirm();
    assert.deepEqual([sharedText(page, 'status'), sharedText(page, 'error'), page.focus()], [status, error, error === '' ? 'shared-status' : 'shared-error']);
  }
});

test('(GU8) fokus flyttas efter en sparning och en borttagning, men inte för den som har gått vidare', async (t) => {
  for (const moved of [false, true]) await t.test(moved ? 'har rullat' : 'väntar', async (t2) => {
    const page = await openShared(t2, both(listOf(ENTRIES, 35000)));
    const moveOn = () => moved && page.window.utlos('wheel');
    await page.click('shared-add');
    fill(page, { name: 'Middag', amount: '10' });
    page.state.shared = (sent) => (sent.method === 'GET' ? both(listOf(ENTRIES, 35000))() : null);
    await save(page);
    moveOn();
    page.sharedCalls().find(({ method }) => method === 'POST').svara({ status: 201, json: {} });
    await flush();
    assert.equal(page.focus() === 'shared-add', !moved, `sparningen, ${moved}`);

    const row = page.dom.falt('shared-list').children[0];
    await press(button(row, 'Ta bort'));
    await press(button(row.children.at(-1), 'Ta bort'));
    moveOn();
    page.sharedCalls().at(-1).svara({ status: 204 });
    await flush();
    assert.equal(page.focus() === 'shared-error', !moved, `borttagningen, ${moved}`);
  });
});

test('(GU8) hämtningen: fel tömmer raderna men inte ett ifyllt formulär, och bara det senaste svaret skrivs', async (t) => {
  const page = await openShared(t, () => failed(500, 'Databasen svarar inte.'));
  assert.deepEqual([cards(page), sharedText(page, 'error')], [[false, false, false], 'Databasen svarar inte.']);
  page.state.shared = () => ({ status: 503, json: { shared: listOf(ENTRIES), former: [listOf(ENTRIES)] } });
  await page.click('back-from-partner');
  await page.click('show-partner');
  assert.deepEqual([cards(page), sharedText(page, 'error')], [[false, false, false], GENERAL_ERROR], 'ett fel med listor i kroppen');
  for (const svar of [REJECTED, ok({}), ok({ shared: {}, former: [] }), ok({ shared: null, former: [{}] }), ok({ shared: listOf([], 0, { email: null }), former: [] })]) {
    page.state.shared = () => svar;
    await page.click('back-from-partner');
    await page.click('show-partner');
    assert.deepEqual([cards(page), sharedText(page, 'error')], [[false, false, false], GENERAL_ERROR]);
  }
  page.state.shared = both(listOf(ENTRIES, 35000));
  await page.click('back-from-partner');
  await page.click('show-partner');
  await page.click('shared-add');
  fill(page, { name: 'Kvar', amount: '5' });
  page.state.shared = ({ method }) => (method === 'POST' ? failed(422, 'Redan sparat.') : failed(500, 'Databasen svarar inte.'));
  await save(page);
  assert.deepEqual([cards(page), sharedText(page, 'debt'), sharedRows(page), page.dom.falt('shared-name').value, sharedText(page, 'error')], [[true, false, true], '', [], 'Kvar', 'Databasen svarar inte.']);
  page.state.shared = ({ method }) => (method === 'POST' ? { status: 201, json: {} } : ok({ shared: listOf(ENTRIES), former: [] }));
  await save(page);
  assert.equal(JSON.parse(posts(page).at(-1).body).linkId, 'koppling-1');
  assert.equal(sharedRows(page).length, 4);

  // Två hämtningar i luften: bara den senaste skrivs.
  page.state.shared = () => null;
  await page.click('back-from-partner');
  await page.click('show-partner');
  const first = page.sharedCalls().at(-1);
  await page.click('back-from-partner');
  first.svara(ok({ shared: listOf(ENTRIES), former: [listOf(ENTRIES)] }));
  await flush();
  assert.deepEqual(cards(page), [false, false, false], 'vyn var stängd');
  await page.click('show-partner');
  const second = page.sharedCalls().at(-1);
  await page.click('back-from-partner');
  await page.click('show-partner');
  page.sharedCalls().at(-1).svara(ok({ shared: listOf([]), former: [] }));
  await flush();
  second.svara(ok({ shared: listOf(ENTRIES), former: [] }));
  await flush();
  assert.deepEqual(sharedRows(page), []);
});

test('(GU8) listan som avslutas medan formuläret är öppet lämnar texten kvar', async (t) => {
  const page = await openShared(t, both(listOf(ENTRIES)));
  await page.click('shared-add');
  fill(page, { name: 'Aldrig sparat', amount: '5' });
  page.state.shared = ({ method }) => (method === 'DELETE' ? failed(404, 'Raden går inte att ta bort längre.') : ok({ shared: null, former: [listOf(ENTRIES)] }));
  const row = page.dom.falt('shared-list').children[0];
  await press(button(row, 'Ta bort'));
  await press(button(row.children.at(-1), 'Ta bort'));
  assert.deepEqual([cards(page), page.dom.falt('shared-name').value, sharedText(page, 'form-error')], [[true, true, true], 'Aldrig sparat', LOST]);
});

test('(GU8) konto A:s borttagning gör inget i konto B:s öppna vy', async (t) => {
  const page = await openShared(t, both(listOf(ENTRIES)));
  page.state.shared = () => null;
  const row = page.dom.falt('shared-list').children[0];
  await press(button(row, 'Ta bort'));
  await press(button(row.children.at(-1), 'Ta bort'));
  const late = page.sharedCalls().at(-1);
  await page.click('log-out');
  page.state.shared = both(listOf(ENTRIES.slice(1)));
  await page.submit('login-form');
  await page.click('show-partner');
  assert.equal(sharedRows(page).length, 3);
  const before = page.sharedCalls().length;
  late.svara(failed(500, 'Konto A:s fel.'));
  await flush();
  assert.deepEqual([page.sharedCalls().length, sharedText(page, 'error'), sharedText(page, 'status')], [before, '', '']);
});

test('(GU8) 401 går till inloggningen, och konto A:s sena svar skrivs inte', async (t) => {
  const calls = {
    GET: async (page) => { await page.click('back-from-partner'); await page.click('show-partner'); },
    POST: async (page) => { await page.click('shared-add'); fill(page, { name: 'Hemlig', amount: '5' }); await save(page); },
    DELETE: async (page) => { await press(button(page.dom.falt('shared-list'), 'Ta bort')); await press(button(page.dom.falt('shared-list').children[0].children.at(-1), 'Ta bort')); }
  };
  for (const [method, send] of Object.entries(calls)) {
    for (const [name, answer] of [['401', (call) => call.svara({ status: 401, json: {} })], ['sent svar', (call) => call.svara(ok({ shared: listOf(ENTRIES), former: [listOf(ENTRIES)] }))], ['sent fel', (call) => call.svara(failed(500, 'Konto A:s fel.'))], ['avbrutet', (call) => call.kasta(REJECTED)]]) {
      await t.test(`${method} ${name}`, async (t2) => {
        const page = await openShared(t2, both(listOf(ENTRIES)));
        page.state.shared = () => null;
        await send(page);
        const call = page.sharedCalls().at(-1);
        assert.equal(call.method, method);
        if (name !== '401') {
          await page.click('log-out');
        }
        const before = page.sharedCalls().length;
        answer(call);
        await flush();
        assert.equal(page.dom.falt('login-view').hidden, false);
        assert.deepEqual([cards(page), sharedText(page, 'error'), sharedText(page, 'status'), page.dom.falt('month-error').textContent, page.sharedCalls().length], [[false, false, false], '', '', '', before]);
      });
    }
  }
});

test('(GU14) avslutade listor: med och utan adress, utan knappar i raderna, och en knapp per lista', async (t) => {
  const former = [listOf(ENTRIES, 35000, { linkId: 'gammal-1' }), listOf(ENTRIES, -100, { linkId: 'gammal-2', email: null }), listOf(ENTRIES.slice(0, 1), 0, { linkId: 'gammal-3', email: null }), listOf([], 100, { linkId: 'gammal-4', email: null })];
  const page = await openShared(t, both(null, former));
  assert.deepEqual(cards(page), [false, true, false]);
  const lists = page.dom.falt('former-lists').children;
  const texts = lists.map((list) => list.children.filter(({ tagName }) => tagName === 'h4' || tagName === 'p').map(({ textContent }) => textContent));
  const CLOSED = 'Avslutad. Du kan läsa listan men inte ändra den.';
  assert.deepEqual(texts, [
    [`Med ${BERIT}`, CLOSED, `${BERIT} är skyldig dig ${kr('350,00')}.`],
    ['Med en tidigare partner', CLOSED, `Du är skyldig din tidigare partner ${kr('1,00')}.`],
    ['Med en tidigare partner', CLOSED, 'Ni är kvitt.'],
    ['Med en tidigare partner', CLOSED, `Din tidigare partner är skyldig dig ${kr('1,00')}.`]
  ]);
  const rowsOf = (index) => rowTexts(lists[index].children.find(({ tagName }) => tagName === 'ul'));
  assert.deepEqual(rowsOf(0)[3], [`Betalning från ${BERIT}`, kr('80,00'), '2026-12-02', `${BERIT} betalade`]);
  assert.deepEqual(rowsOf(1), [
    ['Hyra', kr('1 000,01'), '2026-12-05', 'Du betalade', `Din partners del: ${kr('500,00')}`],
    ['Mat', kr('300,00'), '2026-12-04', 'Din tidigare partner betalade', `Din del: ${kr('150,01')}`],
    ['Betalning till din tidigare partner', kr('70,00'), '2026-12-03', 'Du betalade'],
    ['Betalning från din tidigare partner', kr('80,00'), '2026-12-02', 'Din tidigare partner betalade']
  ]);
  for (const list of lists) {
    assert.deepEqual(list.attlingar().filter(({ tagName }) => tagName === 'button').map(({ textContent }) => textContent), ['Ta bort listan']);
  }
});

test('(GU14) Ta bort listan frågar först, och 404 efter ett omskickat anrop är inget fel', async (t) => {
  const former = [listOf(ENTRIES, 35000, { linkId: 'gammal-1' }), listOf([], 0, { linkId: 'gammal-2', email: null })];
  const page = await openShared(t, both(null, former));
  const first = () => page.dom.falt('former-lists').children[0];
  const confirm = async () => {
    await press(button(first(), 'Ta bort listan'));
    await press(button(first().children.at(-1), 'Ta bort'));
  };
  await press(button(first(), 'Ta bort listan'));
  const question = first().children.at(-1);
  assert.equal(question.children[0].textContent, 'Ta bort listan? Den försvinner bara för dig. Din tidigare partners lista ändras inte, och du kan inte få tillbaka din.');
  assert.equal(page.dom.document.activeElement.textContent, 'Avbryt');
  await press(button(question, 'Avbryt'));
  page.state.shared = () => null;
  await confirm();
  const call = page.sharedCalls().at(-1);
  assert.deepEqual([call.method, call.url, page.dom.falt('former-lists').children.length], ['DELETE', `${SHARED}/listor/gammal-1`, 2], 'listan står kvar tills servern har svarat');
  page.state.shared = both(null, former);
  call.kasta(REJECTED);
  await flush();
  assert.deepEqual([sharedText(page, 'error'), sharedText(page, 'status'), page.focus()], [GENERAL_ERROR, '', 'shared-error']);
  for (const svar of [failed(404, 'Listan finns inte.'), { status: 204 }]) {
    page.state.shared = both(null, former);
    await page.click('back-from-partner');
    await page.click('show-partner');
    page.state.shared = (sent) => (sent.method === 'DELETE' ? svar : ok({ shared: null, former: former.slice(1) }));
    await confirm();
    assert.deepEqual([sharedText(page, 'error'), sharedText(page, 'status'), page.focus(), page.dom.falt('former-lists').children.length], ['', 'Listan är borttagen.', 'shared-status', 1]);
  }
});
