import assert from 'node:assert/strict';
import { test } from 'node:test';

import { logOutEverywhere, requestEmailChange } from '../src/server/account.js';
import { NOT_LOGGED_IN_MESSAGE } from '../src/server/auth.js';
import { exec, readRows, write } from '../src/server/db.js';
import { isReviewOwner, publishedReviews, removeReview } from '../src/server/reviews.js';
import { LIST, NOW, OWNER, REVIEW, draft, minutes, openReviews, setOwner } from './helpers/reviews.js';

// (RE3)-(RE6) och (RE9) ARKITEKTUR.md, "Recensioner".

const UNKNOWN_PATH = 'Okänd adress.';
const METHOD = 'Metoden stöds inte.';
const UNPARSABLE = 'Kunde inte tolka anropet.';
const TOO_LARGE = 'Anropet är för stort.';
const OTHER_ACCOUNT = 'Sidan visar ett annat konto än det du är inloggad på. Inget har ändrats. Ladda om sidan.';
const GONE = 'Recensionen finns inte.';
const INVALID = 'Ogiltigt val.';
const CHANGED = 'Recensionen har ändrats eller tagits bort. Listan är hämtad på nytt.';
const OWNER_WRITES = 'Kontot som godkänner recensioner kan inte skriva en egen.';
const OWNER_APPROVES = 'Du kan inte godkänna din egen recension.';

const answer = (res) => [res.statusCode, res.body];

test('(RE3) den egna recensionen: tom, sparad, läst, ändrad och borttagen', async (t) => {
  const { ok, send, rows, accounts } = await openReviews(t);
  assert.deepEqual(await ok(200, 'anna', 'GET', REVIEW), { review: null });
  assert.deepEqual(answer(await send('anna', 'DELETE', REVIEW)), [404, { error: GONE }]);

  const body = { stars: '4', name: ' Anna  A. ', body: 'Bra och\nlätt att använda.', status: 'approved', id: 'eget', user_id: accounts.berit.id };
  const saved = { stars: 4, name: 'Anna A.', body: 'Bra och lätt att använda.', status: 'waiting', updatedAt: NOW };
  assert.deepEqual(await ok(200, 'anna', 'PUT', REVIEW, { body }), { review: saved });
  assert.deepEqual(await ok(200, 'anna', 'GET', REVIEW), { review: saved });
  assert.deepEqual(await ok(200, 'berit', 'GET', REVIEW), { review: null });
  const [row] = await rows();
  assert.deepEqual({ ...row, id: null }, {
    user_id: accounts.anna.id, id: null, stars: 4, name: 'Anna A.', body: 'Bra och lätt att använda.', status: 'waiting', created_at: NOW, updated_at: NOW, decided_at: null
  });
  assert.match(row.id, /^[0-9a-f-]{36}$/);

  // Berit tar bara bort sin egen.
  await ok(200, 'berit', 'PUT', REVIEW, { body: draft('berit') });
  await ok(204, 'berit', 'DELETE', REVIEW);
  assert.deepEqual(await rows(), [row]);
  await ok(204, 'anna', 'DELETE', REVIEW);
  assert.deepEqual(await rows(), []);
});

