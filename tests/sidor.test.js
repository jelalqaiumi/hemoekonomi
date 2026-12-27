import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { APP_PAGE, UPPHOVSNAMN, avkodaTecken, readPublicPages, synligText } from './helpers/sidor.js';
import { attributeMap, readCssRules, stripCssComments } from './helpers/tema.js';

const WEB = fileURLToPath(new URL('../src/web/', import.meta.url));

const FORBJUDET = [
  /\bdemo/i,
  /\bBas\b/,
  /\bPlus\b/,
  /\bPremium\b/,
  /\d+ kr\/mån/,
  /engångskod/i,
  /egen dator/i,
  /lokalt/i,
  /Min plan/,
  /Se planer/,
  /Uppgradera/
];

// ARKITEKTUR.md del 12, (FOT10): listan byggs av de publika sidorna och appens sida.
const SIDOR = [...(await readPublicPages()).map((sida) => sida.file), APP_PAGE];

for (const fil of SIDOR) {
  test(`${fil} lovar inget som inte finns`, async () => {
    const text = synligText(await fs.readFile(`${WEB}${fil}`, 'utf8'));
    for (const mönster of FORBJUDET) {
      assert.equal(mönster.test(text), false, `${fil}: ${mönster} i "${text.match(mönster)?.[0]}"`);
    }
  });
}

test('landningssidan säger att appen är gratis och länkar till integritetspolicyn', async () => {
  const html = await fs.readFile(`${WEB}landning.html`, 'utf8');
  const text = synligText(html);
  assert.match(text, /Gratis att använda/);
  assert.match(text, /0 kr/);
  assert.equal(html.includes('href="/integritet"'), true);
  assert.equal(html.includes('href="/app?registrera"'), true);
  assert.equal(html.includes('/demo/'), false);
  assert.equal(html.includes('/priser.js'), false);
});

// ARKITEKTUR.md del 13, spec 9, (RG11): stycket under Räkningar i tid säger
// Markera som betald (beslut 47), exakt en gång, och inte längre klickar Betald.
const RAKNINGSMENINGEN =
  'Ange förfallodag och hur ofta räkningen kommer. Appen visar hur många dagar som är kvar, och när du klickar Markera som betald flyttas en återkommande räkning fram till nästa förfallodag.';

test('(RG11) landningssidan har meningen om Markera som betald exakt en gång och inte klickar Betald', async () => {
  const html = await fs.readFile(`${WEB}landning.html`, 'utf8');
  const text = synligText(html).replace(/\s+/g, ' ');
  assert.equal(text.split(RAKNINGSMENINGEN).length - 1, 1, 'meningen står inte exakt en gång');
  assert.equal(text.includes('klickar Betald'), false);
});

// ARKITEKTUR.md del 14, "Uppmärkningen, bindande ordagrant".
const INLOGGNINGEN = `        <h2 id="login-title">Logga in eller skapa konto</h2>
        <p class="lead" id="login-intro">Skriv din e-postadress, så mejlar vi en kod. Har du inget konto skapas det när du skriver in koden.</p>

        <form id="login-form" novalidate>
          <div class="field" id="login-email-field">
            <label for="login-email">E-postadress</label>
            <input id="login-email" name="email" type="email" inputmode="email" autocomplete="email" />
            <p class="field-error" id="error-email" role="alert"></p>
          </div>
          <div class="field" id="login-code-field" hidden>
            <label for="login-code">Kod från mejlet</label>
            <input id="login-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" />
            <p class="field-error" id="error-code" role="alert"></p>
          </div>
          <button type="submit" class="primary" id="login-submit">Skicka kod</button>
          <button type="button" class="link-button" id="resend-code" hidden>Skicka ny kod</button>
          <button type="button" class="link-button" id="change-email" hidden>Tillbaka och ändra adressen</button>
        </form>
`;
const BORTTAGNINGSFALTET = `              <label for="delete-email">Skriv din e-postadress för att bekräfta</label>
              <input id="delete-email" name="email" type="email" inputmode="email" autocomplete="off" />
`;

