import { daysBetween, isValidIsoDate } from '../core/dates.js';
import { isPlainObject } from '../core/entry.js';
import { CURRENCIES, RATE_MAX_AGE_DAYS, isExchangeRate, rateFromNumber } from '../core/exchange.js';
import { readRows, write } from './db.js';
import { safeName } from './mail.js';

// Valutakurserna från Riksbanken och cachen i databasen (ARKITEKTUR.md del 16 A,
// "Kursen på servern"). Högst en lyckad hämtning per dygn (UTC) och högst ett
// försök per timme, också med flera processer.
export const RATES_URL = 'https://api.riksbank.se/swea/v1/Observations/Latest/ByGroup/130';
export const RATES_TIMEOUT_MS = 4000;
export const RETRY_PAUSE_MS = 3600000;

const REQUIRED_CURRENCIES = Object.freeze(['USD', 'EUR']);
const CACHE_NOT_WRITTEN = 'cachen gick inte att skriva.';

// Parametrar: now, dygnet, now minus RETRY_PAUSE_MS och now. Bara den som ändrar
// en rad får hämta. Sista ledet gäller en klocka som har ställts tillbaka.
export const SQL_CLAIM_ATTEMPT = `
INSERT INTO exchange_rate_cache (id, attempted_at) VALUES (1, ?)
ON CONFLICT (id) DO UPDATE SET attempted_at = EXCLUDED.attempted_at
WHERE (exchange_rate_cache.fetched_at IS NULL OR left(exchange_rate_cache.fetched_at, 10) <> ?)
  AND (exchange_rate_cache.attempted_at <= ? OR exchange_rate_cache.attempted_at > ?)`;

const SQL_SAVE_RATES = 'UPDATE exchange_rate_cache SET rates = ?, fetched_at = ? WHERE id = 1';
const SQL_READ_CACHE = 'SELECT rates, fetched_at FROM exchange_rate_cache WHERE id = 1';

function dayOf(timestamp) {
  return timestamp.slice(0, 10);
}

function errorName(error) {
  return safeName(error?.cause?.code ?? error?.name);
}

function latestRate(rows, code, today) {
  let latest = null;
  for (const row of rows) {
    if (!isPlainObject(row) || row.seriesId !== `SEK${code}PMI` || !isValidIsoDate(row.date)) {
      continue;
    }
    const rateE5 = rateFromNumber(row.value);
    const age = daysBetween(row.date, today);
    if (rateE5 === null || age < 0 || age > RATE_MAX_AGE_DAYS) {
      continue;
    }
    if (latest === null || row.date > latest.date) {
      latest = { currency: code, rateE5, date: row.date };
    }
  }
  return latest;
}

export function parseRiksbankRates(body, today) {
  if (!Array.isArray(body)) {
    return null;
  }
  const rates = CURRENCIES.map(({ code }) => latestRate(body, code, today)).filter((rate) => rate !== null);
  if (!REQUIRED_CURRENCIES.every((code) => rates.some((rate) => rate.currency === code))) {
    return null;
  }
  return rates;
}

export async function fetchRiksbankRates(today) {
  let response;
  try {
    response = await fetch(RATES_URL, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(RATES_TIMEOUT_MS)
    });
  } catch (error) {
    return { reason: `inget svar från Riksbanken (${errorName(error)}).` };
  }
  if (response.status !== 200) {
    return { reason: `Riksbanken svarade ${response.status}.` };
  }
  let body;
  try {
    body = await response.json();
  } catch {
    return { reason: 'svaret gick inte att läsa.' };
  }
  const rates = parseRiksbankRates(body, today);
  return rates === null ? { reason: 'svaret saknar en giltig kurs för USD eller EUR.' } : { rates };
}

function cachedRates(row) {
  let rates;
  try {
    rates = JSON.parse(row?.rates ?? null);
  } catch {
    return [];
  }
  return Array.isArray(rates) ? rates.filter(isExchangeRate) : [];
}

function logNotFetched(reason) {
  console.error(`Valutakurserna hämtades inte: ${reason}`);
}

// Kastar aldrig: ett misslyckande loggas, och den gamla raden står kvar.
async function refresh(db, now, fetchRates) {
  const today = dayOf(now);
  const pauseStart = new Date(Date.parse(now) - RETRY_PAUSE_MS).toISOString();
  let claimed;
  try {
    claimed = (await write(db, SQL_CLAIM_ATTEMPT, [now, today, pauseStart, now])).changes === 1;
  } catch {
    logNotFetched(CACHE_NOT_WRITTEN);
    return;
  }
  if (!claimed) {
    return;
  }
  let rates;
  let reason;
  try {
    ({ rates, reason } = await fetchRates(today));
  } catch (error) {
    reason = `oväntat fel (${errorName(error)}).`;
  }
  if (reason !== undefined) {
    logNotFetched(reason);
    return;
  }
  try {
    await write(db, SQL_SAVE_RATES, [JSON.stringify(rates), now]);
  } catch {
    logNotFetched(CACHE_NOT_WRITTEN);
  }
}

let inFlight = null;

export async function readExchangeRates(db, { now, fetchRates = fetchRiksbankRates }) {
  const [row] = await readRows(db, SQL_READ_CACHE);
  if (typeof row?.fetched_at === 'string' && dayOf(row.fetched_at) === dayOf(now)) {
    return cachedRates(row);
  }
  inFlight ??= refresh(db, now, fetchRates).finally(() => {
    inFlight = null;
  });
  await inFlight;
  return cachedRates((await readRows(db, SQL_READ_CACHE))[0]);
}