test('(RE3) varje felsvar: 400, 401, 405, 409, 413 och 500, och inget skrivs', async (t) => {
  const { db, ok, send, rows, save, idOf, accounts } = await openReviews(t);
  await save('anna');
  const before = await rows();
  const judge = `${LIST}/${await idOf('anna')}`;
  const fields = [
    { field: 'stars', message: 'Välj mellan 1 och 5 stjärnor.' },
    { field: 'name', message: 'Skriv det namn som ska visas.' },
    { field: 'body', message: 'Texten måste vara minst 10 tecken.' }
  ];
  for (const raw of ['{}', '[]', 'null', '42']) {
    assert.deepEqual(answer(await send('anna', 'PUT', REVIEW, { raw })), [400, { error: fields[0].message, fieldErrors: fields }], raw);
  }
  const [link] = [{ field: 'body', message: 'Texten får inte innehålla länkar eller e-postadresser. Ha ett mellanslag efter varje punkt.' }];
  assert.deepEqual(answer(await send('anna', 'PUT', REVIEW, { body: { ...draft('anna'), body: 'Titta på exempel.test' } })), [400, { error: link.message, fieldErrors: [link] }]);
  for (const raw of ['', '{trasig', JSON.stringify({ ...draft('anna'), name: 'A\u0000' })]) {
    assert.deepEqual(answer(await send('anna', 'PUT', REVIEW, { raw })), [400, { error: UNPARSABLE }], raw);
  }
  for (const raw of ['', '{trasig', '[]', 'null', '{}', '{"status":"Approved"}', '{"status":["approved"]}', '{"status":null}', '{"status":true}']) {
    assert.deepEqual(answer(await send('agaren', 'PUT', judge, { raw })), [400, { error: INVALID }], raw);
  }
  const large = JSON.stringify({ x: 'a'.repeat(100001) });
  for (const [name, path] of [['anna', REVIEW], ['agaren', judge]]) {
    assert.deepEqual(answer(await send(name, 'PUT', path, { raw: large })), [413, { error: TOO_LARGE }]);
  }

  const calls = [['anna', 'GET', REVIEW], ['anna', 'PUT', REVIEW, draft('ny')], ['anna', 'DELETE', REVIEW], ['agaren', 'GET', LIST], ['agaren', 'PUT', judge, { status: 'approved' }]];
  for (const [name, method, path, body] of calls) {
    assert.deepEqual(answer(await send(null, method, path, { body })), [401, { error: NOT_LOGGED_IN_MESSAGE }], `${method} ${path}`);
    assert.deepEqual(answer(await send(name, method, path, { body, account: accounts.berit.id })), [409, { error: OTHER_ACCOUNT }], `${method} ${path}`);
    if (method !== 'GET') {
      assert.deepEqual(answer(await send(name, method, path, { body, account: null })), [409, { error: OTHER_ACCOUNT }], `${method} ${path} utan X-Account`);
    }
  }
  for (const [method, path] of [['POST', REVIEW], ['HEAD', REVIEW], ['PATCH', REVIEW], ['POST', LIST], ['PUT', LIST], ['DELETE', LIST], ['HEAD', LIST], ['GET', judge], ['DELETE', judge], ['POST', judge], ['PATCH', judge]]) {
    assert.deepEqual(answer(await send('agaren', method, path)), [405, { error: METHOD }], `${method} ${path}`);
  }
  for (const path of [`${REVIEW}/x`, `${LIST}/`, `${LIST}/a/b`]) {
    assert.deepEqual(answer(await send('agaren', 'PUT', path, { body: { status: 'denied' } })), [404, { error: UNKNOWN_PATH }], path);
  }
  assert.deepEqual(await rows(), before);

  t.mock.method(console, 'error', () => {});
  await exec(db, 'DROP TABLE reviews');
  for (const [name, method, path, body] of calls) {
    const res = await send(name, method, path, { body });
    assert.equal(res.statusCode, 500, `${method} ${path}`);
    assert.match(res.body.error, /^Det gick inte att (läsa dina uppgifter|spara)\. Försök igen\.$/);
  }
  await ok(200, 'anna', 'GET', '/api/mig');
});

test('(RE3) två samtidiga PUT ger en rad, och svaret är den egna sparningens', async (t) => {
  const { ok, rows, accounts } = await openReviews(t);
  for (let round = 0; round < 5; round += 1) {
    const names = [`Anna ${round}`, `Siv ${round}`];
    const saved = await Promise.all(names.map((name) => ok(200, 'anna', 'PUT', REVIEW, { body: { ...draft('anna'), name } })));
    assert.deepEqual(saved.map(({ review }) => review.name), names);
    const found = await rows();
    assert.equal(found.length, 1);
    assert.equal(found[0].user_id, accounts.anna.id);
    assert.equal(names.includes(found[0].name), true);
  }
});

