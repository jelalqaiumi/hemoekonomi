import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGlossaryStore, glossaryPaths, parseWord, renderGlossaryPage } from '../src/server/glossary.js';
import { getGlossaryDir } from '../src/server/paths.js';
import { TOMMA_LAGER, provkatalog, startaServer, useEnv, useLog, utanSvensktForval } from './helpers/innehall.js';
import { readTemplate } from './helpers/sidor.js';
import { attributeMap } from './helpers/tema.js';

// ARKITEKTUR.md, "Etapp 8, paket 8.1": (E8-2) och (E8-3).

const BESKRIVNING = 'Ett provord som bara finns i testerna, med en beskrivning som är tillräckligt lång.';
const ORD = 'ord '.repeat(60);

function kalla(andringar = {}, text = ORD) {
  const rader = Object.entries({ word: 'provord', description: BESKRIVNING, ...andringar }).filter(([, varde]) => varde !== null);
  return `---\n${rader.map(([nyckel, varde]) => `${nyckel}: ${varde}`).join('\n')}\n---\n${text}\n`;
}
const felen = (source) => parseWord('prov', source).errors ?? [];

test('(E8-2) varje fält och antalet ord prövas på båda sidor om sin gräns, och block vägras', () => {
  const ord = 'word ska ha 2\u201329 tecken.';
  const beskrivning = 'description ska ha 70\u2013160 tecken.';
  for (const [andringar, text, fel] of [
    [{}, ORD, []], [{ word: 'x' }, ORD, [`rad 2: ${ord}`]], [{ word: 'xy' }, ORD, []], [{ word: 'å'.repeat(29) }, ORD, []],
    [{ word: 'å'.repeat(30) }, ORD, [`rad 2: ${ord}`]], [{ word: null }, ORD, ['rad 1: Nyckeln word saknas.']],
    [{ description: 'x'.repeat(69) }, ORD, [`rad 3: ${beskrivning}`]], [{ description: 'x'.repeat(70) }, ORD, []],
    [{ description: 'x'.repeat(160) }, ORD, []], [{ description: 'x'.repeat(161) }, ORD, [`rad 3: ${beskrivning}`]],
    [{ draft: 'true' }, ORD, []], [{ draft: 'nej' }, ORD, ['rad 4: draft ska vara true. Ta bort raden när texten ska publiceras.']],
    [{ title: 'x' }, ORD, ['rad 4: Nyckeln title finns inte.']],
    [{}, 'ord '.repeat(59), ['Texten ska ha 60\u2013300 ord, och har 59.']], [{}, 'ord '.repeat(300), []],
    [{}, 'ord '.repeat(301), ['Texten ska ha 60\u2013300 ord, och har 301.']],
    [{}, `${ORD}\n\n::: knapp\ntext: Testa\nhref: /app\n:::`, ['rad 7: Block stöds inte i ordlistan.']]
  ]) {
    assert.deepEqual(felen(kalla(andringar, text)), fel, JSON.stringify(andringar));
  }
});

test('(E8-2) HTML i ordet och beskrivningen blir text', async () => {
  const x = '<b>"x"</b>&\'';
  const { item } = parseWord('prov', kalla({ word: x, description: `${x} ${'y'.repeat(70)}` }));
  const template = await readTemplate();
  for (const sokvag of ['/ordlista', '/ordlista/prov']) {
    const { html } = renderGlossaryPage(template, sokvag, [item]);
    const utanLd = html.replace(/<script type="application\/ld\+json">[^<]*<\/script>/, '');
    assert.equal(utanLd.includes('<b>'), false, sokvag);
    assert.ok(utanLd.includes('&lt;b&gt;&quot;x&quot;&lt;/b&gt;&amp;&#39;'), sokvag);
  }
});

const meta = (html) => new Map([...html.matchAll(/<(?:meta|link)\b[^>]*>/g)]
  .map(([tagg]) => attributeMap(tagg))
  .map((attribut) => [attribut.get('property') ?? attribut.get('name') ?? attribut.get('rel'), attribut.get('content') ?? attribut.get('href')]));

async function starta(t, filer) {
  useEnv(t);
  const dir = await provkatalog(t, filer);
  return startaServer(t, { ...TOMMA_LAGER, glossary: createGlossaryStore({ dir }) });
}

