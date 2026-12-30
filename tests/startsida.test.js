import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { closeDatabase } from '../src/server/db.js';
import { createServer } from '../src/server/server.js';
import { attributeMap, readCssRules, readThemes, resolveToken, stripCssComments } from './helpers/tema.js';
import { webpSize } from './helpers/webp.js';
import { synligText } from './helpers/sidor.js';

// ARKITEKTUR.md del 15, "Kravlista". (SS4) står i tests/tema.test.js som
// FK154-FK161, och dess krav på cirkeln prövas också här.
const WEB = (namn) => fileURLToPath(new URL(`../src/web/${namn}`, import.meta.url));

const SEKTIONER = [
  ['fordelar', 'funktioner', '--bakgrund'],
  ['steg', 'sa-fungerar-det', '--yta-mjuk'],
  ['visning', undefined, '--bakgrund'],
  ['varfor', 'priser', '--bakgrund'],
  ['kom-igang', undefined, '--bakgrund'],
  ['faq faq-mjuk', 'faq', '--yta-mjuk']
];

const TEXTER = [
  [
    ['h2', 'Fyra saker appen gör'],
    ['h3', 'Budget som håller'],
    ['p', 'Sätt ett tak per kategori för månaden och se hur mycket som är kvar.'],
    ['h3', 'Räkningar i tid'],
    ['p', 'Ange förfallodag och se hur många dagar som är kvar. Klickar du Markera som betald flyttas en återkommande räkning fram.'],
    ['h3', 'Sparmål som syns'],
    ['p', 'Sätt ett målbelopp och följ på stapeln hur långt du har kommit.'],
    ['h3', 'Hela året på en gång'],
    ['p', 'Tolv månader i en översikt: vad som kom in, vad som gick ut och vad som blev över.']
  ],
  [
    ['h2', 'Så fungerar det'],
    ['h3', 'Skapa konto med e-post'],
    ['p', 'Registrera dig med din e-postadress. Kontot är gratis, och du behöver inget kort.'],
    ['h3', 'Lägg in inkomst och fasta utgifter'],
    ['p', 'Fyll i namn, belopp och kategori. En återkommande post lägger du in en gång, så kommer den med i varje månad den dras.'],
    ['h3', 'Se vad som blir kvar'],
    ['p', 'Överst i månaden står inkomster, utgifter, sparande och vad som är kvar att leva på.']
  ],
  [
    ['h2', 'Så ser appen ut'],
    ['p', 'Skärmbilder från appen, med påhittade uppgifter.'],
    ['h3', 'Månaden på ett ställe'],
    ['p', 'Överst ser du inkomster, utgifter, sparande och vad som är kvar att leva på. Kortet under visar hur stor del av inkomsterna du har spenderat och sparat.'],
    ['h3', 'Utgifterna, kategori för kategori'],
    ['p', 'Fasta kostnader och rörliga utgifter ligger var för sig, med ett kort per kategori. Kortet visar hur stor del av månadens inkomster kategorin tar.'],
    ['h3', 'Räkna på vardagens ekonomi'],
    ['p', 'Ränta på ränta, lån, valuta, el, bil, lön efter skatt, bolån, rot och rut och studielån. Räknarna är gratis och kräver inget konto.'],
    ['p', 'Se alla räknare']
  ],
  [
    ['h2', 'Gratis att använda'],
    ['h3', 'Gratis'],
    ['p', '0 kr. Alla funktioner ingår, utan provperiod och utan kort.'],
    ['h3', 'Ingen bankkoppling behövs'],
    ['p', 'Du lägger in posterna själv eller hämtar in dem från ett kontoutdrag. Appen ansluter aldrig till din bank.'],
    ['h3', 'Din data är bara din'],
    ['p', 'Uppgifterna säljs aldrig och används inte till reklam. Du kan ladda ner det du har lagt in, eller ta bort kontot med allt innehåll, när du vill.']
  ],
  [
    ['h2', 'Kom igång på en minut'],
    ['p', 'Skapa ett konto och lägg in din första post. Det är gratis, och du kan ta bort kontot när du vill.']
  ]
];