test('(RE3) samma innehåll igen behåller godkännandet och id:t, och varje ändrat fält för sig ger väntande och ett nytt id', async (t) => {
  const { save, judge, rows } = await openReviews(t);
  await save('anna');
  let time = 1;
  for (const status of ['approved', 'denied']) {
    for (const changes of [{ name: `Siv ${status}` }, { body: `En annan text ${status}` }, { stars: status === 'approved' ? 1 : 5 }]) {
      await judge('anna', status, minutes(time));
      const [before] = await rows();
      assert.deepEqual([before.status, before.decided_at], [status, minutes(time)]);
      const same = { stars: before.stars, name: `  ${before.name} `, body: before.body };
      assert.deepEqual(await save('anna', same, minutes(time + 1)), { stars: before.stars, name: before.name, body: before.body, status, updatedAt: before.updated_at });
      assert.deepEqual(await rows(), [before], 'samma innehåll ändrar inget');

      const next = { stars: before.stars, name: before.name, body: before.body, ...changes };
      assert.deepEqual(await save('anna', next, minutes(time + 2)), { ...next, status: 'waiting', updatedAt: minutes(time + 2) });
      const [after] = await rows();
      assert.notEqual(after.id, before.id);
      assert.deepEqual(after, { ...before, ...next, id: after.id, status: 'waiting', updated_at: minutes(time + 2), decided_at: null });
      assert.equal(after.created_at, NOW);
      time += 3;
    }
  }
});

test('(RE4) isReviewOwner: tom, blanksteg och saknad variabel ger ingen ägare, och jämförelsen är normaliserad på båda sidor', () => {
  for (const [email, value, expected] of [
    ['', '', false], [undefined, undefined, false], ['', undefined, false], ['', '   ', false], [undefined, '', false], [OWNER, '', false], [OWNER, undefined, false],
    [OWNER, OWNER, true], [OWNER, `  ${OWNER.toUpperCase()}\n`, true], [` ${OWNER.toUpperCase()} `, OWNER, true], [`x${OWNER}`, OWNER, false], ['anna@example.se', OWNER, false], ['', OWNER, false]
  ]) {
    assert.equal(isReviewOwner(email, value === undefined ? {} : { REVIEW_OWNER_EMAIL: value }), expected, `${email} mot ${JSON.stringify(value)}`);
  }
});

test('(RE4) bara ägaren når listan och avgörandet, och alla andra får samma svar som för en okänd väg, innan kroppen läses', async (t) => {
  const { db, ok, send, save, idOf, rows, accounts } = await openReviews(t);
  await save('anna');
  const id = await idOf('anna');
  const before = await rows();
  const unknown = answer(await send('anna', 'GET', '/api/finns-inte'));
  assert.deepEqual(unknown, [404, { error: UNKNOWN_PATH }]);
  const tryAll = async (name, label) => {
    for (const [method, path] of [['GET', LIST], ['PUT', `${LIST}/${id}`], ['PUT', `${LIST}/finns-inte`]]) {
      for (const options of [{ body: { status: 'approved' } }, { raw: '{trasig' }, { raw: 'x'.repeat(100001) }, { account: null }, { account: accounts.berit.id }]) {
        assert.deepEqual(answer(await send(name, method, path, options)), unknown, `${label} ${method} ${path}`);
      }
    }
    const me = await ok(200, name, 'GET', '/api/mig');
    assert.deepEqual(me, { email: accounts[name].email, id: accounts[name].id, mailings: false }, label);
  };
  await tryAll('anna', 'inte ägare');
  for (const value of [undefined, '', ' \t ', `x${OWNER}`]) {
    setOwner(value);
    await tryAll('agaren', JSON.stringify(value));
  }
  assert.deepEqual(await rows(), before);

  // Variabeln läses vid varje anrop.
  setOwner(`  ${OWNER.toUpperCase()}  `);
  assert.deepEqual(await ok(200, 'agaren', 'GET', '/api/mig'), { email: OWNER, id: accounts.agaren.id, mailings: false, reviewOwner: true });
  await ok(204, 'agaren', 'PUT', `${LIST}/${id}`, { body: { status: 'approved' } });

  // Byter ägaren adress upphör rätten.
  await write(db, 'UPDATE users SET email = ? WHERE id = ?', ['ny@example.se', accounts.agaren.id]);
  accounts.agaren.email = 'ny@example.se';
  await tryAll('agaren', 'bytt adress');
});

