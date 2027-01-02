import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  attributeMap,
  contrast,
  parseHex,
  readThemes,
  readCssRules,
  resolveToken,
  stripCssComments
} from './helpers/tema.js';
import { APP_PAGE, readAllPages } from './helpers/sidor.js';
import { CATEGORY_COLORS } from '../src/core/category.js';

const TEMA_PATH = fileURLToPath(new URL('../src/web/tema.css', import.meta.url));
const WEB_DIR = fileURLToPath(new URL('../src/web/', import.meta.url));

const THEME_PATTERN =
  /^\s*:root\s*\{([^{}]*)\}\s*@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^{}]*)\}\s*\}\s*$/;
const DECLARATION_PATTERN = /(--[a-z0-9-]+)\s*:\s*([^;{}]+);/g;
const HEX_PATTERN = /#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})\b/gi;
const COLOR_FUNCTION_PATTERN = /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\s*\(/i;

async function cssFiles() {
  const names = await fs.readdir(WEB_DIR, { recursive: true });
  return names
    .filter((name) => name.endsWith('.css'))
    .map((name) => ({ name: name.split(path.sep).join('/'), file: path.join(WEB_DIR, name) }));
}

const CONTRAST_ROWS = [
  ['FK01', 'ljust', '--text', '--bakgrund', 4.5, '16,41'],
  ['FK02', 'ljust', '--text', '--yta', 4.5, '17,89'],
  ['FK03', 'ljust', '--text', '--yta-mjuk', 4.5, '15,82'],
  ['FK04', 'ljust', '--text-svag', '--yta', 4.5, '7,13'],
  ['FK05', 'ljust', '--text-svag', '--bakgrund', 4.5, '6,54'],
  ['FK06', 'ljust', '--text-svag', '--yta-mjuk', 4.5, '6,30'],
  ['FK07', 'ljust', '--lank', '--yta', 4.5, '10,13'],
  ['FK08', 'ljust', '--lank', '--bakgrund', 4.5, '9,29'],
  ['FK09', 'ljust', '--lank', '--yta-mjuk', 4.5, '8,95'],
  ['FK10', 'ljust', '--lank-hover', '--yta', 4.5, '7,81'],
  ['FK11', 'ljust', '--positiv', '--yta', 4.5, '5,13'],
  ['FK12', 'ljust', '--positiv', '--bakgrund', 4.5, '4,70'],
  ['FK13', 'ljust', '--negativ', '--yta', 4.5, '7,43'],
  ['FK14', 'ljust', '--negativ', '--bakgrund', 4.5, '6,81'],
  ['FK15', 'ljust', '--fel-text', '--yta', 4.5, '7,43'],
  ['FK16', 'ljust', '--fel-text', '--bakgrund', 4.5, '6,81'],
  ['FK17', 'ljust', '--knapp-fylld-text', '--knapp-fylld-yta', 4.5, '10,13'],
  ['FK18', 'ljust', '--knapp-fylld-text', '--knapp-fylld-yta-hover', 4.5, '7,81'],
  ['FK19', 'ljust', '--knapp-kontur-text', '--bakgrund', 4.5, '9,29'],
  ['FK20', 'ljust', '--knapp-guld-text', '--knapp-guld-yta', 4.5, '6,08'],
  ['FK21', 'ljust', '--knapp-guld-text', '--knapp-guld-yta-hover', 4.5, '5,17'],
  ['FK22', 'ljust', '--ikon-grabla', '--yta', 4.5, '7,13'],
  ['FK23', 'ljust', '--ikon-grabla', '--yta-mjuk', 3, '6,30'],
  ['FK24', 'ljust', '--ikon-bla', '--yta', 3, '10,13'],
  ['FK25', 'ljust', '--ikon-bla', '--yta-mjuk', 3, '8,95'],
  ['FK26', 'ljust', '--ikon-bla', '--kant', 3, '7,10'],
  ['FK27', 'ljust', '--guld-grafik', '--yta', 3, '4,44'],
  ['FK28', 'ljust', '--guld-grafik', '--bakgrund', 3, '4,07'],
  ['FK29', 'ljust', '--guld-grafik', '--kant', 3, '3,11'],
  ['FK30', 'ljust', '--text-pa-mork', '--morkt-block', 4.5, '12,39'],
  ['FK31', 'ljust', '--text-svag-pa-mork', '--morkt-block', 4.5, '9,98'],
  ['FK32', 'ljust', '--guld', '--morkt-block', 3, '6,08'],
  ['FK34', 'mörkt', '--text', '--bakgrund', 4.5, '12,39'],
  ['FK35', 'mörkt', '--text', '--yta', 4.5, '9,83'],
  ['FK37', 'mörkt', '--text', '--yta-mjuk', 4.5, '11,05'],
  ['FK38', 'mörkt', '--text-svag', '--yta', 4.5, '7,92'],
  ['FK40', 'mörkt', '--text-svag', '--yta-mjuk', 4.5, '8,90'],
  ['FK41', 'mörkt', '--text-svag', '--bakgrund', 4.5, '9,98'],
  ['FK42', 'mörkt', '--lank', '--yta', 4.5, '5,70'],
  ['FK44', 'mörkt', '--lank', '--yta-mjuk', 4.5, '6,40'],
  ['FK45', 'mörkt', '--lank', '--bakgrund', 4.5, '7,18'],
  ['FK46', 'mörkt', '--positiv', '--yta', 4.5, '5,32'],
  ['FK47', 'mörkt', '--positiv', '--bakgrund', 4.5, '6,71'],
  ['FK48', 'mörkt', '--negativ', '--yta', 4.5, '5,35'],
  ['FK49', 'mörkt', '--negativ', '--bakgrund', 4.5, '6,75'],
  ['FK50', 'mörkt', '--fel-text', '--yta', 4.5, '5,35'],
  ['FK51', 'mörkt', '--fel-text', '--bakgrund', 4.5, '6,75'],
  ['FK52', 'mörkt', '--knapp-fylld-text', '--knapp-fylld-yta', 4.5, '5,67'],
  ['FK53', 'mörkt', '--knapp-fylld-text', '--knapp-fylld-yta-hover', 4.5, '7,81'],
  ['FK54', 'mörkt', '--knapp-kontur-text', '--bakgrund', 4.5, '7,18'],
  ['FK55', 'mörkt', '--knapp-guld-text', '--knapp-guld-yta', 4.5, '6,08'],
  ['FK56', 'mörkt', '--knapp-guld-text', '--knapp-guld-yta-hover', 4.5, '5,17'],
  ['FK57', 'mörkt', '--ikon-grabla', '--yta', 4.5, '7,11'],
  ['FK59', 'mörkt', '--ikon-grabla', '--yta-mjuk', 3, '8,00'],
  ['FK60', 'mörkt', '--ikon-bla', '--yta', 3, '5,70'],
  ['FK62', 'mörkt', '--ikon-bla', '--yta-mjuk', 3, '6,40'],
  ['FK63', 'mörkt', '--ikon-bla', '--kant', 3, '4,35'],
  ['FK64', 'mörkt', '--guld-grafik', '--yta', 3, '4,82'],
  ['FK66', 'mörkt', '--guld-grafik', '--kant', 3, '3,68'],
  ['FK68', 'mörkt', '--text-pa-mork', '--morkt-block', 4.5, '12,39'],
  ['FK69', 'mörkt', '--text-svag-pa-mork', '--morkt-block', 4.5, '9,98'],
  ['FK70', 'mörkt', '--guld', '--morkt-block', 3, '6,08'],
  ['FK72', 'ljust', '--text-pa-mork', '--sidfot-yta-topp', 4.5, '9,29'],
  ['FK73', 'ljust', '--text-pa-mork', '--sidfot-yta-botten', 4.5, '12,39'],
  ['FK74', 'ljust', '--sidfot-knapp-text', '--sidfot-knapp-yta', 4.5, '13,51'],
  ['FK75', 'ljust', '--sidfot-knapp-text', '--sidfot-knapp-yta-hover', 4.5, '9,98'],
  ['FK76', 'ljust', '--sidfot-knapp-yta', '--sidfot-yta-topp', 3, '10,13'],
  ['FK77', 'ljust', '--sidfot-knapp-yta', '--sidfot-yta-botten', 3, '13,51'],
  ['FK78', 'mörkt', '--text-pa-mork', '--sidfot-yta-topp', 4.5, '9,29'],
  ['FK79', 'mörkt', '--text-pa-mork', '--sidfot-yta-botten', 4.5, '12,39'],
  ['FK80', 'mörkt', '--sidfot-knapp-text', '--sidfot-knapp-yta', 4.5, '13,51'],
  ['FK81', 'mörkt', '--sidfot-knapp-text', '--sidfot-knapp-yta-hover', 4.5, '9,98'],
  ['FK82', 'mörkt', '--sidfot-knapp-yta', '--sidfot-yta-topp', 3, '10,13'],
  ['FK83', 'mörkt', '--sidfot-knapp-yta', '--sidfot-yta-botten', 3, '13,51'],
  // ARKITEKTUR.md del 13, spec delsteg 1, "Kontrastraderna": körningen 2026-11-25.
  ['FK84', 'ljust', '--kategori-blue', '--yta', 3, '6,09'],
  ['FK85', 'ljust', '--kategori-blue', '--yta-mjuk', 3, '5,38'],
  ['FK86', 'mörkt', '--kategori-blue', '--yta', 3, '5,18'],
  ['FK88', 'mörkt', '--kategori-blue', '--yta-mjuk', 3, '5,82'],
  ['FK89', 'ljust', '--kategori-green', '--yta', 3, '5,13'],
  ['FK90', 'ljust', '--kategori-green', '--yta-mjuk', 3, '4,53'],
  ['FK91', 'mörkt', '--kategori-green', '--yta', 3, '5,32'],
  ['FK93', 'mörkt', '--kategori-green', '--yta-mjuk', 3, '5,98'],
  ['FK94', 'ljust', '--kategori-teal', '--yta', 3, '5,32'],
  ['FK95', 'ljust', '--kategori-teal', '--yta-mjuk', 3, '4,70'],
  ['FK96', 'mörkt', '--kategori-teal', '--yta', 3, '5,66'],
  ['FK98', 'mörkt', '--kategori-teal', '--yta-mjuk', 3, '6,36'],
  ['FK99', 'ljust', '--kategori-amber', '--yta', 3, '5,01'],
  ['FK100', 'ljust', '--kategori-amber', '--yta-mjuk', 3, '4,43'],
  ['FK101', 'mörkt', '--kategori-amber', '--yta', 3, '6,81'],
  ['FK103', 'mörkt', '--kategori-amber', '--yta-mjuk', 3, '7,66'],
  ['FK104', 'ljust', '--kategori-orange', '--yta', 3, '5,18'],
  ['FK105', 'ljust', '--kategori-orange', '--yta-mjuk', 3, '4,58'],
  ['FK106', 'mörkt', '--kategori-orange', '--yta', 3, '5,28'],
  ['FK108', 'mörkt', '--kategori-orange', '--yta-mjuk', 3, '5,94'],
  ['FK109', 'ljust', '--kategori-raspberry', '--yta', 3, '6,97'],
  ['FK110', 'ljust', '--kategori-raspberry', '--yta-mjuk', 3, '6,16'],
  ['FK111', 'mörkt', '--kategori-raspberry', '--yta', 3, '4,80'],
  ['FK113', 'mörkt', '--kategori-raspberry', '--yta-mjuk', 3, '5,40'],
  ['FK114', 'ljust', '--kategori-purple', '--yta', 3, '9,39'],
  ['FK115', 'ljust', '--kategori-purple', '--yta-mjuk', 3, '8,30'],
  ['FK116', 'mörkt', '--kategori-purple', '--yta', 3, '4,48'],
  ['FK118', 'mörkt', '--kategori-purple', '--yta-mjuk', 3, '5,04'],
  ['FK119', 'ljust', '--kategori-indigo', '--yta', 3, '7,73'],
  ['FK120', 'ljust', '--kategori-indigo', '--yta-mjuk', 3, '6,84'],
  ['FK121', 'mörkt', '--kategori-indigo', '--yta', 3, '4,86'],
  ['FK123', 'mörkt', '--kategori-indigo', '--yta-mjuk', 3, '5,46'],
  ['FK124', 'ljust', '--kategori-brown', '--yta', 3, '6,55'],
  ['FK125', 'ljust', '--kategori-brown', '--yta-mjuk', 3, '5,79'],
  ['FK126', 'mörkt', '--kategori-brown', '--yta', 3, '5,07'],
  ['FK128', 'mörkt', '--kategori-brown', '--yta-mjuk', 3, '5,70'],
  ['FK129', 'ljust', '--kategori-slate', '--yta', 3, '5,40'],
  ['FK130', 'ljust', '--kategori-slate', '--yta-mjuk', 3, '4,77'],
  ['FK131', 'mörkt', '--kategori-slate', '--yta', 3, '5,62'],
  ['FK133', 'mörkt', '--kategori-slate', '--yta-mjuk', 3, '6,32'],
  ['FK134', 'ljust', '--rubrik', '--yta', 4.5, '13,51'],
  ['FK135', 'ljust', '--rubrik', '--bakgrund', 4.5, '12,39'],
  ['FK136', 'mörkt', '--rubrik', '--yta', 4.5, '7,53'],
  ['FK137', 'mörkt', '--rubrik', '--bakgrund', 4.5, '9,49'],
  ['FK138', 'ljust', '--typ-income', '--yta', 4.5, '5,13'],
  ['FK139', 'ljust', '--typ-fixed', '--yta', 4.5, '6,09'],
  ['FK140', 'ljust', '--typ-variable', '--yta', 4.5, '5,18'],
  ['FK141', 'ljust', '--typ-savings', '--yta', 4.5, '9,39'],
  ['FK142', 'mörkt', '--typ-income', '--yta', 4.5, '5,32'],
  ['FK143', 'mörkt', '--typ-fixed', '--yta', 4.5, '5,18'],
  ['FK144', 'mörkt', '--typ-variable', '--yta', 4.5, '5,28'],
  ['FK145', 'mörkt', '--typ-savings', '--yta', 4.5, '5,72'],
  ['FK146', 'ljust', '--band-text', '--band-fran', 4.5, '10,13'],
  ['FK147', 'ljust', '--band-text', '--band-till', 4.5, '5,67'],
  ['FK148', 'mörkt', '--band-text', '--band-fran', 4.5, '10,13'],
  ['FK149', 'mörkt', '--band-text', '--band-till', 4.5, '5,67'],
  ['FK150', 'ljust', '--fel-text', '--yta-mjuk', 4.5, '6,56'],
  ['FK151', 'mörkt', '--fel-text', '--yta-mjuk', 4.5, '6,01'],
  ['FK152', 'ljust', '--text-svag-pa-mork', '--bla-primar', 4.5, '7,49'],
  ['FK153', 'mörkt', '--text-svag-pa-mork', '--bla-primar', 4.5, '7,49'],
  // ARKITEKTUR.md del 15, (SS4).
  ['FK154', 'ljust', '--ikon-bla', '--ikon-cirkel', 3, '5,75'],
  ['FK156', 'mörkt', '--ikon-bla', '--ikon-cirkel', 3, '6,40'],
  ['FK158', 'ljust', '--text-pa-mork', '--bla-primar', 4.5, '9,29'],
  ['FK159', 'mörkt', '--text-pa-mork', '--bla-primar', 4.5, '9,29'],
  ['FK160', 'ljust', '--knapp-guld-yta', '--bla-primar', 3, '4,56'],
  ['FK161', 'mörkt', '--knapp-guld-yta', '--bla-primar', 3, '4,56'],
  ['FK162', 'ljust', '--rost-guld', '--hero-knapp-text', 3, '3,24'],
  ['FK163', 'mörkt', '--rost-guld', '--hero-knapp-text', 3, '3,24'],
  ['FK164', 'ljust', '--hero-text', '--hero-knapp-text', 4.5, '13,51'],
  ['FK165', 'mörkt', '--hero-text', '--hero-knapp-text', 4.5, '13,51']
];

const CONTRAST_UNTESTED = ['2,22'];

test('(FA1) varje rad i kontrasttabellen når sitt krav och har det uppmätta värdet, i båda lägena', async (t) => {
  const raw = await fs.readFile(TEMA_PATH, 'utf8');
  const { lightTokens, darkTokens } = readThemes(raw);
  for (const [id, mode, fgName, bgName, required, measured] of CONTRAST_ROWS) {
    const tokens = mode === 'ljust' ? lightTokens : darkTokens;
    const fg = parseHex(resolveToken(tokens, fgName, mode), `${mode}: ${fgName}`);
    const bg = parseHex(resolveToken(tokens, bgName, mode), `${mode}: ${bgName}`);
    const pair = `${id} (${mode}): ${fgName} ${fg.hex} på ${bgName} ${bg.hex}`;
    assert.equal(fg.hasAlpha, false, `${pair}: förgrunden är inte ogenomskinlig`);
    assert.equal(bg.hasAlpha, false, `${pair}: bakgrunden är inte ogenomskinlig`);
    const ratio = Math.max(contrast(fg, bg), contrast(bg, fg));
    const shown = ratio.toFixed(2).replace('.', ',');
    t.diagnostic(`${pair} ${shown}:1`);
    assert.ok(ratio >= required, `${pair} ger ${ratio}, under kravet ${required}`);
    assert.equal(shown, measured, `${pair} ger ${shown}:1, tabellen säger ${measured}:1`);
  }

  const known = new Set([...CONTRAST_ROWS.map((row) => row[5]), ...CONTRAST_UNTESTED]);
  for (const match of raw.matchAll(/(\d+,\d\d):1/g)) {
    assert.ok(known.has(match[1]), `tema.css nämner ${match[1]}:1, som inte är ett tal i kontrasttabellen`);
  }
});

const FONT_STACK =
  "'Inter', 'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const ROUND_FONT_STACK =
  "'Plus Jakarta Sans Variable', system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const VALUE_WORD_PATTERN = /^(#[0-9a-f]{3}|#[0-9a-f]{4}|#[0-9a-f]{6}|#[0-9a-f]{8}|-?\d+(\.\d+)?(px|rem|em|%)?)$/i;

test('(FA2) varje värde i tema.css har en tillåten form, i båda lägena', async () => {
  const text = stripCssComments(await fs.readFile(TEMA_PATH, 'utf8'));

  const theme = THEME_PATTERN.exec(text);
  assert.ok(theme, 'tema.css består inte av exakt ett ljust och ett mörkt :root');
  for (const [mode, body] of [['ljust läge', theme[1]], ['mörkt läge', theme[2]]]) {
    const declarations = [...body.matchAll(DECLARATION_PATTERN)];
    const rest = body.replace(DECLARATION_PATTERN, '').trim();
    assert.equal(rest, '', `${mode}: texten "${rest}" är ingen deklaration`);
    const seen = new Set();
    for (const [, name, value] of declarations) {
      assert.ok(!seen.has(name), `${mode}: ${name} deklareras två gånger`);
      seen.add(name);

      const collapsed = value.trim().replace(/\s+/g, ' ');
      const allowed =
        /^var\(--[a-z0-9-]+\)$/.test(collapsed) ||
        (name === '--typsnitt' && collapsed === FONT_STACK) ||
        (name === '--typsnitt-rund' && collapsed === ROUND_FONT_STACK) ||
        collapsed.split(',').every((part) => part.trim().split(' ').every((word) => VALUE_WORD_PATTERN.test(word)));
      assert.ok(allowed, `${mode}: ${name} har värdet "${collapsed}", som inte har en tillåten form`);
    }
  }

  const fn = COLOR_FUNCTION_PATTERN.exec(text);
  assert.equal(fn, null, `tema.css har färgfunktionen ${fn?.[0]}`);
});

test('(FA3) varje var(--namn) i src/web är deklarerad i tema.css eller i samma fil', async () => {
  const tema = stripCssComments(await fs.readFile(TEMA_PATH, 'utf8'));
  const theme = THEME_PATTERN.exec(tema);
  assert.ok(theme, 'tema.css består inte av exakt ett ljust och ett mörkt :root');
  const light = new Set([...theme[1].matchAll(DECLARATION_PATTERN)].map((match) => match[1]));
  const files = await cssFiles();
  assert.ok(files.length >= 3, `bara ${files.length} .css-filer lästes under src/web`);
  for (const { name, file } of files) {
    const css = stripCssComments(await fs.readFile(file, 'utf8'));
    const own = new Set([...css.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)].map((match) => match[1]));
    for (const match of css.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/gi)) {
      assert.ok(
        light.has(match[1]) || own.has(match[1]),
        `${name} läser ${match[1]}, som inte är deklarerad i det ljusa :root i tema.css eller i ${name}`
      );
    }
  }
});