// Text i sektionen utanför rubrikerna och styckena.
const OVRIG_TEXT = ['', '1 2 3', '', '', 'Skapa konto gratis'];

const text = (html) => synligText(html).trim();

async function sektioner() {
  const html = await fs.readFile(WEB('landning.html'), 'utf8');
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  const alla = [...main.matchAll(/<section\b[^>]*>[\s\S]*?<\/section>/gi)].map(([hela]) => ({
    attribut: attributeMap(hela.slice(0, hela.indexOf('>') + 1)),
    html: hela
  }));
  assert.equal(alla[0].attribut.get('class'), 'hero', 'den första sektionen är inte hero');
  return alla.slice(1);
}

test('(SS1) sektionerna under hero har rätt ordning, id och texter', async () => {
  const alla = await sektioner();
  assert.deepEqual(
    alla.map(({ attribut }) => [attribut.get('class'), attribut.get('id')]),
    SEKTIONER.map(([klass, id]) => [klass, id]),
    'sektionernas class och id'
  );
  for (const [index, vantad] of TEXTER.entries()) {
    const { html } = alla[index];
    const namn = SEKTIONER[index][0];
    const element = /<(h[1-6]|p)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    const funna = [...html.matchAll(element)].map(([, tagg, inre]) => [tagg.toLowerCase(), text(inre)]);
    assert.deepEqual(funna, vantad, `${namn}: texterna`);
    assert.equal(text(html.replace(element, ' ')), OVRIG_TEXT[index], `${namn}: text utanför rubriker och stycken`);
  }
  const lankar = [...alla[4].html.matchAll(/<a\b[^>]*>/gi)].map(([tagg]) => attributeMap(tagg));
  assert.deepEqual(
    lankar.map((lank) => [lank.get('class'), lank.get('href')]),
    [['knapp knapp-guld', '/app?registrera']],
    'knappen i rutan'
  );
});

test('(SS2) skärmbilderna är WebP på 1200 x 800, högst 200 000 byte, och har samma mått i uppmärkningen', async () => {
  const visning = (await sektioner())[2].html;
  const bilder = [...visning.matchAll(/<img\b[^>]*>/gi)].map(([tagg]) => attributeMap(tagg));
  assert.deepEqual(bilder.map((bild) => bild.get('src')), ['/bilder/app-manad.webp', '/bilder/app-kategorier.webp', '/bilder/app-rakna.webp']);
  for (const bild of bilder) {
    const src = bild.get('src');
    const buffer = await fs.readFile(WEB(src.slice(1)));
    const matt = webpSize(buffer, src);
    assert.deepEqual(matt, [1200, 800], `${src}: måtten`);
    assert.ok(buffer.length <= 200000, `${src} är ${buffer.length} byte`);
    assert.deepEqual([bild.get('width'), bild.get('height')], matt.map(String), `${src}: width och height`);
  }
});

// ARKITEKTUR.md, "Etapp 2, paket 2.4": (E2-18) och (E2-20).
const MENYVAL = [['Funktioner', '#funktioner'], ['Pris', '#priser'], ['Artiklar', '/artiklar'], ['Räkna', '/rakna'], ['FAQ', '#faq']];

const lankarna = (html) => [...html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)]
  .map(([hela, inre]) => [text(inre), attributeMap(hela.slice(0, hela.indexOf('>') + 1)).get('href')]);

