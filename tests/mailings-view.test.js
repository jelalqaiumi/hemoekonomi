import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { accountViewHtml, createDom, createFetch, flush, loadApp } from './helpers/dom.js';

// (UT12) ARKITEKTUR.md, "Etapp 5.7", "Gränssnittet": kortet Mejl från appen och länken
// som stänger av mejlen.

const TODAY = '2026-12-28';
const PATH = '/api/mig/utskick';
const GENERAL_ERROR = 'Det gick inte att nå appens server. Försök igen.';
const DONE = 'Mejlen är avstängda. Du kan slå på dem igen under Mitt konto.';
const KEY = 'Ab_9-nyckel';
const NILS = Object.freeze({ status: 200, json: { email: 'nils@example.se', id: 'konto-nils', mailings: true } });
const BERIT = Object.freeze({ status: 200, json: { email: 'berit@example.se', id: 'konto-berit', mailings: true } });
const SIGNED_OUT = Object.freeze({ status: 401, json: { error: 'Du är inte inloggad.' } });
const settings = (reminders, monthlyReport, delayed = false) => ({ status: 200, json: { reminders, monthlyReport, delayed } });

// Sidan. Anropen till valen och stopplänken hålls, så att testet svarar på dem.
async function open(t, { me = NILS, hash = '', search = '' } = {}) {
  const dom = createDom();
  const state = { me };
  const locationsAtCalls = [];
  const { fetch, anrop } = createFetch((call) => {
    locationsAtCalls.push(globalThis.location.hash);
    if (call.url === '/api/mig') {
      return state.me;
    }
    if (call.url === PATH || call.url.startsWith('/api/avregistrera/')) {
      return null;
    }
    if (call.url.startsWith('/api/auth/')) {
      return { status: 204 };
    }
    if (call.url.startsWith('/api/manad/')) {
      return { status: 200, json: { items: [], totals: { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 }, budgets: [] } };
    }
    return { status: 200, json: { bills: [], reminders: [], goals: [], months: [], rows: [], largest: null } };
  });
  const { historik } = await loadApp(t, { document: dom.document, window: dom.window, fetch, idag: TODAY, hash, search });
  await flush();
  const calls = (prefix) => anrop.filter(({ url }) => url.startsWith(prefix));
  const click = async (id) => { dom.falt(id).utlos('click'); await flush(); };
  return {
    dom, state, anrop, historik, locationsAtCalls, click,
    mail: () => calls(PATH),
    stops: () => calls('/api/avregistrera/'),
    async submit() { dom.falt('mail-form').utlos('submit', { preventDefault() {} }); await flush(); },
    async answer(call, reply) {
      if (reply instanceof Error) {
        call.kasta(reply);
      } else {
        call.svara(reply);
      }
      await flush();
    }
  };
}

function card({ dom }) {
  const element = (id) => dom.falt(id);
  return {
    checked: [element('mail-reminders').checked, element('mail-report').checked],
    disabled: ['mail-reminders', 'mail-report', 'mail-save'].map((id) => element(id).disabled),
    status: element('mail-status').textContent,
    error: element('mail-error').textContent
  };
}
const ON = [false, false, false];
const OFF = [true, true, true];

function visible({ dom }) {
  return ['unsubscribe-card', 'login-view', 'month-view', 'account-view'].filter((id) => !dom.falt(id).hidden);
}

