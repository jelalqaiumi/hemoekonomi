import { findCategory } from './category.js';
import { swedishDay } from './dates.js';
import { ITEM_KIND_LABELS } from './item.js';

// Årets poster som rader till toCsv (ARKITEKTUR.md, "Etapp 6.3").

const HEADER = Object.freeze(['Månad', 'Datum', 'Slag', 'Kategori', 'Namn', 'Belopp', 'Återkommande', 'Räkning', 'Betald', 'Kommentar']);

const UNKNOWN_CATEGORY = 'Okänd kategori';

const yesNo = (value) => (value ? 'Ja' : 'Nej');

function paidText({ isBill, paidAt }) {
  if (!isBill) {
    return '';
  }
  return paidAt === null ? 'Nej' : swedishDay(paidAt);
}

// Bara en räkning har ett datum som användaren har angett: readMonth ger också andra
// återkommande poster ett dueDate.
function dateText({ occurredOn, isBill, dueDate }) {
  return occurredOn ?? (isBill ? dueDate : null) ?? '';
}

// months är [{ month, items }], med posterna ur readMonth.
export function itemsCsvRows(months, categories) {
  const rows = [HEADER.map((text) => ({ text }))];
  for (const { month, items } of months) {
    for (const item of items) {
      rows.push([
        { text: month },
        { text: dateText(item) },
        { text: ITEM_KIND_LABELS[item.kind] },
        { text: findCategory(categories, item.category)?.name ?? UNKNOWN_CATEGORY },
        { text: item.name },
        { amountOre: item.amountOre },
        { text: yesNo(item.recurring) },
        { text: yesNo(item.isBill) },
        { text: paidText(item) },
        { text: item.note ?? '' }
      ]);
    }
  }
  return rows;
}

export function itemsFileName(year) {
  return `hemochekonomi-poster-${year}.csv`;
}
