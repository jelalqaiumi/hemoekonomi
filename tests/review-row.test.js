import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import zlib from 'node:zlib';

import { REVIEW_BODY_MIN } from '../src/core/review.js';
import { insertReviews } from '../src/server/review-row.js';
import { REVIEWS_SHOWN, publishedReviews, refreshPublished } from '../src/server/reviews.js';
import { TOMMA_LAGER, startaServer, useEnv } from './helpers/innehall.js';
import { NOW, REVIEW, openReviews } from './helpers/reviews.js';
import { stripCssComments } from './helpers/tema.js';

// (RR1)-(RR5) ARKITEKTUR.md, "Recensioner", "Raden i hero".

const WEB = new URL('../src/web/', import.meta.url);
const readWeb = async (name) => (await fs.readFile(new URL(name, WEB), 'utf8')).replaceAll('\r\n', '\n');
const count = (text, part) => text.split(part).length - 1;
const make = (n) => Array.from({ length: n }, (_, index) => ({ stars: (index % 5) + 1, name: `Namn ${index}`, body: `Exempeltext nummer ${index}.` }));

const WAVE = '<svg class="hero-vag"';
const SECTION = '<section class="fordelar"';
const PAGE = `<div class="hero-inre"></div>${WAVE}></svg></section>${SECTION}></section>`;

// Raden, utan sidan runt om, och de två gruppernas kort.
function rowOf(reviews) {
  const html = insertReviews(PAGE, reviews);
  const row = html.slice(html.indexOf('<div class="roster" '), html.indexOf(WAVE));
  const groups = [...row.matchAll(/<ul class="([^"]*)"([^>]*)>(.*?)<\/ul>/g)]
    .map(([, className, rest, list]) => ({ className, rest, cards: [...list.matchAll(/<li\b([^>]*)>(.*?)<\/li>/g)].map(([, attributes, content]) => ({ attributes, content })) }));
  return { html, row, groups };
}

// Raden och remsan i CSS-blocket under "Raden i hero", ordagrant.
const CSS_BLOCK = `.hero:has(.roster) {
  --roster-lyft: 4.75rem;
  padding-bottom: calc(56.25% + var(--vag-hojd) + var(--roster-lyft));
}

.hero:has(.roster)::before {
  bottom: calc(var(--vag-hojd) + var(--roster-lyft));
}

@media (min-width: 960px) {
  .hero:has(.roster) {
    --roster-lyft: 0rem;
    padding-bottom: var(--vag-hojd);
  }
}

.roster {
  position: absolute;
  right: 0;
  bottom: calc(var(--vag-hojd) * 0.3);
  left: 0;
  padding-top: 0.5rem;
  overflow-x: auto;
}

.roster:focus-visible {
  outline-offset: -3px;
}

.roster-band {
  display: flex;
  width: max-content;
  padding: 0 12vw 0 58vw;
}

.roster-grupp {
  display: flex;
  gap: 0.8rem;
  margin: 0;
  padding: 0 0.8rem 0 0;
  list-style: none;
}

.rost {
  position: relative;
  box-sizing: border-box;
  display: flex;
  flex: none;
  flex-direction: column;
  width: 12.5rem;
  height: 6.1rem;
  padding: 0.55rem 0.7rem;
  background: var(--hero-knapp-text);
  color: var(--hero-text);
  box-shadow: var(--skugga-kort);
  font-size: 0.7rem;
  line-height: 1.35;
}

.rost-stjarnor {
  flex: none;
  width: 3.6rem;
  height: auto;
  margin-bottom: 0.25rem;
}

.rost-full {
  fill: var(--rost-guld);
}

.rost-tom {
  fill: none;
  stroke: var(--rost-guld);
}

.rost-dold {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.rost-text {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.rost-namn {
  margin: auto 0 0;
  overflow: hidden;
  font-size: 0.65rem;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rost-kopia {
  display: none;
}

.roster-remsa {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: 1.5rem;
  max-width: var(--sidbredd);
  margin: 0 auto;
  padding: 0.5rem 1rem 0;
  color: var(--text-svag);
  font-size: 0.85rem;
}

.roster-remsa p {
  margin: 0;
}

.roster-remsa a {
  color: inherit;
}

.roster-val {
  display: none;
}

@media (prefers-reduced-motion: no-preference) {
  @supports selector(:has(a)) {
    .roster {
      overflow: hidden;
    }

    .rost-kopia {
      display: flex;
    }

    .roster-val {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      width: max-content;
      min-height: var(--traffyta);
    }

    .roster-band {
      padding: 0;
      animation: roster-flytt 160s linear infinite;
    }

    .roster:hover .roster-band,
    .roster:focus-visible .roster-band,
    main:has(.roster-paus:checked) .roster-band {
      animation-play-state: paused;
    }
  }
}

@keyframes roster-flytt {
  to {
    transform: translateX(-50%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .roster-band,
  .roster:hover .roster-band,
  .roster:focus-visible .roster-band,
  main:has(.roster-paus:checked) .roster-band {
    animation: none;
  }
}
`;

