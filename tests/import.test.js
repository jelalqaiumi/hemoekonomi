import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resolveCategories } from '../src/core/category.js';
import { createDom, createFetch, flush, importViewHtml, loadApp } from './helpers/dom.js';

// (KU8) ARKITEKTUR.md, "Etapp 6.4: hämta in ett kontoutdrag", vyn Kontoutdrag.

const NATFEL = 'Det gick inte att nå appens server. Försök igen.';
const TOTALT = { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 };
const EGEN = { id: 'egen-hobby', type: 'variable', name: 'Hobby', icon: 'ticket', color: 'teal', hidden: false };
const DOLD = { id: 'egen-dold', type: 'variable', name: 'Dolda', icon: 'ticket', color: 'teal', hidden: true };
const KATEGORIER = resolveCategories([], [EGEN, DOLD]);
const FIL = [
  'Datum;Text;Belopp;Saldo',
  '2026-12-05;ICA MAXI KISTA;-123,45;900',
  '2026-12-04;Hemligt gym;-300,00;1000',
  '2026-12-03;Arbetsgivaren;30 000,00;1300',
  '2026-11-30;Hyra nov;-9 000,00;1',
  'x;Trasig rad;-1;1'
].join('\n');

// En fil som i webbläsaren, med sin storlek och sina byte.
function fil(innehåll, ändringar = {}) {
  const bytes = typeof innehåll === 'string' ? new TextEncoder().encode(innehåll) : innehåll;
  return { size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), ...ändringar };
}

const post = (ändringar) => ({ id: 'p', kind: 'expense', interval: null, name: 'x', category: 'groceries', amountOre: 1, occurredOn: null, dueDate: null, recurring: false, isBill: false, paidAt: null, note: null, goalId: null, ...ändringar });

async function starta(t, { items = () => [], history = [], importen = () => ({ status: 201, json: { saved: 1 } }), svar = () => undefined, kategorier = () => ({ status: 200, json: { categories: KATEGORIER, usage: {} } }) } = {}) {
  const dom = createDom();
  const läge = { konto: 'nils@example.se' };
  const { fetch, anrop } = createFetch((anropet) => {
    const eget = svar(anropet, läge);
    if (eget !== undefined) {
      return eget;
    }
    if (anropet.url.endsWith('/import')) {
      return importen(anropet);
    }
    if (anropet.url.startsWith('/api/manad/')) {
      return { status: 200, json: { items: items(anropet.url.slice('/api/manad/'.length)), totals: TOTALT, budgets: [] } };
    }
    return Object.entries({
      '/api/mig': { status: 200, json: { email: läge.konto, id: läge.konto } },
      '/api/auth/': { status: 204 },
      '/api/kategoriforslag': { status: 200, json: { history } },
      '/api/rakningar/': { status: 200, json: { bills: [], reminders: [] } },
      '/api/sparmal/': { status: 200, json: { goals: [] } },
      '/api/rapport/': { status: 200, json: { months: [], rows: [], largest: null } }
    }).find(([väg]) => anropet.url.startsWith(väg))?.[1] ?? { status: 404, json: { error: 'Okänd adress.' } };
  }, { kategorier });
  await loadApp(t, { document: dom.document, fetch, idag: '2026-12-15' });
  await flush();
  dom.falt('show-account').utlos('click');
  dom.falt('show-import').utlos('click');
  await flush();
  anrop.length = 0;
  return { dom, anrop, läge, importer: () => anrop.filter(({ url }) => url.endsWith('/import')) };
}

const text = (dom, id) => dom.falt(id).textContent;
const dolda = (dom) => ['import-columns', 'import-months', 'import-month-content', 'import-errors', 'import-retry'].filter((id) => dom.falt(id).hidden);
const synliga = (dom) => ['import-columns', 'import-months', 'import-month-content', 'import-errors', 'import-retry'].filter((id) => !dom.falt(id).hidden);

async function välj(dom, filen) {
  const fält = dom.falt('import-file');
  fält.files = filen === undefined ? [] : [filen];
  fält.value = filen === undefined ? '' : 'C:\\fakepath\\utdrag.csv';
  fält.utlos('change');
  await flush();
}

async function klick(dom, id) {
  const gick = dom.falt(id).utlos('click');
  await flush();
  return gick;
}

async function ändra(dom, id, värde) {
  dom.falt(id).value = värde;
  dom.falt(id).utlos('change');
  await flush();
}

async function tillRader(dom, filen = fil(FIL)) {
  await välj(dom, filen);
  await klick(dom, 'import-continue');
}

// Raderna som användaren ser dem.
function rader(dom) {
  return dom.falt('import-rows').children.map((rad) => {
    const [pick, datum, belopp, fält, ...märken] = rad.children;
    return { kryss: pick.children[0], datum: datum.textContent, belopp: belopp.textContent, namn: fält.children[0], kategori: fält.children[1], märken: märken.filter(({ hidden }) => !hidden).map(({ textContent }) => textContent) };
  });
}
const bild = (dom) => rader(dom).map(({ kryss, datum, belopp, namn, kategori, märken }) => [kryss.checked, datum, namn.value, belopp, kategori.value, ...märken]);

