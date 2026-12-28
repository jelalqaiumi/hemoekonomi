import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { escapeHtml, isAllowedTarget, parseFields, renderMarkdown } from '../src/server/markdown.js';

// ARKITEKTUR.md del 16 B: (AR1)–(AR3).

const htmlOf = (text) => renderMarkdown(text, 1).body.join('');
const errorsOf = (text, firstLine = 1) => renderMarkdown(text, firstLine).errors;

const TOM_RAD = 'Det ska vara en tom rad före raden.';
const STJARNA = 'Stjärnan hör inte till fet eller kursiv text.';
const TRE_STJARNOR = 'Tre eller fler stjärnor i följd stöds inte.';
const LANKSTJARNA = 'En länktext kan inte vara fet eller kursiv.';
const HAKPARENTES = 'En hakparentes hör inte till någon länk. En länk skrivs [text](adress).';
const MAL = 'Länkens adress är inte tillåten.';
const RUBRIK = 'En rubrik skrivs med ## eller ### och ett blanksteg. Titeln är sidans enda rubrik på nivå 1.';
const PUNKT = 'En punkt skrivs med - och ett blanksteg.';
const NUMMER = 'En numrerad punkt skrivs som 1. och ett blanksteg.';
const INDRAG = 'Raden börjar med blanktecken. Bara en fortsättning på en punkt får göra det, med exakt två.';
const HTML_FEL = 'HTML i texten stöds inte.';
const TECKENKOD = 'Teckenkoder som &amp; stöds inte. Skriv tecknet.';
const PLATSHALLARE = 'Tecknen {{ får inte stå i en artikel.';
const BLOCKRAD = 'Ett block börjar med ::: och ett namn, och slutar med :::.';

test('(AR1) varje rad i syntaxtabellen ger sin HTML', () => {
  for (const [text, html] of [
    ['## Rubrik', '<h2>Rubrik</h2>'],
    ['### Rubrik *k*', '<h3>Rubrik <em>k</em></h3>'],
    ['en rad\nen till  ', '<p>en rad en till</p>'],
    ['ett\n\ntvå', '<p>ett</p><p>två</p>'],
    ['ett\r\n\r\n- två\r\n- tre', '<p>ett</p><ul><li>två</li><li>tre</li></ul>'],
    ['- a\n- b', '<ul><li>a</li><li>b</li></ul>'],
    ['1. a\n2. b', '<ol><li>a</li><li>b</li></ol>'],
    ['- a\n  forts **x**\n- b', '<ul><li>a forts <strong>x</strong></li><li>b</li></ul>'],
    ['- a\n\n- b', '<ul><li>a</li><li>b</li></ul>'],
    ['1. a\n\n\n2. b\n3. c', '<ol><li>a</li><li>b</li><li>c</li></ol>'],
    ['- a\n\n1. b', '<ul><li>a</li></ul><ol><li>b</li></ol>'],
    ['**fet** och *kursiv*', '<p><strong>fet</strong> och <em>kursiv</em></p>'],
    ['*a **b** c*', '<p><em>a <strong>b</strong> c</em></p>'],
    ['**a *b* c**', '<p><strong>a <em>b</em> c</strong></p>'],
    ['**a\nb** c', '<p><strong>a b</strong> c</p>'],
    ['**[x](/a)**', '<p><strong><a href="/a">x</a></strong></p>'],
    ['[a\nb](/c)', '<p><a href="/c">a b</a></p>'],
    ['3 < 4, a & b, snake_case och 2 × 3', '<p>3 &lt; 4, a &amp; b, snake_case och 2 × 3</p>']
  ]) {
    assert.deepEqual([htmlOf(text), errorsOf(text)], [html, []], JSON.stringify(text));
  }
});

test('(AR1) ett block ger namnet, fälten och raden', () => {
  const { body, errors } = renderMarkdown('text\n\n::: kurs\ncurrency: USD\n:::\n\nmer', 10);
  assert.deepEqual(errors, []);
  assert.deepEqual(body, ['<p>text</p>', { name: 'kurs', params: new Map([['currency', { value: 'USD', line: 13 }]]), line: 12 }, '<p>mer</p>']);
});

