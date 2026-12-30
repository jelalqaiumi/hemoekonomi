import assert from 'node:assert/strict';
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
const REMOVE = `Ta bort kopplingen till ${BERIT}? Ni kan inte längre se varandras budgetar. Era egna budgetar ändras inte.`;
const REJECTED = new TypeError('Failed to fetch');

const ok = (json) => ({ status: 200, json });
const failed = (status, error) => ({ status, json: { error } });
const EMPTY = Object.freeze({ partner: null, invite: null });
const invited = (fields) => ({ partner: null, invite: { email: BERIT, expiresAt: '2027-01-06T10:00:00.000Z', ...fields } });
const linked = (fields) => ({ partner: { linkId: 'koppling-1', email: BERIT, shares: false, partnerShares: false, ...fields }, invite: null });

// Sidan inloggad. state.card är det GET /api/partner svarar, och state.reply varje annat
// anrop om partnern; null håller svaret.
async function open(t, { card = EMPTY, reply = () => null, hash = '', search = '', storage = createSessionStorage(), me = () => ok({ email: 'nils@example.se', id: 'konto-nils' }), view = 'show-account' } = {}) {
  const dom = createDom();
  const state = { card, reply, me };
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
      return ok({ items: [], totals: { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 }, budgets: [] });
    }
    return ok({ bills: [], reminders: [], goals: [], months: [], rows: [], largest: null });
  }, {
    partner: (call) => {
      events.push(call.url);
      if (call.method === 'GET' && call.url === PATH) {
        return typeof state.card === 'function' ? state.card() : 'status' in Object(state.card) || state.card instanceof Error || state.card === null ? state.card : ok(state.card);
      }
      return state.reply(call);
    }
  });
  const { historik } = await loadApp(t, { document: dom.document, fetch, idag: TODAY, hash, search, sessionStorage: storage });
  await flush();
  const page = {
    dom, state, anrop, historik, storage, events,
    field: (id) => dom.falt(`partner-${id}`),
    calls: () => partneranrop.map((call) => [call.method, call.url, ...(call.body === undefined ? [] : [JSON.parse(call.body)])]),
    last: () => partneranrop.at(-1),
    held: () => partneranrop.filter((call) => call.svara !== null).at(-1),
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
<button type="submit" class="primary" id="partner-share-save">Spara</button>
</form>`).length, 2);
  const places = ['<h3>Inloggade enheter</h3>', '<div class="card" id="partner-card">\n<h3>Partner</h3>', '<h3>Dina uppgifter</h3>'].map((part) => html.indexOf(part));
  assert.equal(places.includes(-1), false);
  assert.deepEqual([...places].sort((a, b) => a - b), places);
  for (const part of [
    '<p class="lead">Bjud in din partner med e-post. Att ni är partner visar ingenting av din budget. Det väljer du själv sedan.</p>',
    '<label for="partner-email">Din partners e-postadress</label>', '>Skicka inbjudan</button>', '>Dra tillbaka inbjudan</button>', '>Visa partnerns budget</button>',
    '>Ta bort kopplingen</button>', '>Tacka ja</button>', '>Tacka nej</button>', '>Försök igen</button>',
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
  assert.deepEqual([visible(page), page.texts()], [[], { status: '', error: '' }], 'hämtningen väntar');
  assert.deepEqual(page.calls(), [['GET', PATH]]);

  await page.answer(ok(EMPTY));
  assert.deepEqual(visible(page), ['invite-form']);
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
    assert.deepEqual([visible(page), page.texts().error], [['retry'], error]);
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
  assert.equal(page.calls().length, 1);
  question.children[2].utlos('click');
  assert.deepEqual([question.hidden, page.focus()], [true, 'partner-remove']);
  await page.click('partner-remove');
  question.children[1].utlos('click');
  await flush();
  assert.deepEqual(page.calls().at(-1), ['DELETE', PATH, { linkId: 'koppling-1' }]);
  await page.answer({ status: 204 }, EMPTY);
  assert.deepEqual([visible(page), page.texts(), page.focus()], [['invite-form'], { status: 'Kopplingen är borttagen.', error: '' }, 'partner-status']);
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
  assert.deepEqual([globalThis.location.hash, page.historik], ['', ['/app']]);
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
  await paste(page, '#partner=');
  await paste(page, '#annat');
  assert.deepEqual([page.calls().length, page.storage.varden.get(KEY), page.historik.length, globalThis.location.hash], [before, 'nasta', 3, '#annat']);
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

test('(PA17) vyn har exakt tre knappar och inget formulär, i uppmärkningen och i raderna', async (t) => {
  const html = partnerViewHtml();
  assert.deepEqual([...html.matchAll(/<button[^>]*id="([^"]+)"[^>]*>([^<]*)</g)].map(([, id, label]) => [id, label]), [
    ['back-from-partner', 'Tillbaka till månaden'], ['partner-prev', 'Föregående'], ['partner-next', 'Nästa']
  ]);
  assert.equal(html.split('<button').length, 4);
  assert.equal(/<(form|input|select|textarea|a)\b/.test(html), false);
  assert.deepEqual([...html.matchAll(/<h3>([^<]*)</g)].map(([, title]) => title), ['Inkomster', 'Utgifter', 'Sparande', 'Kommande räkningar', 'Budget', 'Sparmål']);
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
    empty: 'Ingen budget att visa. Du har ingen partner i appen än, eller så har din partner svarat Nej. Du bjuder in under Mitt konto.'
  });
  nothingLeft(page);
  assert.equal(page.focus(), 'back-from-partner', 'knappen som doldes hade fokus');
  await page.click('back-from-partner');
  page.state.reply = () => ok({ budget: budgetOf(BERIT) });
  await page.click('show-partner');
  assert.deepEqual([shown(page).months, shown(page).label], [[true, true], 'December 2026']);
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
