import assert from 'node:assert/strict';
import { test } from 'node:test';

import { articlePath, createArticleStore } from '../src/server/articles.js';
import { checklistPath, createChecklistStore, pdfPath } from '../src/server/checklists.js';
import { createGlossaryStore, wordPath } from '../src/server/glossary.js';
import { createTipStore } from '../src/server/tips.js';
import { TOMMA_LAGER, provkatalog, startaServer, useEnv } from './helpers/innehall.js';

// ARKITEKTUR.md, "Etapp 8, paket 8.1": (E8-5). En publicerad text får inte länka till ett utkast.

const B = 'https://exempel.test';

async function iDrift(t, stores) {
  Object.assign(process.env, { NODE_ENV: 'production', APP_URL: B });
  const { get } = await startaServer(t, stores);
  const sitemap = (await get('/sitemap.xml')).body;
  return { get, sitemap, sidor: [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, adress]) => adress.slice(B.length)) };
}

// [sida, adress] för varje egen href och src som inte ger 200.
async function dodaLankar({ get, sidor }) {
  const provade = new Map();
  const doda = [];
  for (const sida of sidor) {
    const { status, body } = await get(sida);
    assert.equal(status, 200, sida);
    for (const [, adress] of body.matchAll(/\s(?:href|src)="(\/[^"#]*)/g)) {
      if (!provade.has(adress)) {
        provade.set(adress, (await get(adress)).status);
      }
      if (provade.get(adress) !== 200) {
        doda.push([sida, adress]);
      }
    }
  }
  return doda;
}

// Adresserna till allt som är märkt som utkast i projektets egna filer.
async function utkast() {
  const finns = async (store, adresser) => (await store.read()).filter(({ draft }) => draft).flatMap(adresser);
  return [
    ...await finns(createArticleStore(), (artikel) => [articlePath(artikel), ...[artikel.image, artikel.share].filter(Boolean).map((namn) => `/artiklar/${namn}`)]),
    ...await finns(createGlossaryStore(), (ord) => [wordPath(ord)]),
    ...await finns(createChecklistStore(), (lista) => [checklistPath(lista), pdfPath(lista)])
  ];
}

test('(E8-5) i drift leder varje länk och bild på sidorna i sitemapen till något som finns', async (t) => {
  useEnv(t);
  const drift = await iDrift(t);
  assert.ok(drift.sidor.length >= 20);
  assert.deepEqual(await dodaLankar(drift), []);
});

test('(E8-5) i drift ger varje utkast 404, och ingen sida nämner det', async (t) => {
  useEnv(t);
  const adresser = await utkast();
  const tips = (await createTipStore().read()).filter(({ draft }) => draft);
  const { get, sitemap, sidor } = await iDrift(t);
  const texter = [sitemap, ...await Promise.all([...sidor, '/app'].map(async (sida) => (await get(sida)).body))];
  for (const adress of adresser) {
    const { status, body } = await get(adress);
    assert.deepEqual([status, body], [404, ''], adress);
    const namnd = new RegExp(`${adress.replaceAll('.', '\\.')}["<?#]`);
    assert.deepEqual(texter.filter((text) => namnd.test(text)), [], `${adress} nämns i drift`);
  }
  for (const { title } of tips) {
    assert.deepEqual(texter.filter((text) => text.includes(title)), [], `tipset ${title} visas i drift`);
  }
});

test('(E8-5) en publicerad text som länkar till ett utkast hittas', async (t) => {
  useEnv(t);
  const artikel = (extra, text) => `---\ntitle: En provartikel för länkar\ndescription: ${'b'.repeat(70)}\ncategory: PROV\ningress: ${'i'.repeat(40)}\nimage: prov.svg\nalt: En bild av mynt\npublished: 2026-12-27\n${extra}---\n${text}\n`;
  const dir = await provkatalog(t, {
    'prov.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'klar.md': artikel('', 'Läs [utkastet](/artiklar/utkast).'), 'utkast.md': artikel('draft: true\n', 'Text.')
  });
  const drift = await iDrift(t, { ...TOMMA_LAGER, articles: createArticleStore({ dir }) });
  assert.deepEqual(await dodaLankar(drift), [['/artiklar/klar', '/artiklar/utkast']]);
});
