import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { readPublicPages } from './helpers/sidor.js';

const SRC_DIR = fileURLToPath(new URL('../src/', import.meta.url));
const IMAGE_DIR = fileURLToPath(new URL('../src/web/bilder/', import.meta.url));
const LANDNING_HTML_PATH = fileURLToPath(new URL('../src/web/landning.html', import.meta.url));
const INDEX_HTML_PATH = fileURLToPath(new URL('../src/web/index.html', import.meta.url));
const LANDNING_CSS_PATH = fileURLToPath(new URL('../src/web/landning.css', import.meta.url));
const STYLE_CSS_PATH = fileURLToPath(new URL('../src/web/style.css', import.meta.url));
const TEMA_CSS_PATH = fileURLToPath(new URL('../src/web/tema.css', import.meta.url));

const ATTRIBUTE_PATTERN = /([^\s=\/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g;

function attributeValue(match) {
  return match[2] ?? match[3] ?? match[4];
}

const SVG_FILES = [
  {
    name: 'hem-ekonomi-logga.svg',
    openingTag:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 428.38 104" width="428" height="104">',
    fills: ['#0B2C63', '#4A5875', '#E3A21A', '#FFFFFF']
  },
  {
    name: 'hem-ekonomi-logga-vit.svg',
    openingTag:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 428.38 104" width="428" height="104">',
    fills: ['#0B2C63', '#D6DEEC', '#E3A21A', '#FFFFFF']
  },
  {
    name: 'hem-ekonomi-ikon.svg',
    openingTag:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 104.00 104" width="104" height="104">',
    fills: ['#0B2C63', '#E3A21A', '#FFFFFF']
  }
];

const ALLOWED_ATTRIBUTES = Object.freeze({
  svg: ['xmlns', 'viewBox', 'width', 'height'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'fill'],
  path: ['d', 'fill']
});

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

test('(L1) loggorna i src/web/bilder är användarens svg-filer utan skript eller externa referenser', async () => {
  for (const file of SVG_FILES) {
    const buffer = await fs.readFile(path.join(IMAGE_DIR, file.name));

    const firstNonAscii = buffer.findIndex((byte) => byte >= 0x80);
    assert.equal(
      firstNonAscii,
      -1,
      `${file.name}: byte ${firstNonAscii} har värdet ${buffer[firstNonAscii]}, inte under 0x80`
    );
    const text = buffer.toString('latin1');

    assert.ok(
      text.startsWith(file.openingTag),
      `${file.name} börjar inte med ${file.openingTag}`
    );

    assert.match(text, /<\/svg>(\r?\n)?$/, `${file.name} slutar inte med </svg>`);

    for (const forbidden of ['<!', '<?', '&']) {
      assert.equal(text.includes(forbidden), false, `${file.name} innehåller ${forbidden}`);
    }

    const tags = [...text.matchAll(/<(\/?)([^\s>\/]+)([^>]*)>/g)].map((match) => ({
      tag: match[1] + match[2],
      name: match[2],
      attributes: match[3]
    }));
    assert.ok(tags.length >= 2, `${file.name} har färre än två taggar`);
    assert.equal(tags[0].tag, 'svg', `${file.name}: den första taggen är ${tags[0].tag}`);
    assert.equal(tags[tags.length - 1].tag, '/svg', `${file.name}: den sista taggen är ${tags[tags.length - 1].tag}`);
    for (const [index, tag] of tags.slice(1, -1).entries()) {
      assert.ok(
        tag.tag === 'rect' || tag.tag === 'path',
        `${file.name}: tagg ${index + 1} är ${tag.tag}, inte rect eller path`
      );
    }

    const outside = text.replace(/<(\/?)([^\s>\/]+)([^>]*)>/g, '');
    assert.equal(outside.trim(), '', `${file.name} har text utanför taggarna`);

    const fills = new Set();
    for (const tag of tags) {
      const matches = [...tag.attributes.matchAll(ATTRIBUTE_PATTERN)];
      const rest = tag.attributes.replace(ATTRIBUTE_PATTERN, '');
      assert.match(rest, /^\s*\/?\s*$/, `${file.name}: <${tag.tag}> har en rest utanför attributen: ${rest}`);
      const allowed = tag.tag.startsWith('/') ? [] : ALLOWED_ATTRIBUTES[tag.name];
      for (const match of matches) {
        const name = match[1];
        const value = attributeValue(match);
        assert.ok(
          allowed.includes(name),
          `${file.name}: <${tag.tag}> har attributet ${name}, som inte är tillåtet`
        );
        if (name === 'xmlns') {
          assert.equal(value, SVG_NAMESPACE, `${file.name}: xmlns är ${value}`);
        }
        if (name === 'fill') {
          assert.match(value, /^#[0-9A-F]{6}$/, `${file.name}: fill är ${value}`);
          fills.add(value);
        }
      }
    }

    assert.deepEqual([...fills].sort(), file.fills, `${file.name} har fel fill-värden`);
  }
});

function stripHtmlComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}

function readAttributes(tag) {
  const attributes = {};
  for (const match of tag.replace(/^<[a-zA-Z]+/, '').matchAll(ATTRIBUTE_PATTERN)) {
    attributes[match[1].toLowerCase()] = attributeValue(match);
  }
  return attributes;
}

function readTags(html, pattern) {
  return [...stripHtmlComments(html).matchAll(pattern)].map((match) => readAttributes(match[0]));
}

function isIcon(attributes) {
  return typeof attributes.rel === 'string' && attributes.rel.toLowerCase().split(/\s+/).includes('icon');
}

function occurrences(text, part) {
  return text.split(part).length - 1;
}

// ARKITEKTUR.md del 15, "Skärmbilderna": bara landning.html har dem.
const SKARMBILDER = [
  {
    class: 'visning-bild',
    src: '/bilder/app-manad.webp',
    alt: 'Appens månadsvy med exempeluppgifter: inkomster 34 000 kr, utgifter 17 399 kr, sparande 3 000 kr och 13 601 kr kvar att leva på.',
    width: '1200',
    height: '800',
    loading: 'lazy',
    decoding: 'async'
  },
  {
    class: 'visning-bild',
    src: '/bilder/app-kategorier.webp',
    alt: 'Kort per kategori under Fast kostnad och Rörlig utgift, med exempeluppgifter för hyra, el, bredband, mat och bensin.',
    width: '1200',
    height: '800',
    loading: 'lazy',
    decoding: 'async'
  },
  {
    class: 'visning-bild',
    src: '/bilder/app-rakna.webp',
    alt: 'Appens räknare för ränta på ränta, med exempeluppgifter för startbelopp, sparande per månad, årlig avkastning och antal år.',
    width: '1200',
    height: '800',
    loading: 'lazy',
    decoding: 'async'
  }
];

// ARKITEKTUR.md del 12, (FOT10): (L2) gäller varje publik sida ur
// readPublicPages, och det dolda namnet ska stå kvar.
test('(L2) sidorna pekar ut rätt logga, med bildens egen storlek, och faviconen är ikonen', async () => {
  const index = await fs.readFile(INDEX_HTML_PATH, 'utf8');

  for (const { file, html } of await readPublicPages()) {
    assert.deepEqual(readTags(html, /<img\b[^>]*>/gi), [
      {
        class: 'markessymbol',
        src: '/bilder/hem-ekonomi-logga.svg',
        alt: '',
        width: '428',
        height: '104',
        decoding: 'async'
      },
      ...(file === 'landning.html' ? SKARMBILDER : []),
      {
        class: 'sidfot-logga',
        src: '/bilder/hem-ekonomi-logga-vit.svg',
        alt: '',
        width: '428',
        height: '104',
        decoding: 'async'
      }
    ], `${file}: bilderna`);
    assert.deepEqual(readTags(html, /<link\b[^>]*>/gi).filter(isIcon), [
      { rel: 'icon', href: '/bilder/hem-ekonomi-ikon.svg', type: 'image/svg+xml' }
    ], `${file}: ikonlänken`);
    assert.equal(
      occurrences(stripHtmlComments(html), '<span class="markesnamn">Hem och Ekonomi</span>'),
      2,
      `${file}: <span class="markesnamn">Hem och Ekonomi</span> står inte exakt två gånger`
    );
  }
  assert.equal(
    occurrences(stripHtmlComments(index), '<span class="sidomeny-namn">Hem och Ekonomi</span>'),
    1,
    'index.html: <span class="sidomeny-namn">Hem och Ekonomi</span> står inte exakt en gång'
  );

  assert.deepEqual(readTags(index, /<img\b[^>]*>/gi), [
    {
      class: 'sidomeny-logga',
      src: '/bilder/hem-ekonomi-logga.svg',
      alt: '',
      width: '428',
      height: '104',
      decoding: 'async'
    }
  ]);

  assert.deepEqual(readTags(index, /<link\b[^>]*>/gi).filter(isIcon), [
    { rel: 'icon', href: '/bilder/hem-ekonomi-ikon.svg', type: 'image/svg+xml' }
  ]);
});

function normalizeCss(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
}

function readRules(css) {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => [match[1].trim(), match[2].trim()]);
}

test('(L3) loggornas stilregler och plattans token', async () => {
  const landning = normalizeCss(await fs.readFile(LANDNING_CSS_PATH, 'utf8'));
  assert.deepEqual(
    readRules(landning).filter(([selector]) => selector.includes('markes')),
    [
      [
        '.markeslank, .sidfot-marke',
        'display: inline-flex; align-items: center; gap: 0.5rem; text-decoration: none; color: inherit; min-width: 0;'
      ],
      ['.markessymbol', 'height: 2rem; width: auto; flex: none;'],
      [
        '.markeslank .markessymbol',
        'box-sizing: content-box; padding: 0.15rem; border-radius: var(--radie-liten); background: var(--logga-platta);'
      ],
      [
        '.markesnamn',
        'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;'
      ],
      ['.markessymbol', 'height: 2.5rem;']
    ]
  );
  assert.equal(
    landning.split('@media (prefers-color-scheme: dark) { .markeslank .markessymbol {').length - 1,
    1,
    'landning.css har inte plattan i det mörka läget exakt en gång'
  );

  const style = normalizeCss(await fs.readFile(STYLE_CSS_PATH, 'utf8'));
  assert.deepEqual(
    readRules(style).filter(
      ([selector]) => selector.includes('sidomeny-logga') || selector.includes('sidomeny-namn')
    ),
    [
      [
        '.sidomeny-logga',
        'height: 2.5rem; width: auto; flex: none; padding: 0.2rem; border-radius: var(--radie-liten); background: var(--logga-platta);'
      ],
      [
        '.sidomeny-namn',
        'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;'
      ]
    ]
  );

  const tema = normalizeCss(await fs.readFile(TEMA_CSS_PATH, 'utf8'));
  assert.equal(tema.split('--logga-platta:').length - 1, 1, 'tema.css har inte --logga-platta exakt en gång');
  const declaration = tema.indexOf('--logga-platta: #f7f5ef;');
  assert.notEqual(declaration, -1, 'tema.css har inte --logga-platta: #f7f5ef;');
  const dark = tema.indexOf('@media (prefers-color-scheme: dark)');
  assert.notEqual(dark, -1, 'tema.css har inget mörkt läge');
  assert.ok(declaration < dark, '--logga-platta står inte före det mörka läget');
});

const REMOVED_LOGOS = ['logga.png', 'logga-liten', 'logga-beskuren'];

test('(L4) ingen fil i src nämner de borttagna png-loggorna', async () => {
  const entries = await fs.readdir(SRC_DIR, { recursive: true });
  const files = entries.filter((entry) => /\.(html|css|js)$/.test(entry));
  assert.ok(
    files.some((entry) => entry.endsWith('.html')),
    `ingen .html-fil lästes under ${SRC_DIR}`
  );
  for (const file of files) {
    const text = await fs.readFile(path.join(SRC_DIR, file), 'utf8');
    for (const removed of REMOVED_LOGOS) {
      assert.equal(text.includes(removed), false, `${file} nämner ${removed}`);
    }
  }
});
