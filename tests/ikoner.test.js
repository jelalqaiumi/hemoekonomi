import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { CATEGORY_ICONS } from '../src/core/category.js';
import { createServer } from '../src/server/server.js';
import { ICON_DRAWINGS, iconElement } from '../src/web/ikoner.js';
import { createDom, oppningstagg } from './helpers/dom.js';

// ARKITEKTUR.md del 13, spec delsteg 1, "Ikonerna" och kravpunkt (KG5).

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const ICON_TAG = '<svg class="category-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">';
const ELEMENT_NAMES = ['path', 'circle', 'rect', 'line', 'polyline'];
const GEOMETRY_ATTRIBUTES = ['d', 'cx', 'cy', 'r', 'x', 'y', 'width', 'height', 'rx', 'x1', 'y1', 'x2', 'y2', 'points'];
const IKONER_PATH = fileURLToPath(new URL('../src/web/ikoner.js', import.meta.url));
const JS_TYPE = 'text/javascript; charset=utf-8';

function useDocument(t) {
  const tidigare = globalThis.document;
  globalThis.document = createDom().document;
  t.after(() => {
    globalThis.document = tidigare;
  });
}

test('(KG5) ICON_DRAWINGS har en ritning per ikonnyckel i CATEGORY_ICONS och inga andra', () => {
  assert.deepEqual(Object.keys(ICON_DRAWINGS).sort(), [...CATEGORY_ICONS].sort());
});

test('(KG5) varje ritning har bara linjeelement med geometri, aldrig fill, stroke eller style', () => {
  for (const [key, shapes] of Object.entries(ICON_DRAWINGS)) {
    assert.notEqual(shapes.length, 0, `${key} har ingen ritning`);
    for (const [name, attributes] of shapes) {
      assert.equal(ELEMENT_NAMES.includes(name), true, `${key}: elementet ${name} är inte tillåtet`);
      for (const attribute of Object.keys(attributes)) {
        assert.equal(GEOMETRY_ATTRIBUTES.includes(attribute), true, `${key}: attributet ${attribute} är inte geometri`);
      }
      for (const forbidden of ['fill', 'stroke', 'style']) {
        assert.equal(Object.hasOwn(attributes, forbidden), false, `${key} har attributet ${forbidden}`);
      }
    }
  }
});

test('(KG5) iconElement ger hela den öppnande taggen och ritningens element för varje nyckel', (t) => {
  useDocument(t);
  for (const key of CATEGORY_ICONS) {
    const svg = iconElement(key);
    assert.equal(svg.namespace, SVG_NAMESPACE, key);
    assert.equal(oppningstagg(svg), ICON_TAG, key);
    assert.deepEqual(
      svg.children.map((child) => [child.tagName, child.namespace, Object.fromEntries(child.attributes)]),
      ICON_DRAWINGS[key].map(([name, attributes]) => [
        name,
        SVG_NAMESPACE,
        Object.fromEntries(Object.entries(attributes).map(([attribute, value]) => [attribute, String(value)]))
      ]),
      key
    );
  }
});

test('(KG5) iconElement kastar RangeError för en okänd ikonnyckel, också en som finns på prototypen', (t) => {
  useDocument(t);
  for (const key of ['finns-inte', 'constructor', 'toString', '__proto__', undefined, null, 42]) {
    assert.throws(() => iconElement(key), {
      name: 'RangeError',
      message: `iconElement kräver en känd ikonnyckel, fick "${String(key)}".`
    });
  }
});

// ARKITEKTUR.md, "Etapp 2, paket 2.2", "Ikonerna".
const STARTSIDANS_IKONER = [
  ['Budget som håller', 'coins'],
  ['Räkningar i tid', 'receipt'],
  ['Sparmål som syns', 'target'],
  ['Hela året på en gång', 'chart-up'],
  ['Gratis', 'tag'],
  ['Ingen bankkoppling behövs', 'bank'],
  ['Din data är bara din', 'shield']
];

test('(E2-8) startsidans sju ikoner är appens ritningar, i rätt kort', async () => {
  const html = await fs.readFile(new URL('../src/web/landning.html', import.meta.url), 'utf8');
  const ikoner = [...html.matchAll(/(<svg class="ikon[ "][^>]*>)([\s\S]*?)<\/svg>[\s\S]*?<h3>([^<]*)<\/h3>/g)]
    .map(([, tagg, former, rubrik]) => [rubrik, tagg, former.split('\n').map((rad) => rad.trim()).filter((rad) => rad !== '')]);
  assert.deepEqual(ikoner, STARTSIDANS_IKONER.map(([rubrik, key]) => [
    rubrik,
    '<svg class="ikon sv-linje-bla" viewBox="0 0 24 24" aria-hidden="true" focusable="false">',
    ICON_DRAWINGS[key].map(([name, attributes]) => `<${name} ${Object.entries(attributes).map(([attribute, value]) => `${attribute}="${value}"`).join(' ')} />`)
  ]));
});

function get(port, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method: 'GET', path: rawPath, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => {
        chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => {
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

test('(KG5) /ikoner.js levereras med JS_TYPE och filens innehåll', async (t) => {
  const tidigare = { db: process.env.HEMOCHEKONOMI_DB_FILE, url: process.env.DATABASE_URL };
  process.env.HEMOCHEKONOMI_DB_FILE = ':memory:';
  delete process.env.DATABASE_URL;
  const server = createServer();
  t.after(() => new Promise((resolve) => {
    for (const [name, value] of [['HEMOCHEKONOMI_DB_FILE', tidigare.db], ['DATABASE_URL', tidigare.url]]) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
    server.closeAllConnections();
    server.close(() => resolve());
  }));
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const expected = await fs.readFile(IKONER_PATH);
  const res = await get(server.address().port, '/ikoner.js');
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], JS_TYPE);
  assert.equal(res.body.equals(expected), true, '/ikoner.js levererade inte innehållet i src/web/ikoner.js');
});