test('(AR1) varje felfall ger sitt fel på rätt rad', () => {
  for (const [text, ...fel] of [
    ['# Titel', [1, RUBRIK]],
    ['ok\n\n#### Fyra', [3, RUBRIK]],
    ['##Rubrik', [1, RUBRIK]],
    ['+ a', [1, 'En rad får inte börja med +. En punkt skrivs med - och ett blanksteg.']],
    ['-a', [1, PUNKT]],
    ['---', [1, PUNKT]],
    ['1) a', [1, NUMMER]],
    ['1.', [1, NUMMER]],
    ['> a', [1, 'Citat med > stöds inte.']],
    ['| a', [1, 'Tabeller stöds inte.']],
    ['* a', [1, 'En punkt skrivs med - och ett blanksteg, inte med *.'], [1, STJARNA]],
    ['    a', [1, INDRAG]],
    ['\ta', [1, INDRAG]],
    ['  - a', [1, INDRAG]],
    ['- a\n    b', [2, INDRAG]],
    ['- a\n\n  b', [3, INDRAG]],
    ['text\n- a\n- b', [2, TOM_RAD]],
    ['text\n1. a', [2, TOM_RAD]],
    ['text\n## R', [2, TOM_RAD]],
    ['text\n::: rantaraknare\n:::', [2, TOM_RAD]],
    ['## R\ntext', [2, TOM_RAD]],
    ['- a\nb', [2, TOM_RAD]],
    ['- a\n1. b', [2, TOM_RAD]],
    ['::: rantaraknare\n:::\ntext', [3, TOM_RAD]],
    ['text\n-a', [2, PUNKT]],
    ['-a\ntext', [1, PUNKT]],
    ['1. a\n3. b', [2, 'Punkten ska ha nummer 2.']],
    ['2. a', [1, 'Punkten ska ha nummer 1.']],
    ['1. a\n\n1. b', [3, 'Punkten ska ha nummer 2.']],
    ['01. a', [1, 'Punkten ska ha nummer 1.']],
    ['a\nb ` c', [2, 'Tecknet ` stöds inte.']],
    ['se ![a](/b)', [1, 'Bilder i texten stöds inte.']],
    ['a [b', [1, HAKPARENTES]],
    ['a ] b', [1, HAKPARENTES]],
    ['[a] (/b)', [1, HAKPARENTES], [1, HAKPARENTES]],
    ['[](/a)', [1, HAKPARENTES], [1, HAKPARENTES]],
    ['a\n\n<b', [3, HTML_FEL]],
    ['a </b', [1, HTML_FEL]],
    ['a <!-- b', [1, HTML_FEL]],
    ['a <?b', [1, HTML_FEL]],
    ['a &#106; b', [1, TECKENKOD]],
    ['a &nbsp; b', [1, TECKENKOD]],
    ['[a &#1; b](/c)', [1, TECKENKOD]],
    ['[a <b](/c)', [1, HTML_FEL]],
    ['[a](/b c)', [1, MAL]],
    ['a\n\nb {{BASE_URL}}', [3, PLATSHALLARE]],
    ['- a\n  {{YEAR}}', [2, PLATSHALLARE]],
    ['::: knapp\ntext: {{YEAR}}\n:::', [2, PLATSHALLARE]],
    ['::: okänt\n:::', [1, BLOCKRAD], [2, BLOCKRAD]],
    ['::: finnsinte\n:::', [1, 'Blocket finnsinte finns inte.']],
    [':::', [1, BLOCKRAD]],
    ['::: kurs\ncurrency: USD', [1, 'Blocket kurs avslutas inte med :::.'], [2, TOM_RAD]],
    ['::: rantaraknare\n:::\n\n::: rantaraknare\n:::', [4, 'Blocket rantaraknare står två gånger.']],
    ['::: kurs\nUSD\n:::', [2, 'Raden ska ha formen nyckel: värde.']],
    ['::: kurs\ncurrency: USD\ncurrency: EUR\n:::', [3, 'Nyckeln currency står två gånger.']]
  ]) {
    assert.deepEqual(errorsOf(text), fel.map(([rad, medd]) => `rad ${rad}: ${medd}`), JSON.stringify(text));
    assert.deepEqual(errorsOf(text, 21), fel.map(([rad, medd]) => `rad ${rad + 20}: ${medd}`), `${JSON.stringify(text)} från rad 21`);
  }
});

test('(AR1) stjärnorna följer de två reglerna, och en ensam stjärna skrivs ut', () => {
  for (const [text, html, ...fel] of [
    ['a * b', 'a * b', STJARNA],
    ['** fet**', '** fet**', STJARNA, STJARNA],
    ['**fet **', '**fet **', STJARNA, STJARNA],
    ['***x***', '***x***', TRE_STJARNOR, TRE_STJARNOR],
    ['**a *b** c*', '**a <em>b** c</em>', STJARNA, STJARNA],
    ['**a *b **c** d* e**', '<strong>a <em>b **c** d</em> e</strong>', STJARNA, STJARNA],
    ['slut **b', 'slut **b', STJARNA],
    ['*[a*](/b)', '*<a href="/b">a*</a>', LANKSTJARNA, STJARNA]
  ]) {
    assert.deepEqual([htmlOf(text), errorsOf(text)], [`<p>${html}</p>`, fel.map((medd) => `rad 1: ${medd}`)], text);
  }
  assert.deepEqual(errorsOf('a\n*b\nc'), [`rad 2: ${STJARNA}`], 'raden är den där stjärnan står');
});