// ARKITEKTUR.md del 13, "Färgregeln efter del 13": orden som en egen egenskap
// utanför tema.css får ha, sedan varje var() tagits bort.
const CUSTOM_PROPERTY_WORDS = ['max', 'min', 'clamp', 'calc', 'px', 'rem', 'em', 'vw', 'vh'];
const COLOR_PROPERTY_PATTERN =
  /^(color|background|fill|stroke|border|border-(top|right|bottom|left)|outline|box-shadow|text-shadow|column-rule|text-decoration)$|-color$/;
const MEASURE_PATTERN = /^-?\d+(\.\d+)?(px|rem|em|%)?$/;
const GRADIENT_PATTERN = /^linear-gradient\(\d+deg, var\(--[a-z0-9-]+\), var\(--[a-z0-9-]+\)\)$/;
const COLOR_KEYWORDS = [
  'solid',
  'dashed',
  'dotted',
  'none',
  'transparent',
  'inherit',
  'currentcolor',
  'underline',
  'initial',
  'unset'
];

test('(FA4) ingen stilmall i src/web utom tema.css har en egen färg', async () => {
  const files = (await cssFiles()).filter(({ name }) => name !== 'tema.css');
  assert.ok(files.length >= 2, `bara ${files.length} .css-filer utom tema.css lästes under src/web`);
  for (const { name, file } of files) {
    const css = stripCssComments(await fs.readFile(file, 'utf8'));
    for (const [, body] of css.matchAll(/\{([^{}]*)\}/g)) {
      const hex = body.match(HEX_PATTERN);
      assert.equal(hex, null, `${name} har hexkoden ${hex?.[0]} i en regel`);
      const fn = COLOR_FUNCTION_PATTERN.exec(body);
      assert.equal(fn, null, `${name} har färgfunktionen ${fn?.[0]} i en regel`);
      for (const part of body.split(';')) {
        const declaration = /^\s*([a-zA-Z0-9_-]+)\s*:\s*([\s\S]*)$/.exec(part);
        if (declaration === null) {
          continue;
        }
        const property = declaration[1].toLowerCase();
        if (property.startsWith('--')) {
          const rest = declaration[2].toLowerCase().replace(/var\(--[a-z0-9-]+\)/g, '');
          for (const [word] of rest.matchAll(/[a-z]+/g)) {
            assert.ok(
              CUSTOM_PROPERTY_WORDS.includes(word),
              `${name}: ${property} har ordet ${word}, som varken är en var(), ett mått eller en tillåten funktion`
            );
          }
          continue;
        }
        if (!COLOR_PROPERTY_PATTERN.test(property)) {
          continue;
        }
        // ARKITEKTUR.md del 12, (FOT10): exakt en form av gradient, mellan två var(), godtas.
        const value = declaration[2].toLowerCase().trim().replace(/\s+/g, ' ');
        if (property === 'background' && GRADIENT_PATTERN.test(value)) {
          continue;
        }
        for (const word of declaration[2].toLowerCase().trim().split(/[\s,]+/)) {
          assert.ok(
            /^var\(--[a-z0-9-]+\)$/.test(word) || MEASURE_PATTERN.test(word) || COLOR_KEYWORDS.includes(word),
            `${name}: ${property} har ordet ${word}, som varken är en var(), ett mått eller ett tillåtet ord`
          );
        }
      }
    }
  }
});