test('(KU8) vägen in och tillbaka, och uppmärkningen', async (t) => {
  const { dom, anrop } = await starta(t);
  assert.deepEqual([dom.falt('import-view').hidden, dom.falt('account-view').hidden, dom.document.activeElement.id], [false, true, 'back-from-import']);
  assert.equal(dolda(dom).length, 5);
  await klick(dom, 'back-from-import');
  assert.deepEqual([dom.falt('import-view').hidden, dom.falt('account-view').hidden], [true, false]);
  assert.equal(dom.falt('show-import').fokusanrop, 1);
  assert.equal(anrop.length, 0);

  const html = importViewHtml().replaceAll('\r\n', '\n');
  for (const del of [
    '<label for="import-file">CSV-fil från banken</label>\n            <input type="file" id="import-file" accept=".csv,.txt,text/csv" />',
    '>Filen läses i din webbläsare och skickas aldrig till oss. Bara de rader du väljer att spara sparas.<',
    '<label for="import-date">Datum</label>', '<label for="import-text">Text</label>', '<label for="import-amount">Belopp</label>',
    '<label for="import-amount-in">Insättningar i egen kolumn (valfritt)</label>', '<p>Så läses de tre första raderna:</p>', '<input type="checkbox" id="import-flipped" /> <span>Köp står utan minus i filen</span></label>', '>Fortsätt</button>',
    '>Kontrollera kategorierna innan du sparar. Kryssa ur flyttar mellan dina egna konton, annars räknas de som inkomst eller utgift.<',
    '<h3>De här raderna kunde inte läsas</h3>', 'id="import-status" role="status"', '>Försök igen</button>'
  ]) {
    assert.equal(html.split(del).length - 1, 1, del);
  }
  assert.equal(/<form|\bname=/.test(html), false, 'inget i vyn skickas som formulär');
});

test('(KU8) varje fel på filen har sin text, och nästa fil tar bort det', async (t) => {
  const { dom, anrop } = await starta(t);
  const STOR = 'Filen är för stor. Ladda ner en kortare period från banken.';
  const OLÄSLIG = 'Filen går inte att läsa. Välj en CSV-fil.';
  let lästes = false;
  for (const [namn, filen, felet] of [
    ['för stor', fil('a;b', { size: 1000001, arrayBuffer: async () => { lästes = true; return new ArrayBuffer(3); } }), STOR],
    ['för många rader', fil('a;b\n'.repeat(2001)), STOR],
    ['Excel', fil(Uint8Array.of(0x50, 0x4b, 3, 4)), 'Det här är en Excel-fil. Ladda ner utdraget som CSV från banken, eller öppna filen och spara den som CSV.'],
    ['tom', fil(''), OLÄSLIG],
    ['nollor', fil(Uint8Array.of(97, 59, 0)), OLÄSLIG],
    ['en kolumn', fil('hej\nhopp'), OLÄSLIG],
    ['borttagen fil', fil('a;b', { arrayBuffer: async () => { throw new Error('NotFoundError'); } }), OLÄSLIG]
  ]) {
    await välj(dom, filen);
    assert.deepEqual([text(dom, 'import-file-error'), dolda(dom).length], [felet, 5], namn);
  }
  assert.equal(lästes, false, 'en för stor fil läses aldrig');
  await välj(dom, fil(FIL, { size: 1000000 }));
  assert.deepEqual([text(dom, 'import-file-error'), synliga(dom)], ['', ['import-columns']]);
  await välj(dom, undefined);
  assert.equal(dolda(dom).length, 5);
  assert.equal(anrop.length, 0, 'inget skickas när en fil väljs');
});

test('(KU8) kolumnerna: gissningen, förhandsvisningen och de fel som går att göra', async (t) => {
  const { dom, anrop } = await starta(t);
  await välj(dom, fil(FIL));
  assert.deepEqual(['import-date', 'import-text', 'import-amount', 'import-amount-in'].map((id) => dom.falt(id).value), ['0', '1', '2', '']);
  assert.deepEqual(dom.falt('import-text').children.map(({ value, textContent }) => [value, textContent]), [['', 'Välj kolumn'], ['0', 'Datum'], ['1', 'Text'], ['2', 'Belopp'], ['3', 'Saldo']]);
  assert.equal(dom.falt('import-amount-in').children[0].textContent, 'Ingen');
  assert.equal(text(dom, 'import-header'), 'Kolumnerna är valda efter rubrikerna på rad 1.');
  assert.deepEqual([dom.falt('import-preview-content').hidden, läst(dom)], [false, [
    ['2026-12-05', 'ICA MAXI KISTA', '\u2212123,45\u00a0kr'], ['2026-12-04', 'Hemligt gym', '\u2212300,00\u00a0kr'], ['2026-12-03', 'Arbetsgivaren', '30\u00a0000,00\u00a0kr']
  ]]);
  assert.deepEqual(exempel(dom), ['Till exempel: 2026-12-05 · 2026-12-04 · 2026-12-03', 'Till exempel: ICA MAXI KISTA · Hemligt gym · Arbetsgivaren', 'Till exempel: -123,45 · -300,00 · 30 000,00', '']);

  const VÄLJ = 'Välj en egen kolumn för datum, text och belopp.';
  for (const [id, värde] of [['import-date', ''], ['import-text', ''], ['import-amount', ''], ['import-text', '0'], ['import-amount', '1'], ['import-amount-in', '2']]) {
    const före = dom.falt(id).value;
    await ändra(dom, id, värde);
    await klick(dom, 'import-continue');
    assert.deepEqual([text(dom, 'import-columns-error'), synliga(dom)], [VÄLJ, ['import-columns']], `${id} ${värde}`);
    assert.deepEqual([dom.falt('import-preview-content').hidden, läst(dom)], [true, []], `${id} ${värde}`);
    await ändra(dom, id, före);
    assert.equal(text(dom, 'import-columns-error'), '', id);
  }
  // Saldot som datum: ingen rad går att läsa, och raderna visas.
  await ändra(dom, 'import-date', '3');
  assert.deepEqual([läst(dom)[0], exempel(dom)[0]], [['Rad 2: Datumet går inte att läsa.'], 'Till exempel: 900 · 1000 · 1300']);
  await klick(dom, 'import-continue');
  assert.deepEqual([text(dom, 'import-columns-error'), synliga(dom)], ['Ingen rad gick att läsa. Kontrollera att rätt kolumner är valda.', ['import-columns', 'import-errors']]);
  assert.equal(anrop.length, 0);

  // Bara de 50 första kolumnerna och 40 första tecknen visas.
  await välj(dom, fil(`Datum;Belopp;${'x'.repeat(41)};;${'y;'.repeat(60)}z\n;;${'z'.repeat(41)}`));
  assert.equal(dom.falt('import-date').children.length, 51);
  assert.equal(dom.falt('import-date').children[3].textContent, `${'x'.repeat(40)}\u2026`);
  assert.equal(dom.falt('import-date').children[4].textContent, 'Kolumn 4');
  await ändra(dom, 'import-text', '2');
  assert.equal(exempel(dom)[1], `Till exempel: ${'z'.repeat(40)}\u2026`);
});

