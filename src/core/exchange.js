import { daysBetween, isValidIsoDate, monthName, monthOfIsoDate } from './dates.js';
import { checkAmountSek, isPlainObject } from './entry.js';
import { divideRoundHalfUp, formatSek, sekToOre } from './money.js';

// Valutorna, omräkningen och kurstexterna (ARKITEKTUR.md, del 16 A). En kurs är
// ett heltal, rateE5: kronor per enhet gånger 100 000. Belopp är heltal i
// hundradelar, öre för kronor.

export const RATE_SOURCE = 'Sveriges riksbank';
export const RATE_MAX_AGE_DAYS = 10;
export const RATE_OLD_TEXT = 'Kursen är gammal och kan ha ändrats mycket sedan dess.';

function currency(code, name) {
  return Object.freeze({ code, name });
}

export const CURRENCIES = Object.freeze([
  currency('USD', 'amerikanska dollar'),
  currency('EUR', 'euro'),
  currency('GBP', 'brittiska pund'),
  currency('NOK', 'norska kronor'),
  currency('DKK', 'danska kronor'),
  currency('CHF', 'schweiziska franc'),
  currency('PLN', 'polska zloty'),
  currency('CZK', 'tjeckiska kronor'),
  currency('HUF', 'ungerska forint'),
  currency('ISK', 'isländska kronor'),
  currency('TRY', 'turkiska lira'),
  currency('THB', 'thailändska baht'),
  currency('JPY', 'japanska yen'),
  currency('CNY', 'kinesiska yuan'),
  currency('AUD', 'australiska dollar'),
  currency('CAD', 'kanadensiska dollar')
]);

const RATE_SCALE = 100000;
const RATE_DECIMALS = 5;
const RATE_MIN_E5 = 100;
const RATE_MAX_E5 = 4000000;
const AMOUNT_MAX_HUNDREDTHS = 999999999;
// Det största fromSek kan ge: beloppstaket vid den lägsta kursen.
const FORMAT_MAX_HUNDREDTHS = 999999999000;

function assertValid(valid, name) {
  if (!valid) {
    throw new RangeError(`${name} kräver validerad indata.`);
  }
}

function isWholeWithin(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function isAmount(value) {
  return isWholeWithin(value, 0, AMOUNT_MAX_HUNDREDTHS);
}

function isRateE5(value) {
  return isWholeWithin(value, RATE_MIN_E5, RATE_MAX_E5);
}

function isCurrencyCode(value) {
  return CURRENCIES.some((entry) => entry.code === value);
}

export function rateFromNumber(value) {
  if (!Number.isFinite(value)) {
    return null;
  }
  const rateE5 = Math.round(value * RATE_SCALE);
  if (!(Math.abs(value * RATE_SCALE - rateE5) < 1e-6) || !isRateE5(rateE5)) {
    return null;
  }
  return rateE5;
}

export function isExchangeRate(row) {
  return isPlainObject(row) &&
    Object.keys(row).sort().join() === 'currency,date,rateE5' &&
    isCurrencyCode(row.currency) &&
    isRateE5(row.rateE5) &&
    isValidIsoDate(row.date);
}

export function checkCurrencyAmount(raw) {
  const result = checkAmountSek(raw);
  if (result.message !== undefined) {
    // Beloppet kan vara i en annan valuta, så texten får inte sluta med kr.
    return { message: result.message.replace(/ kr\.$/, '.') };
  }
  return { value: sekToOre(result.value) };
}

export function fromSek(amountOre, rateE5) {
  assertValid(isAmount(amountOre) && isRateE5(rateE5), 'fromSek');
  return divideRoundHalfUp(amountOre * RATE_SCALE, rateE5);
}

export function toSek(amountHundredths, rateE5) {
  assertValid(isAmount(amountHundredths) && isRateE5(rateE5), 'toSek');
  return divideRoundHalfUp(amountHundredths * rateE5, RATE_SCALE);
}

export function formatCurrency(hundredths, code) {
  assertValid(isWholeWithin(hundredths, 0, FORMAT_MAX_HUNDREDTHS) && isCurrencyCode(code), 'formatCurrency');
  const whole = String(Math.floor(hundredths / 100)).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
  return `${whole},${String(hundredths % 100).padStart(2, '0')}\u00a0${code}`;
}

export function conversionText(amount, rate, direction) {
  assertValid(
    isAmount(amount) && isExchangeRate(rate) && (direction === 'from-sek' || direction === 'to-sek'),
    'conversionText'
  );
  if (direction === 'from-sek') {
    return `${formatSek(amount)} är ungefär ${formatCurrency(fromSek(amount, rate.rateE5), rate.currency)}`;
  }
  return `${formatCurrency(amount, rate.currency)} är ungefär ${formatSek(toSek(amount, rate.rateE5))}`;
}

const EXAMPLE_AMOUNTS = Object.freeze([100, 1000, 10000, 100000]);

// Vad 1, 10, 100 och 1000 enheter är i kronor.
export function exampleTexts(rate) {
  return EXAMPLE_AMOUNTS.map((amount) => conversionText(amount, rate, 'to-sek'));
}

export function rateText(rate) {
  assertValid(isExchangeRate(rate), 'rateText');
  const whole = Math.floor(rate.rateE5 / RATE_SCALE);
  // Fem decimaler, utan nollor sist men alltid minst två.
  const decimals = String(rate.rateE5 % RATE_SCALE).padStart(RATE_DECIMALS, '0').replace(/0{1,3}$/, '');
  const day = Number(rate.date.slice(8, 10));
  const date = `${day} ${monthName(monthOfIsoDate(rate.date))} ${rate.date.slice(0, 4)}`;
  return `1 ${rate.currency} = ${whole},${decimals}\u00a0kr. Källa: ${RATE_SOURCE}, ${date}.`;
}

export function isOldRate(date, today) {
  assertValid(isValidIsoDate(date) && isValidIsoDate(today), 'isOldRate');
  return daysBetween(date, today) > RATE_MAX_AGE_DAYS;
}