const SV_CLASSES = [
  'sv-linje-bla',
  'sv-linje-text'
];

test('(FA5) varje sv-klass i landning.html har en egen regel med fill eller stroke i landning.css', async () => {
  const html = (await fs.readFile(path.join(WEB_DIR, 'landning.html'), 'utf8')).replace(/<!--[\s\S]*?-->/g, '');
  const css = stripCssComments(await fs.readFile(path.join(WEB_DIR, 'landning.css'), 'utf8'));
  const words = new Set();
  for (const [, , attributes] of html.matchAll(/<([a-z]+)\b([^>]*)>/gi)) {
    const classes = /\sclass\s*=\s*"([^"]*)"/i.exec(attributes);
    if (classes === null) {
      continue;
    }
    for (const word of classes[1].split(/\s+/)) {
      if (word.startsWith('sv-')) {
        words.add(word);
      }
    }
  }
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [selector.trim(), body]);
  for (const word of words) {
    const own = rules.filter(([selector, body]) => selector === `.${word}` && /(^|[\s;])(fill|stroke)\s*:/.test(body));
    assert.ok(own.length > 0, `landning.html använder ${word}, men landning.css har ingen egen regel .${word} med fill eller stroke`);
  }
  assert.deepEqual([...words].sort(), SV_CLASSES, 'landning.html använder inte exakt de väntade sv-klasserna');
});