const läst = (dom) => dom.falt('import-preview').children.map((rad) => rad.children.map(({ textContent }) => textContent));
const exempel = (dom) => ['import-date', 'import-text', 'import-amount', 'import-amount-in'].map((id) => text(dom, `${id}-example`));

test('(KU8) raderna ovanför rubrikerna räknas i texten och tas inte med', async (t) => {
  const { dom } = await starta(t);
  for (const [ovanför, meddelande] of [
    ['Utdrag;1\n', 'Kolumnerna är valda efter rubrikerna på rad 2. En rad ovanför tas inte med.'],
    ['Utdrag;1\n\nKonto;2\n', 'Kolumnerna är valda efter rubrikerna på rad 4. 2 rader ovanför tas inte med.']
  ]) {
    await välj(dom, fil(`${ovanför}Datum;Text;Belopp\n2026-12-01;ICA;-5\n2026-12-02;SL;-6`));
    assert.equal(text(dom, 'import-header'), meddelande);
    await klick(dom, 'import-continue');
    assert.deepEqual([bild(dom).map(([, , namn]) => namn), dom.falt('import-errors').hidden], [['ICA', 'SL'], true]);
  }
});

test('(KU8) flera belopp i rubrikerna: användaren väljer, och en främmande valuta blir en felrad', async (t) => {
  const { dom } = await starta(t);
  await välj(dom, fil('Datum;Text;Belopp;Valuta;Belopp i SEK\n2026-12-20;HOTEL;-10,00;EUR;-112,50\n2026-12-19;ICA;-5;SEK;-5'));
  assert.equal(text(dom, 'import-header'), 'Kolumnerna är valda efter rubrikerna på rad 1. Filen har flera kolumner med belopp. Välj den som är i kronor.');
  assert.deepEqual([dom.falt('import-amount').value, läst(dom)], ['', []]);
  await ändra(dom, 'import-amount', '2');
  assert.deepEqual(läst(dom), [['Rad 2: Beloppet är i EUR. Lägg in raden för hand i kronor.'], ['2026-12-19', 'ICA', '\u22125,00\u00a0kr']]);
  await ändra(dom, 'import-amount', '4');
  await klick(dom, 'import-continue');
  assert.deepEqual(bild(dom).map(([kryss, , namn, belopp]) => [kryss, namn, belopp]), [[true, 'HOTEL', '\u2212112,50\u00a0kr'], [true, 'ICA', '\u22125,00\u00a0kr']]);
});

test('(KU8) en andra tabell i filen hoppas över med ett besked', async (t) => {
  const { dom } = await starta(t);
  for (const [rader2, antal] of [['2026-12-17;LIDL;12000,00;-50,00', '1 rad'], ['2026-12-17;LIDL;12000,00;-50,00\n2026-12-16;SL;1;-5', '2 rader']]) {
    await tillRader(dom, fil(`Datum;Text;Belopp;Saldo\n2026-12-20;ICA;-100,00;900,00\n\nDatum;Text;Saldo;Belopp\n${rader2}`));
    assert.deepEqual(bild(dom).map(([, , namn]) => namn), ['ICA']);
    assert.deepEqual([text(dom, 'import-skipped'), dom.falt('import-errors').hidden, dom.falt('import-error-list').children.length],
      [`Filen har flera tabeller. Bara den första lästes, ${antal} hoppades över.`, false, 0]);
  }
  await ändra(dom, 'import-text', '');
  assert.equal(text(dom, 'import-skipped'), '');
});