test('(RE5) varje status kan sättas från varje annan, oavsett antalet stjärnor, och Ångra tar bort tiden', async (t) => {
  const { save, judge, rows, ok, list } = await openReviews(t);
  await save('anna', { stars: 1 });
  await save('berit', { stars: 5 });
  for (const [name, stars] of [['anna', 1], ['berit', 5]]) {
    let time = 1;
    for (const status of ['approved', 'denied', 'approved', 'waiting', 'denied', 'waiting', 'waiting', 'approved', 'approved']) {
      const before = await rows();
      await judge(name, status, minutes(time));
      const expected = before.map((row) => (row.name === name ? { ...row, status, decided_at: status === 'waiting' ? null : minutes(time) } : row));
      assert.deepEqual(await rows(), expected, `${stars} ${status}`);
      assert.equal((await list()).waiting, expected.filter((row) => row.status === 'waiting').length);
      assert.equal((await ok(200, name, 'GET', REVIEW)).review.status, status);
      time += 1;
    }
  }
});

test('(RE5) ett gammalt id ger 409 efter en ändring och efter ta bort och skriv ny, och rör inte den nya texten', async (t) => {
  const { save, send, rows, idOf, ok } = await openReviews(t);
  await save('anna');
  const seen = await idOf('anna');
  await save('anna', { body: 'En annan text nu' });
  const changed = await idOf('anna');
  await ok(204, 'anna', 'DELETE', REVIEW);
  const judge = (id, status) => send('agaren', 'PUT', `${LIST}/${id}`, { body: { status } });
  for (const id of [seen, changed]) {
    assert.deepEqual(answer(await judge(id, 'approved')), [409, { error: CHANGED }]);
  }
  await save('anna');
  const before = await rows();
  for (const id of [seen, changed, 'finns-inte']) {
    for (const status of ['approved', 'denied', 'waiting']) {
      assert.deepEqual(answer(await judge(id, status)), [409, { error: CHANGED }], `${id} ${status}`);
    }
  }
  assert.deepEqual(await rows(), before);
});

test('(RE5) ägarens lista: ordningen, antalet väntande, högst hundra per status, och varken adress eller konto', async (t) => {
  const { db, ok, list, accounts } = await openReviews(t);
  assert.deepEqual(await list(), { waiting: 0, reviews: [] });
  const add = async (id, status, updated, decided, stars) => {
    await write(db, "INSERT INTO users (id, email, password_hash, password_salt, created_at) VALUES (?, ?, '', '', ?)", [`konto-${id}`, `${id}@example.se`, NOW]);
    await write(
      db,
      'INSERT INTO reviews (user_id, id, stars, name, body, status, created_at, updated_at, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [`konto-${id}`, id, stars, `Namn ${id}`, 'Tio tecken eller mer', status, minutes(-99), minutes(updated), decided === null ? null : minutes(decided)]
    );
  };
  // Stjärnorna, id:na och tiderna går åt var sitt håll, så att bara regeln ger ordningen.
  await add('d', 'waiting', 3, null, 5);
  await add('c', 'waiting', 1, null, 1);
  await add('b', 'waiting', 2, null, 3);
  await add('a', 'waiting', 2, null, 4);
  await add('g', 'approved', 9, 4, 1);
  await add('f', 'approved', 1, 6, 2);
  await add('e', 'approved', 5, 4, 5);
  await add('i', 'denied', 8, 5, 4);
  await add('h', 'denied', 2, 7, 1);
  const { waiting, reviews } = await list();
  assert.equal(waiting, 4);
  assert.deepEqual(reviews.map(({ id }) => id).join(''), 'cabdfeghi');
  assert.deepEqual(reviews[0], { id: 'c', stars: 1, name: 'Namn c', body: 'Tio tecken eller mer', status: 'waiting', updatedAt: minutes(1) });
  const text = JSON.stringify(reviews);
  assert.equal(text.includes('@') || text.includes('konto-') || text.includes(accounts.agaren.id), false);

  await write(db, `INSERT INTO users (id, email, password_hash, password_salt, created_at) SELECT 'm-' || n, 'm-' || n, '', '', '${NOW}' FROM generate_series(1, 303) n`);
  await write(db, `INSERT INTO reviews (user_id, id, stars, name, body, status, created_at, updated_at, decided_at)
    SELECT 'm-' || n, 'm-' || n, 3, 'Siv', 'Tio tecken eller mer', (ARRAY['waiting', 'approved', 'denied'])[n % 3 + 1], '${NOW}', '${minutes(50)}', CASE WHEN n % 3 = 0 THEN NULL ELSE '${minutes(-50)}' END
      FROM generate_series(1, 303) n`);
  const many = await ok(200, 'agaren', 'GET', LIST);
  assert.equal(many.waiting, 105);
  assert.deepEqual(['waiting', 'approved', 'denied'].map((status) => many.reviews.filter((review) => review.status === status).length), [100, 100, 100]);
  assert.deepEqual(many.reviews.slice(0, 4).map(({ id }) => id).join(''), 'cabd');
});