test('(AR1) mellanrummet i ett belopp och före enheten är hårt, och ordantalet är detsamma', () => {
  for (const [text, vantad, ord] of [
    ['kostar 6 000 kronor.', 'kostar 6\u00a0000\u00a0kronor.', 4],
    ['196 715,14 kr och 1 000 000 kr', '196\u00a0715,14\u00a0kr och 1\u00a0000\u00a0000\u00a0kr', 8],
    ['De 49 kronorna är 7 % eller 7 procent', 'De 49\u00a0kronorna är 7\u00a0% eller 7\u00a0procent', 8],
    ['40 dollar 400 kronor', '40\u00a0dollar 400\u00a0kronor', 4],
    ['**6 000** kr', '<strong>6\u00a0000</strong>\u00a0kr', 3],
    ['bara 5\n000 och 5\nkr', 'bara 5\u00a0000 och 5\u00a0kr', 6],
    ['[25 000 kr](/a)', '<a href="/a">25\u00a0000\u00a0kr</a>', 3],
    ['år 2026 500 gånger, 5 0000, 5 00', 'år 2026 500 gånger, 5 0000, 5 00', 8],
    ['5 krona, 5 procentenheter, 5 kr2, x kr', '5 krona, 5 procentenheter, 5 kr2, x kr', 8]
  ]) {
    assert.deepEqual([htmlOf(text), errorsOf(text)], [`<p>${vantad}</p>`, []], text);
    assert.equal(renderMarkdown(text, 1).words, ord, text);
  }
  for (const [text, html] of [['## 6 000 kr', '<h2>6\u00a0000\u00a0kr</h2>'], ['- 6 000 kr', '<ul><li>6\u00a0000\u00a0kr</li></ul>']]) {
    assert.equal(htmlOf(text), html);
  }
  assert.deepEqual(errorsOf('5\n000\nkr `'), ['rad 3: Tecknet ` stöds inte.'], 'raden räknas i filens text');
});

test('(AR1) words räknar den synliga texten utan länkmål och block', () => {
  const text = 'Tre ord \u2013 här, 5 % & [en länk](https://exempel.se/a/b)\n\n::: knapp\ntext: inte med\nhref: /app\n:::\n\n- **fe**t';
  assert.equal(renderMarkdown(text, 1).words, 7);
});

test('(AR1) parseFields delar vid det första kolonet med blanksteg', () => {
  const { fields, errors } = parseFields(['title: A: b ', 'x:y', ': z', 'draft:'], 2);
  assert.deepEqual([...fields], [['title', { value: 'A: b', line: 2 }]]);
  assert.deepEqual(errors, [3, 4, 5].map((rad) => `rad ${rad}: Raden ska ha formen nyckel: värde.`));
});