test('(KU8) är nästan alla belopp plus kryssas ingen rad i, och rutan vänder tecknen', async (t) => {
  const { dom } = await starta(t);
  const KORT = fil(`Datum;Beskrivning;Belopp\n${[1, 2, 3, 4, 5].map((dag) => `2026-12-0${dag};ICA;${dag}00\n`).join('')}2026-11-01;Coop;7`);
  await välj(dom, KORT);
  assert.equal(dom.falt('import-flipped').checked, false);
  await klick(dom, 'import-continue');
  assert.deepEqual([text(dom, 'import-sign-note'), bild(dom).map(([kryss, , , belopp]) => [kryss, belopp])[0], text(dom, 'import-save')],
    ['Nästan alla belopp är plus. Är det köp, kryssa i rutan ovan.', [false, '100,00\u00a0kr'], 'Spara 0 poster']);
  // Filen avgör, inte månaden, som bara har en rad.
  await ändra(dom, 'import-month', '2026-11');
  assert.equal(bild(dom)[0][0], false);

  dom.falt('import-flipped').checked = true;
  dom.falt('import-flipped').utlos('change');
  await flush();
  assert.deepEqual([läst(dom)[0][2], text(dom, 'import-sign-note'), synliga(dom)], ['\u2212100,00\u00a0kr', '', ['import-columns']]);
  await klick(dom, 'import-continue');
  assert.deepEqual([text(dom, 'import-sign-note'), bild(dom)[0].slice(0, 5)], ['', [true, '2026-12-01', 'ICA', '\u2212100,00\u00a0kr', 'groceries']]);

  // En vanlig fil med rutan ikryssad av misstag. En ny fil börjar utan kryss.
  await välj(dom, fil(`Datum;Text;Belopp\n${'2026-12-01;ICA;-5\n'.repeat(5)}`));
  assert.equal(dom.falt('import-flipped').checked, false);
  dom.falt('import-flipped').checked = true;
  dom.falt('import-flipped').utlos('change');
  await klick(dom, 'import-continue');
  assert.deepEqual([text(dom, 'import-sign-note'), bild(dom)[0][0]], ['Nästan alla belopp är plus. Är det köp, kryssa ur rutan ovan.', false]);
});

test('(KU8) utan rubriker väljs inget, och inga rader visas förrän användaren har valt och fortsatt', async (t) => {
  const { dom, anrop } = await starta(t);
  await välj(dom, fil('1;2026-12-01;ICA;-5\n2;2026-12-02;SL;-6\n3;2026-12-03;;\n4;2026-12-04;SJ;-7'));
  assert.equal(text(dom, 'import-header'), 'Vi hittade inga rubriker i filen. Välj kolumnerna själv och jämför med exemplen.');
  assert.deepEqual(['import-date', 'import-text', 'import-amount', 'import-amount-in'].map((id) => dom.falt(id).value), ['', '', '', '']);
  assert.deepEqual(dom.falt('import-date').children.map(({ textContent }) => textContent), ['Välj kolumn', 'Kolumn 1', 'Kolumn 2', 'Kolumn 3', 'Kolumn 4']);
  assert.deepEqual([exempel(dom), dom.falt('import-preview-content').hidden, läst(dom)], [['', '', '', ''], true, []]);
  await ändra(dom, 'import-amount', '0');
  assert.equal(exempel(dom)[2], 'Till exempel: 1 · 2 · 3');
  await ändra(dom, 'import-amount', '3');
  assert.equal(exempel(dom)[2], 'Till exempel: -5 · -6 · -7');
  await ändra(dom, 'import-date', '1');
  await ändra(dom, 'import-text', '2');
  assert.deepEqual(läst(dom), [['2026-12-01', 'ICA', '\u22125,00\u00a0kr'], ['2026-12-02', 'SL', '\u22126,00\u00a0kr'], ['Rad 3: Beloppet går inte att läsa.']]);
  assert.deepEqual([synliga(dom), dom.falt('import-rows').children.length, anrop.length], [['import-columns'], 0, 0]);
  await klick(dom, 'import-continue');
  assert.deepEqual(bild(dom).map(([kryss, , namn]) => [kryss, namn]), [[true, 'ICA'], [true, 'SL'], [true, 'SJ']]);
});