test('(KG14-7) appens sida har inloggningen och fältet för borttagningen ordagrant och inget lösenordsfält', async () => {
  const html = (await fs.readFile(`${WEB}index.html`, 'utf8')).replaceAll('\r\n', '\n');
  assert.equal(html.includes('/demo/'), false);
  assert.equal(html.split(INLOGGNINGEN).length - 1, 1, 'inloggningsformuläret');
  assert.equal(html.split(BORTTAGNINGSFALTET).length - 1, 1, 'fältet för borttagningen');
  assert.equal(html.split('<p class="lead" id="login-note" role="status"></p>').length - 1, 1, 'beskedet om koden');
  assert.equal(html.split('<p class="form-error" id="login-error" role="alert"></p>').length - 1, 1, 'felraden');
  assert.equal(/type\s*=\s*["']?password/i.test(html), false, 'ett lösenordsfält');
  assert.equal(html.includes('href="/integritet"'), true);
});

test('(KG14-7) felraden för koden har plats för tre rader på smal skärm, så att knapparna under inte flyttas', async () => {
  const css = (await fs.readFile(`${WEB}style.css`, 'utf8')).replace(/\s+/g, ' ');
  const regler = readCssRules(stripCssComments(css)).filter(({ selector }) => selector.includes('#error-code'));
  assert.deepEqual(regler.map(({ context, body }) => [context.join(' '), body.trim()]), [['@media (max-width: 39.99rem)', 'min-height: 4.5em;']]);
});

// (TX1): texterna i tabellen "Publika texter" (ARKITEKTUR.md del 14), med blanktecken ihopslagna.
const FAQ_FRAGA = 'Behöver jag ett lösenord?';
const FAQ_SVAR =
  'Nej. Du skriver din e-postadress och får en sexsiffrig kod i ett mejl. När du har skrivit in koden är du inloggad i 30 dagar på den enheten.';
const PUBLIKA_TEXTER = Object.freeze({
  'landning.html': [
    `<summary>${FAQ_FRAGA}</summary> <p> ${FAQ_SVAR} </p>`,
    'Du anger din e-postadress och skriver in koden vi mejlar. Kontot är gratis, och du behöver inget kort.'
  ],
  'vanliga-fragor.html': [`<summary>${FAQ_FRAGA}</summary> <p> ${FAQ_SVAR} </p>`],
  'villkor.html': [
    '<p>Senast uppdaterad: 27 december 2026.</p>',
    '<p>Du skapar ett konto med din e-postadress och loggar in med en kod som mejlas dit. Du ansvarar för att ingen annan kommer åt dina koder och för det du lägger in i appen.</p>'
  ],
  'integritet.html': [
    '<p>Senast uppdaterad: 27 december 2026.</p>',
    '<h2>Vilka uppgifter sparas?</h2> <ul> <li>Din e-postadress, så att du kan få en kod och logga in.</li> <li>Det du själv lägger in:',
    '<li>Varje begäran om en kod, också från den som inte har ett konto: e-postadressen, IP-adressen, tidpunkten och en hash av koden. De behövs för att pröva koden och för att stoppa den som gissar koder eller skickar många. De rensas när ett dygn har gått, nästa gång någon begär en kod.</li>',
    'Mejlen med koden skickas genom Resend.',
    '<p> Medan du väntar på koden minns webbläsaren din e-postadress och en tillfällig nyckel i den öppna fliken. De tas bort när du har loggat in, när du går tillbaka eller när fliken stängs. </p> <h2>Hur länge sparas de?</h2>'
  ]
});

test('(TX1) de publika sidorna har texterna om koden, med samma FAQ-svar i JSON-LD och på båda sidorna', async () => {
  for (const [fil, texter] of Object.entries(PUBLIKA_TEXTER)) {
    const html = (await fs.readFile(`${WEB}${fil}`, 'utf8')).replace(/\s+/g, ' ');
    for (const text of texter) {
      assert.equal(html.split(text).length - 1, 1, `${fil}: ${text}`);
    }
  }
  const landning = await fs.readFile(`${WEB}landning.html`, 'utf8');
  const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(landning)[1]);
  const fragor = data['@graph'].find((nod) => nod['@type'] === 'FAQPage').mainEntity;
  assert.deepEqual(fragor.filter(({ name }) => name === FAQ_FRAGA).map(({ acceptedAnswer }) => acceptedAnswer.text), [FAQ_SVAR]);
});

test('(TX1) lösenord nämns på de publika sidorna bara i FAQ-frågan', async () => {
  for (const { file, html } of await readPublicPages()) {
    const utanFragan = avkodaTecken(html).replaceAll(FAQ_FRAGA, '');
    assert.equal(/lösenord/i.exec(utanFragan), null, file);
  }
});

test('integritetspolicyn har kontaktadressen och inga platshållare', async () => {
  const html = await fs.readFile(`${WEB}integritet.html`, 'utf8');
  assert.equal(/\[[A-ZÅÄÖ -]+\]/.test(html), false, 'en platshållare står kvar');
  assert.equal(html.includes('<a href="mailto:info@hemochekonomi.se">info@hemochekonomi.se</a>'), true);
  assert.equal(html.includes('hotmail'), false);
});

test('landningssidan har kontaktadressen i sidfoten och bland vanliga frågor', async () => {
  const html = await fs.readFile(`${WEB}landning.html`, 'utf8');
  // ARKITEKTUR.md del 12, (FOT17): sidfoten länkar till /kontakt och /vanliga-fragor.
  const start = html.indexOf('<footer class="sidfot">');
  assert.notEqual(start, -1, 'landning.html har ingen <footer class="sidfot">');
  const sidfot = html.slice(start, html.indexOf('</footer>', start));
  assert.equal(sidfot.includes('<a href="/kontakt">Kontakt</a>'), true, 'sidfoten länkar inte till /kontakt');
  assert.equal(sidfot.includes('<a href="/vanliga-fragor">Vanliga frågor</a>'), true, 'sidfoten länkar inte till /vanliga-fragor');
  assert.equal(html.includes('<summary>Hur kontaktar jag er?</summary>'), true);
  assert.equal(html.includes('<a href="mailto:info@hemochekonomi.se">info@hemochekonomi.se</a>'), true);
});

// (SEO15) i ARKITEKTUR.md del 11: samma förbudslista gäller de texter en
// sökmotor eller ett delningskort visar men som synligText inte ser, alltså
// content i meta description och i og:-taggarna och varje sträng i JSON-LD.
function metaTexter(html) {
  const texter = [];
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attribut = attributeMap(tag);
    const namn = (attribut.get('name') ?? '').toLowerCase();
    const egenskap = (attribut.get('property') ?? '').toLowerCase();
    if (namn === 'description' || egenskap.startsWith('og:')) {
      texter.push(attribut.get('content') ?? '');
    }
  }
  return texter;
}