test('(RR1) utan recensioner är sidan samma sträng', async () => {
  const html = await readWeb('landning.html');
  assert.equal(insertReviews(html, []), html);
  assert.equal(insertReviews('utan ankare', []), 'utan ankare');
});

test('(RR1) varje antal ger två lika breda grupper med minst 18 kort, och bara de riktiga läses upp', () => {
  for (const [n, cards] of [[1, 18], [3, 18], [11, 22], [12, 24], [18, 18]]) {
    const reviews = make(n);
    const { row, groups } = rowOf(reviews);
    assert.equal(row.startsWith('<div class="roster" role="region" aria-label="Recensioner" tabindex="0">\n          <div class="roster-band">\n'), true);
    assert.deepEqual(groups.map(({ className, rest }) => [className, rest]), [['roster-grupp', ''], ['roster-grupp rost-kopia', ' aria-hidden="true"']]);
    for (const { cards: list } of groups) {
      assert.equal(list.length, cards, `${n} recensioner`);
      assert.deepEqual(list.map(({ content }) => /rost-namn">([^<]*)</.exec(content)[1]), list.map((_, index) => reviews[index % n].name));
    }
    const COPY = ' class="rost rost-kopia" aria-hidden="true"';
    assert.deepEqual(groups[0].cards.map(({ attributes }) => attributes), groups[0].cards.map((_, index) => (index < n ? ' class="rost"' : COPY)));
    assert.deepEqual(groups[1].cards.map(({ attributes }) => attributes), groups[1].cards.map(() => COPY));
  }
});

test('(RR1) stjärnorna står som text och som fem former, de första fyllda', () => {
  const D = 'd="M6 .8 7.6 4.2 11.3 4.6 8.5 7.1 9.3 10.8 6 8.9 2.7 10.8 3.5 7.1 .7 4.6 4.4 4.2Z"';
  for (const stars of [1, 2, 3, 4, 5]) {
    const [{ content }] = rowOf([{ stars, name: 'Siv', body: 'Exempeltext av Siv.' }]).groups[0].cards;
    assert.equal(content, `<svg class="rost-stjarnor" viewBox="0 0 68 12" aria-hidden="true" focusable="false">${[0, 14, 28, 42, 56]
      .map((x, index) => `<path class="${index < stars ? 'rost-full' : 'rost-tom'}" ${D} transform="translate(${x})" />`).join('')}</svg><span class="rost-dold">${stars} av 5 stjärnor</span><p class="rost-text">Exempeltext av Siv.</p><p class="rost-namn">Siv</p>`);
  }
});

test('(RR2) raden står efter texten och före vågen, och remsan före nästa sektion', async () => {
  const { html } = rowOf(make(1));
  const places = ['<div class="hero-inre">', '<div class="roster" ', WAVE, '</section>', '<div class="roster-remsa">', SECTION].map((part) => html.indexOf(part));
  assert.deepEqual([...places].sort((a, b) => a - b), places);
  assert.equal(places.includes(-1), false);
  assert.equal(html.replace(/\s+/g, ' ').split('<div class="roster-remsa"> <label class="roster-val"><input type="checkbox" class="roster-paus" /> Pausa recensionerna</label> <p>Skrivna av personer med konto i appen. Vi läser dem före visning men kontrollerar inte att personen har använt appen. <a href="/villkor#recensioner">Så väljer vi recensioner</a></p> </div>').length, 2);
  const landing = await readWeb('landning.html');
  const shown = insertReviews(landing, make(3));
  assert.equal(shown.includes('ld+json'), true);
  assert.equal(/aggregateRating|"Review"/i.test(shown), false);
});

test('(RR2) ett ankare som saknas eller finns två gånger kastar', () => {
  for (const html of [PAGE.replace(WAVE, ''), PAGE.replace(SECTION, ''), PAGE + WAVE, PAGE + SECTION]) {
    assert.throws(() => insertReviews(html, make(1)), { name: 'RangeError', message: /^insertReviews kräver att <(svg|section) class="(hero-vag|fordelar)" finns exakt en gång\.$/ });
  }
});

const EVIL = '<script>alert(1)</script>"&$&${WAVE}{{BASE_URL}}${SECTION}'
  .replace('${WAVE}', WAVE).replace('${SECTION}', SECTION);
const SAFE = '&lt;script&gt;alert(1)&lt;/script&gt;&quot;&amp;$&amp;&lt;svg class=&quot;hero-vag&quot;{{BASE_URL}}&lt;section class=&quot;fordelar&quot;';

test('(RR2) HTML, ersättningstecken, platshållare och ankare i namn och text blir text', () => {
  for (const [review, part] of [
    [{ stars: 5, name: EVIL, body: 'Exempeltext' }, `<p class="rost-namn">${SAFE}</p>`],
    [{ stars: 5, name: 'Siv', body: EVIL }, `<p class="rost-text">${SAFE}</p>`]
  ]) {
    const { html, groups } = rowOf([review]);
    assert.equal(count(html, part), 36, part);
    assert.equal(html.includes('<script>'), false);
    assert.equal(groups.length, 2);
  }
});

test('(RR2) servern visar en recension med platshållare som text och svarar 200', async (t) => {
  useEnv(t);
  const { get } = await startaServer(t, { ...TOMMA_LAGER, reviews: { read: async () => [{ stars: 5, name: 'Siv {{YEAR}}', body: EVIL }] } });
  const { status, body } = await get('/');
  assert.equal(status, 200);
  assert.equal(count(body, `<p class="rost-text">${SAFE}</p>`), 36);
  assert.equal(count(body, '<p class="rost-namn">Siv {{YEAR}}</p>'), 36);
  for (const sida of ['/villkor', '/integritet', '/artiklar']) {
    assert.equal((await get(sida)).body.includes('class="roster"'), false, sida);
  }
});

test('(RR3) CSS-blocket finns ordagrant en gång, och ingen annan regel har dess selektorer', async () => {
  const css = await readWeb('landning.css');
  assert.equal(count(css, CSS_BLOCK), 1);
  assert.equal(/\.rost|--roster|roster-/.test(stripCssComments(css.replace(CSS_BLOCK, () => ''))), false, 'en regel utanför blocket');
  assert.equal(css.indexOf(CSS_BLOCK) > css.lastIndexOf('.hero-text {'), true);
  for (const name of ['style.css', 'offline.css', 'tema.css']) {
    assert.equal(/\.rost|\.roster/.test(await readWeb(name)), false, name);
  }
});

test('(RR4) hundra besök läser aldrig databasen, och ETag följer listan', async (t) => {
  const api = await openReviews(t);
  await refreshPublished(api.db);
  const { reviews: _, ...others } = TOMMA_LAGER;
  const { get } = await startaServer(t, others);
  const first = await get('/');
  assert.deepEqual([first.status, publishedReviews(), first.body.includes('class="roster"')], [200, [], false]);

  await api.save('anna', { body: 'Exempeltext av Anna.' });
  await api.judge('anna', 'approved');
  const { engine } = await api.db;
  const query = t.mock.method(engine, 'query');
  const transaction = t.mock.method(engine, 'transaction');
  const second = await get('/');
  assert.equal(count(second.body, '<p class="rost-text">Exempeltext av Anna.</p>'), 36);
  assert.notEqual(second.headers.etag, first.headers.etag);
  for (let n = 0; n < 99; n += 1) {
    assert.equal((await get('/')).status, 200);
  }
  assert.deepEqual([query.mock.callCount(), transaction.mock.callCount()], [0, 0]);
  assert.equal((await get('/', { 'If-None-Match': second.headers.etag })).status, 304);
  for (const [encoding, unpack] of [['br', zlib.brotliDecompressSync], ['gzip', zlib.gunzipSync]]) {
    const packed = await get('/', { 'Accept-Encoding': encoding });
    assert.equal(packed.headers['content-encoding'], encoding);
    assert.equal(unpack(packed.raw).toString('utf8'), second.body);
  }

  for (const [step, change] of [
    ['nekad', () => api.judge('anna', 'denied')],
    ['ändrad', async () => { await api.judge('anna', 'approved'); await api.save('anna', { body: 'Exempeltext som är ändrad.' }); }],
    ['borttagen', async () => { await api.judge('anna', 'approved'); await api.ok(204, 'anna', 'DELETE', REVIEW, { now: NOW }); }]
  ]) {
    await change();
    const gone = await get('/', { 'If-None-Match': second.headers.etag });
    assert.deepEqual([gone.status, gone.body, gone.headers.etag], [200, first.body, first.headers.etag], step);
  }
});

test('(RR5) tolv i texterna är antalet som visas, och ingen källfil har en recension', async () => {
  const WORDS = { 10: 'tio', 11: 'elva', 12: 'tolv', 13: 'tretton' };
  for (const [name, text] of [
    ['villkor.html', `<p>Startsidan visar de ${WORDS[REVIEWS_SHOWN]} senast godkända, oavsett antalet stjärnor.</p>`],
    ['recension.js', `Startsidan visar de ${WORDS[REVIEWS_SHOWN]} senast godkända.`]
  ]) {
    assert.equal(count(await readWeb(name), text), 1, name);
  }
  const root = new URL('../src/', import.meta.url);
  const files = (await fs.readdir(root, { recursive: true })).map((name) => name.split(path.sep).join('/')).filter((name) => /\.(js|html|md)$/.test(name));
  assert.equal(files.length > 100, true);
  const users = [];
  for (const file of files) {
    const text = await fs.readFile(new URL(file, root), 'utf8');
    assert.equal(/class="rost["\s]/.test(text) && file !== 'server/review-row.js', false, file);
    // Ett objekt med stjärnor och text som strängliteral är en färdig recension.
    assert.equal(new RegExp(`stars: *['"]?[1-5]['"]?,[^}]*body: *['"\`][^'"\`]{${REVIEW_BODY_MIN},}`).test(text), false, file);
    if (text.includes('insertReviews(')) {
      users.push(file);
    }
  }
  assert.deepEqual(users.sort(), ['server/review-row.js', 'server/server.js']);
  const server = await fs.readFile(new URL('server/server.js', root), 'utf8');
  assert.equal(count(server, 'insertReviews('), 1);
  assert.equal(count(server, 'insertReviews(rendered, await stores.reviews.read())'), 1);
  assert.equal(count(server, 'reviews: { read: async () => publishedReviews() }'), 1);
});