test('(KU8) månaderna, raderna, förslagen, dubbletterna och felraderna', async (t) => {
  const { dom, anrop } = await starta(t, {
    items: (månad) => (månad === '2026-12' ? [post({ amountOre: 30000, occurredOn: '2026-12-06' })] : []),
    history: [{ name: 'hemligt GYM', kind: 'expense', category: 'egen-hobby' }]
  });
  await tillRader(dom);
  assert.deepEqual(anrop.map(({ method = 'GET', url }) => [method, url]), [['GET', '/api/manad/2026-12'], ['GET', '/api/kategoriforslag']]);
  assert.deepEqual(dom.falt('import-month').children.map(({ value, textContent }) => [value, textContent]), [['2026-12', 'December 2026, 3 rader'], ['2026-11', 'November 2026, 1 rad']]);
  assert.deepEqual(bild(dom), [
    [true, '2026-12-05', 'ICA MAXI KISTA', '\u2212123,45\u00a0kr', 'groceries', 'Förslag'],
    [false, '2026-12-04', 'Hemligt gym', '\u2212300,00\u00a0kr', 'egen-hobby', 'Förslag', 'Finns kanske redan'],
    [true, '2026-12-03', 'Arbetsgivaren', '30\u00a0000,00\u00a0kr', '']
  ]);
  assert.equal(text(dom, 'import-save'), 'Spara 2 poster');
  assert.deepEqual(dom.falt('import-error-list').children.map(({ textContent }) => textContent), ['Rad 6: Datumet går inte att läsa.']);
  assert.equal(text(dom, 'import-skipped'), '');

  // Slaget följer tecknet. Sparmål och dolda kategorier går inte att välja.
  const val = (rad) => rad.kategori.children.map((barn) => (barn.tagName === 'optgroup' ? barn.label : barn.textContent));
  const [ut, , in_] = rader(dom);
  assert.deepEqual(val(ut), ['Välj kategori', 'Fast kostnad', 'Rörlig utgift', 'Sparande']);
  assert.deepEqual(val(in_), ['Välj kategori', 'Inkomst']);
  const nycklar = ut.kategori.attlingar().filter(({ tagName }) => tagName === 'option').map(({ value }) => value);
  assert.deepEqual([nycklar.includes('egen-hobby'), nycklar.includes('egen-dold'), nycklar.includes('goals'), nycklar.includes('salary')], [true, false, false, false]);
  assert.deepEqual([ut.kryss.getAttribute('aria-label'), ut.namn.getAttribute('aria-label'), ut.kategori.getAttribute('aria-label')], ['Ta med rad 2', 'Namn på rad 2', 'Kategori för rad 2']);

  // Förslag försvinner när användaren väljer själv.
  ut.kategori.value = 'health';
  ut.kategori.utlos('change');
  assert.deepEqual(rader(dom)[0].märken, []);
  ut.kryss.checked = false;
  ut.kryss.utlos('change');
  assert.equal(text(dom, 'import-save'), 'Spara 1 post');
  ut.namn.value = 'Mitt namn';
  ut.namn.utlos('input');

  // Ändringarna i en lämnad månad finns kvar, och posterna hämtas på nytt.
  anrop.length = 0;
  await ändra(dom, 'import-month', '2026-11');
  assert.deepEqual(bild(dom), [[true, '2026-11-30', 'Hyra nov', '\u22129\u00a0000,00\u00a0kr', 'housing', 'Förslag']]);
  await ändra(dom, 'import-month', '2026-12');
  assert.deepEqual(anrop.map(({ url }) => url), ['/api/manad/2026-11', '/api/kategoriforslag', '/api/manad/2026-12', '/api/kategoriforslag']);
  assert.deepEqual(bild(dom)[0], [false, '2026-12-05', 'Mitt namn', '\u2212123,45\u00a0kr', 'health']);

  // Andra kolumner börjar om.
  await ändra(dom, 'import-text', '3');
  assert.deepEqual([synliga(dom), dom.falt('import-rows').children.length, dom.falt('import-error-list').children.length], [['import-columns'], 0, 0]);
});

test('(KU8) högst 50 felrader visas, sedan antalet', async (t) => {
  const { dom } = await starta(t);
  for (const [antal, sist] of [[50, 'Rad 52: Beloppet är 0.'], [51, 'Och 1 till.']]) {
    await tillRader(dom, fil(`Datum;Text;Belopp\n2026-12-01;a;1\n${'2026-12-01;b;0\n'.repeat(antal)}`));
    const lista = dom.falt('import-error-list').children;
    assert.deepEqual([lista.length, lista.at(-1).textContent], [antal, sist]);
  }
});