test('(UT12) kortet är dolt i index.html, står efter Inloggade enheter och har sina texter, och frågan står först på sidan', async () => {
  const html = accountViewHtml();
  assert.equal(html.split(`        <div class="card" id="mail-card" hidden>
          <h3>Mejl från appen</h3>
          <p class="lead">Båda är av tills du slår på dem. Mejlen innehåller namn och belopp från din budget.</p>
          <p class="lead" id="mail-delayed" hidden>Mejlen skickas inte just nu. Dina val sparas och gäller när utskicken är igång igen.</p>
`).length, 2);
  for (const text of ['Påminnelser om räkningar och avtal', 'Månadsrapport', 'id="mail-save" aria-label="Spara valen för mejl" disabled>Spara<', 'id="mail-status" role="status"', 'id="mail-error" role="alert"']) {
    assert.equal(html.split(text).length, 2, text);
  }
  const index = (await fs.readFile(new URL('../src/web/index.html', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  assert.equal(index.includes('<main>\n      <section class="card" id="unsubscribe-card" hidden>\n'), true);
  assert.equal(index.split('<h2>Vill du sluta få påminnelser och månadsrapporter?</h2>').length, 2);
  assert.equal(index.split('id="unsubscribe-submit">Stäng av mejlen</button>').length, 2);
});

test('(SU9) (UT12) kortet visas bara när servern säger att utskicken är på, och dolt hämtar det inga val', async (t) => {
  for (const mailings of [true, false, undefined, 'true', 1]) {
    await t.test(String(mailings), async (t2) => {
      const page = await open(t2, { me: { status: 200, json: { ...NILS.json, mailings } } });
      assert.equal(page.dom.falt('mail-card').hidden, mailings !== true);
      await page.click('show-account');
      assert.deepEqual([page.mail().length, page.dom.falt('mail-card').hidden, page.dom.falt('unsubscribe-card').hidden], [mailings === true ? 1 : 0, mailings !== true, true]);
      assert.deepEqual(page.historik, []);
    });
  }
});

test('(SU9) raden om att mejlen inte skickas följer det senaste svaret, och kortet döljs vid utloggning', async (t) => {
  const page = await open(t);
  const isDelayed = () => !page.dom.falt('mail-delayed').hidden;
  await page.click('show-account');
  assert.equal(isDelayed(), false);
  await page.answer(page.mail()[0], settings(true, false, true));
  assert.equal(isDelayed(), true);
  await page.submit();
  await page.answer(page.mail()[1], settings(true, false, false));
  assert.equal(isDelayed(), false);
  await page.submit();
  await page.answer(page.mail()[2], settings(true, false, true));
  assert.equal(isDelayed(), true);
  // En ny öppning börjar utan raden.
  await page.click('back-from-account');
  await page.click('show-account');
  assert.equal(isDelayed(), false);
  await page.answer(page.mail()[3], settings(true, false, true));
  assert.equal(isDelayed(), true);
  page.state.me = SIGNED_OUT;
  await page.click('log-out');
  assert.deepEqual([page.dom.falt('mail-card').hidden, isDelayed()], [true, false]);
});

test('(SU9) ett konto på en server utan utskick ser inte kortet efter ett konto som såg det', async (t) => {
  const page = await open(t);
  await page.click('show-account');
  page.state.me = { status: 200, json: { ...BERIT.json, mailings: false } };
  await page.answer(page.mail()[0], { status: 409, json: {} });
  assert.deepEqual([visible(page), page.dom.falt('mail-card').hidden], [['month-view'], true]);
});

test('(UT12) hämtningen: avslaget medan den pågår och efter ett fel, annars valen', async (t) => {
  const page = await open(t);
  assert.equal(page.mail().length, 0);
  const WAITING = { checked: [false, false], disabled: OFF, status: '', error: '' };
  for (const [reply, expected] of [
    [settings(true, false), { checked: [true, false], disabled: ON, status: '', error: '' }],
    [{ status: 500, json: { error: 'Databasen svarar inte.' } }, { ...WAITING, error: 'Databasen svarar inte.' }],
    [new TypeError('Failed to fetch'), { ...WAITING, error: GENERAL_ERROR }],
    [settings(false, true), { checked: [false, true], disabled: ON, status: '', error: '' }]
  ]) {
    await page.click('show-account');
    const call = page.mail().at(-1);
    assert.deepEqual([call.method, call.headers], ['GET', { 'X-Account': 'konto-nils' }]);
    assert.deepEqual(card(page), WAITING);
    await page.answer(call, reply);
    assert.deepEqual(card(page), expected);
    await page.click('back-from-account');
  }
});

test('(PU9) kortet säger Hämtar tills svaret kommer, och formuläret syns när valen sparas och efter ett fel', async (t) => {
  const page = await open(t);
  const shown = () => ['mail-loading', 'mail-form'].filter((id) => !page.dom.falt(id).hidden);
  assert.equal(accountViewHtml().includes('<p class="lead" id="mail-loading" role="status" hidden>Hämtar …</p>'), true);
  assert.deepEqual(shown(), ['mail-form']);
  await page.click('show-account');
  assert.deepEqual(shown(), ['mail-loading']);
  // Svaret på en tidigare öppning gäller inte.
  await page.click('back-from-account');
  await page.click('show-account');
  await page.answer(page.mail()[0], settings(true, true));
  assert.deepEqual(shown(), ['mail-loading']);
  await page.answer(page.mail()[1], settings(true, false));
  assert.deepEqual(shown(), ['mail-form']);
  await page.submit();
  assert.deepEqual(shown(), ['mail-form']);
  await page.answer(page.mail()[2], settings(true, false));
  await page.click('back-from-account');
  await page.click('show-account');
  await page.answer(page.mail()[3], new TypeError('Failed to fetch'));
  assert.deepEqual([shown(), card(page).error], [['mail-form'], GENERAL_ERROR]);
  // Utloggningen tar bort texten.
  await page.click('back-from-account');
  await page.click('show-account');
  page.state.me = SIGNED_OUT;
  await page.click('log-out');
  assert.deepEqual(shown(), ['mail-form']);
});

test('(UT12) sparandet: Sparat., eller felet med rutorna som användaren satte dem', async (t) => {
  const page = await open(t);
  await page.click('show-account');
  await page.answer(page.mail()[0], settings(false, false));
  page.dom.falt('mail-reminders').checked = true;
  for (const [reply, status, error] of [
    [{ status: 500, json: { error: 'Databasen svarar inte.' } }, '', 'Databasen svarar inte.'],
    [new TypeError('Failed to fetch'), '', GENERAL_ERROR],
    [settings(true, false), 'Sparat.', ''],
    [{ status: 500, json: {} }, '', GENERAL_ERROR]
  ]) {
    page.dom.falt('mail-save').focus();
    await page.submit();
    const call = page.mail().at(-1);
    assert.deepEqual([call.method, call.body], ['PUT', '{"reminders":true,"monthlyReport":false}']);
    assert.deepEqual(card(page), { checked: [true, false], disabled: OFF, status: '', error: '' });
    // Som i webbläsaren tappar knappen fokus när den slås av.
    assert.equal(page.dom.document.activeElement === page.dom.document.body, true);
    const sent = page.mail().length;
    await page.submit();
    assert.equal(page.mail().length, sent, 'ett andra klick skickade ett till');
    await page.answer(call, reply);
    assert.deepEqual(card(page), { checked: [true, false], disabled: ON, status, error });
    assert.equal(page.dom.document.activeElement.id, 'mail-save');
  }
  // Den som har rullat under tiden får inte sidan flyttad.
  page.dom.falt('mail-save').focus();
  await page.submit();
  page.dom.window.utlos('wheel');
  t.mock.method(page.dom.falt('mail-save'), 'focus', () => assert.fail('fokus flyttades'));
  await page.answer(page.mail().at(-1), settings(true, false));
  t.mock.restoreAll();
  // Fokus stannar hos den som har gått vidare i vyn.
  await page.submit();
  page.dom.falt('email-new').focus();
  await page.answer(page.mail().at(-1), settings(true, false));
  assert.equal(page.dom.document.activeElement.id, 'email-new');
  // Felet syns i månaden när Mitt konto har lämnats.
  await page.submit();
  await page.click('back-from-account');
  await page.answer(page.mail().at(-1), { status: 500, json: { error: 'Databasen svarar inte.' } });
  assert.equal(page.dom.falt('month-error').textContent, 'Valen för mejl sparades inte: Databasen svarar inte.');
});

test('(UT12) ett sent svar skrivs varken över en senare hämtning eller i ett annat konto', async (t) => {
  const page = await open(t);
  await page.click('show-account');
  await page.click('back-from-account');
  await page.click('show-account');
  const [first, second] = page.mail();
  await page.answer(second, settings(false, true));
  await page.answer(first, settings(true, false));
  assert.deepEqual(card(page).checked, [false, true]);

  await page.submit();
  const save = page.mail().at(-1);
  page.state.me = SIGNED_OUT;
  await page.click('log-out');
  assert.deepEqual(card(page), { checked: [false, false], disabled: OFF, status: '', error: '' });
  await page.answer(save, new TypeError('Failed to fetch'));
  assert.deepEqual(card(page), { checked: [false, false], disabled: OFF, status: '', error: '' });
});

test('(UT12) ett 401 på valen visar inloggningen, och ett 409 det andra kontot', async (t) => {
  for (const [name, status, me, view] of [['401', 401, SIGNED_OUT, 'login-view'], ['409', 409, BERIT, 'month-view']]) {
    await t.test(name, async (t2) => {
      const page = await open(t2);
      await page.click('show-account');
      page.state.me = me;
      await page.answer(page.mail()[0], { status, json: {} });
      assert.deepEqual(visible(page), [view]);
      assert.equal(card(page).error, '');
    });
  }
});

test('(UT12) stopplänken: adressen är ren före första anropet, och inget skickas före klicket', async (t) => {
  for (const [name, me, view] of [['inloggad', NILS, 'month-view'], ['utloggad', SIGNED_OUT, 'login-view']]) {
    await t.test(name, async (t2) => {
      const page = await open(t2, { me, hash: `#avregistrera=${KEY}` });
      assert.deepEqual(visible(page), ['unsubscribe-card', view]);
      assert.equal(page.historik[0], '/app');
      assert.equal(page.anrop.length > 0, true);
      assert.deepEqual([...new Set(page.locationsAtCalls)], ['']);
      assert.equal(page.anrop.some(({ url, body }) => `${url}${body}`.includes(KEY)), false);

      for (const [reply, text] of [
        [{ status: 500, json: { error: 'Databasen svarar inte.' } }, GENERAL_ERROR], [new TypeError('Failed to fetch'), GENERAL_ERROR],
        [{ status: 200, json: {} }, GENERAL_ERROR], [{ status: 404, json: { error: 'Länken är inte hel.' } }, 'Länken är inte hel.'], [{ status: 404, json: {} }, GENERAL_ERROR]
      ]) {
        page.dom.falt('unsubscribe-submit').focus();
        await page.click('unsubscribe-submit');
        assert.deepEqual([page.dom.falt('unsubscribe-submit').disabled, page.dom.falt('unsubscribe-error').textContent], [true, '']);
        await page.answer(page.stops().at(-1), reply);
        assert.deepEqual([page.dom.falt('unsubscribe-error').textContent, page.dom.falt('unsubscribe-status').textContent], [text, '']);
        assert.equal(page.dom.document.activeElement.id, 'unsubscribe-submit');
      }
      await page.click('unsubscribe-submit');
      const call = page.stops().at(-1);
      assert.deepEqual([page.stops().length, call.method, call.url, call.body], [6, 'POST', `/api/avregistrera/${KEY}`, undefined]);
      await page.answer(call, { status: 204 });
      assert.deepEqual([page.dom.falt('unsubscribe-error').textContent, page.dom.falt('unsubscribe-status').textContent], ['', DONE]);
      assert.deepEqual([page.dom.falt('unsubscribe-question').hidden, page.dom.document.activeElement.id], [true, 'unsubscribe-status']);
      assert.deepEqual(visible(page), ['unsubscribe-card', view]);
      assert.equal(page.mail().length, 0);
    });
  }
});

test('(UT12) stopplänken behåller resten av adressen, och en tom nyckel visar inget', async (t) => {
  await t.test('frågedelen', async (t2) => {
    const page = await open(t2, { me: SIGNED_OUT, hash: `#avregistrera=${KEY}`, search: '?registrera' });
    assert.equal(page.historik[0], '/app?registrera');
    assert.equal(page.dom.falt('login-title').textContent, 'Skapa konto');
  });
  await t.test('tom nyckel', async (t2) => {
    const page = await open(t2, { hash: '#avregistrera=' });
    assert.deepEqual([visible(page), page.historik[0]], [['month-view'], '/app']);
  });
  await t.test('en nyckel med andra tecken når bara sin egen väg', async (t2) => {
    const page = await open(t2, { hash: '#avregistrera=../mig' });
    await page.click('unsubscribe-submit');
    assert.equal(page.stops()[0].url, '/api/avregistrera/..%2Fmig');
  });
});

test('(UT12) en ny stopplänk i samma flik ställer frågan igen, och svaret på den förra skrivs inte', async (t) => {
  const page = await open(t, { hash: `#avregistrera=${KEY}` });
  const follow = (hash) => {
    globalThis.location.hash = hash;
    page.dom.window.utlos('hashchange');
  };
  await page.click('unsubscribe-submit');
  await page.answer(page.stops()[0], { status: 204 });
  assert.equal(page.dom.falt('unsubscribe-question').hidden, true);
  follow('#annat');
  assert.equal(page.dom.falt('unsubscribe-question').hidden, true);

  follow('#avregistrera=andra');
  const state = () => ['unsubscribe-question', 'unsubscribe-status', 'unsubscribe-submit'].map((id) => page.dom.falt(id)).map((field, i) => [field.hidden, field.textContent, field.disabled][i]);
  assert.deepEqual([page.historik.at(-1), state(), page.dom.document.activeElement.id], ['/app', [false, '', false], 'unsubscribe-submit']);
  await page.click('unsubscribe-submit');
  assert.equal(page.stops()[1].url, '/api/avregistrera/andra');
  follow('#avregistrera=tredje');
  await page.answer(page.stops()[1], { status: 204 });
  assert.deepEqual(state(), [false, '', false]);
});

test('(UT12) stopplänken i en öppen flik: ren adress, kortet från början, och svaret på den förra skrivs inte', async (t) => {
  const paste = async (key) => {
    globalThis.location.hash = `#avregistrera=${key}`;
    globalThis.window.utlos('hashchange');
    await flush();
  };
  const page = await open(t);
  const shown = () => ['unsubscribe-card', 'unsubscribe-question'].map((id) => !page.dom.falt(id).hidden)
    .concat(page.dom.falt('unsubscribe-submit').disabled, page.dom.falt('unsubscribe-status').textContent, page.dom.falt('unsubscribe-error').textContent, page.dom.document.activeElement.id);
  const FRESH = [true, true, false, '', '', 'unsubscribe-submit'];
  await paste('ett');
  assert.deepEqual([shown(), globalThis.location.hash, page.historik, page.stops().length], [FRESH, '', ['/app'], 0]);
  await page.click('unsubscribe-submit');
  await page.answer(page.stops()[0], { status: 204 });
  assert.equal(page.dom.falt('unsubscribe-question').hidden, true);

  await paste('två');
  assert.deepEqual(shown(), FRESH);
  await page.click('unsubscribe-submit');
  await paste('tre');
  assert.deepEqual(shown(), FRESH);
  await page.answer(page.stops()[1], { status: 204 });
  assert.deepEqual(shown(), FRESH);
  await page.click('unsubscribe-submit');
  assert.equal(page.stops()[2].url, '/api/avregistrera/tre');
  await paste('');
  assert.equal(page.dom.falt('unsubscribe-card').hidden, false);
});

test('(UT12) valen i ett öppet Mitt konto hämtas om när mejlen stängs av', async (t) => {
  const page = await open(t, { hash: `#avregistrera=${KEY}` });
  await page.click('show-account');
  await page.answer(page.mail()[0], settings(true, true));
  await page.click('unsubscribe-submit');
  await page.answer(page.stops()[0], { status: 204 });
  await page.answer(page.mail()[1], settings(false, false));
  assert.deepEqual(card(page), { checked: [false, false], disabled: ON, status: '', error: '' });
});
