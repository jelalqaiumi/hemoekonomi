import { monthName } from './dates.js';
import { formatSek } from './money.js';

// Texten i mejlen med påminnelser och månadsrapport (ARKITEKTUR.md, "Etapp 5.7", "Mejlen").

export const MAIL_MAX_ROWS = 20;

function billRow({ name, amountOre, dueDate }) {
  return `${name}: ${formatSek(amountOre)}, förfaller ${dueDate}`;
}

function bindingRow({ name, bindingUntil }) {
  return `${name}: bindningstiden går ut ${bindingUntil}`;
}

function footer(subject, { baseUrl, unsubscribeKey }) {
  return [
    `Öppna appen: ${baseUrl}/app`,
    '',
    `Du får mejlet eftersom du har slagit på ${subject}. Stäng av alla sådana mejl: ${baseUrl}/app#avregistrera=${unsubscribeKey}`
  ];
}

// bills står i den ordning de kommer, bindings sorteras på datum.
export function reminderText({ bills, bindings, baseUrl, unsubscribeKey }) {
  const byDate = bindings.toSorted((a, b) => (a.bindingUntil < b.bindingUntil ? -1 : a.bindingUntil > b.bindingUntil ? 1 : 0));
  const rows = [...bills.map(billRow), ...byDate.map(bindingRow)];
  const rest = rows.length - MAIL_MAX_ROWS;
  return [
    'Det här närmar sig:',
    '',
    ...rows.slice(0, MAIL_MAX_ROWS),
    ...(rest > 0 ? [`Och ${rest} till i appen.`] : []),
    '',
    ...footer('påminnelser', { baseUrl, unsubscribeKey })
  ].join('\n');
}

export function isEmptyMonth({ incomeOre, expenseOre, savingOre }) {
  return incomeOre === 0 && expenseOre === 0 && savingOre === 0;
}

function leftSentence(month, leftOre) {
  if (leftOre === 0) {
    return `I ${monthName(month)} gick det jämnt ut.`;
  }
  return leftOre > 0
    ? `I ${monthName(month)} blev ${formatSek(leftOre)} över.`
    : `I ${monthName(month)} fattades ${formatSek(Math.abs(leftOre))}.`;
}

function comparisonSentence(differenceOre, earlierMonth) {
  if (differenceOre === 0) {
    return `Det är lika mycket som i ${monthName(earlierMonth)}.`;
  }
  return `Det är ${formatSek(Math.abs(differenceOre))} ${differenceOre > 0 ? 'mer' : 'mindre'} än i ${monthName(earlierMonth)}.`;
}

// earlierTotals är summorna för earlierMonth, månaden före month.
export function reportText({ month, totals, earlierMonth, earlierTotals, baseUrl, unsubscribeKey }) {
  const sentences = [leftSentence(month, totals.leftOre)];
  if (!isEmptyMonth(earlierTotals)) {
    sentences.push(comparisonSentence(totals.leftOre - earlierTotals.leftOre, earlierMonth));
  }
  return [
    sentences.join(' '),
    '',
    `Inkomster: ${formatSek(totals.incomeOre)}`,
    `Utgifter: ${formatSek(totals.expenseOre)}`,
    `Sparande: ${formatSek(totals.savingOre)}`,
    '',
    ...footer('månadsrapporten', { baseUrl, unsubscribeKey })
  ].join('\n');
}
