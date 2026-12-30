import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { readCssRules, readThemes, stripCssComments } from './helpers/tema.js';

// ARKITEKTUR.md del 13, spec delsteg 7: färgglad design (paket 34 och 35).
// Reglerna nedan är specens facit och läses med samma läsare som style.css.

const SRC_PATH = fileURLToPath(new URL('../src/', import.meta.url));
const WEB_PATH = path.join(SRC_PATH, 'web');

const TOKENS = [
  ['--rubrik', 'var(--bla-marin)', '#bcdcfa'],
  ['--positiv', 'var(--kategori-green)', undefined],
  ['--typ-income', 'var(--kategori-green)', undefined],
  ['--typ-fixed', 'var(--kategori-blue)', undefined],
  ['--typ-variable', 'var(--kategori-orange)', undefined],
  ['--typ-savings', 'var(--kategori-purple)', '#dcaee4'],
  ['--band-fran', 'var(--bla-primar)', undefined],
  ['--band-till', 'var(--bla-ljus)', undefined],
  ['--band-text', '#ffffff', undefined]
];

const COLOR_RULES = `
.page-header h1 {
  margin: 0;
  font-size: 1.6rem;
  color: var(--rubrik);
}

.card h2 {
  margin: 0 0 1rem;
  font-size: 1.15rem;
  color: var(--rubrik);
}

.card h3 {
  margin: 0 0 0.75rem;
  font-size: 1.05rem;
  color: var(--rubrik);
}

.month-picker button,
.overview-head button {
  padding: 0.5rem 0.9rem;
  border: 1px solid var(--band-text);
  border-radius: var(--radie-knapp);
  background: var(--yta);
  color: var(--knapp-kontur-text);
  font-weight: 600;
}

.month-picker button:hover,
.overview-head button:hover {
  border-color: var(--lank-hover);
  background: var(--yta-mjuk);
}

.sidomeny {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.75rem;
  padding: 1rem;
  border: 1px solid var(--guld);
  border-radius: var(--radie-kort);
  background: linear-gradient(180deg, var(--bla-primar), var(--morkt-block));
  color: var(--text-pa-mork);
}

.month-picker {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  border-color: transparent;
  background: linear-gradient(90deg, var(--band-fran), var(--band-till));
  background-origin: border-box;
}

.month-picker h2 {
  margin: 0;
  flex: 1 1 auto;
  text-align: center;
  font-size: 1.25rem;
  color: var(--band-text);
}

.overview-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  border-color: transparent;
  background: linear-gradient(90deg, var(--band-fran), var(--band-till));
  background-origin: border-box;
}

.overview-head h2 {
  flex: 1 1 12rem;
  margin: 0;
  font-size: 1.25rem;
  color: var(--band-text);
}

.section-card {
  border: 1px solid var(--kant);
  border-left: 6px solid var(--category-color);
  border-radius: var(--radie-liten);
  padding: 0.875rem 1rem;
  background: var(--yta-mjuk);
}

.percent-bar-spent {
  fill: var(--typ-variable);
}

.percent-bar-saved {
  fill: var(--positiv);
  stroke: var(--yta);
  stroke-width: 2px;
  vector-effect: non-scaling-stroke;
}

.flow-bar-income { fill: var(--typ-income); }
.flow-bar-expense { fill: var(--typ-variable); }
.flow-bar-saving { fill: var(--typ-savings); }

.flow-key::before {
  content: "";
  display: inline-block;
  width: 0.75rem;
  height: 0.75rem;
  margin-right: 0.35rem;
  background: var(--typ-income);
}

.flow-key-expense::before { background: var(--typ-variable); }
.flow-key-saving::before { background: var(--typ-savings); }

.trend-bar-income {
  fill: var(--typ-income);
}

.trend-bar-expense {
  fill: var(--typ-variable);
}

.trend-key-income {
  background: var(--typ-income);
}

.trend-key-expense {
  margin-left: 0.75rem;
  background: var(--typ-variable);
}

#section-income { --sektion: var(--typ-income); }
#section-fixed { --sektion: var(--typ-fixed); }
#section-variable { --sektion: var(--typ-variable); }
#section-savings { --sektion: var(--typ-savings); }

.type-section {
  border-top: 6px solid var(--sektion);
}

.type-section h3 {
  color: var(--sektion);
}

#total-income { color: var(--typ-income); }
#total-expense { color: var(--typ-variable); }
#total-saving { color: var(--typ-savings); }

#bill-card { border-top: 6px solid var(--kategori-raspberry); }
#budget-card { border-top: 6px solid var(--kategori-teal); }
#goal-card { border-top: 6px solid var(--kategori-amber); }
#report-card { border-top: 6px solid var(--kategori-indigo); }

.section-card-title .category-icon,
.bill-category .category-icon,
.budget-category .category-icon,
.percent-figure .category-icon {
  width: 2.25rem;
  height: 2.25rem;
  padding: 0.45rem;
  border-radius: 50%;
  background: var(--category-color);
  color: var(--yta);
}
`;