test('(KU8) innehåll som ser ut som HTML skrivs bara som text', async (t) => {
  const { dom } = await starta(t);
  const HTML = '<img src=x onerror=alert(1)>';
  await tillRader(dom, fil(`Datum;${HTML};Belopp;Text\n2026-12-01;${HTML};-5;${HTML}\n${HTML};b;c;d`));
  assert.equal(rader(dom)[0].namn.value, HTML);
  assert.deepEqual([dom.falt('import-text').children[2].textContent, exempel(dom)[1], läst(dom)[0][1]], [HTML, `Till exempel: ${HTML} · d`, HTML]);
  const taggar = new Set(['import-preview', 'import-rows', 'import-text', 'import-error-list'].flatMap((id) => dom.falt(id).attlingar().map(({ tagName }) => tagName)));
  assert.equal(taggar.has('img'), false);
  const { readFile } = await import('node:fs/promises');
  const källa = await readFile(new URL('../src/web/import.js', import.meta.url), 'utf8');
  assert.equal(/innerHTML|outerHTML|insertAdjacent|document\.write|localStorage|sessionStorage|indexedDB|console\.|fetch\(/.test(källa), false);
});

test('(KU8) bara de ikryssade raderna skickas, med rätt månad, slag och belopp, och de försvinner ur vyn', async (t) => {
  let sparade = false;
  const { dom, anrop, importer } = await starta(t, {
    importen: () => { sparade = true; return { status: 201, json: { saved: 2 } }; },
    items: (månad) => (sparade && månad === '2026-12' ? [post({ amountOre: 30000, occurredOn: '2026-12-04' })] : [])
  });
  await tillRader(dom);
  const [ica, gym, lön] = rader(dom);
  gym.kryss.checked = false;
  gym.kryss.utlos('change');
  lön.kategori.value = 'salary';
  lön.kategori.utlos('change');
  ica.namn.value = 'Mat';
  ica.namn.utlos('input');
  anrop.length = 0;
  dom.falt('import-save').utlos('click');
  // Ett dubbelklick skickar inget mer.
  assert.equal(dom.falt('import-save').utlos('click'), false);
  await flush();
  assert.equal(importer().length, 1);
  const [{ url, method, body, headers }] = importer();
  assert.deepEqual([url, method, headers['X-Account']], ['/api/manad/2026-12/import', 'POST', 'nils@example.se']);
  assert.match(headers['X-Save-Id'], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(JSON.parse(body), { items: [
    { kind: 'expense', name: 'Mat', amountSek: 123.45, category: 'groceries', occurredOn: '2026-12-05' },
    { kind: 'income', name: 'Arbetsgivaren', amountSek: 30000, category: 'salary', occurredOn: '2026-12-03' }
  ] });
  assert.equal(text(dom, 'import-status'), '2 poster sparades i december 2026.');
  // Raden som inte sparades står kvar, nu märkt efter de nya posterna. Månaden hämtas om i appen.
  assert.deepEqual(bild(dom), [[false, '2026-12-04', 'Hemligt gym', '\u2212300,00\u00a0kr', '']].map((rad) => [...rad, 'Finns kanske redan']));
  assert.equal(anrop.filter(({ url: väg }) => väg === '/api/manad/2026-12').length, 2);
  assert.equal(anrop.some(({ url: väg }) => väg.startsWith('/api/rapport/')), true);
  assert.equal(dom.falt('import-month').children[0].textContent, 'December 2026, 1 rad');

  // Nästa månad, med en enda rad: månaden försvinner ur väljaren.
  await ändra(dom, 'import-month', '2026-11');
  assert.equal(text(dom, 'import-status'), '');
  await klick(dom, 'import-save');
  assert.equal(text(dom, 'import-status'), 'En post sparades i november 2026.');
  assert.deepEqual(dom.falt('import-month').children.map(({ value }) => value), ['2026-12']);

  // Resten av december är en ny sparning, med ett eget id.
  const [rest] = rader(dom);
  rest.kryss.checked = true;
  rest.kryss.utlos('change');
  rest.kategori.value = 'health';
  rest.kategori.utlos('change');
  const skickat = JSON.stringify(anrop);
  await klick(dom, 'import-save');
  assert.equal(new Set(importer().map((anropet) => anropet.headers['X-Save-Id'])).size, 3);

  // Fram till dess hade inget av det som inte sparades lämnat webbläsaren.
  for (const hemligt of ['Hemligt', 'ICA MAXI', 'Trasig', 'Saldo', '900']) {
    assert.equal(skickat.replaceAll('9000', '').includes(hemligt), false, hemligt);
  }
});

test('(KU8) när allt är sparat göms raderna', async (t) => {
  const { dom } = await starta(t);
  await tillRader(dom, fil('Datum;Text;Belopp\n2026-12-01;ICA;-5'));
  await klick(dom, 'import-save');
  assert.deepEqual([synliga(dom), text(dom, 'import-status'), dom.falt('import-file').fokusanrop], [['import-columns'], 'En post sparades i december 2026.', 1]);
});

test('(KU8) spärrarna före sparningen: ingen rad, för många, ingen kategori och ett ogiltigt namn', async (t) => {
  const { dom, importer } = await starta(t);
  await tillRader(dom);
  await klick(dom, 'import-save');
  assert.equal(text(dom, 'import-save-error'), 'Välj kategori på varje rad du vill ta med.');
  const [, gym] = rader(dom);
  assert.equal(gym.kategori.fokusanrop, 1);
  for (const { kryss } of rader(dom)) {
    kryss.checked = false;
    kryss.utlos('change');
  }
  assert.deepEqual([text(dom, 'import-save'), text(dom, 'import-save-error')], ['Spara 0 poster', '']);
  await klick(dom, 'import-save');
  assert.equal(text(dom, 'import-save-error'), 'Kryssa i minst en rad.');

  const [ica] = rader(dom);
  ica.kryss.checked = true;
  ica.kryss.utlos('change');
  ica.namn.value = ' ';
  ica.namn.utlos('input');
  await klick(dom, 'import-save');
  assert.match(text(dom, 'import-save-error'), /^Rad 2: Namnet /);
  assert.equal(ica.namn.fokusanrop, 1);

  await tillRader(dom, fil(`Datum;Text;Belopp\n${'2026-12-01;ICA;-5\n'.repeat(201)}`));
  await klick(dom, 'import-save');
  assert.equal(text(dom, 'import-save-error'), 'Högst 200 rader kan sparas på en gång. Kryssa ur några och spara dem efteråt.');
  assert.equal(importer().length, 0);
  const [första] = rader(dom);
  första.kryss.checked = false;
  första.kryss.utlos('change');
  await klick(dom, 'import-save');
  assert.equal(JSON.parse(importer()[0].body).items.length, 200);
});

test('(KU8) månadens poster eller förslagen går inte att hämta: inga rader visas, och Försök igen hämtar om', async (t) => {
  let felet = null;
  const { dom, anrop } = await starta(t, { svar: ({ url }) => felet?.(url) });
  for (const [namn, svar, meddelande] of [
    ['posterna 500', (url) => (url === '/api/manad/2026-12' ? { status: 500, json: { error: 'Databasen svarar inte.' } } : undefined), 'Databasen svarar inte.'],
    ['förslagen 500', (url) => (url === '/api/kategoriforslag' ? { status: 500, json: { error: 'Databasen svarar inte.' } } : undefined), 'Databasen svarar inte.'],
    ['500 med listor', () => ({ status: 500, json: { items: [], history: [], error: 'Databasen svarar inte.' } }), 'Databasen svarar inte.'],
    ['posterna saknas', (url) => (url === '/api/manad/2026-12' ? { status: 200, json: {} } : undefined), NATFEL],
    ['förslagen saknas', (url) => (url === '/api/kategoriforslag' ? { status: 200, json: {} } : undefined), NATFEL],
    ['inget nät', () => { throw new TypeError('Failed to fetch'); }, NATFEL]
  ]) {
    felet = svar;
    await tillRader(dom);
    assert.deepEqual([text(dom, 'import-load-error'), synliga(dom), dom.falt('import-rows').children.length], [meddelande, ['import-columns', 'import-months', 'import-errors', 'import-retry'], 0], namn);
  }
  felet = null;
  anrop.length = 0;
  await klick(dom, 'import-retry');
  assert.deepEqual([text(dom, 'import-load-error'), bild(dom).length, dom.falt('import-retry').hidden, anrop.length], ['', 3, true, 2]);
});

test('(KU8) utan kategorier hämtas de igen, och annars visas felet', async (t) => {
  let kategorier = { status: 500, json: { error: 'x' } };
  const { dom } = await starta(t, { kategorier: () => kategorier });
  await tillRader(dom);
  assert.deepEqual([text(dom, 'import-load-error'), dom.falt('import-rows').children.length], [NATFEL, 0]);
  kategorier = { status: 200, json: { categories: KATEGORIER, usage: {} } };
  await klick(dom, 'import-retry');
  assert.equal(bild(dom)[0][4], 'groceries');
});

test('(KU8) ett fel vid sparningen behåller raderna och id:t, och 422 märker raderna på nytt', async (t) => {
  let importen = () => { throw new TypeError('Failed to fetch'); };
  let items = [];
  const { dom, importer } = await starta(t, { importen: (anropet) => importen(anropet), items: () => items });
  await tillRader(dom, fil('Datum;Text;Belopp\n2026-12-01;ICA;-5'));
  await klick(dom, 'import-save');
  assert.deepEqual([text(dom, 'import-save-error'), bild(dom).length, dom.falt('import-save').disabled, dom.falt('import-month').disabled], [NATFEL, 1, false, false]);
  importen = () => ({ status: 500, json: { error: 'Databasen svarar inte.' } });
  await klick(dom, 'import-save');
  assert.equal(text(dom, 'import-save-error'), 'Databasen svarar inte.');

  // Det första försöket sparades ändå.
  items = [post({ amountOre: 500, occurredOn: '2026-12-01' })];
  importen = () => ({ status: 422, json: { error: 'Ditt förra försök är redan sparat.' } });
  const [rad] = rader(dom);
  rad.kryss.checked = true;
  rad.kryss.utlos('change');
  await klick(dom, 'import-save');
  assert.equal(new Set(importer().map(({ headers }) => headers['X-Save-Id'])).size, 1);
  assert.deepEqual([text(dom, 'import-save-error'), bild(dom)], ['Ditt förra försök är redan sparat.', [[false, '2026-12-01', 'ICA', '\u22125,00\u00a0kr', 'groceries', 'Förslag', 'Finns kanske redan']]]);
  const [igen] = rader(dom);
  igen.kryss.checked = true;
  igen.kryss.utlos('change');
  importen = () => ({ status: 201, json: { saved: 1 } });
  await klick(dom, 'import-save');
  assert.equal(new Set(importer().map(({ headers }) => headers['X-Save-Id'])).size, 2);
});

test('(KU8) medan raderna sparas går inget av det som skickas att ändra, och efter ett fel går det igen', async (t) => {
  const { dom, importer } = await starta(t, { importen: () => null });
  await tillRader(dom, fil('Datum;Text;Belopp\n2026-12-01;ICA;-5\n2026-12-02;Coop;-6'));
  const fält = () => rader(dom).flatMap(({ kryss, namn, kategori }) => [kryss, namn, kategori]);
  const avslagna = () => [...new Set([...fält(), ...['import-file', 'import-date', 'import-flipped', 'import-continue', 'import-month', 'import-save'].map((id) => dom.falt(id))].map(({ disabled }) => disabled === true))];
  assert.deepEqual([fält().length, avslagna()], [6, [false]]);
  await klick(dom, 'import-save');
  assert.deepEqual(avslagna(), [true]);
  importer()[0].svara({ status: 500, json: { error: 'Databasen svarar inte.' } });
  await flush();
  assert.deepEqual([avslagna(), text(dom, 'import-save-error')], [[false], 'Databasen svarar inte.']);
});

test('(KU8) det andra klicket i ett dubbelklick gör inget, och fokus flyttas inte från den som gått vidare', async (t) => {
  const { dom, importer } = await starta(t, { importen: () => null });
  const FILEN = fil('Datum;Text;Belopp\n2026-12-01;ICA;-5\n2026-11-01;Coop;-6');
  await välj(dom, FILEN);
  dom.falt('import-continue').utlos('click', { detail: 2 });
  await flush();
  assert.equal(dom.falt('import-months').hidden, true);
  await klick(dom, 'import-continue');
  dom.falt('import-save').utlos('click', { detail: 2 });
  await flush();
  assert.equal(importer().length, 0);
  const före = dom.falt('import-month').fokusanrop;
  await klick(dom, 'import-save');
  globalThis.window.utlos('wheel');
  importer()[0].svara({ status: 201, json: { saved: 1 } });
  await flush();
  assert.deepEqual([text(dom, 'import-status'), dom.falt('import-month').fokusanrop], ['En post sparades i december 2026.', före]);
  await klick(dom, 'import-save');
  importer()[1].svara({ status: 201, json: { saved: 1 } });
  await flush();
  assert.equal(dom.falt('import-file').fokusanrop, 1);
});

test('(KU8) ett fel som kommer när vyn har lämnats står i månaden, med vad det gäller', async (t) => {
  for (const [namn, svar, meddelande] of [
    ['500', { status: 500, json: { error: 'Databasen svarar inte.' } }, 'Kontoutdraget för december 2026 sparades inte: Databasen svarar inte.'],
    ['422', { status: 422, json: { error: 'Ditt förra försök är redan sparat.' } }, 'Kontoutdraget för december 2026: Ditt förra försök är redan sparat.'],
    ['201', { status: 201, json: { saved: 1 } }, '']
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, importer } = await starta(t2, { importen: () => null });
      await tillRader(dom, fil('Datum;Text;Belopp\n2026-12-01;ICA;-5'));
      await klick(dom, 'import-save');
      await klick(dom, 'back-from-import');
      importer()[0].svara(svar);
      await flush();
      assert.deepEqual([text(dom, 'month-error'), text(dom, 'import-save-error')], [meddelande, '']);
    });
  }
});

