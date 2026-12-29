import { daysBetween, daysInMonth, firstDayOfMonth, parseIsoDate } from './dates.js';

// Kalendern (ARKITEKTUR.md, "Etapp 5: mål, avtal och kalender", 5.6).

const DAYS_PER_WEEK = 7;
const A_MONDAY = '2000-01-03';

// Månadens räkningar och återkommande utgifter, i samma ordning som items. Bara en
// räkning har ett datum som användaren har angett.
export function calendarItems(items) {
  return items
    .filter(({ kind, isBill, recurring }) => kind === 'expense' && (isBill || recurring))
    .map(({ id, name, category, amountOre, dueDate, isBill, interval, paidAt }) => ({
      id, name, category, amountOre, dueDate: isBill ? dueDate : null, isBill, interval, paid: paidAt !== null
    }));
}

// Veckorna med måndag först: sju datum i varje, null utanför månaden.
export function calendarGrid(month) {
  const firstDay = firstDayOfMonth(month);
  const { year, month: number } = parseIsoDate(firstDay);
  // Resten är negativ för en månad före ankaret.
  const weekday = ((daysBetween(A_MONDAY, firstDay) % DAYS_PER_WEEK) + DAYS_PER_WEEK) % DAYS_PER_WEEK;
  const cells = [
    ...Array(weekday).fill(null),
    ...Array.from({ length: daysInMonth(year, number) }, (unused, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
  ];
  while (cells.length % DAYS_PER_WEEK !== 0) {
    cells.push(null);
  }
  return Array.from({ length: cells.length / DAYS_PER_WEEK }, (unused, i) => cells.slice(i * DAYS_PER_WEEK, (i + 1) * DAYS_PER_WEEK));
}

// En tung månad kostar mer än 25 procent över snittet av månaderna. Bara heltal.
export function heavyMonths(months) {
  const sumOre = months.reduce((sum, { amountOre }) => sum + amountOre, 0);
  return months.filter(({ amountOre }) => 4 * months.length * amountOre > 5 * sumOre);
}
