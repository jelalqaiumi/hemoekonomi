import { isValidIsoDate } from './dates.js';
import { checkAmountSek, isPlainObject } from './entry.js';
import { checkStoredName } from './item.js';
import { formatSek, sekToOre } from './money.js';

// Gemensamma utgifter mellan två partner (ARKITEKTUR.md, "Etapp 6.6b"). Allt räknas i
// heltal öre. partnerShareOre är alltid delen för den som inte betalade.

const PERCENT_PATTERN = /^\d{1,3}$/;
const PERCENT_MAX = 100;
const KINDS = Object.freeze(['expense', 'payment']);

const MESSAGES = Object.freeze({
  // Sidan skickar aldrig ett annat slag.
  kind: 'Kunde inte tolka anropet.',
  percent: 'Andelen måste vara ett helt tal från 1 till 100.',
  zeroShare: 'Din partners del blir 0 kr. Ändra beloppet eller andelen.',
  spentOn: 'Datumet måste anges som ÅÅÅÅ-MM-DD.'
});

function isAmount(value) {
  return Number.isSafeInteger(value) && value > 0;
}

// Avrundas nedåt, så att ett udda öre stannar hos den som betalade.
export function partnerShareOre(amountOre, percent) {
  if (!isAmount(amountOre)) {
    throw new RangeError('partnerShareOre kräver ett belopp i öre större än 0.');
  }
  if (!Number.isInteger(percent) || percent < 1 || percent > PERCENT_MAX) {
    throw new RangeError('partnerShareOre kräver en andel från 1 till 100.');
  }
  const n = amountOre * percent;
  if (!Number.isSafeInteger(n)) {
    throw new RangeError('partnerShareOre kräver att beloppet gånger andelen är ett säkert heltal.');
  }
  return (n - (n % PERCENT_MAX)) / PERCENT_MAX;
}

function readPercent(raw) {
  const percent = typeof raw === 'string' && PERCENT_PATTERN.test(raw.trim()) ? Number(raw) : raw;
  return Number.isInteger(percent) && percent >= 1 && percent <= PERCENT_MAX ? percent : null;
}

// En betalning mellan partnerna har inget namn och ingen andel: hela beloppet är partnerns del.
export function validateSharedDraft(draft) {
  const source = isPlainObject(draft) ? draft : {};
  const errors = [];
  if (!KINDS.includes(source.kind)) {
    return { ok: false, errors: [{ field: 'kind', message: MESSAGES.kind }] };
  }
  const isExpense = source.kind === 'expense';

  const name = isExpense ? checkStoredName(source.name) : { value: null };
  if (name.message) {
    errors.push({ field: 'name', message: name.message });
  }
  const amount = checkAmountSek(source.amountSek);
  const amountOre = amount.message ? null : sekToOre(amount.value);
  if (amount.message) {
    errors.push({ field: 'amountSek', message: amount.message });
  }
  const percent = isExpense ? readPercent(source.percent) : PERCENT_MAX;
  const share = percent === null || amountOre === null ? null : partnerShareOre(amountOre, percent);
  if (percent === null) {
    errors.push({ field: 'percent', message: MESSAGES.percent });
  } else if (share === 0) {
    errors.push({ field: 'percent', message: MESSAGES.zeroShare });
  }
  if (!isValidIsoDate(source.spentOn)) {
    errors.push({ field: 'spentOn', message: MESSAGES.spentOn });
  }
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: { kind: source.kind, name: name.value, amountOre, partnerShareOre: share, spentOn: source.spentOn } };
}

function checkEntry(entry) {
  if (!isPlainObject(entry) || typeof entry.mine !== 'boolean' || !KINDS.includes(entry.kind)) {
    throw new RangeError('sharedSummary kräver rader med mine och kind.');
  }
  if (!isAmount(entry.amountOre) || !isAmount(entry.partnerShareOre)) {
    throw new RangeError('sharedSummary kräver belopp i öre större än 0.');
  }
}

function addOre(sum, ore) {
  const next = sum + ore;
  if (!Number.isSafeInteger(next)) {
    throw new RangeError('sharedSummary kräver att varje summa är ett säkert heltal.');
  }
  return next;
}

// balanceOre över noll: partnern är skyldig mig. Partnerns svar är samma tal med ombytt tecken.
export function sharedSummary(entries) {
  if (!Array.isArray(entries)) {
    throw new RangeError('sharedSummary kräver en lista med rader.');
  }
  let paidByMeOre = 0;
  let paidByPartnerOre = 0;
  let owedToMeOre = 0;
  let owedByMeOre = 0;
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    checkEntry(entry);
    const paidOre = entry.kind === 'expense' ? entry.amountOre : 0;
    if (entry.mine) {
      paidByMeOre = addOre(paidByMeOre, paidOre);
      owedToMeOre = addOre(owedToMeOre, entry.partnerShareOre);
    } else {
      paidByPartnerOre = addOre(paidByPartnerOre, paidOre);
      owedByMeOre = addOre(owedByMeOre, entry.partnerShareOre);
    }
  }
  return { paidByMeOre, paidByPartnerOre, balanceOre: owedToMeOre - owedByMeOre };
}

// Vem som är skyldig vem. email är null när partnerns adress inte finns kvar.
export function debtText(email, balanceOre) {
  if (balanceOre === 0) {
    return 'Ni är kvitt.';
  }
  const amount = formatSek(Math.abs(balanceOre));
  if (balanceOre > 0) {
    return `${email ?? 'Din tidigare partner'} är skyldig dig ${amount}.`;
  }
  return `Du är skyldig ${email ?? 'din tidigare partner'} ${amount}.`;
}