test('(E8-3) sidan för ett ord och listan i svensk ordning', async (t) => {
  utanSvensktForval(t);
  const { bas, get } = await starta(t, {
    'omsint.md': kalla({ word: 'ömsint' }), 'arende.md': kalla({ word: 'ärende' }), 'ranta.md': kalla({ word: 'ränta' }),
    'zebra.md': kalla({ word: 'zebra', draft: 'true' })
  });
  const sida = await get('/ordlista/arende');
  assert.deepEqual([sida.status, sida.headers['content-type'], sida.headers['cache-control'], sida.headers['x-robots-tag']], [200, 'text/html; charset=utf-8', 'no-cache', undefined]);
  assert.ok(sida.body.includes('<title>Vad betyder ärende? | Hem och Ekonomi</title>'));
  const taggar = meta(sida.body);
  assert.deepEqual(
    ['description', 'canonical', 'og:title', 'og:url', 'og:type', 'og:image'].map((namn) => taggar.get(namn)),
    [BESKRIVNING, `${bas}/ordlista/arende`, 'Vad betyder ärende? | Hem och Ekonomi', `${bas}/ordlista/arende`, 'website', `${bas}/bilder/delning-ordlista.png`]
  );
  assert.deepEqual(JSON.parse(/ld\+json">([^<]*)</.exec(sida.body)[1]), {
    '@context': 'https://schema.org', '@type': 'DefinedTerm', name: 'ärende', description: BESKRIVNING, url: `${bas}/ordlista/arende`, inLanguage: 'sv',
    inDefinedTermSet: { '@type': 'DefinedTermSet', name: 'Ordlista', url: `${bas}/ordlista` }
  });
  assert.ok(sida.body.includes(`<article class="artikel">
<div class="block block-smal">
<h1>Ärende</h1>
<div class="artikel-text">
<p>${ORD.trim()}</p>
</div>
<p class="artikel-ansvar">Texten är allmän information och inte finansiell rådgivning.</p>
<p><a href="/ordlista">Hela ordlistan</a></p>
</div>
</article>`));
  const utkast = await get('/ordlista/zebra');
  assert.deepEqual([utkast.status, utkast.headers['x-robots-tag']], [200, 'noindex']);
  assert.ok(utkast.body.includes('<p class="artikel-utkast">Utkast. Syns inte på hemochekonomi.se.</p>\n<h1>Zebra</h1>'));

  const lista = await get('/ordlista');
  assert.deepEqual([lista.status, lista.headers['x-robots-tag']], [200, undefined]);
  assert.ok(lista.body.includes('<title>Ordlista om privatekonomi | Hem och Ekonomi</title>'));
  assert.equal(meta(lista.body).get('description'), 'Ordlista med vanliga ord om lån, sparande, skatt och budget, förklarade på enkel svenska. Gratis att läsa och utan konto.');
  const rad = (slug, ord) => `<li><a href="/ordlista/${slug}">${ord}</a>: ${BESKRIVNING}</li>`;
  assert.ok(lista.body.includes(`<h1>Ordlista</h1>
<p class="artikel-ingress">Ord om privatekonomi, förklarade på enkel svenska.</p>
<ul class="artikel-text-lista">
${rad('ranta', 'Ränta')}
${rad('zebra', 'Zebra').replace('</li>', ' (Utkast)</li>')}
${rad('arende', 'Ärende')}
${rad('omsint', 'Ömsint')}
</ul>`));
});

test('(E8-3) utan ord, i drift med bara utkast och för andra sökvägar svarar servern 404', async (t) => {
  const { get } = await starta(t, { 'prov.md': kalla(), 'utkast.md': kalla({ draft: 'true' }) });
  const saknas = async (sokvag) => {
    const { status, body, headers } = await get(sokvag);
    assert.deepEqual([status, body, headers['content-type']], [404, '', undefined], sokvag);
  };
  for (const sokvag of ['/ordlista/', '/ordlista/prov/', '/ordlista/Prov', '/ordlista/prov.md', '/ordlista/finns-inte', '/ordlista%2fprov', '/ordlista/..%2fprov', '/ordlistan', '/Ordlista', '/ordlista/__proto__']) {
    await saknas(sokvag);
  }
  assert.deepEqual([(await get('/artiklar')).body.includes('<p><a href="/ordlista">Ordlista</a></p>'), (await get('/rakna')).body.includes('<p><a href="/ordlista">Ordlista</a></p>')], [true, true]);
  Object.assign(process.env, { NODE_ENV: 'production', APP_URL: 'https://exempel.test' });
  assert.equal((await get('/ordlista/prov')).status, 200);
  await saknas('/ordlista/utkast');
  assert.equal((await get('/ordlista')).body.includes('/ordlista/utkast'), false);

  delete process.env.NODE_ENV;
  const { get: tom } = await startaServer(t, TOMMA_LAGER);
  assert.equal((await tom('/ordlista')).status, 404);
  for (const sokvag of ['/artiklar', '/rakna', '/rakna/lan']) {
    assert.equal((await tom(sokvag)).body.includes('ordlista'), false, sokvag);
  }
  assert.deepEqual(glossaryPaths([{ slug: 'x', draft: true }]), []);
  assert.deepEqual(glossaryPaths([{ slug: 'x', draft: true }, { slug: 'y', draft: false }]), ['/ordlista', '/ordlista/y']);
});

test('(E8-2) varje fil i src/ordlista är giltig', async (t) => {
  useEnv(t);
  const logg = useLog(t);
  const words = await createGlossaryStore({ dir: getGlossaryDir() }).read();
  assert.deepEqual(logg, []);
  assert.ok(words.length >= 12);
  assert.equal(new Set(words.map(({ word }) => word.toLowerCase())).size, words.length, 'ett ord står i två filer');
});