const LAYOUT_RULES = `
#login-view {
  width: 100%;
  max-width: 32rem;
  margin: 0 auto;
}

.card form {
  max-width: 40rem;
}

#overview-view,
#account-view,
#import-view,
#settings-view,
#calendar-view,
#partner-view,
#contracts-view,
#calc-view {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.5rem;
}

#report-card,
#overview-view .card {
  overflow-x: auto;
}

@media (max-width: 39.99rem) {
  .sidomeny button.secondary {
    flex: 1 1 8rem;
    margin-left: 0;
  }

  .month-picker {
    gap: 0.35rem;
    padding: 1rem 0.75rem;
  }

  .month-picker h2 {
    font-size: 1rem;
  }

  .month-picker button {
    padding: 0.5rem 0.75rem;
  }
}

@media (min-width: 80rem) {
  .page-header,
  main {
    max-width: 76rem;
  }

  .month-content {
    flex-flow: row wrap;
    align-items: flex-start;
  }

  .month-content > * {
    flex: 0 0 100%;
    min-width: 0;
  }

  #bill-card,
  #budget-card {
    flex: 0 0 calc(50% - 0.75rem);
  }
}

#trend-chart {
  max-width: 40rem;
  margin: 0 auto 0.75rem;
}

#chart,
#report-chart {
  max-width: 28rem;
  overflow-x: clip;
}

.item:has(> .remove)::after {
  content: "";
  flex: 0 0 100%;
  order: 1;
}

.item > .edit,
.item > .remove {
  order: 2;
}

.item > .item-question,
.item > .overlap {
  order: 3;
}

#category-groups ul {
  margin: 0 0 0.75rem;
  padding: 0;
  list-style: none;
}

#category-groups li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.75rem;
  padding: 0.5rem 0;
  border-bottom: 1px solid var(--kant);
}

#category-groups li:last-child {
  border-bottom: none;
}

#category-groups li > :first-child {
  flex: 1 1 9rem;
}

#category-groups li > button:not(.edit, .remove) {
  padding: 0.35rem 0.8rem;
  border: 1px solid var(--kant);
  border-radius: var(--radie-knapp);
  background: var(--yta);
  color: var(--text);
  font-size: 0.875rem;
}

#category-groups li > button:not(.edit, .remove):hover {
  border-color: var(--lank);
}

#category-groups button[type="submit"] {
  padding: 0.55rem 1.4rem;
  border: none;
  border-radius: var(--radie-knapp);
  background: var(--knapp-fylld-yta);
  color: var(--knapp-fylld-text);
  font-weight: 600;
}

#category-groups button[type="submit"]:hover {
  background: var(--knapp-fylld-yta-hover);
}

#percent-spent-icon .category-icon {
  background: var(--typ-variable);
}

#percent-saved-icon .category-icon {
  background: var(--positiv);
}

#report-error:empty {
  display: none;
}

#overview-chart:has(.overview-zero-line):not(:has(.overview-bar-negative)) {
  aspect-ratio: 120 / 21;
  overflow: hidden;
}

.bill-paminnelse {
  border: 2px solid var(--guld-grafik);
  border-radius: var(--radie-liten);
  padding: 0.75rem 0.875rem;
}

.bill-paminnelse:last-child {
  border-bottom: 2px solid var(--guld-grafik);
}

@keyframes vy-in {
  from {
    opacity: 0;
    transform: translateY(0.5rem);
  }
}

#login-view,
#month-view,
#overview-view,
#account-view,
#import-view,
#settings-view,
#calendar-view,
#partner-view,
#contracts-view,
#calc-view {
  animation: vy-in 0.25s ease-out;
}

button,
a.button-link {
  transition: background-color 0.15s ease-out, border-color 0.15s ease-out, transform 0.1s ease-out;
}

button:active {
  transform: scale(0.97);
}

@media (prefers-reduced-motion: reduce) {
  #login-view,
  #month-view,
  #overview-view,
  #account-view,
  #import-view,
  #settings-view,
  #calendar-view,
  #partner-view,
  #contracts-view,
  #calc-view {
    animation: none;
  }

  button,
  a.button-link {
    transition: none;
  }

  button:active {
    transform: none;
  }
}
`;

const REDUCED_MOTION = '@media (prefers-reduced-motion: reduce)';