// En läsning som hålls tills provet släpper den.
function hållet() {
  let släpp;
  const svaret = new Promise((resolve) => { släpp = resolve; });
  return { svaret, släpp };
}

test('(KU8) ett sent svar för en annan månad, en annan fil eller en stängd vy skrivs inte', async (t) => {
  let sen = null;
  let håll = false;
  const { dom } = await starta(t, {
    svar: (anropet) => {
      if (!håll || anropet.url !== '/api/manad/2026-12') {
        return undefined;
      }
      sen = anropet;
      return null;
    }
  });
  // Appen väntar själv på sin första hämtning av månaden, så bara vyns hålls.
  håll = true;
  await tillRader(dom);
  await ändra(dom, 'import-month', '2026-11');
  const november = bild(dom);
  sen.svara({ status: 500, json: { error: 'Sent fel.' } });
  await flush();
  assert.deepEqual([bild(dom), text(dom, 'import-load-error')], [november, '']);

  // Filen läses klart först efter att vyn stängts.
  const läsning = hållet();
  await välj(dom, fil(FIL, { arrayBuffer: () => läsning.svaret }));
  await klick(dom, 'back-from-import');
  läsning.släpp(new TextEncoder().encode(FIL).buffer);
  await flush();
  assert.equal(dolda(dom).length, 5);
});