function strangar(varde, ut = []) {
  if (typeof varde === 'string') {
    ut.push(varde);
  } else if (Array.isArray(varde)) {
    for (const del of varde) {
      strangar(del, ut);
    }
  } else if (varde !== null && typeof varde === 'object') {
    for (const del of Object.values(varde)) {
      strangar(del, ut);
    }
  }
  return ut;
}

function jsonLdStrangar(html) {
  const ut = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const typ = (attributeMap(`<script${match[1]}>`).get('type') ?? '').toLowerCase();
    if (typ === 'application/ld+json') {
      strangar(JSON.parse(match[2]), ut);
    }
  }
  return ut;
}

for (const fil of ['landning.html', 'integritet.html']) {
  test(`(SEO15) ${fil}: meta-texterna och JSON-LD lovar inget som inte finns`, async () => {
    const html = await fs.readFile(`${WEB}${fil}`, 'utf8');
    const texter = [...metaTexter(html), ...jsonLdStrangar(html)];
    assert.equal(texter.length > 0, true, `${fil}: inga meta-texter eller JSON-LD-strängar`);
    for (const text of texter) {
      for (const mönster of FORBJUDET) {
        assert.equal(mönster.test(text), false, `${fil}: ${mönster} i "${text}"`);
      }
    }
  });
}

// (SEO15), påminnelsedelen: appen skickar ingen påminnelse, så ordet får inte
// stå i landningssidans synliga text, meta-texter eller JSON-LD.
test('(SEO15) landning.html nämner ingen påminnelse, varken synligt, i meta-texterna eller i JSON-LD', async () => {
  const html = await fs.readFile(`${WEB}landning.html`, 'utf8');
  const texter = [synligText(html), ...metaTexter(html), ...jsonLdStrangar(html)];
  for (const text of texter) {
    assert.equal(/påminn/i.test(text), false, `landning.html: påminn i "${text.match(/.{0,40}påminn.{0,40}/i)?.[0]}"`);
  }
});

// ARKITEKTUR.md del 12, tillägget 2026-11-20, (FOT16): upphovspersonens namn står
// ingenstans. Mönstren står i tests/helpers/sidor.js, ett tecken per escape.
const ROT = fileURLToPath(new URL('../', import.meta.url));
const HOPPA_OVER = ['.git', 'node_modules'];
const BINAR_GRANS = 8000;

function traffarNamnet(text) {
  return UPPHOVSNAMN.some((monster) => monster.test(text));
}