test('(E2-18) båda menyerna har samma val i samma ordning, och varje länk leder någonstans', async (t) => {
  const html = await fs.readFile(WEB('landning.html'), 'utf8');
  const meny = (klass) => lankarna(new RegExp(`<nav class="${klass}"[^>]*>[\\s\\S]*?</nav>`).exec(html)[0]);
  assert.deepEqual(meny('meny-bred'), MENYVAL);
  assert.deepEqual(meny('meny-panel'), [...MENYVAL, ['Logga in', '/app']]);

  const tidigare = process.env.HEMOCHEKONOMI_DB_FILE;
  process.env.HEMOCHEKONOMI_DB_FILE = ':memory:';
  const server = createServer();
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await closeDatabase();
    if (tidigare === undefined) {
      delete process.env.HEMOCHEKONOMI_DB_FILE;
    } else {
      process.env.HEMOCHEKONOMI_DB_FILE = tidigare;
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const hamta = (sokvag) => fetch(`http://127.0.0.1:${server.address().port}${sokvag}`, { headers: { connection: 'close' } });
  const sidan = await (await hamta('/')).text();
  for (const [, adress] of meny('meny-panel')) {
    if (adress.startsWith('#')) {
      assert.equal(sidan.split(` id="${adress.slice(1)}"`).length, 2, adress);
    } else {
      const svar = await hamta(adress);
      await svar.arrayBuffer();
      assert.equal(svar.status, 200, adress);
    }
  }
});

test('(E2-20) den tredje raden leder till räknarna, och varannan rad är omvänd', async () => {
  const visning = (await sektioner())[2].html;
  const rader = visning.split(/(?=<div class="visning-rad)/).slice(1);
  assert.deepEqual(
    rader.map((rad) => attributeMap(rad.slice(0, rad.indexOf('>') + 1)).get('class')),
    ['visning-rad', 'visning-rad visning-rad-omvand', 'visning-rad']
  );
  assert.deepEqual(rader.map(lankarna), [[], [], [['Se alla räknare', '/rakna']]]);
  for (const rad of rader) {
    assert.ok(rad.indexOf('visning-text') < rad.indexOf('<img'), 'texten står inte före bilden');
  }
});

function deklarationer(body) {
  return body
    .split(';')
    .map((del) => del.trim())
    .filter((del) => del !== '')
    .map((del) => [del.slice(0, del.indexOf(':')).trim().toLowerCase(), del.slice(del.indexOf(':') + 1).trim()]);
}

const delar = (selektor) => selektor.split(',').map((del) => del.trim());

// Varje värde som någon regel med selektorn ger egenskapen, i filens ordning.
function varden(regler, selektor, egenskap) {
  return regler
    .filter((regel) => delar(regel.selector).includes(selektor))
    .flatMap((regel) => deklarationer(regel.body))
    .filter(([namn]) => namn === egenskap || (egenskap === 'background' && namn.startsWith('background-')))
    .map(([, varde]) => varde);
}

async function landningsregler() {
  return readCssRules(stripCssComments(await fs.readFile(WEB('landning.css'), 'utf8')));
}

test('(SS3) varje sektion har sin yta, och vågen och rutans fokusram har rätt färg', async () => {
  const regler = await landningsregler();
  for (const [klass, , token] of SEKTIONER) {
    const selektor = `.${klass.split(' ').at(-1)}`;
    assert.deepEqual(varden(regler, selektor, 'background'), [`var(${token})`], `${selektor}: ytan`);
  }
  const plats = (selektor) => regler.findIndex((regel) => delar(regel.selector).includes(selektor));
  assert.ok(plats('.faq') < plats('.faq-mjuk'), '.faq-mjuk står inte efter .faq');
  assert.deepEqual(varden(regler, '.overgang-yta', 'fill'), ['var(--yta-mjuk)'], 'vågens fyllning');
  assert.deepEqual(varden(regler, '.kom-igang-ruta', 'background'), ['var(--bla-primar)'], 'rutans yta');
  assert.deepEqual(varden(regler, '.kom-igang-ruta', 'color'), ['var(--text-pa-mork)'], 'rutans text');
  assert.deepEqual(
    varden(regler, '.kom-igang-ruta :focus-visible', 'outline-color'),
    ['var(--text-pa-mork)'],
    'rutans fokusram'
  );
});

test('(AR16) ytorna runt artiklarna byter vid vågorna, med och utan artiklar', async () => {
  const regler = await landningsregler();
  for (const [selektor, egenskap, vantat] of [
    ['.artiklar', 'background', ['var(--yta-mjuk)']], ['.overgang-tillbaka', 'fill', ['var(--bakgrund)']],
    ['.varfor', 'background', ['var(--bakgrund)']], ['.visning + .varfor', 'background', ['var(--yta-mjuk)']],
    ['.artiklar .artiklar-huvud h2', 'text-align', ['left']], ['.artikel-kort-ingress', '-webkit-line-clamp', ['2']]
  ]) {
    assert.deepEqual(varden(regler, selektor, egenskap), vantat, `${selektor}: ${egenskap}`);
  }
  assert.deepEqual(
    regler.filter((regel) => regel.selector === '.artikel-lista' && regel.body.includes('grid-template-columns')).map(({ context }) => context),
    [['@media (min-width: 700px)']],
    'tre kort i rad'
  );
  // Hela kortet är klickbart: länkens ::after fyller kortet, som är det närmaste med en position.
  for (const [selektor, egenskap, vantat] of [
    ['.artikel-kort', 'position', ['relative']], ['.artikel-kort a', 'position', []], ['.artikel-kort-text', 'position', []],
    ['.artikel-kort a::after', 'content', ["''"]], ['.artikel-kort a::after', 'position', ['absolute']], ['.artikel-kort a::after', 'inset', ['0']]
  ]) {
    assert.deepEqual(varden(regler, selektor, egenskap), vantat, `${selektor}: ${egenskap}`);
  }
  // Kortet lyfts vid hovring, och bara när rörelse inte är avvald, som korten i varfor.
  const rorelse = (kort) => regler
    .filter((regel) => delar(regel.selector).some((del) => del === kort || del === `${kort}:hover`))
    .flatMap((regel) => deklarationer(regel.body)
      .filter(([namn]) => ['transition', 'transform', 'box-shadow'].includes(namn) && regel.context.length > 0)
      .map((deklaration) => [regel.context, delar(regel.selector).some((del) => del === `${kort}:hover`), ...deklaration]));
  assert.equal(new Set(rorelse('.artikel-kort').map(([context, hover]) => `${context} ${hover}`)).size, 4);
  assert.deepEqual(rorelse('.artikel-kort'), rorelse('.varfor-kort'));
});

test('(SS4) ikonernas runda yta läser --ikon-cirkel, som är hero-ytan i ljust läge och den mjuka ytan i mörkt', async () => {
  assert.deepEqual(varden(await landningsregler(), '.ikon-rund', 'background'), ['var(--ikon-cirkel)']);
  const { lightTokens, darkTokens } = readThemes(await fs.readFile(WEB('tema.css'), 'utf8'));
  for (const [lage, tokens, token] of [['ljust', lightTokens, '--hero-yta'], ['mörkt', darkTokens, '--yta-mjuk']]) {
    assert.equal(resolveToken(tokens, '--ikon-cirkel', lage), resolveToken(tokens, token, lage), `${lage} läge`);
  }
});

test('(AR12) räknarens listor har samma regler som dess textfält', async () => {
  const regler = await landningsregler();
  for (const egenskap of ['background', 'color', 'border', 'width', 'min-height', 'padding', 'border-radius', 'font']) {
    const faltets = varden(regler, '.raknare-falt input', egenskap);
    assert.notDeepEqual(faltets, [], egenskap);
    assert.deepEqual(varden(regler, '.raknare-falt select', egenskap), faltets, egenskap);
  }
});

const RORELSE = '@media (prefers-reduced-motion: no-preference)';

test('(SS5) övergångar och lyft vid hovring finns bara när rörelse inte är avvald', async () => {
  const regler = await landningsregler();
  const funna = { transition: 0, transform: 0 };
  for (const regel of regler) {
    for (const [namn, varde] of deklarationer(regel.body)) {
      // none är ingen rörelse; (FR1) kräver det i blocket för minskad rörelse.
      if (varde === 'none') {
        continue;
      }
      const overgang = namn === 'transition' || namn.startsWith('transition-');
      const lyft = ['transform', 'translate', 'scale', 'rotate'].includes(namn) && /:hover/i.test(regel.selector);
      if (!overgang && !lyft) {
        continue;
      }
      assert.ok(regel.context.includes(RORELSE), `${regel.selector} har ${namn} utanför ${RORELSE}`);
      funna[overgang ? 'transition' : 'transform'] += 1;
    }
  }
  assert.ok(funna.transition > 0, 'ingen transition finns');
  assert.ok(funna.transform > 0, 'ingen transform vid hovring finns');
});
