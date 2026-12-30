import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createArtikelDom, createFetch, flush, loadNyhetsbrev } from './helpers/dom.js';
import { readNewsletterPages } from './helpers/sidor.js';

// (E8-21) ARKITEKTUR.md, "Etapp 8, paket 8.5", "Sidorna".

const TOKEN = 'nyckel-_1';
const GENERAL_ERROR = 'Det gick inte att nå servern. Försök igen.';
const pages = await readNewsletterPages();
const htmlOf = (file) => pages.find((page) => page.file === file).html;
const START = htmlOf('landning.html med nyhetsbrev');
const text = (dom, id) => dom.falt(id).textContent;

async function open(t, html, hash = '') {
  const dom = createArtikelDom(html);
  const hiddenBefore = dom.ids.filter((id) => dom.falt(id).hidden);
  const { fetch, anrop } = createFetch(() => null);
  const history = [];
  const location = { hash, pathname: '/nyhetsbrev/x' };
  const listeners = [];
  await loadNyhetsbrev(t, {
    document: dom.document, fetch, location,
    history: { replaceState: (state, title, url) => { location.hash = ''; history.push([url, anrop.length]); } },
    window: { addEventListener: (type, listener) => listeners.push([type, listener]) }
  });
  await flush();
  // En länk som öppnas i samma flik.
  const openLink = (next) => {
    location.hash = next;
    assert.deepEqual(listeners.map(([type]) => type), ['hashchange']);
    listeners[0][1]();
  };
  return { dom, anrop, hiddenBefore, history, location, openLink };
}

// Svaren som ger ett fel, med texten.
const FAILURES = [400, 404, 410, 429].map((status) => [{ status, json: { error: `Serverns text ${status}.` } }, `Serverns text ${status}.`]).concat([
  [{ status: 500, json: { error: 'Inte denna.' } }, GENERAL_ERROR], [{ status: 200, json: {} }, GENERAL_ERROR], [{ status: 429, json: {} }, GENERAL_ERROR], [{ status: 400, json: null }, GENERAL_ERROR]
]);

async function answer(call, reply) {
  if (reply === null) {
    call.kasta(new TypeError('Failed to fetch'));
  } else {
    call.svara(reply);
  }
  await flush();
}

test('(E8-21) formuläret är dolt före skriptet, skickar en gång per klick och visar varje svar', async (t) => {
  const { dom, anrop, hiddenBefore } = await open(t, START);
  assert.ok(hiddenBefore.includes('nyhetsbrev'));
  assert.match(START, /<input id="newsletter-email"[^>]* aria-describedby="newsletter-error" \/>/);
  assert.equal(dom.falt('nyhetsbrev').hidden, false);
  assert.equal(anrop.length, 0);
  const submit = () => {
    let prevented = 0;
    dom.falt('newsletter-form').utlos('submit', { preventDefault() { prevented += 1; } });
    assert.equal(prevented, 1);
  };
  dom.falt('newsletter-email').value = 'anna@example.se';
  for (const [reply, expected] of [...FAILURES, [null, GENERAL_ERROR]]) {
    const before = anrop.length;
    const focus = dom.falt('newsletter-email').fokusanrop;
    submit();
    submit();
    await flush();
    assert.equal(anrop.length, before + 1, 'ett andra klick skickade ett anrop till');
    assert.deepEqual([dom.falt('newsletter-submit').disabled, text(dom, 'newsletter-error')], [true, '']);
    const call = anrop.at(-1);
    assert.deepEqual([call.method, call.url, JSON.parse(call.body), call.headers], ['POST', '/api/nyhetsbrev', { email: 'anna@example.se' }, { 'Content-Type': 'application/json' }]);
    await answer(call, reply);
    assert.deepEqual(
      [dom.falt('newsletter-submit').disabled, text(dom, 'newsletter-error'), text(dom, 'newsletter-done'), dom.falt('newsletter-form').hidden, dom.falt('newsletter-email').fokusanrop],
      [false, expected, '', false, focus + 1]
    );
  }
  submit();
  await flush();
  await answer(anrop.at(-1), { status: 202 });
  assert.deepEqual(
    [dom.falt('newsletter-form').hidden, text(dom, 'newsletter-error'), text(dom, 'newsletter-done'), dom.falt('newsletter-done').fokusanrop],
    [true, '', 'Kolla din mejl. Är adressen inte redan med får du snart en länk att bekräfta med.', 1]
  );
});