const readWeb = (name) => fs.readFile(path.join(WEB_PATH, name), 'utf8');
const readRules = async (name) => readCssRules(stripCssComments(await readWeb(name)));

const ruleKey = ({ selector, context }) => [...context, selector].join(' / ');

// Egenskaper som börjar som en kortform men inte sätts av den.
const NOT_IN_SHORTHAND = /^(border-([a-z-]+-)?radius|border-(collapse|spacing)|flex-(wrap|direction|flow))$/;

const SIDES = ['top', 'right', 'bottom', 'left'];
const borderParts = (side) => ['width', 'style', 'color'].map((part) => `border-${side}-${part}`);

// Kortformer och logiska namn vars egenskaper inte har samma början som de själva.
const LONGHANDS = {
  'flex-flow': ['flex-direction', 'flex-wrap'],
  inset: SIDES,
  'inset-block': ['top', 'bottom'],
  'inset-inline': ['right', 'left'],
  gap: ['row-gap', 'column-gap'],
  'grid-gap': ['row-gap', 'column-gap'],
  font: ['font-size', 'font-weight', 'line-height', 'font-family'],
  'place-items': ['align-items', 'justify-items'],
  'place-content': ['align-content', 'justify-content'],
  'border-radius': ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => `border-${corner}-radius`),
  ...Object.fromEntries(SIDES.map((side) => [`border-${side}`, borderParts(side)])),
  ...Object.fromEntries(['width', 'style', 'color'].map((part) => [`border-${part}`, SIDES.map((side) => `border-${side}-${part}`)])),
  'border-block': ['top', 'bottom'].flatMap(borderParts),
  'border-inline': ['right', 'left'].flatMap(borderParts),
  'margin-inline': ['margin-right', 'margin-left'],
  'inline-size': ['width'],
  'block-size': ['height'],
  'min-inline-size': ['min-width'],
  'max-inline-size': ['max-width'],
  'overflow-inline': ['overflow-x']
};

function setsSameProperty(first, second) {
  if ([first, second].includes('all')) {
    return ![first, second].some((property) => property.startsWith('--'));
  }
  const [short, long] = first.length <= second.length ? [first, second] : [second, first];
  if (short === long || (long.startsWith(`${short}-`) && !NOT_IN_SHORTHAND.test(long))) {
    return true;
  }
  const longhands = (property) => LONGHANDS[property] ?? [property];
  return longhands(first).some((property) => longhands(second).includes(property));
}

// En regel utanför facit får inte skriva över en facitregel med samma selektor, ensam
// eller i en lista och oavsett at-block: varken efter den eller med !important.
const ALLOWED_OVERRIDES = ['@media (min-width: 60rem) / .sidomeny: align-items'];

function assertNotOverridden(rules, rule) {
  const known = new Set(readCssRules(COLOR_RULES + LAYOUT_RULES + ERROR_RULES).map(ruleKey));
  const position = rules.findIndex((candidate) => ruleKey(candidate) === ruleKey(rule));
  const selectors = splitTopLevel(rule.selector, ',');
  const properties = declarations(rule.body).map(({ property }) => property);
  rules.forEach((other, index) => {
    if (known.has(ruleKey(other)) || !splitTopLevel(other.selector, ',').some((selector) => selectors.includes(selector))) {
      return;
    }
    for (const { property, value } of declarations(other.body)) {
      const wins = index > position || value.includes('!important');
      const place = `${ruleKey(other)}: ${property}`;
      if (wins && !ALLOWED_OVERRIDES.includes(place) && properties.some((bound) => setsSameProperty(bound, property))) {
        assert.fail(`${place} skriver över ${ruleKey(rule)}`);
      }
    }
  });
}

function assertRulesOnce(rules, expected) {
  for (const rule of expected) {
    const { selector, body, context } = rule;
    const place = ruleKey(rule);
    assert.deepEqual(
      rules.filter((rule) => rule.selector === selector && rule.context.join(' / ') === context.join(' / ')).map((rule) => rule.body),
      [body],
      `${place} finns inte exakt en gång med den bindande kroppen`
    );
    assertNotOverridden(rules, rule);
  }
}