// Går igenom varje fil under rot, rekursivt, utan att följa länkar. Första träff
// avgör: namnet i HOPPA_OVER, sedan länk (också en katalogkoppling i Windows),
// sedan katalog, sedan fil. relativ skrivs med / som avgränsare.
async function gaIgenomProjekt(rot) {
  const lasta = [];
  const binara = [];
  const lankar = [];
  const ga = async (katalog) => {
    for (const post of await fs.readdir(path.join(rot, katalog), { withFileTypes: true })) {
      const relativ = katalog === '' ? post.name : `${katalog}/${post.name}`;
      if (HOPPA_OVER.includes(post.name)) {
        continue;
      }
      if (post.isSymbolicLink()) {
        lankar.push(relativ);
        continue;
      }
      if (post.isDirectory()) {
        await ga(relativ);
        continue;
      }
      let innehall;
      try {
        innehall = await fs.readFile(path.join(rot, relativ));
      } catch (error) {
        assert.fail(`${relativ} gick inte att läsa: ${error.code ?? error.message}`);
      }
      if (innehall.subarray(0, BINAR_GRANS).includes(0)) {
        binara.push(relativ);
        continue;
      }
      lasta.push({ relativ, text: innehall.toString('utf8') });
    }
  };
  await ga('');
  return { lasta, binara, lankar };
}

test('(FOT16) upphovspersonens namn står ingenstans', async () => {
  for (const { file, html } of await readPublicPages()) {
    assert.equal(traffarNamnet(avkodaTecken(html)), false, `${file}: namnet står i filen efter avkodning`);
    assert.equal(traffarNamnet(synligText(html)), false, `${file}: namnet står i den synliga texten`);
  }

  // Varje fil i projektet, rekursivt från projektroten; bara .git och
  // node_modules hoppas över. Filerna väljs inte efter namn eller ändelse.
  const { lasta, binara } = await gaIgenomProjekt(ROT);
  for (const { relativ, text } of lasta) {
    assert.equal(traffarNamnet(text), false, `${relativ}: namnet står i filen`);
  }
  const lastaNamn = lasta.map((fil) => fil.relativ);
  for (const fil of ['package.json', '.env.example', 'ARKITEKTUR.md', 'src/web/landning.html']) {
    assert.equal(lastaNamn.includes(fil), true, `${fil} fanns inte bland de lästa textfilerna`);
  }
  assert.equal(binara.includes('src/web/bilder/hero.png'), true, 'src/web/bilder/hero.png fanns inte bland de överhoppade binärfilerna');
});

test('(FOT16) genomgången följer inga länkar', async (t) => {
  const katalog = await fs.mkdtemp(path.join(os.tmpdir(), 'fot16-'));
  t.after(() => fs.rm(katalog, { recursive: true, force: true }));
  await fs.writeFile(path.join(katalog, 'a.txt'), 'a', 'utf8');
  await fs.mkdir(path.join(katalog, 'mal'));
  await fs.writeFile(path.join(katalog, 'mal', 'b.txt'), 'b', 'utf8');
  await fs.mkdir(path.join(katalog, '.git'));
  await fs.writeFile(path.join(katalog, '.git', 'config.txt'), 'c', 'utf8');
  // Riktiga kataloger med namn i HOPPA_OVER på djup större än noll: namnkontrollen
  // görs på varje djup och inte bara i roten.
  await fs.mkdir(path.join(katalog, 'mal', 'node_modules'));
  await fs.writeFile(path.join(katalog, 'mal', 'node_modules', 'x.txt'), 'x', 'utf8');
  await fs.mkdir(path.join(katalog, 'mal', '.git'));
  await fs.writeFile(path.join(katalog, 'mal', '.git', 'y.txt'), 'y', 'utf8');
  await fs.symlink(path.join(katalog, 'mal'), path.join(katalog, 'lank'), 'junction');
  await fs.symlink(path.join(katalog, 'mal'), path.join(katalog, 'node_modules'), 'junction');
  // mal/inre pekar på katalogen den ligger i: en genomgång som följde den skulle
  // aldrig ta slut.
  await fs.symlink(path.join(katalog, 'mal'), path.join(katalog, 'mal', 'inre'), 'junction');

  const { lasta, binara, lankar } = await gaIgenomProjekt(katalog);
  const lastaNamn = lasta.map((fil) => fil.relativ);
  assert.deepEqual(lastaNamn.sort(), ['a.txt', 'mal/b.txt']);
  assert.deepEqual([...lankar].sort(), ['lank', 'mal/inre']);
  assert.deepEqual(binara, []);
  const gitFil = '.git/config.txt';
  assert.equal(
    lastaNamn.includes(gitFil) || binara.includes(gitFil) || lankar.includes(gitFil),
    false,
    `${gitFil} står i lasta, binara eller lankar, fast .git ska hoppas över`,
  );
  for (const djupFil of ['mal/node_modules/x.txt', 'mal/.git/y.txt']) {
    assert.equal(
      lastaNamn.includes(djupFil) || binara.includes(djupFil) || lankar.includes(djupFil),
      false,
      `${djupFil} står i lasta, binara eller lankar, fast namnen i HOPPA_OVER ska hoppas över på varje djup`,
    );
  }
});
