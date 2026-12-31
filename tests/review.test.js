import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { REVIEW_BODY_MAX, REVIEW_BODY_MIN, REVIEW_NAME_MAX, REVIEW_STATUSES, validateReviewDraft } from '../src/core/review.js';

// (RE1) ARKITEKTUR.md, "Recensioner", "Fälten, spärrarna och texterna".

const STARS = 'Välj mellan 1 och 5 stjärnor.';
const NAME_MISSING = 'Skriv det namn som ska visas.';
const NAME_LONG = 'Namnet får vara högst 30 tecken.';
const NAME_FORBIDDEN = 'Namnet innehåller tecken som inte går att visa.';
const NAME_LETTER = 'Namnet måste innehålla minst en bokstav.';
const NAME_LINK = 'Namnet får inte innehålla länkar eller e-postadresser. Ha ett mellanslag efter varje punkt.';
const BODY_SHORT = 'Texten måste vara minst 10 tecken.';
const BODY_LONG = 'Texten får vara högst 80 tecken.';
const BODY_FORBIDDEN = 'Texten innehåller tecken som inte går att visa.';
const BODY_LINK = 'Texten får inte innehålla länkar eller e-postadresser. Ha ett mellanslag efter varje punkt.';

const DRAFT = Object.freeze({ stars: 5, name: 'Siv', body: 'Bra och lätt att använda.' });
const EMOJI = '\u{1F600}';

// Ett fält åt gången: antingen det sparade värdet eller texten.
function check(field, cases) {
  for (const [raw, expected, message] of cases) {
    const result = validateReviewDraft({ ...DRAFT, [field]: raw });
    const label = `${field}: ${typeof raw} ${String(raw).slice(0, 60)}`;
    if (message === undefined) {
      assert.deepEqual(result, { ok: true, value: { ...DRAFT, [field]: expected } }, label);
    } else {
      assert.deepEqual(result, { ok: false, errors: [{ field, message }] }, label);
    }
  }
}
const refused = (message, ...values) => values.map((value) => [value, null, message]);

test('(RE1) gränserna och tillstånden', () => {
  assert.deepEqual([REVIEW_NAME_MAX, REVIEW_BODY_MIN, REVIEW_BODY_MAX], [30, 10, 80]);
  assert.deepEqual(REVIEW_STATUSES, ['waiting', 'approved', 'denied']);
});

test('(RE1) stjärnorna: 1 till 5 som tal eller sträng, sparade som tal', () => {
  check('stars', [
    ...[1, 2, 3, 4, 5].flatMap((stars) => [[stars, stars], [String(stars), stars]]),
    ...refused(STARS, 0, 6, -1, 1.5, NaN, Infinity, '0', '6', '', ' 5', '5 ', '5\n', '05', '5.0', '1,5', null, undefined, true, [5], ['5'], {}, 5n)
  ]);
});

test('(RE1) namnet', () => {
  check('name', [
    ['Å', 'Å'],
    ['  Siv \n\t A.  ', 'Siv A.'],
    ['a'.repeat(30), 'a'.repeat(30)],
    [`a${EMOJI.repeat(29)}`, `a${EMOJI.repeat(29)}`],
    [`${' '.repeat(997)}Siv`, 'Siv'],
    ['Siv 2', 'Siv 2'],
    // NFC gör det första tecknet till ett enda, så två accenter är kvar.
    ['a\u0301\u0301\u0301', '\u00e1\u0301\u0301'],
    ['A\u030asa', '\u00c5sa'],
    ...refused(NAME_MISSING, undefined, null, 42, {}, [], ['Siv'], '', '   ', '\n\u00a0', ' '.repeat(1001)),
    ...refused(NAME_LONG, 'a'.repeat(31), `a${EMOJI.repeat(30)}`, `${' '.repeat(998)}Siv`, 'a'.repeat(1000000), `${'a'.repeat(31)}\u200b`),
    ...refused(NAME_FORBIDDEN, 'Siv\u202e', 'S\u200biv', 'Siv\u0000', 'Siv\ud800', 'Siv\ue000', 'Siv\u0378', '\u200b', 'a\u0301\u0301\u0301\u0301', '\u{1F469}\u200d\u{1F4BB} Siv'),
    ...refused(NAME_LETTER, '42', '...', EMOJI, '1@2'),
    ...refused(NAME_LINK, 'a@b', 'exempel.test', 'www.x', 'a://b')
  ]);
});

test('(RE1) texten', () => {
  const nine = 'a'.repeat(9);
  check('body', [
    [`${nine}b`, `${nine}b`],
    [EMOJI.repeat(10), EMOJI.repeat(10)],
    ['a'.repeat(80), 'a'.repeat(80)],
    [EMOJI.repeat(80), EMOJI.repeat(80)],
    [`${' '.repeat(990)}tio tecken`, 'tio tecken'],
    ['Bra app.\r\n\r\nLätt  att\u00a0förstå', 'Bra app. Lätt att förstå'],
    ['Den visar t.ex. hyran och bl.a. el.', 'Den visar t.ex. hyran och bl.a. el.'],
    ['Jag ger 4.5 av 5 till appen', 'Jag ger 4.5 av 5 till appen'],
    ...refused(BODY_SHORT, undefined, null, 1234567890, ['tio tecken'], '', nine, EMOJI.repeat(9), `  ${nine}  `, 'a b   \n   c', ' '.repeat(1001)),
    ...refused(BODY_LONG, 'a'.repeat(81), EMOJI.repeat(81), `${' '.repeat(991)}tio tecken`, 'a'.repeat(1000000), `${'a'.repeat(81)}\u200b`),
    ...refused(BODY_FORBIDDEN, 'Bra app\u202e som hjälper', 'Bra\u200b app som hjälper', 'Bra app\u0000 som hjälper', 'Bra app som hja\u0308\u0308\u0308\u0308lper', 'Bra\u200b exempel.test'),
    ...refused(
      BODY_LINK, 'Bra.Den hjälper mig', 'Titta på exempel.test', 'Skriv till a@b nu', 'Gå till WWW. nu genast', 'Öppna x://y nu genast', 'Se åä.öå för mera',
      'Se min-sida.se nu', 'Se a-.se nu genast', 'Se a1.se nu genast'
    )
  ]);
});

test('(RE1) ett fel per fält i ordningen stars, name, body, och ett utkast som inte är ett objekt saknar alla fält', () => {
  const missing = [{ field: 'stars', message: STARS }, { field: 'name', message: NAME_MISSING }, { field: 'body', message: BODY_SHORT }];
  for (const draft of [null, undefined, [], {}, 'text', 42, true]) {
    assert.deepEqual(validateReviewDraft(draft), { ok: false, errors: missing }, String(draft));
  }
  assert.deepEqual(validateReviewDraft({ body: 'www.x@exempel.test\u200b', name: '1@exempel.test', stars: 9 }).errors, [
    { field: 'stars', message: STARS }, { field: 'name', message: NAME_LINK }, { field: 'body', message: BODY_FORBIDDEN }
  ]);
  assert.deepEqual(validateReviewDraft({ ...DRAFT, status: 'approved', id: 'x' }), { ok: true, value: DRAFT }, 'okända fält följer aldrig med');
});

test('(RE1) review.js har inga importer', async () => {
  const source = await fs.readFile(new URL('../src/core/review.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bimport\b|\brequire\b/);
});
