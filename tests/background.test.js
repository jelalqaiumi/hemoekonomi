import assert from 'node:assert/strict';
import { test } from 'node:test';

import { backgroundIdle, runInBackground } from '../src/server/background.js';

// (GL3) ARKITEKTUR.md, "Etapp 1", "Glömt lösenord".

function hold() {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

test('(GL3) ett kast loggas med sin etikett och når inte processen', async (t) => {
  const rows = t.mock.method(console, 'error', () => undefined);
  runInBackground('prov-async', async () => {
    throw new TypeError('anna@example.se');
  });
  runInBackground('prov-synk', () => {
    throw new TypeError('anna@example.se');
  });
  await backgroundIdle();
  const texts = rows.mock.calls.map((call) => call.arguments[0]);
  assert.equal(texts.length, 2);
  assert.match(texts[0], /^Fel: prov-synk \(TypeError/);
  assert.match(texts[1], /^Fel: prov-async \(TypeError/);
  assert.equal(texts.join().includes('anna'), false);
});

test('(GL3) backgroundIdle väntar på varje jobb, också ett som startar under väntan', async () => {
  const [first, second, third] = [hold(), hold(), hold()];
  const done = [];
  runInBackground('ett', () => first.promise.then(() => done.push('ett')));
  runInBackground('två', () => second.promise.then(() => done.push('två')));
  const idle = backgroundIdle().then(() => done.push('ledig'));
  runInBackground('tre', () => third.promise.then(() => done.push('tre')));
  for (const [i, { release }] of [first, second, third].entries()) {
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(done.length, i, done.join());
    release();
  }
  await idle;
  assert.deepEqual(done, ['ett', 'två', 'tre', 'ledig']);
  await backgroundIdle();
});