// Allt tolken får skriva: taggarna i tabellen, i rätt ordning, och href med ett godkänt mål.
function assertSaker(text) {
  const html = renderMarkdown(text, 1).body.filter((part) => typeof part === 'string').join('');
  const oppna = [];
  for (const [tagg] of html.matchAll(/<[^>]*>/g)) {
    assert.match(tagg, /^<\/?(h2|h3|p|ul|ol|li|strong|em|a)>$|^<a href="[^"<>]*">$/, JSON.stringify(text));
    const namn = /[a-z0-9]+/.exec(tagg)[0];
    if (tagg.startsWith('</')) {
      assert.equal(oppna.pop(), namn, `nästlingen i ${JSON.stringify(text)}`);
    } else {
      oppna.push(namn);
    }
  }
  assert.deepEqual(oppna, [], JSON.stringify(text));
  assert.equal(/["'<>]/.test(html.replace(/<[^>]*>/g, '')), false, `oescapat i ${JSON.stringify(text)}`);
  for (const [, mal] of html.matchAll(/href="([^"]*)"/g)) {
    assert.equal(isAllowedTarget(mal.replaceAll('&amp;', '&')), true, JSON.stringify(text));
  }
}

const ANGREPP = [
  '<script>alert(1)</script>', '<SCRIPT/src=x>', '<ScRiPt', '<img src=x onerror=alert(1)>', '<svg/onload=alert(1)>',
  '</p><script>', '<!-- -->', '"><b>', "' onclick='", '&lt;script&gt;', '<\nscript>', '**<b>**',
  '[a" onclick="x](/a)', '[a](javascript:alert(1))', '[a](https://x" onclick=")', "[a](/x' b)", '[[a](/b)](javascript:x)',
  '[a](&#106;avascript:x)', '*[a*](/b)', '**[a](/b**)'
];

test('(AR2) HTML och skript blir text överallt, också när raden ger ett fel', () => {
  for (const x of ANGREPP) {
    for (const text of [x, `## ${x}`, `- ${x}`, `1. ${x}`, `- a\n  ${x}`, `**${x}**`, `[${x}](/a)`, `[a](${x})`]) {
      assertSaker(text);
    }
  }
  assert.equal(htmlOf('<script>alert(1)</script>'), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  assert.equal(htmlOf('[<b>"x"</b>](/a)'), '<p><a href="/a">&lt;b&gt;&quot;x&quot;&lt;/b&gt;</a></p>');
  assert.equal(escapeHtml(`&<>"'&amp;`), '&amp;&lt;&gt;&quot;&#39;&amp;amp;');
});

test('(AR2) blandade bitar i 20 000 slumpade kombinationer ger aldrig en egen tagg', () => {
  const bitar = [...ANGREPP, '*', '**', '***', '[', ']', '](', '(', ')', '`', '![', '\n', '\n\n', '- ', '1. ', '## ', '  ',
    '::: kurs\n', ':::', '{{BASE_URL}}', '/a', 'https://x.se', 'javascript:', '"', ' ', 'å', '\u0000', '\u2028'];
  let tal = 7;
  const nasta = (antal) => {
    tal = (tal * 1103515245 + 12345) & 0x7fffffff;
    return (tal >> 8) % antal;
  };
  for (let i = 0; i < 20000; i += 1) {
    assertSaker(Array.from({ length: nasta(9) + 1 }, () => bitar[nasta(bitar.length)]).join(''));
  }
});

// Arbetet räknas i lästa tecken och inte i tid: en sökning per tecken ger 5 000 gånger mer.
test('(AR2) en lång rad med specialtecken söks inte igenom en gång per tecken', (t) => {
  const { indexOf } = String.prototype;
  t.after(() => { String.prototype.indexOf = indexOf; });
  for (const bit of ['[', '[a](', '[a]( ', '![', '![a](', ']', '<', '&', '*a', '`', 'a\n', '- a\n', '::: kurs\n']) {
    const text = bit.repeat(Math.ceil(10000 / bit.length));
    let lasta = 0;
    String.prototype.indexOf = function (del, fran = 0) {
      const plats = indexOf.call(this, del, fran);
      lasta += (plats === -1 ? this.length : plats) - fran;
      return plats;
    };
    renderMarkdown(text, 1);
    String.prototype.indexOf = indexOf;
    assert.ok(lasta <= 5 * text.length, `${JSON.stringify(bit)}: ${lasta} tecken lästa i ${text.length}`);
  }
});

test('(AR3) bara egna sidor, källor med https och kontaktadressen är tillåtna länkmål', () => {
  for (const mal of ['javascript:alert`1`', 'javascript:alert`1`//https://x.se/', 'https://x.se/ javascript:x', '//ond/a', 'x/a',
    'xmailto:info@hemochekonomi.se', 'JaVaScRiPt:x', ' javascript:x', 'java\tscript:x', '&#106;avascript:x', '%6aavascript:x',
    'data:text/html,x', 'vbscript:x', '//ond', '//ond.example', '/\\ond.example', '\\\\ond.example', 'http://exempel.se', 'https://a@b',
    'https://x" onclick="', "https://x.se/'", 'HTTPS://x.se', 'https:/x.se', 'https:x.se', '/Stor', '/x\n', '/ x', '', 'app', '#x',
    'mailto:nagon@exempel.se', 'mailto:info@hemochekonomi.se?bcc=x', 'https://x.se/å', 'https://x.se/<b>']) {
    assert.equal(isAllowedTarget(mal), false, JSON.stringify(mal));
    const { body, errors } = renderMarkdown(`[a](${mal})`, 1);
    assert.equal(body.join('').includes('<a'), false, JSON.stringify(mal));
    assert.ok(errors.includes(`rad 1: ${MAL}`), JSON.stringify(mal));
  }
  for (const [mal, href] of [
    ['/', '/'], ['/app?rakna', '/app?rakna'], ['/#priser', '/#priser'], ['/artiklar/a-b', '/artiklar/a-b'],
    ['https://exempel.se', 'https://exempel.se'],
    ['https://exempel.se/?a=1&b=2', 'https://exempel.se/?a=1&amp;b=2'],
    ['mailto:info@hemochekonomi.se', 'mailto:info@hemochekonomi.se']
  ]) {
    assert.deepEqual([htmlOf(`[a](${mal})`), errorsOf(`[a](${mal})`)], [`<p><a href="${href}">a</a></p>`, []], mal);
  }
});

test('(AR2) markdown.js är ren: inga importer', async () => {
  const kalla = await fs.readFile(fileURLToPath(new URL('../src/server/markdown.js', import.meta.url)), 'utf8');
  assert.equal(/\bimport\b|\brequire\b|\bprocess\b/.test(kalla), false);
});
