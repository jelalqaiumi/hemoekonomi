import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';

import { createContentStore, lengthCheck, parseContent } from '../src/server/content.js';
import { provkatalog, useEnv, useLog } from './helpers/innehall.js';

// ARKITEKTUR.md, "Etapp 8, paket 8.1": (E8-1). Lagret för artiklarna prövas i articles.test.js.

const REGLER = { namn: { check: lengthCheck(2, 5) }, draft: { check: () => null, optional: true } };
const fil = (namn, extra = '') => `---\nnamn: ${namn}\n${extra}---\nText.\n`;

function lager(dir) {
  return createContentStore({
    dir,
    parse: (slug, source) => {
      const { values, errors } = parseContent(slug, source, REGLER);
      return errors.length > 0 ? { errors } : { item: { slug, namn: values.namn, draft: values.draft !== undefined } };
    },
    compare: (a, b) => a.namn.localeCompare(b.namn, 'sv'),
    readFailed: 'Provet gick inte att läsa.',
    broken: (fileName, errors) => `Provet ${fileName}: ${errors.join(' ')}`
  });
}
const slugs = async (store) => (await store.read()).map(({ slug }) => slug);

test('(E8-1) en trasig fil utelämnas och loggas en gång med lagrets egen text, och de andra visas i ordning', async (t) => {
  useEnv(t);
  const logg = useLog(t);
  const dir = await provkatalog(t, {
    'a-sist.md': fil('Ö'.repeat(2)), 'b-forst.md': fil('Aa'), 'trasig.md': fil('x'), 'ansi.md': Buffer.from([0xe5]), 'Fel_namn.md': fil('Bb'),
    'utan.md': 'Text.', 'annat.txt': 'x'
  });
  const store = lager(dir);
  assert.deepEqual([await slugs(store), await slugs(store)], [['b-forst', 'a-sist'], ['b-forst', 'a-sist']]);
  assert.deepEqual(logg.sort(), [
    'Provet Fel_namn.md: Filnamnet ska ha a\u2013z, 0\u20139 och bindestreck mellan orden, och högst 60 tecken.',
    'Provet ansi.md: Filen är inte sparad som UTF-8.',
    'Provet trasig.md: rad 2: namn ska ha 2\u20135 tecken.',
    'Provet utan.md: rad 1: Filen ska börja med ett huvud mellan två rader med ---.'
  ]);
  const saknas = lager(path.join(dir, 'finns-inte'));
  assert.deepEqual([await saknas.read(), await saknas.read(), logg.slice(4)], [[], [], ['Provet gick inte att läsa.']]);
});

test('(E8-1) ett utkast finns bara utanför drift, där katalogen läses vid varje anrop', async (t) => {
  useEnv(t);
  const dir = await provkatalog(t, { 'klar.md': fil('Aa'), 'utkast.md': fil('Bb', 'draft: true\n') });
  const store = lager(dir);
  assert.deepEqual(await slugs(store), ['klar', 'utkast']);
  process.env.NODE_ENV = 'production';
  assert.deepEqual(await slugs(store), ['klar']);
  await fs.writeFile(path.join(dir, 'ny.md'), fil('Cc'));
  assert.deepEqual(await slugs(store), ['klar'], 'drift läste katalogen igen');
  delete process.env.NODE_ENV;
  assert.deepEqual(await slugs(store), ['klar', 'utkast', 'ny']);
});
