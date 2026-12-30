import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';

import { getTipDir, getWebDir } from '../src/server/paths.js';
import { createTipStore, parseTip } from '../src/server/tips.js';
import { TOMMA_LAGER, provkatalog, startaServer, useEnv, useLog } from './helpers/innehall.js';

// ARKITEKTUR.md, "Etapp 8, paket 8.3": (E8-11) och (E8-12).

const ORD = 'ord '.repeat(15).trim();
const kalla = (title = 'Ett prov', text = ORD, draft = '') => `---\n${title === null ? '' : `title: ${title}\n`}${draft}---\n${text}\n`;
const felen = (slug, source) => parseTip(slug, source).errors ?? [];

test('(E8-11) filnamnet, titeln, antalet ord och det enda stycket', () => {
  const manad = ['Filnamnet ska vara månadens nummer, 01\u201312.'];
  for (const [slug, fel] of [['01', []], ['09', []], ['10', []], ['12', []], ['00', manad], ['13', manad], ['1', manad], ['012', manad], ['01-1', manad], ['januari', manad]]) {
    assert.deepEqual(felen(slug, kalla()), fel, slug);
  }
  const titel = ['rad 2: title ska ha 5\u201360 tecken.'];
  const stycke = ['Tipset ska vara ett enda stycke.'];
  for (const [source, fel] of [
    [kalla('åååå'), titel], [kalla('ååååå'), []], [kalla('å'.repeat(60)), []], [kalla('å'.repeat(61)), titel], [kalla(null), ['rad 1: Nyckeln title saknas.']],
    [kalla('Ett prov', ORD, 'draft: true\n'), []], [kalla('Ett prov', ORD, 'draft: ja\n'), ['rad 3: draft ska vara true. Ta bort raden när texten ska publiceras.']],
    [kalla('Ett prov', 'ord '.repeat(14)), ['Texten ska ha 15\u201360 ord, och har 14.']], [kalla('Ett prov', 'ord '.repeat(60)), []],
    [kalla('Ett prov', 'ord '.repeat(61)), ['Texten ska ha 15\u201360 ord, och har 61.']], [kalla('Ett prov', `${ORD} [länk](/rakna)`), []],
    [kalla('Ett prov', `${ORD}\n\nEtt till.`), stycke], [kalla('Ett prov', `- ${ORD}`), stycke], [kalla('Ett prov', `## Rubrik\n\n${ORD}`), stycke],
    [kalla('Ett prov', `${ORD}\n\n::: knapp\ntext: Testa\nhref: /app\n:::`), stycke]
  ]) {
    assert.deepEqual(felen('01', source), fel, source.slice(0, 60));
  }
});

const sektion = (title, text = ORD) => `<section class="spartips">
<div class="block block-smal">
<h2>Månadens spartips</h2>
<h3>${title}</h3>
<p>${text}</p>
</div>
</section>`;

test('(E8-12) tipset byts när månaden byts, och saknas det för månaden visas ingenting', async (t) => {
  useEnv(t);
  const logg = useLog(t);
  const dir = await provkatalog(t, {
    '01.md': kalla('Januari $& <b>'), '02.md': kalla('Februari'), '03.md': kalla('Mars månad', ORD, 'draft: true\n'), '04.md': 'trasig', '13.md': kalla('Trettonde')
  });
  let idag;
  const { get } = await startaServer(t, { ...TOMMA_LAGER, tips: createTipStore({ dir }) }, () => idag);
  const visa = async (dag) => {
    idag = dag;
    const { status, headers, body } = await get('/');
    assert.deepEqual([status, body.includes('{{')], [200, false], dag);
    return { etag: headers.etag, antal: body.split('class="spartips"').length - 1, body };
  };
  const januari = await visa('2027-01-31');
  const [fore, efter] = (await fs.readFile(path.join(getWebDir(), 'landning.html'), 'utf8')).replaceAll('\r\n', '\n').split('{{SPARTIPS}}');
  assert.ok(januari.body.replaceAll('\r\n', '\n').includes(`${fore.slice(-60)}${sektion('Januari $&amp; &lt;b&gt;')}${efter.slice(0, 60)}`));
  assert.match(efter, /^\s*<section class="kom-igang">/);
  const februari = await visa('2027-02-01');
  assert.ok(februari.body.includes(sektion('Februari')));
  assert.deepEqual([januari.antal, februari.antal, januari.etag === februari.etag], [1, 1, false]);
  assert.ok((await visa('2027-03-01')).body.includes(sektion('Mars månad')));
  assert.deepEqual([(await visa('2027-04-01')).antal, (await visa('2027-05-01')).antal], [0, 0]);
  assert.deepEqual(logg.map((rad) => rad.slice(0, 32)), ['Spartipset 04.md visas inte: rad', 'Spartipset 13.md visas inte: Fil']);

  Object.assign(process.env, { NODE_ENV: 'production', APP_URL: 'https://exempel.test' });
  assert.deepEqual([(await visa('2027-02-01')).antal, (await visa('2027-03-01')).antal], [1, 0]);
});

test('(E8-12) .spartips har sidans bakgrund', async () => {
  const css = (await fs.readFile(path.join(getWebDir(), 'landning.css'), 'utf8')).replace(/\s+/g, ' ');
  assert.equal(css.split('.spartips { background: var(--bakgrund); }').length - 1, 1);
  assert.equal(css.split('.spartips').length - 1, 1);
});

test('(E8-11) de tolv tipsen är giltiga och nämner varken år eller belopp', async (t) => {
  useEnv(t);
  const logg = useLog(t);
  const tips = await createTipStore({ dir: getTipDir() }).read();
  assert.deepEqual([logg, tips.map(({ slug }) => Number(slug))], [[], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]]);
  for (const { slug, title, body } of tips) {
    assert.doesNotMatch(`${title} ${body.join(' ')}`.replace(/<[^>]*>/g, ''), /\b(19|20)\d\d\b|\d[\s\u00a0]*(kr\b|kronor)/, slug);
  }
});