// ARKITEKTUR.md, "Etapp 2, paket 2.2", (E2-2).
const FONT_FACE = `@font-face {
  font-family: 'Plus Jakarta Sans Variable';
  font-style: normal;
  font-weight: 200 800;
  font-display: swap;
  src: url("typsnitt/plus-jakarta-sans.woff2") format("woff2");
}`;

test('(E2-2) typsnittet laddas i båda stilmallarna och läses av .block och appen, men inte av hero', async () => {
  const fonts = {};
  for (const name of ['landning.css', 'style.css']) {
    const raw = (await fs.readFile(path.join(WEB_DIR, name), 'utf8')).replaceAll('\r\n', '\n');
    assert.match(raw, /^\/\*[^*]*SIL Open Font License 1\.1[^*]*\/typsnitt\/OFL\.txt[^*]*\*\/\n@font-face/, `${name}: kommentaren om licensen`);
    const css = stripCssComments(raw).trim();
    assert.equal(css.startsWith(`${FONT_FACE}\n`), true, `${name} börjar inte med @font-face enligt specen`);
    assert.equal(css.split('@font-face').length, 2, name);
    fonts[name] = [...css.slice(FONT_FACE.length).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .flatMap(([, selector, body]) => [...body.matchAll(/(?:^|[\s;])font(?:-family)?\s*:\s*([^;]+)/g)].map((match) => [selector.trim(), match[1].trim()]))
      .filter(([, value]) => value !== 'inherit');
  }
  assert.deepEqual(fonts['landning.css'], [['body', 'var(--typsnitt)'], ['.block', 'var(--typsnitt-rund)']]);
  assert.deepEqual(fonts['style.css'], [['body', 'var(--typsnitt-rund)']]);
  const { lightTokens, darkOwn } = readThemes(await fs.readFile(TEMA_PATH, 'utf8'));
  assert.equal(lightTokens.get('--typsnitt-rund').split(',')[0], "'Plus Jakarta Sans Variable'", '--typsnitt-rund läser inte familjen i @font-face');
  assert.equal(lightTokens.get('--typsnitt').replace(/\s+/g, ' '), FONT_STACK, '--typsnitt är ändrad');
  assert.deepEqual([darkOwn.has('--typsnitt'), darkOwn.has('--typsnitt-rund')], [false, false]);
});

test('(E2-9) inget på de publika sidorna är grönt', async () => {
  const css = stripCssComments(await fs.readFile(path.join(WEB_DIR, 'landning.css'), 'utf8'));
  for (const token of ['--positiv', '--typ-income', '--kategori-green', '--kategori-teal']) {
    assert.equal(new RegExp(`${token}(?![a-z0-9-])`, 'i').test(css), false, `landning.css läser ${token}`);
  }
});

// ARKITEKTUR.md del 12, (FOT10): de publika sidorna väljs med readAllPages,
// som kräver att varje HTML-fil i src/web står i listan.
async function pages() {
  const publika = (await readAllPages()).map(({ file, html }) => [file, html, ['/tema.css', '/landning.css']]);
  const app = await fs.readFile(path.join(WEB_DIR, APP_PAGE), 'utf8');
  return [...publika, [APP_PAGE, app, ['/tema.css', '/style.css']]];
}

test('(FA7) varje sida i src/web har ingen egen färg och laddar bara sina stilmallar', async () => {
  for (const [name, html, stylesheets] of await pages()) {
    const style = /<style\b/i.exec(html);
    assert.equal(style, null, `${name} har ett <style>-element`);
    // Bergen i hero hänvisar till sin egen toning, som har temats färger ((HB1)).
    const attribute = /\s(?!fill="url\(#berg-tona\)")(fill|stroke|color|bgcolor|stop-color|flood-color|lighting-color|style)\s*=/i.exec(html);
    assert.equal(attribute, null, `${name} har attributet ${attribute?.[1]}`);
    const hex = html.match(/(?<!&)#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})\b/gi);
    assert.equal(hex, null, `${name} har hexkoden ${hex?.[0]}`);
    const hrefs = [];
    for (const [tag] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<link\b[^>]*>/gi)) {
      const attributes = attributeMap(tag);
      const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      if (rel.includes('stylesheet')) {
        hrefs.push(attributes.get('href'));
      }
    }
    assert.deepEqual(hrefs, stylesheets, `${name} laddar stilmallarna ${hrefs.join(', ')}`);
  }
});

test('(FA8) varje kontrasttal i kommentarerna i style.css och landning.css är ett tal ur kontrasttabellen', async () => {
  const known = new Set([...CONTRAST_ROWS.map((row) => row[5]), ...CONTRAST_UNTESTED]);
  for (const name of ['style.css', 'landning.css']) {
    const raw = await fs.readFile(path.join(WEB_DIR, name), 'utf8');
    for (const match of raw.matchAll(/(\d+,\d\d):1/g)) {
      assert.ok(known.has(match[1]), `${name} nämner ${match[1]}:1, som inte är ett tal i kontrasttabellen`);
    }
  }
});

test('attributeMap: det första värdet vinner när ett attribut står två gånger', () => {
  assert.equal(
    attributeMap('<meta property="og:type" content="article" content="website" />').get('content'),
    'article'
  );
  assert.equal(
    attributeMap('<link rel="stylesheet" REL="icon" href="/extra.css" />').get('rel'),
    'stylesheet'
  );
});

// ARKITEKTUR.md del 13, spec delsteg 1, "Färgerna (bindande)": färgnyckel,
// ljust läge och mörkt läge, i tabellens ordning.
const KATEGORIFARGER = [
  ['blue', '#1f5fbf', '#7cb8ff'],
  ['green', '#2e7d32', '#81c784'],
  ['teal', '#00796b', '#4dd0c0'],
  ['amber', '#a35f00', '#ffc46b'],
  ['orange', '#c2410c', '#ff9e6b'],
  ['raspberry', '#ad1457', '#f48fb1'],
  ['purple', '#6a1b9a', '#ce93d8'],
  ['indigo', '#3949ab', '#9fa8ff'],
  ['brown', '#795548', '#d7a98c'],
  ['slate', '#546e7a', '#b0bec5']
];

test('(KG1) tema.css har --kategori-<färgnyckel> i båda :root för varje färgnyckel och inga andra, med tabellens värden', async () => {
  assert.deepEqual(KATEGORIFARGER.map(([key]) => key), [...CATEGORY_COLORS]);
  const text = stripCssComments(await fs.readFile(TEMA_PATH, 'utf8'));
  const theme = THEME_PATTERN.exec(text);
  assert.ok(theme, 'tema.css består inte av exakt ett ljust och ett mörkt :root');
  for (const [mode, body, column] of [['ljust läge', theme[1], 1], ['mörkt läge', theme[2], 2]]) {
    const tokens = [...body.matchAll(DECLARATION_PATTERN)]
      .filter(([, name]) => name.startsWith('--kategori-'))
      .map(([, name, value]) => [name, value.trim()]);
    assert.deepEqual(
      tokens,
      KATEGORIFARGER.map((row) => [`--kategori-${row[0]}`, row[column]]),
      `${mode}: --kategori-tokenerna är inte tabellens`
    );
  }
});

const STYLE_PATH = path.join(WEB_DIR, 'style.css');

test('(KG4) style.css har exakt en regel .category-color-<färgnyckel> per färgnyckel, och inga andra regler med category-color-', async () => {
  const css = stripCssComments(await fs.readFile(STYLE_PATH, 'utf8'));
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selector, body]) => [selector.trim(), body.trim().replace(/\s+/g, ' ')])
    .filter(([selector, body]) => selector.includes('category-color-') || body.includes('category-color-'));
  assert.deepEqual(
    rules,
    CATEGORY_COLORS.map((key) => [`.category-color-${key}`, `--category-color: var(--kategori-${key});`])
  );
});