for (const [action, label, done] of [
  ['bekrafta', 'Ja, jag vill ha nyhetsbrevet', 'Klart. Du får nyhetsbrevet.'],
  ['avsluta', 'Avsluta nyhetsbrevet', 'Klart. Adressen är borttagen och du får inga fler nyhetsbrev.']
]) {
  const html = htmlOf(`/nyhetsbrev/${action}`);
  test(`(E8-21) ${action}: knappen skickar nyckeln först när den trycks, och varje svar visas`, async (t) => {
    const { dom, anrop, hiddenBefore, history } = await open(t, html, `#token=${TOKEN}`);
    assert.deepEqual(hiddenBefore, ['newsletter-action']);
    assert.deepEqual([anrop.length, dom.falt('newsletter-action').hidden, dom.falt('newsletter-action').textContent], [0, false, label]);
    // Nyckeln är borta ur adressen före första anropet.
    assert.deepEqual(history, [['/nyhetsbrev/x', 0]]);
    const button = dom.falt('newsletter-action');
    for (const [reply, expected] of [...FAILURES, [null, GENERAL_ERROR]]) {
      button.utlos('click');
      await flush();
      assert.deepEqual([button.disabled, text(dom, 'newsletter-result')], [true, '']);
      const call = anrop.at(-1);
      assert.deepEqual([call.method, call.url, JSON.parse(call.body)], ['POST', `/api/nyhetsbrev/${action}`, { token: TOKEN }]);
      await answer(call, reply);
      assert.deepEqual([button.disabled, button.hidden, text(dom, 'newsletter-result')], [false, false, expected]);
    }
    assert.equal(button.fokusanrop, FAILURES.length + 1);
    button.utlos('click');
    await flush();
    await answer(anrop.at(-1), { status: 204 });
    assert.deepEqual([button.hidden, text(dom, 'newsletter-result'), dom.falt('newsletter-result').fokusanrop], [true, done, 1]);
  });

  test(`(E8-21) ${action}: en ny länk i samma flik ersätter den gamla, också när ett svar väntar`, async (t) => {
    const { dom, anrop, location, openLink } = await open(t, html);
    const button = dom.falt('newsletter-action');
    const press = async () => {
      button.utlos('click');
      await flush();
      return JSON.parse(anrop.at(-1).body).token;
    };
    openLink('#token=avkortad');
    assert.deepEqual([button.hidden, text(dom, 'newsletter-result'), location.hash], [false, '', '']);
    assert.equal(await press(), 'avkortad');
    openLink('#token=hel');
    assert.deepEqual([button.hidden, button.disabled, location.hash], [false, false, '']);
    // Svaret för den gamla länken skrivs inte.
    await answer(anrop[0], { status: 204 });
    assert.deepEqual([button.hidden, button.disabled, text(dom, 'newsletter-result')], [false, false, '']);
    assert.equal(await press(), 'hel');
    await answer(anrop.at(-1), { status: 204 });
    assert.deepEqual([button.hidden, text(dom, 'newsletter-result')], [true, done]);
    openLink('#token=');
    assert.deepEqual([button.hidden, text(dom, 'newsletter-result')], [true, 'Länken är inte komplett. Öppna den direkt från mejlet.']);
  });

  test(`(E8-21) ${action}: utan nyckel visas ingen knapp`, async (t) => {
    for (const hash of ['', '#', '#token=', '#annat=x']) {
      await t.test(hash, async (t2) => {
        const { dom, anrop } = await open(t2, html, hash);
        assert.deepEqual([dom.falt('newsletter-action').hidden, text(dom, 'newsletter-result'), anrop.length], [true, 'Länken är inte komplett. Öppna den direkt från mejlet.', 0]);
      });
    }
  });
}