async function filesUnder(directory, extensions) {
  const entries = await fs.readdir(directory, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile() && extensions.includes(path.extname(entry.name).toLowerCase()))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

// ARKITEKTUR.md, "Etapp 8, paket 8.2".
test('(E8-10) checklistans punkter har en ruta med kant, också på papper', async () => {
  const css = (await fs.readFile(new URL('../src/web/landning.css', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  assert.equal(css.split(`
.checklista li::before {
  content: '';
  position: absolute;
  top: 0.35em;
  left: 0;
  width: 1.1rem;
  height: 1.1rem;
  border: 2px solid var(--text-svag);
  border-radius: 0.2rem;
}
`).length - 1, 1);
  assert.equal(css.split('.checklista li::before').length - 1, 1);
});

test('(E8-10) regeln för utskrift står ordagrant och närmast före [hidden] i landning.css', async () => {
  const css = (await fs.readFile(new URL('../src/web/landning.css', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  assert.equal(css.endsWith(`
@media print {
  @page {
    size: A4;
  }

  body {
    background: none;
  }

  .artikel-text > h2 {
    break-after: avoid;
  }

  body > :not(main), .artikel-knapp, .artikel-utkast, .checklista-fler {
    display: none;
  }
}

[hidden] {
  display: none;
}
`), true);
});

test('(FD2), (E2-10) varje ny token har sitt värde i det ljusa läget, och i det mörka bara när tabellen har ett värde där', async () => {
  const { lightTokens, darkOwn } = readThemes(await readWeb('tema.css'));
  for (const [name, light, dark] of TOKENS) {
    assert.deepEqual([lightTokens.get(name), darkOwn.get(name)], [light, dark], name);
  }
});

test('(FD3) varje färgregel i style.css finns exakt en gång med sin bindande kropp, i rätt ordning', async () => {
  const rules = await readRules('style.css');
  assertRulesOnce(rules, readCssRules(COLOR_RULES));
  const topLevel = rules.filter(({ context }) => context.length === 0).map(({ selector }) => selector);
  for (const [first, later] of [
    ['.card', '.month-picker'],
    ['.card', '.overview-head'],
    ['.card', '.type-section'],
    ['.card h3', '.type-section h3']
  ]) {
    assert.notEqual(topLevel.indexOf(first), -1, `${first} saknas`);
    assert.ok(topLevel.lastIndexOf(first) < topLevel.indexOf(later), `${first} står inte före ${later}`);
  }
});

function decodeCharacters(text) {
  const fromCode = (code, original) => (code <= 0x10ffff ? String.fromCodePoint(code) : original);
  return text
    .replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\u\{([0-9a-f]+)\}/gi, (original, hex) => fromCode(parseInt(hex, 16), original))
    .replace(/&#x([0-9a-f]+);/gi, (original, hex) => fromCode(parseInt(hex, 16), original))
    .replace(/&#([0-9]+);/g, (original, digits) => fromCode(Number(digits), original));
}

test('(FD6) ingen fil i src har en emoji, oavsett hur den är skriven', async () => {
  const extensions = ['.js', '.html', '.css', '.svg'];
  const files = await filesUnder(SRC_PATH, extensions);
  for (const extension of extensions) {
    assert.ok(files.some((file) => file.endsWith(extension)), `ingen ${extension}-fil lästes`);
  }
  for (const file of files) {
    const text = decodeCharacters(await fs.readFile(file, 'utf8')).replaceAll('\u00a9', '');
    const emoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\uFE0F|\u20E3/u.exec(text);
    assert.equal(
      emoji,
      null,
      `${path.relative(SRC_PATH, file)} har en emoji, U+${emoji?.[0].codePointAt(0).toString(16).toUpperCase()}`
    );
  }
});

function splitTopLevel(text, separator) {
  const parts = [''];
  let depth = 0;
  for (const char of text) {
    if ('(['.includes(char)) { depth += 1; }
    if (')]'.includes(char)) { depth -= 1; }
    if (char === separator && depth === 0) {
      parts.push('');
    } else {
      parts[parts.length - 1] += char;
    }
  }
  return parts.map((part) => part.trim()).filter((part) => part !== '');
}

function declarations(body) {
  return splitTopLevel(body, ';').map((declaration) => {
    const colon = declaration.indexOf(':');
    return {
      property: declaration.slice(0, colon).trim().toLowerCase().replace(/^-webkit-/, ''),
      value: declaration.slice(colon + 1).trim().toLowerCase()
    };
  });
}

// Varje rörelse i regeln, som egenskapen och den grundegenskap som stänger av den.
function motions({ selector, body }) {
  const states = /:(hover|active|focus)/i.test(selector);
  return declarations(body)
    .filter(({ value }) => value !== 'none')
    .flatMap(({ property }) => {
      const motion = /^(animation|transition)(-[a-z-]+)?$/.exec(property);
      if (motion !== null) {
        return [{ property, base: motion[1] }];
      }
      return states && /^(transform|translate|scale|rotate)$/.test(property) ? [{ property, base: property }] : [];
    });
}

test('(FR1) varje rörelse i varje stilmall stängs av under minskad rörelse', async () => {
  const files = await filesUnder(WEB_PATH, ['.css']);
  assert.ok(files.length >= 3, 'för få stilmallar lästes');
  let count = 0;
  for (const file of files) {
    const name = path.relative(WEB_PATH, file);
    const rules = await readRules(name);
    rules.forEach((rule, index) => {
      if (rule.context.includes(REDUCED_MOTION) || rule.context.some((at) => /^@(-webkit-)?keyframes\b/i.test(at))) {
        return;
      }
      for (const { property, base } of motions(rule)) {
        for (const selector of splitTopLevel(rule.selector, ',')) {
          count += 1;
          const stopped = rules.slice(index + 1).some((later) => (
            later.context.length === 1 && later.context[0] === REDUCED_MOTION
            && splitTopLevel(later.selector, ',').includes(selector)
            && declarations(later.body).filter((declaration) => declaration.property === base).at(-1)?.value === 'none'
          ));
          assert.ok(stopped, `${name}: ${selector} har ${property} utan ${base}: none under minskad rörelse`);
        }
      }
    });
  }
  assert.notEqual(count, 0, 'ingen rörelse lästes');
});

test('(FR2) varje regel för layout och rörelse finns exakt en gång i sitt block med sin bindande kropp', async () => {
  assertRulesOnce(await readRules('style.css'), readCssRules(LAYOUT_RULES));
});

// (MB3): felraden överst i månadsvyn (ARKITEKTUR.md del 13, spec delsteg 4, "Felraden överst").
const ERROR_RULES = `
#month-error:empty,
#categories-error:empty {
  display: none;
}

#month-error:not(:empty) {
  position: sticky;
  top: 0.5rem;
  z-index: 1;
  margin: 0;
  padding: 0.75rem 1rem;
  border: 1px solid var(--fel-text);
  border-radius: var(--radie-liten);
  background: var(--yta);
}
`;

test('(MB3) felradens två regler finns exakt en gång var utanför varje at-block med sin bindande kropp', async () => {
  assertRulesOnce(await readRules('style.css'), readCssRules(ERROR_RULES));
});

// (AV1): avstånden i Mitt konto (ARKITEKTUR.md, "Etapp 1", "Avstånden"). Felradens plats
// prövas i tests/account-view.test.js.
const ACCOUNT_RULES = `
#logout-all,
#account-export,
#account-csv,
#show-import,
#email-restart,
#delete-restart {
  margin-left: 0;
}

#email-submit,
#delete-submit {
  margin: 0 0.5rem 0.5rem 0;
}

#account-view .lead + form,
#account-view .lead + button {
  margin-top: 1rem;
}

#email-new-field,
#email-codes .field {
  margin-bottom: 0.25rem;
}

#email-error,
#delete-error,
#logout-all-error,
#account-export-error,
#account-csv-error {
  margin: 0.5rem 0 0;
  min-height: 0;
}

#email-error:empty,
#delete-error:empty,
#logout-all-error:empty,
#account-export-error:empty,
#account-csv-error:empty {
  margin: 0;
}
`;

test('(AV1) reglerna för avstånden i Mitt konto finns exakt en gång och skrivs inte över', async () => {
  assertRulesOnce(await readRules('style.css'), readCssRules(ACCOUNT_RULES));
});

// (E2-11): summeringskorten (ARKITEKTUR.md, "Etapp 2, paket 2.3", "Summeringskorten").
const SUMMARY_DECLARATIONS = Object.freeze({
  '.summary-cards': ['display: flex', 'flex-wrap: wrap', 'gap: 1rem'],
  '.summary-card': ['container-type: inline-size', 'flex: 1 1 13rem', 'min-width: 0'],
  '.summary-main': ['flex-basis: 100%'],
  '.summary-card .summary-amount': ['white-space: normal', 'overflow-wrap: anywhere'],
  '.summary-card .summary-amount[data-long="true"]': ['font-size: min(1.5rem, 10cqi)'],
  '.summary-main .summary-amount[data-long="true"]': ['font-size: min(clamp(2rem, 1.4rem + 3vw, 3rem), 10cqi)'],
  '.summary-state': ['color: var(--text-svag)'],
  // Dyraste månaden i trendkortet får annars inte plats på 320 px.
  '.summary-row': ['flex-wrap: wrap']
});

test('(E2-11), (E2-23) summeringskorten har sina bindande deklarationer, och ingen regel skriver över dem', async () => {
  const rules = await readRules('style.css');
  for (const [selector, expected] of Object.entries(SUMMARY_DECLARATIONS)) {
    const matching = rules.filter((rule) => splitTopLevel(rule.selector, ',').includes(selector));
    assert.equal(matching.length, 1, `${selector} finns inte i exakt en regel`);
    assert.deepEqual([matching[0].selector, matching[0].context], [selector, []]);
    const found = declarations(matching[0].body).map(({ property, value }) => `${property}: ${value}`);
    for (const declaration of expected) {
      assert.equal(found.filter((text) => text.startsWith(`${declaration.split(':')[0]}:`)).join(), declaration, selector);
    }
    assertNotOverridden(rules, { ...matching[0], body: expected.join('; ') });
  }
  // Samma vikt: flex-basis i .summary-main gäller bara när regeln står sist.
  const position = (selector) => rules.findIndex((rule) => rule.selector === selector);
  assert.ok(position('.summary-main') > position('.summary-card'), '.summary-main står före .summary-card');
});

// Storlekens minsta och största värde i rem. Ett värde utan clamp är sitt eget båda.
function sizeRange(value) {
  const numbers = [...value.matchAll(/([0-9.]+)rem/g)].map((match) => Number(match[1]));
  assert.notEqual(numbers.length, 0, `storleken ${value} är inte i rem`);
  return [numbers[0], numbers.at(-1)];
}

test('(E2-11) beloppet i .summary-main är störst av alla .summary-amount', async () => {
  const sizes = (await readRules('style.css'))
    .filter(({ selector }) => selector.includes('.summary-amount') && !selector.includes('[data-long'))
    .flatMap(({ selector, body }) => declarations(body)
      .filter(({ property }) => property === 'font-size')
      .map(({ value }) => [selector, ...sizeRange(value)]));
  const main = sizes.filter(([selector]) => selector === '.summary-main .summary-amount');
  assert.equal(main.length, 1);
  const others = sizes.filter((size) => size !== main[0]);
  assert.notEqual(others.length, 0);
  for (const [selector, smallest, largest] of others) {
    assert.ok(main[0][1] > smallest && main[0][2] > largest, `${selector} är lika stort eller större`);
  }
});

// (E2-21): fem val ska rymmas i menyn från 840 px (ARKITEKTUR.md, "Etapp 2, paket 2.4", "Menyn").
test('(E2-21) menyn på startsidan har sitt avstånd, bryter inga ord och visas från 840 px', async () => {
  const rules = await readRules('landning.css');
  const bred = ['@media (min-width: 840px)'];
  const varden = (selector, property) => rules
    .filter((rule) => splitTopLevel(rule.selector, ',').includes(selector))
    .flatMap((rule) => declarations(rule.body).filter((d) => d.property === property).map((d) => [rule.context, d.value]));
  assert.deepEqual(varden('.meny-bred', 'display'), [[[], 'none'], [bred, 'flex']]);
  assert.deepEqual(varden('.meny-bred', 'gap'), [[bred, 'clamp(0.75rem, 2vw, 1.5rem)']]);
  assert.deepEqual(varden('.meny-bred a', 'white-space'), [[bred, 'nowrap']]);
  assert.deepEqual(varden('.meny-smal', 'display'), [[bred, 'none']]);
});

// (E2-22): panelen har sex rader, och regeln räcker förbi den (ARKITEKTUR.md, "Rättelse 2026-12-29").
test('(E2-22) sidan stannar under den öppna menypanelen när en sektion väljs', async () => {
  const rules = (await readRules('landning.css')).filter(({ selector }) => selector === 'html:has(.meny-smal[open])');
  assert.deepEqual(rules.map(({ context, body }) => [context, declarations(body).map(({ property, value }) => [property, value])]), [
    [['@media (min-height: 480px) and (max-width: 839.98px)'], [['scroll-padding-top', 'calc(7 * var(--traffyta) + 3rem)']]]
  ]);
  const html = await fs.readFile(path.join(WEB_PATH, 'landning.html'), 'utf8');
  const panel = /<nav class="meny-panel"[\s\S]*?<\/nav>/.exec(html)[0];
  assert.equal(panel.match(/<a /g).length, 6);
});

// Månadsvyn på 320 px med det nya typsnittet (ARKITEKTUR.md, "Etapp 2, paket 2.3", "I Chrome").
const NARROW_RULES = `
@media (max-width: 22.49rem) {
  .month-picker {
    flex-wrap: wrap;
  }

  .month-picker h2 {
    order: -1;
    min-width: 100%;
  }
}

#trend-summary .summary-amount {
  white-space: normal;
}

.percent-figures {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr));
  gap: 1rem;
}
`;

// (JF8) ARKITEKTUR.md, "Etapp 6.5": under 640 px är varje rad i jämförelsen ett block.
const COMPARISON_RULES = `
@media (max-width: 39.99rem) {
  #comparison-card table,
  #overview-table-card table,
  #report-card table,
  #comparison-card tbody,
  #overview-table-card tbody,
  #report-card tbody,
  #comparison-card tbody tr,
  #overview-table-card tbody tr,
  #report-card tbody tr,
  #comparison-card tbody th,
  #overview-table-card tbody th { display: block; }

  #comparison-card thead,
  #overview-table-card thead,
  #report-card thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  #comparison-card tbody tr,
  #overview-table-card tbody tr,
  #report-card tbody tr {
    padding: 0.75rem 0;
    border-bottom: 1px solid var(--kant);
  }

  #comparison-card tbody th,
  #overview-table-card tbody th { padding: 0; }

  #comparison-card tbody th,
  #overview-table-card tbody th,
  #comparison-card tbody td,
  #overview-table-card tbody td,
  #report-card tbody td {
    border-bottom: none;
    overflow-wrap: anywhere;
  }

  #comparison-card tbody td,
  #overview-table-card tbody td,
  #report-card tbody td {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0 0.75rem;
    padding: 0.25rem 0 0;
    white-space: normal;
  }

  #comparison-card tbody td::before,
  #overview-table-card tbody td::before,
  #report-card tbody td::before {
    content: attr(data-label);
    content: attr(data-label) / "";
    color: var(--text-svag);
  }

  #comparison-card tbody td:empty,
  #overview-table-card tbody td:empty,
  #report-card tbody td:empty { display: none; }

  #report-card tbody td:not([data-label])::before { content: none; }

  #report-card .report-kind { padding: 0; font-size: 0.875rem; color: var(--text-svag); }

  #report-card .report-category { font-weight: 600; }
}
`;

test('(JF8), (PU4), (PU8) jämförelsens, rapportens och översiktens rader är block med etiketter på en smal skärm', async () => {
  assertRulesOnce(await readRules('style.css'), readCssRules(COMPARISON_RULES));
  assert.equal(COMPARISON_RULES.includes('content: attr(data-label) / ""'), true);
});

// (PU4): ARKITEKTUR.md, "Etapp 2: putsning efter bildgenomgången".
const POLISH_RULES = `
.item-name, .budget-category, .bill-name { flex: 1 1 7rem; max-width: 100%; font-weight: 600; overflow-wrap: break-word; }
.item-amount:has(+ .item-recurring) { margin-right: 1.5rem; }
.item-recurring { width: 1.25rem; margin-left: -2rem; color: var(--ikon-grabla); font-size: 1.1rem; cursor: help; }
.goal-chart { display: block; flex: 1 1 calc(100% - 4.25rem); width: 0; min-width: 0; height: auto; overflow: hidden; }
.calendar-row .contract-text, .import-row > .import-name { flex: 1 1 0; min-width: 0; }
.month-ticks { display: flex; margin-top: 0.35rem; }
.month-tick { flex: 1 1 0; min-width: 0; color: var(--text-svag); font-size: 0.75rem; text-align: center; }
.flow-graph { display: block; width: 100%; height: auto; max-height: 18rem; }
.overview-zero-line { stroke: var(--text-svag); stroke-width: 1.5px; vector-effect: non-scaling-stroke; }
.summary-card { container-type: inline-size; display: grid; flex: 1 1 13rem; align-content: start; gap: 0.25rem; min-width: 0; margin: 0; }
#calc-buffer-result .summary-row:not(.calc-main) { flex-wrap: nowrap; }
#calc-buffer-result .summary-label { flex: 1 1 0; min-width: 0; overflow-wrap: anywhere; }
#calc-buffer-result .summary-row:not(.calc-main) .summary-amount { flex: none; font-size: 1rem; white-space: nowrap; }
.reminder-text { margin: 0 0 0.75rem; }
.overview-bills-text { margin: 0; }
#notice-close, #reminder-close, .report-periods > .secondary, #report-download { margin-left: 0; }
.budget-left { flex: 1 0 100%; }
.item-category, .bill-category, .budget-category { display: flex; }
.bill-reference-number { display: inline-block; max-width: 100%; overflow-wrap: anywhere; }
.ring-legend-percent { flex: 0 0 100%; color: var(--text-svag); }
.overview-head button { white-space: nowrap; }
@media (max-width: 39.99rem) {
  .month-tick-extra { visibility: hidden; }
  .calendar-row .calendar-date, .import-row > .calendar-date:has(+ .import-name), .import-row > .import-pick { flex: 1 0 100%; }
}
`;

test('(PU4), (PU8) raderna, märket, sparmålen och diagrammens etiketter har sina regler', async () => {
  const tidy = (rules) => rules.map(({ selector, body, context }) => ({ selector: splitTopLevel(selector, ',').join(', '), body: declarations(body).map(({ property, value }) => `${property}: ${value};`).join(' '), context }));
  assertRulesOnce(tidy(await readRules('style.css')), tidy(readCssRules(POLISH_RULES)));
});

test('(E2-11) månadsväljaren, dyraste månaden och andelarna ryms på 320 px', async () => {
  assertRulesOnce(await readRules('style.css'), readCssRules(NARROW_RULES));
});

test('(E2-17) fälten i månadsvyns formulär har plats för etiketten ovanför när de får fokus', async () => {
  const rules = await readRules('style.css');
  const margin = rules.filter(({ body }) => /scroll-(margin|padding)/.test(body));
  assert.deepEqual(margin.map(({ selector, body, context }) => [splitTopLevel(selector, ','), declarations(body), context]), [
    [['.month-content form input', '.month-content form select'], [{ property: 'scroll-margin-block', value: '7rem' }], []]
  ]);
});

test('(FR4), (E2-17) app.js och index.html har ingen rörelse utanför stilmallen', async () => {
  for (const name of ['app.js', 'index.html']) {
    const text = (await readWeb(name)).toLowerCase();
    for (const forbidden of ['<animate', "'animate", '.animate(', 'scrollintoview']) {
      assert.equal(text.includes(forbidden), false, `${name} har ${forbidden}`);
    }
  }
});

const ZERO = /^[+-]?(0+(\.0*)?|\.0+)[a-z%]*$/;
const SEE_THROUGH = /\btransparent\b|#[0-9a-f]{3}0\b|#[0-9a-f]{6}00\b|[,/]\s*(0+(\.0*)?|\.0+)%?\s*\)/;

// Sant när värdet inte ritar någon linje.
function drawsNothing(value) {
  const parts = splitTopLevel(value.replace(/\s*!\s*important/, ''), ' ');
  return SEE_THROUGH.test(value) || parts.some((part) => ZERO.test(part) || ['none', 'hidden', 'initial', 'unset'].includes(part));
}

// En egen ram räknas bara i en regel som gäller enbart vid fokus: en kant som alltid
// syns visar inte var fokus är.
function removesFocusRing({ selector, body }) {
  const all = declarations(body);
  const removed = all.some(({ property, value }) => (
    /^outline(-(style|width|color))?$/.test(property) || property === 'all' ? drawsNothing(value) : false
  ));
  const ownRing = all.some(({ property, value }) => (
    property === 'box-shadow'
      ? value !== 'none' && !SEE_THROUGH.test(value)
      : /^border(-(top|right|bottom|left|color|style|width))?$/.test(property) && !drawsNothing(value)
  ));
  const onlyFocus = splitTopLevel(selector.toLowerCase(), ',').every((part) => part.includes(':focus'));
  return removed && !(ownRing && onlyFocus);
}

test('(FR5) ingen regel i en stilmall tar bort fokusramen utan att ge en egen ram', async () => {
  const names = (await filesUnder(WEB_PATH, ['.css'])).map((file) => path.relative(WEB_PATH, file));
  for (const name of ['style.css', 'tema.css', 'landning.css']) {
    assert.ok(names.includes(name), `${name} lästes inte`);
  }
  for (const name of names) {
    for (const rule of await readRules(name)) {
      assert.equal(removesFocusRing(rule), false, `${name}: ${ruleKey(rule)} tar bort fokusramen`);
    }
  }
});

// (KN10): sparmålens rader (ARKITEKTUR.md, "Etapp 5", "Stil").
const GOAL_RULES = `
.goal > .goal-deposits, .goal > .item-question { flex: 1 0 100%; }
.goal-deposits { margin: 0; padding: 0; list-style: none; }
.deposit-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem 0.75rem; padding: 0.35rem 0; }
.deposit-amount { flex: 1 1 6rem; font-variant-numeric: tabular-nums; }
.goal-name, .question-text { overflow-wrap: anywhere; }
.question-text { min-width: 0; }
.goal-percent { flex: 0 0 3.25rem; }
.goal > .goal-saved { white-space: normal; }
@media (max-width: 39.99rem) { .goal > .goal-name, .goal > .goal-saved { flex: 1 0 100%; } }
.goal:has(> .remove)::after { content: none; }
.goal > .edit, .goal > .remove, .goal > .item-question { order: 0; }
.goal > button.goal-toggle { margin-left: 0; }
`;

test('(KN10) reglerna för insättningarna och frågan finns exakt en gång och skrivs inte över', async () => {
  // .question-text har också en egen regel för färgen, så kroppen räknas med här.
  const rules = await readRules('style.css');
  for (const rule of readCssRules(GOAL_RULES)) {
    assert.equal(rules.filter((other) => ruleKey(other) === ruleKey(rule) && other.body === rule.body).length, 1, `${ruleKey(rule)} finns inte exakt en gång`);
    assertNotOverridden(rules, rule);
  }
});