// ARKITEKTUR.md del 13, spec delsteg 1, "Kaskadspärren för kategorifärgen (KG4)(b)".
const BUBBLA = '.section-card-title .category-icon, .bill-category .category-icon, .budget-category .category-icon, .percent-figure .category-icon';

const KASKAD_SELEKTORER = [
  '.chart svg',
  '.chart text',
  '.chart-label',
  '.chart-amount',
  '.chart-bar',
  '.chart .category-icon',
  '.category',
  '.category-name',
  '.category-icon',
  '.category-icon *',
  '.category-preview',
  ...CATEGORY_COLORS.map((key) => `.category-color-${key}`),
  BUBBLA,
  '#percent-spent-icon .category-icon',
  '#percent-saved-icon .category-icon'
];

const KASKAD_KROPPAR = [
  ['.chart-bar', '--category-color: var(--ikon-bla); fill: var(--category-color);'],
  ['.chart .category-icon', 'width: 5px; height: 5px;'],
  ['.category-icon', 'flex-shrink: 0; width: 1.25rem; height: 1.25rem; color: var(--category-color);'],
  ['.category', 'display: inline-flex; align-items: center; gap: 0.35rem; max-width: 100%;'],
  ['.category-name', 'min-width: 0; overflow-wrap: break-word; color: var(--text);'],
  ['.ring-slice', 'fill: none; stroke: var(--category-color); stroke-width: 4; cursor: pointer;'],
  ['.category-icon *', 'fill: none; stroke: currentcolor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;'],
  [BUBBLA, 'width: 2.25rem; height: 2.25rem; padding: 0.45rem; border-radius: 50%; background: var(--category-color); color: var(--yta);'],
  ['#percent-spent-icon .category-icon', 'background: var(--typ-variable);'],
  ['#percent-saved-icon .category-icon', 'background: var(--positiv);']
];

