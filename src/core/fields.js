import { AMOUNT_PATTERN, checkAmountSek } from './entry.js';
import { normalizeZero, sekToOre } from './money.js';

// Fältkontrollerna som räknarna delar (ARKITEKTUR.md, "Etapp 3"). Ett fält kan komma som
// text ur ett formulär eller som tal, och ger samma svar i båda formerna.

const HUNDREDTHS = 100;
const ZERO_PATTERN = /^-?0{1,15}([.,]0{1,15})?$/;
const WHOLE_PATTERN = /^-?\d{1,15}$/;

export function assertValid(valid, name) {
  if (!valid) {
    throw new RangeError(`${name} kräver validerad indata.`);
  }
}

export function isWholeWithin(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

export function isBlank(raw) {
  return raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
}

function normalizeNumber(raw, pattern) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'string' && pattern.test(raw.trim())) {
    return Number(raw.trim().replace(',', '.'));
  }
  return null;
}

export function checkAmountOre(raw) {
  const result = checkAmountSek(raw);
  return result.message === undefined ? { value: sekToOre(result.value) } : result;
}

export function checkOptionalAmountOre(raw) {
  // 0 === -0, så talet -0 ger också 0 öre.
  if (isBlank(raw) || raw === 0 || (typeof raw === 'string' && ZERO_PATTERN.test(raw.trim()))) {
    return { value: 0 };
  }
  return checkAmountOre(raw);
}

// Tal med högst två decimaler till ett heltal i hundradelar. Första träff vinner.
export function checkHundredths(raw, { maxHundredths, texts }) {
  const v = normalizeNumber(raw, AMOUNT_PATTERN);
  if (v === null) {
    return { message: texts.notNumber };
  }
  if (v < 0) {
    return { message: texts.negative };
  }
  if (v > maxHundredths / HUNDREDTHS) {
    return { message: texts.tooLarge };
  }
  const hundredths = Math.round(v * HUNDREDTHS);
  if (Math.abs(v * HUNDREDTHS - hundredths) >= 1e-6) {
    return { message: texts.decimals };
  }
  return { value: normalizeZero(hundredths) };
}

export function checkWhole(raw, { min, max, texts }) {
  const v = normalizeNumber(raw, WHOLE_PATTERN);
  if (v === null || !Number.isInteger(v)) {
    return { message: texts.notWhole };
  }
  if (v < min) {
    return { message: texts.tooFew };
  }
  if (v > max) {
    return { message: texts.tooMany };
  }
  return { value: normalizeZero(v) };
}

// checks är [fältet i utkastet, fältet i värdet, { value } eller { message }].
export function collect(checks) {
  const errors = [];
  const value = {};
  for (const [field, key, result] of checks) {
    if (result.message !== undefined) {
      errors.push({ field, message: result.message });
    } else {
      value[key] = result.value;
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value };
}
