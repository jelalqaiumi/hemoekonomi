import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';

import { checklistPaths, createChecklistStore, parseChecklist } from '../src/server/checklists.js';
import { getChecklistDir } from '../src/server/paths.js';
import { TOMMA_LAGER, provkatalog, startaServer, useEnv, useLog, utanSvensktForval } from './helpers/innehall.js';
import { assertUnknown } from './helpers/saknas.js';

// ARKITEKTUR.md, "Etapp 8, paket 8.2": (E8-7) till (E8-9).

const INGRESS = 'En provlista som bara finns i projektets tester.';
const BESKRIVNING = 'En checklista som bara finns i testerna, med en beskrivning som är tillräckligt lång.';
const lista = (antal, rubriker = 2) => [...Array(rubriker).keys()]
  .map((i) => `## Del ${i + 1}\n\n${'- Gör en sak\n'.repeat(i === 0 ? antal - (rubriker - 1) : 1)}`).join('\n');

function kalla(andringar = {}, text = lista(10)) {
  const rader = Object.entries({ title: 'Provlista <1>', description: BESKRIVNING, ingress: INGRESS, ...andringar }).filter(([, varde]) => varde !== null);
  return `---\n${rader.map(([nyckel, varde]) => `${nyckel}: ${varde}`).join('\n')}\n---\n${text}\n`;
}
const felen = (source) => parseChecklist('prov', source, []).errors ?? [];

test('(E8-7) varje fält, texten och antalet punkter prövas på båda sidor om sin gräns', () => {
  for (const [falt, rad, min, max] of [['title', 2, 10, 41], ['description', 3, 70, 160], ['ingress', 4, 40, 160]]) {
    const fel = [`rad ${rad}: ${falt} ska ha ${min}\u2013${max} tecken.`];
    for (const [langd, vantat] of [[min - 1, fel], [min, []], [max, []], [max + 1, fel]]) {
      assert.deepEqual(felen(kalla({ [falt]: 'å'.repeat(langd) })), vantat, `${falt} ${langd}`);
    }
    assert.deepEqual(felen(kalla({ [falt]: null })), [`rad 1: Nyckeln ${falt} saknas.`]);
  }
  assert.deepEqual(felen(kalla({ draft: 'true' })), []);
  const bara = ['En checklista har bara rubriker och punkter.'];
  const antal = (rubriker, punkter) => [`Checklistan ska ha minst två rubriker och 10\u201340 punkter, och har ${rubriker} och ${punkter}.`];
  for (const [text, fel] of [
    [lista(9), antal(2, 9)], [lista(10), []], [lista(40), []], [lista(41), antal(2, 41)], [lista(10, 1), antal(1, 10)], [lista(12, 3), []],
    [`${lista(10)}\nEtt stycke.`, bara], [`${lista(10)}\n### Underrubrik`, bara], [`${lista(10)}\n1. Ett\n2. Två`, bara],
    [`${lista(10)}\n::: knapp\ntext: Testa\nhref: /app\n:::`, bara]
  ]) {
    assert.deepEqual(felen(kalla({}, text)), fel, text.slice(-40));
  }
});

const PDF = '%PDF-1.4\nprov';

async function starta(t, filer) {
  useEnv(t);
  const dir = await provkatalog(t, filer);
  return startaServer(t, { ...TOMMA_LAGER, checklists: createChecklistStore({ dir }) });
}