const SVG_ELEMENT_SELECTOR = /(^|[\s>+~(,])(svg|g|rect|path|circle|line|polyline|polygon|use|text)(?![a-z0-9_-])/i;

test('(KG4) kaskaden i style.css: .chart-bar står före färgklasserna, och --category-color läses av stapeln och ikonen', async () => {
  const css = stripCssComments(await fs.readFile(STYLE_PATH, 'utf8'));

  // K1, i specens ordning (1)–(9).
  const STRANG = /"[^"\n]*"|'[^'\n]*'/g;
  const strangfri = css.replace(STRANG, '""');
  assert.equal(css.includes('\\'), false, 'style.css har ett omvänt snedstreck');
  assert.equal(/["']/.test(strangfri.replace(/""/g, '')), false, 'style.css har en sträng som inte stängs');
  assert.equal(
    [...css.matchAll(STRANG)].some(([strang]) => /[{};@]/.test(strang)),
    false,
    'style.css har en sträng med {, }, ; eller @'
  );
  assert.equal(css.includes('<!--') || css.includes('-->'), false, 'style.css har <!-- eller -->');
  assert.equal(/url\(\s*[^\s"')]/i.test(css), false, 'style.css har url() utan citattecken');
  assert.equal(
    /\([^)]*[{};]/.test(strangfri) || /\[[^\]]*[{};]/.test(strangfri),
    false,
    'style.css har en klammer eller ett semikolon inuti en parentes'
  );
  assert.equal(/@import\b/i.test(css), false, 'style.css har @import');
  const rules = readCssRules(css);
  const selectors = (predicate) => rules.filter(predicate).map(({ selector }) => selector);
  assert.deepEqual(
    [[...css.matchAll(/!\s*important/gi)].length, selectors(({ body }) => /!\s*important/i.test(body))],
    [1, ['[hidden]']],
    'style.css har !important utanför [hidden]'
  );
  assert.equal(/\[\s*class\b/i.test(css), false, 'style.css har en attributselektor på class');

  // K7
  assert.deepEqual(
    [...css.matchAll(/@[^{};]*/g)].map((m) => m[0].trim().replace(/\s+/g, ' ')),
    [
      '@font-face',
      '@media (min-width: 60rem)',
      '@media (min-width: 60rem)',
      '@media (min-width: 52rem)',
      '@media (max-width: 39.99rem)',
      '@media (min-width: 80rem)',
      '@media (max-width: 22.49rem)',
      '@keyframes vy-in',
      '@media (prefers-reduced-motion: reduce)'
    ],
    'style.css har andra at-regler än de bindande'
  );
  const kapslad = rules.find(({ nested }) => nested);
  assert.equal(kapslad, undefined, `style.css har en kapslad regel i ${kapslad?.selector}`);
  assert.equal(css.includes('&'), false, 'style.css har tecknet &');
  assert.equal(rules.some(({ selector }) => selector === ''), false, 'style.css har en regel utan selektor');

  // K8
  const K2_FILTER = ({ selector }) => /\.(chart|category)/i.test(selector);
  const K4_FILTER = ({ body }) => /--category-color\s*:/i.test(body);
  const K5_FILTER = ({ body }) => /var\(\s*--category-color\s*[,)]/i.test(body);
  const iBlock = rules.find((rule) => (K2_FILTER(rule) || K4_FILTER(rule) || K5_FILTER(rule)) && rule.context.length !== 0);
  assert.equal(iBlock, undefined, `${iBlock?.selector} står i ett at-block: ${iBlock?.context.join(' / ')}`);

  // K2
  assert.deepEqual(selectors(K2_FILTER), KASKAD_SELEKTORER, 'reglerna för stapeln och märket är inte de bindande');

  // K3
  for (const [selektor, kropp] of KASKAD_KROPPAR) {
    assert.deepEqual(
      rules.filter(({ selector }) => selector === selektor).map(({ body }) => body),
      [kropp],
      `${selektor} har inte den bindande kroppen`
    );
  }

  // K4
  assert.deepEqual(
    selectors(K4_FILTER),
    ['.chart-bar', ...CATEGORY_COLORS.map((key) => `.category-color-${key}`)],
    'reglerna som sätter --category-color är inte .chart-bar följd av färgklasserna'
  );

  // K5
  assert.deepEqual(
    selectors(K5_FILTER),
    ['.chart-bar', '.category-icon', '.section-card', '.ring-slice', BUBBLA],
    'reglerna som läser var(--category-color) är inte stapeln, ikonen, kortet, ringen och bubblan'
  );

  // K6
  assert.deepEqual(
    selectors(({ selector }) => SVG_ELEMENT_SELECTOR.test(selector.replace(/[a-z*]*\|/gi, ''))),
    ['.chart svg', '.chart text'],
    'style.css har en regel för ett svg-element utöver .chart svg och .chart text'
  );
});

test('(KG4) readCssRules hoppar över strängar och kastar för en sträng som inte stängs', () => {
  // ARKITEKTUR.md del 13, spec delsteg 1, "Kaskadspärren för kategorifärgen (KG4)(b)", "Strängar".
  assert.deepEqual(readCssRules('@media x { .a { content: "}"; } .b { c: d; } }'), [
    { selector: '.a', body: 'content: "}";', context: ['@media x'], nested: false },
    { selector: '.b', body: 'c: d;', context: ['@media x'], nested: false }
  ]);
  assert.deepEqual(readCssRules("@media x { .a { content: '}'; } .b { c: d; } }"), [
    { selector: '.a', body: "content: '}';", context: ['@media x'], nested: false },
    { selector: '.b', body: 'c: d;', context: ['@media x'], nested: false }
  ]);
  assert.deepEqual(readCssRules('.a { content: "{;@"; } .b { c: d; }'), [
    { selector: '.a', body: 'content: "{;@";', context: [], nested: false },
    { selector: '.b', body: 'c: d;', context: [], nested: false }
  ]);
  assert.deepEqual(
    readCssRules('.a { content: "x\\"}"; } .b { c: d; }').map(({ selector }) => selector),
    ['.a', '.b']
  );
  assert.throws(() => readCssRules('.a { content: "x\n"; }'), {
    name: 'Error',
    message: 'style.css har en sträng som inte stängs före radslut'
  });
  assert.throws(() => readCssRules('.a { content: "x'), {
    name: 'Error',
    message: 'style.css har en sträng som inte stängs före radslut'
  });
});
