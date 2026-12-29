import { isValidIsoDate } from './dates.js';

// Värdena som ändras varje år (ARKITEKTUR.md, "Etapp 3: öppna räknare, omgång 2").
// Ett nytt år är en ny rad per nyckel, aldrig en ändrad: värdet ska vara läst på sidan
// som url pekar på, och checked är dagen det lästes.

const TAX_AGENCY = 'Skatteverket';
const PARLIAMENT = 'Riksdagen';

const SOURCES_2027 = Object.freeze({
  amounts: {
    source: TAX_AGENCY,
    page: 'Belopp och procent 2027',
    url: 'https://www.skatteverket.se/privat/skatter/beloppochprocent/2027.4.259bdaed1a2157281e36c1.html'
  },
  taxTables: {
    source: TAX_AGENCY,
    page: 'Teknisk beskrivning för skattetabeller 2027',
    url: 'https://www.skatteverket.se/download/18.57256371a2661eba5b44a/1797273848289/teknisk-beskrivning-skv-433-2027-utgava-37.pdf'
  },
  mortgageLaw: {
    source: PARLIAMENT,
    page: 'Lag om begränsning av bostadskrediter',
    url: 'https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-2026226_sfs-2026-226/'
  },
  rot: {
    source: TAX_AGENCY,
    page: 'Så fungerar rotavdraget',
    url: 'https://www.skatteverket.se/privat/fastigheterochbostad/rotarbeteochrutarbete/safungerarrotavdraget.4.5947400c11f47f7f9dd80004014.html'
  },
  studentRate: {
    source: 'CSN',
    page: 'Räntan på studielån 2027',
    url: 'https://www.csn.se/om-csn/aktuellt/nyhetsflode/2026-12-03-rantan-pa-studielan-2027-beslutad.html'
  },
  studentLaw: {
    source: PARLIAMENT,
    page: 'Studiestödslagen',
    url: 'https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/studiestodslag-19991395_sfs-1999-1395/'
  }
});

function row2027(key, unit, value, source) {
  return Object.freeze({
    key,
    year: 2027,
    value: typeof value === 'object' ? Object.freeze(value) : value,
    unit,
    ...SOURCES_2027[source],
    checked: '2026-12-29'
  });
}

// unit: ore, hundredths (hundradels procent), thousandths (tusendels procent) eller count.
export const YEARLY_VALUES = Object.freeze([
  row2027('prisbasbelopp', 'ore', 5960000, 'amounts'),
  row2027('inkomstbasbelopp', 'ore', 8660000, 'amounts'),
  row2027('skiktgrans', 'ore', 66030000, 'amounts'),
  row2027('grundavdrag', 'hundredths', {
    grans1: 9900,
    grans2: 27200,
    grans3: 31100,
    grans4: 78800,
    lagt: 4230,
    hogt: 7700,
    hogInkomst: 2930,
    okning: 2000,
    minskning: 1000
  }, 'taxTables'),
  row2027('jobbskatteavdrag', 'hundredths', {
    grans1: 9100,
    grans2: 32400,
    grans3: 80800,
    okning1: 3874,
    niva2: 18130,
    okning2: 2510,
    hogst: 30270
  }, 'taxTables'),
  row2027('skattesatser', 'hundredths', {
    statlig: 2000,
    trossamfund: 116,
    pensionsavgift: 700,
    pensionstak: 80700,
    publicService: 100,
    publicServiceTak: 14200,
    forvarv: 75
  }, 'taxTables'),
  row2027('forvarvsreduktion', 'ore', { fran: 4000000, hogst: 150000 }, 'taxTables'),
  row2027('bolaneregler', 'hundredths', {
    tak: 9000,
    gransHog: 7000,
    gransLag: 5000,
    amorteringHog: 200,
    amorteringLag: 100
  }, 'mortgageLaw'),
  row2027('ranteavdrag', 'hundredths', { lag: 3000, hog: 2100 }, 'amounts'),
  row2027('ranteavdrag-grans', 'ore', 10000000, 'amounts'),
  row2027('rot-rut', 'hundredths', { rot: 3000, rut: 5000 }, 'rot'),
  row2027('rot-rut-tak', 'ore', { rot: 5000000, tillsammans: 7500000 }, 'rot'),
  row2027('studielan-ranta', 'thousandths', 2002, 'studentRate'),
  row2027('studielan-tid', 'count', { ar: 25, sistaAlder: 64 }, 'studentLaw'),
  row2027('studielan-regler', 'hundredths', { okning: 200, lagst: 1500 }, 'studentLaw'),
  row2027('studielan-avgift', 'ore', 15000, 'studentRate')
]);

function yearOf(today) {
  if (!isValidIsoDate(today)) {
    throw new RangeError('Årsvärdena kräver dagens datum som ÅÅÅÅ-MM-DD.');
  }
  return Number(today.slice(0, 4));
}

function rowOf(key, year, rows) {
  const row = rows.find((candidate) => candidate.key === key && candidate.year === year);
  if (row === undefined) {
    throw new RangeError(`Årsvärdet ${key} saknas för ${year}.`);
  }
  return row;
}

// Ett enda år för alla nycklar, så att två års värden aldrig blandas: årets, annars det
// senaste tidigare, annars det tidigaste senare. rows finns för testerna.
export function valuesYear(keys, today, otherYears = null, rows = YEARLY_VALUES) {
  const current = yearOf(today);
  const years = [...new Set(rows.map(({ year }) => year))]
    .filter((year) => keys.every((key) => rows.some((row) => row.key === key && row.year === year)))
    .filter((year) => otherYears === null || otherYears.includes(year))
    .sort((a, b) => a - b);
  const chosen = years.findLast((year) => year <= current) ?? years[0];
  if (chosen === undefined) {
    throw new RangeError(`Inget år har alla årsvärden: ${keys.join(', ')}.`);
  }
  return chosen;
}

export function yearlyValues(keys, year, rows = YEARLY_VALUES) {
  return Object.fromEntries(keys.map((key) => [key, rowOf(key, year, rows).value]));
}

export function yearSources(keys, year, rows = YEARLY_VALUES) {
  const sources = new Map();
  for (const key of keys) {
    const { source, page, url, checked } = rowOf(key, year, rows);
    if (!sources.has(url)) {
      sources.set(url, { source, page, url, checked });
    }
  }
  return [...sources.values()];
}

export function yearNoteText(year, today) {
  const current = yearOf(today);
  if (year === current) {
    return `Värdena gäller ${year}.`;
  }
  if (year > current) {
    return `Värdena gäller från den 1 januari ${year}.`;
  }
  return `Vi har inte lagt in värdena för ${current} ännu. Räknaren använder värdena för ${year}, så svaret kan vara fel.`;
}