test('(E8-8) sidan, listan och PDF:en', async (t) => {
  utanSvensktForval(t);
  const { bas, get } = await starta(t, {
    'prov.md': kalla(), 'prov.pdf': PDF, 'utan.md': kalla({ title: 'Anna-lista utan PDF', draft: 'true' })
  });
  const sida = await get('/checklistor/prov');
  assert.deepEqual([sida.status, sida.headers['content-type'], sida.headers['x-robots-tag']], [200, 'text/html; charset=utf-8', undefined]);
  for (const text of [
    '<title>Provlista &lt;1&gt; | Hem och Ekonomi</title>', `<meta name="description" content="${BESKRIVNING}" />`,
    `<meta property="og:image" content="${bas}/bilder/delning-checklistor.png" />`, `<link rel="canonical" href="${bas}/checklistor/prov" />`,
    `<article class="artikel checklista">
<div class="block block-smal">
<h1>Provlista &lt;1&gt;</h1>
<p class="artikel-ingress">${INGRESS}</p>
<p class="artikel-knapp"><a class="knapp knapp-guld" href="/checklistor/prov.pdf">Ladda ner som PDF</a></p>
<div class="artikel-text">
<h2>Del 1</h2>
<ul>`,
    `</div>
<p class="artikel-ansvar">Checklistan är allmän information och inte finansiell rådgivning.</p>
<p class="checklista-fler"><a href="/checklistor">Fler checklistor</a></p>`
  ]) {
    assert.ok(sida.body.includes(text), text);
  }
  const pdf = await get('/checklistor/prov.pdf', { 'Accept-Encoding': 'gzip, br' });
  assert.deepEqual(
    [pdf.status, pdf.body, ...['content-type', 'content-disposition', 'cache-control', 'content-encoding', 'content-security-policy'].map((namn) => pdf.headers[namn])],
    [200, PDF, 'application/pdf', 'attachment; filename="prov.pdf"', 'no-cache', undefined, "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"]
  );
  assert.equal((await get('/checklistor/prov.pdf', { 'If-None-Match': pdf.headers.etag })).status, 304);

  const utan = await get('/checklistor/utan');
  assert.deepEqual([utan.status, utan.headers['x-robots-tag'], utan.body.includes('Ladda ner'), utan.body.includes('.pdf')], [200, 'noindex', false, false]);
  assert.ok(utan.body.includes('<p class="artikel-utkast">Utkast. Syns inte på hemochekonomi.se.</p>\n<h1>Anna-lista utan PDF</h1>'));
  const alla = await get('/checklistor');
  for (const text of ['<title>Checklistor om hem och ekonomi | Hem och Ekonomi</title>', `<h1>Checklistor</h1>
<p class="artikel-ingress">Att läsa här eller ladda ner och skriva ut.</p>
<ul class="artikel-text-lista">
<li><a href="/checklistor/utan">Anna-lista utan PDF</a>: ${INGRESS} (Utkast)</li>
<li><a href="/checklistor/prov">Provlista &lt;1&gt;</a>: ${INGRESS}</li>
</ul>`]) {
    assert.ok(alla.body.includes(text), text);
  }
  assert.ok((await get('/artiklar')).body.includes('<p><a href="/checklistor">Checklistor</a></p>'));

  const { get: ordning } = await starta(t, { 'z.md': kalla({ title: 'Zebra, en lista' }), 'a.md': kalla({ title: 'Ängen, en lista' }) });
  assert.deepEqual([...(await ordning('/checklistor')).body.matchAll(/<li><a href="\/checklistor\/([az])"/g)].map(([, slug]) => slug), ['z', 'a']);
});

test('(E8-8) utkastet och dess PDF ger 404 i drift, och okända sökvägar alltid', async (t) => {
  const filer = { 'prov.md': kalla(), 'prov.pdf': PDF, 'utkast.md': kalla({ draft: 'true' }), 'utkast.pdf': PDF, 'ensam.pdf': PDF, 'trasig.md': 'x', 'trasig.pdf': PDF };
  const logg = useLog(t);
  const { get } = await starta(t, filer);
  const saknas = async (sokvag) => {
    const svar = await get(sokvag);
    assertUnknown(svar, sokvag);
    assert.equal(svar.headers['content-disposition'], undefined, sokvag);
  };
  assert.equal((await get('/checklistor/utkast.pdf')).status, 200);
  for (const sokvag of ['/checklistor/', '/checklistor/prov/', '/checklistor/prov.md', '/checklistor/ensam.pdf', '/checklistor/trasig.pdf', '/checklistor/..%2fprov.pdf', '/checklistor/Prov.pdf', '/checklistorna']) {
    await saknas(sokvag);
  }
  assert.equal(logg.length, 1);
  assert.match(logg[0], /^Checklistan trasig\.md visas inte: /);
  Object.assign(process.env, { NODE_ENV: 'production', APP_URL: 'https://exempel.test' });
  assert.deepEqual([(await get('/checklistor/prov')).status, (await get('/checklistor/prov.pdf')).status], [200, 200]);
  await saknas('/checklistor/utkast');
  await saknas('/checklistor/utkast.pdf');
  assert.equal((await get('/checklistor')).body.includes('utkast'), false);

  delete process.env.NODE_ENV;
  const { get: tom } = await startaServer(t, TOMMA_LAGER);
  assert.equal((await tom('/checklistor')).status, 404);
  assert.equal((await tom('/artiklar')).body.includes('checklistor'), false);
  assert.deepEqual(checklistPaths([{ slug: 'x', draft: true }]), []);
});

test('(E8-9) varje PDF är gjord av texten den ligger bredvid', async (t) => {
  useEnv(t);
  const logg = useLog(t);
  const dir = getChecklistDir();
  const sha256 = (data) => createHash('sha256').update(data).digest('hex');
  const facit = JSON.parse(await fs.readFile(new URL('./helpers/checklistor.json', import.meta.url), 'utf8'));
  const checklists = await createChecklistStore({ dir }).read();
  assert.deepEqual([logg, checklists.map(({ slug }) => slug).sort()], [[], Object.keys(facit).sort()]);
  for (const { slug, hasPdf } of checklists) {
    assert.equal(hasPdf, true, slug);
    const pdf = await fs.readFile(path.join(dir, `${slug}.pdf`));
    const text = (await fs.readFile(path.join(dir, `${slug}.md`), 'utf8')).replaceAll('\r\n', '\n').replace(/^draft: true\n/m, '');
    assert.deepEqual({ md: sha256(text), pdf: sha256(pdf) }, facit[slug], `Gör om ${slug}.pdf och uppdatera checklistor.json.`);
    assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-', slug);
    assert.ok(pdf.length <= 200000, slug);
  }
});