test('(KU8) vyn töms när den lämnas och vid ett kontobyte, också medan raderna sparas', async (t) => {
  for (const [namn, lämna] of [
    ['tillbaka', async (dom) => { await klick(dom, 'back-from-import'); }],
    ['bakåtcachen', async (dom, läge) => { läge.konto = 'berit@example.se'; globalThis.window.utlos('pageshow', { persisted: true }); await flush(); }]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, läge, anrop, importer } = await starta(t2, { importen: () => null });
      await tillRader(dom, fil('Datum;Text;Belopp\n2026-12-01;ICA Hemlig;-5\n2026-11-01;Hyra Hemlig;-5\nx;Hemlig;1'));
      await klick(dom, 'import-save');
      const [sparning] = importer();
      await lämna(dom, läge);
      const tom = () => {
        const rester = ['import-preview', 'import-rows', 'import-error-list', 'import-month', 'import-date', 'import-text', 'import-amount', 'import-amount-in'].flatMap((id) => dom.falt(id).children);
        const texter = ['import-status', 'import-file-error', 'import-columns-error', 'import-load-error', 'import-save-error', 'import-sign-note', 'import-skipped'].map((id) => text(dom, id)).join('');
        assert.deepEqual([rester.length, texter, dolda(dom).length, dom.falt('import-file').value, dom.falt('import-preview-content').hidden, text(dom, 'import-header') + exempel(dom).join(''), dom.falt('import-continue').disabled], [0, '', 5, '', true, '', false]);
      };
      tom();
      anrop.length = 0;
      sparning.svara({ status: 201, json: { saved: 1 } });
      await flush();
      tom();
      // Posterna sparades: månaden hämtas om för samma konto, men aldrig för ett annat.
      assert.equal(anrop.some(({ url }) => url === '/api/manad/2026-12'), namn === 'tillbaka');
    });
  }
});

test('(KU8) 401 visar inloggningen, och inget av filen finns kvar', async (t) => {
  let utloggad = false;
  const { dom } = await starta(t, { svar: ({ url }) => (utloggad && !url.startsWith('/api/auth/') ? { status: 401, json: { error: 'Du är inte inloggad.' } } : undefined) });
  await tillRader(dom);
  utloggad = true;
  await ändra(dom, 'import-month', '2026-11');
  assert.deepEqual([dom.falt('login-view').hidden, dom.falt('import-view').hidden, dolda(dom).length, dom.falt('import-preview').children.length], [false, true, 5, 0]);
});