test('(RE6) en session som spärras medan kroppen väntar ger 401, och inget ändras', async (t) => {
  const { db, begin, save, idOf, rows, ok, accounts } = await openReviews(t);
  await save('anna');
  const id = await idOf('anna');
  const calls = {
    anna: ['PUT', REVIEW, { ...draft('anna'), name: 'Kapad' }],
    agaren: ['PUT', `${LIST}/${id}`, { status: 'denied' }]
  };
  for (const [name, [method, path, body]] of Object.entries(calls)) {
    const held = begin(name, method, path, { body });
    assert.equal(await held.isReading(), true);
    const before = await rows();
    await logOutEverywhere(db, { userId: accounts[name].id, now: NOW });
    assert.deepEqual(answer(await held.finish()), [401, { error: NOT_LOGGED_IN_MESSAGE }], name);
    assert.deepEqual(await rows(), before, name);
  }

  // DELETE har ingen kropp att vänta på.
  const remove = (sessionToken) => removeReview(db, { userId: accounts.anna.id, sessionToken, now: NOW });
  const before = await rows();
  assert.deepEqual(await remove(accounts.anna.token), { status: 401, message: NOT_LOGGED_IN_MESSAGE });
  assert.deepEqual(await remove(accounts.berit.token), { status: 401, message: NOT_LOGGED_IN_MESSAGE }, 'ett annat kontos session');
  assert.deepEqual(await rows(), before);
  await ok(200, 'berit', 'GET', REVIEW);
});

test('(RE6) utan spärren går samma anrop igenom', async (t) => {
  const { db, begin, save, idOf, rows, accounts } = await openReviews(t);
  await save('anna');
  const saved = begin('anna', 'PUT', REVIEW, { body: { ...draft('anna'), name: 'Siv' } });
  assert.equal(await saved.isReading(), true);
  assert.equal((await saved.finish()).statusCode, 200);
  const judged = begin('agaren', 'PUT', `${LIST}/${await idOf('anna')}`, { body: { status: 'denied' } });
  assert.equal(await judged.isReading(), true);
  assert.equal((await judged.finish()).statusCode, 204);
  assert.deepEqual((await rows()).map(({ name, status }) => [name, status]), [['Siv', 'denied']]);
  assert.deepEqual(await removeReview(db, { userId: accounts.anna.id, sessionToken: accounts.anna.token, now: NOW }), { status: 204 });
});

test('(RE6) byter ägaren adress medan avgörandet väntar blir svaret 404, och blir kontot ägare medan sparningen väntar 403', async (t) => {
  const { db, begin, save, idOf, rows, accounts } = await openReviews(t);
  await save('anna');
  const before = await rows();
  const judged = begin('agaren', 'PUT', `${LIST}/${await idOf('anna')}`, { body: { status: 'approved' } });
  const saved = begin('berit', 'PUT', REVIEW, { body: draft('berit') });
  assert.equal(await judged.isReading(), true);
  assert.equal(await saved.isReading(), true);
  await write(db, "UPDATE users SET email = 'ny@example.se' WHERE id = ?", [accounts.agaren.id]);
  await write(db, 'UPDATE users SET email = ? WHERE id = ?', [OWNER, accounts.berit.id]);
  assert.deepEqual(answer(await judged.finish()), [404, { error: UNKNOWN_PATH }]);
  assert.deepEqual(answer(await saved.finish()), [403, { error: OWNER_WRITES }]);
  assert.deepEqual(await rows(), before);
});

test('(RE9) ägaren kan inte spara en egen recension, och får veta det innan kroppen läses', async (t) => {
  const { send, begin, rows, ok } = await openReviews(t);
  for (const options of [{ body: draft('agaren') }, { raw: '{trasig' }, { raw: '{}' }, { raw: 'x'.repeat(100001) }]) {
    assert.deepEqual(answer(await send('agaren', 'PUT', REVIEW, options)), [403, { error: OWNER_WRITES }]);
  }
  // Svaret kommer utan att kroppen har skickats.
  assert.equal(await begin('agaren', 'PUT', REVIEW).isReading(), false);
  assert.deepEqual(await rows(), []);
  assert.deepEqual(await ok(200, 'agaren', 'GET', REVIEW), { review: null });
});

test('(RE9) ägarens recension från före ägarskapet syns inte i listan eller på startsidan, kan inte godkännas men går att ta bort', async (t) => {
  const { insert, list, send, rows, ok, save } = await openReviews(t);
  await save('anna');
  for (const status of ['waiting', 'denied', 'approved']) {
    await insert('agaren', status);
    const { waiting, reviews } = await list();
    assert.deepEqual([waiting, reviews.map(({ name }) => name)], [1, ['anna']], status);
    assert.deepEqual(publishedReviews(), [], status);
    const own = `${LIST}/sql-agaren`;
    const before = await rows();
    assert.deepEqual(answer(await send('agaren', 'PUT', own, { body: { status: 'approved' } })), [403, { error: OWNER_APPROVES }], status);
    assert.deepEqual(await rows(), before, status);
    for (const allowed of ['denied', 'waiting']) {
      await ok(204, 'agaren', 'PUT', own, { body: { status: allowed } });
      assert.equal((await ok(200, 'agaren', 'GET', REVIEW)).review.status, allowed);
    }
    await ok(204, 'agaren', 'DELETE', REVIEW);
    assert.equal((await rows()).length, 1);
  }
});

const CODE = '123456';

test('(RE9) en godkänd recension försvinner ur minnet när kontot byter till ägarens adress, och utan ägare visas alla', async (t) => {
  const { db, insert, send, accounts } = await openReviews(t, ['anna', 'berit']);
  await insert('anna');
  await insert('berit');
  const names = () => publishedReviews().map(({ name }) => name).sort();
  const requestChange = async () => requestEmailChange(db, {
    userId: accounts.anna.id, sessionToken: accounts.anna.token, email: OWNER, ip: '10.0.0.1', now: NOW, makeCode: () => CODE,
    sendOld: async () => 'sent', sendNew: async () => 'sent'
  });
  const { token } = await requestChange();
  const change = (codes) => send('anna', 'PUT', '/api/mig/epost', { body: { token, oldCode: CODE, newCode: CODE, ...codes } });
  assert.equal((await change({ newCode: '654321' })).statusCode, 400);
  assert.deepEqual(names(), ['anna', 'berit'], 'läses om också efter ett nej');
  assert.equal((await change()).statusCode, 200);
  assert.deepEqual((await readRows(db, 'SELECT email FROM users WHERE id = ?', [accounts.anna.id])), [{ email: OWNER }]);
  assert.deepEqual(names(), ['berit']);

  setOwner(undefined);
  await send('berit', 'DELETE', REVIEW);
  assert.deepEqual(names(), ['anna']);
  setOwner('   ');
  await send('berit', 'DELETE', REVIEW);
  assert.deepEqual(names(), ['anna']);
});
