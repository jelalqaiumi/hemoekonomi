import { calendarGrid, heavyMonths } from '/core/calendar.js';
import { findCategory } from '/core/category.js';
import { compareIsoDates, monthLabel, monthOfIsoDate, shiftMonth } from '/core/dates.js';
import { formatSek } from '/core/money.js';

// Vyn Kalender (ARKITEKTUR.md, "Etapp 5: mål, avtal och kalender"). Den är bara till
// för att läsa: ändringarna görs i månaden.

const EMPTY_TEXT = 'Inga räkningar ännu. Lägg till en räkning i månaden så visas den här.';
const NO_BILLS_TEXT = 'Inga räkningar i månaden.';
const MAKE_BILL_TEXT = 'Gör posten till en räkning för att få den i kalendern.';
const UNKNOWN_DAY_TEXT = 'Dagen är inte känd.';
const NO_HEAVY_TEXT = 'Ingen månad sticker ut.';

function element(id) {
  return document.querySelector(`#${id}`);
}

function textElement(tagName, className, text) {
  const node = document.createElement(tagName);
  node.className = className;
  node.textContent = text;
  return node;
}

function listRow(...cells) {
  const row = document.createElement('li');
  row.className = 'contract-row calendar-row';
  row.append(...cells);
  return row;
}

function dayCell(date, count, day) {
  const cell = document.createElement('td');
  if (date === null) {
    return cell;
  }
  cell.append(textElement('span', '', String(Number(date.slice(8)))));
  if (date === day) {
    cell.setAttribute('aria-current', 'date');
  }
  if (count > 0) {
    const badge = textElement('span', 'calendar-count', String(count));
    badge.setAttribute('aria-hidden', 'true');
    cell.append(badge, textElement('span', 'visually-hidden', count === 1 ? ', 1 räkning' : `, ${count} räkningar`));
  }
  return cell;
}

function statusText({ paid, dueDate }, day) {
  if (paid) {
    return 'Betald';
  }
  return compareIsoDates(dueDate, day) < 0 ? 'Förfallen' : null;
}

export function createCalendarView({ send, sessionExpired, epoch, today, generalText, categories, setCardAmount }) {
  // Ökas vid varje hämtning och när vyn töms: bara det senaste svaret skrivs.
  let latestRequest = 0;
  let shownMonth = null;

  // En räkning från en annan månad har inget datum i tabellen, så den står först i listan.
  const renderBills = (items, day) => {
    const isElsewhere = ({ dueDate }) => monthOfIsoDate(dueDate) !== shownMonth;
    const bills = items.filter(({ dueDate }) => dueDate !== null)
      .sort((a, b) => Number(isElsewhere(b)) - Number(isElsewhere(a)) || compareIsoDates(a.dueDate, b.dueDate));
    element('calendar-weeks').replaceChildren(...calendarGrid(shownMonth).map((week) => {
      const row = document.createElement('tr');
      row.append(...week.map((date) => dayCell(date, bills.filter(({ dueDate }) => dueDate === date).length, day)));
      return row;
    }));
    element('calendar-bills').replaceChildren(...bills.map((bill) => {
      const status = statusText(bill, day);
      return listRow(
        textElement('span', 'calendar-date', bill.dueDate),
        textElement('span', 'contract-text', bill.name),
        textElement('span', 'item-amount', formatSek(bill.amountOre)),
        ...(status === null ? [] : [textElement('p', 'calendar-status', status)])
      );
    }));
    element('calendar-bills-empty').textContent = bills.length === 0 ? NO_BILLS_TEXT : '';
  };

  const renderMonths = (months) => {
    const heavy = heavyMonths(months);
    element('calendar-months').replaceChildren(...months.map((row) => {
      const cells = [textElement('span', 'contract-text', monthLabel(row.month)), textElement('span', 'item-amount', formatSek(row.amountOre))];
      if (heavy.includes(row)) {
        cells.push(textElement('p', 'calendar-status', 'Tung månad'));
        if (row.irregular.length > 0) {
          cells.push(textElement('p', 'calendar-status', `Utöver det vanliga: ${row.irregular.join(', ')}.`));
        }
      }
      return listRow(...cells);
    }));
    element('calendar-months-note').textContent = heavy.length === 0 ? NO_HEAVY_TEXT : '';
  };

  const render = ({ items, months }, day) => {
    const isEmpty = items.length === 0 && months.every(({ amountOre }) => amountOre === 0);
    element('calendar-empty').textContent = isEmpty ? EMPTY_TEXT : '';
    element('calendar-empty').hidden = !isEmpty;
    element('calendar-content').hidden = isEmpty;
    setCardAmount(element('calendar-total'), formatSek(
      items.filter(({ interval }) => interval !== null).reduce((sum, { amountOre }) => sum + amountOre, 0)
    ));
    renderBills(items, day);
    const undated = items.filter(({ dueDate }) => dueDate === null);
    element('calendar-undated').hidden = undated.length === 0;
    // Bara en fast kostnad kan bli en återkommande räkning (checkBillRules).
    element('calendar-undated-list').replaceChildren(...undated.map(({ name, amountOre, category }) => listRow(
      textElement('span', 'contract-text', name),
      textElement('span', 'item-amount', formatSek(amountOre)),
      textElement('p', 'calendar-status', findCategory(categories(), category)?.type === 'fixed' ? MAKE_BILL_TEXT : UNKNOWN_DAY_TEXT)
    )));
    renderMonths(months);
  };

  const clear = () => {
    latestRequest += 1;
    shownMonth = null;
    for (const id of ['calendar-label', 'calendar-error', 'calendar-empty', 'calendar-total', 'calendar-bills-empty', 'calendar-months-note']) {
      element(id).textContent = '';
    }
    for (const id of ['calendar-empty', 'calendar-content', 'calendar-undated']) {
      element(id).hidden = true;
    }
    for (const id of ['calendar-weeks', 'calendar-bills', 'calendar-undated-list', 'calendar-months']) {
      element(id).replaceChildren();
    }
  };

  const open = async (month) => {
    clear();
    shownMonth = month;
    element('calendar-label').textContent = monthLabel(month);
    const request = latestRequest;
    const requestEpoch = epoch();
    let response = null;
    let body = {};
    try {
      response = await send(`/api/kalender/${month}`);
      body = (await response.json()) ?? {};
    } catch {
      // Ett avvisat anrop och en kropp som inte är JSON ger den allmänna texten nedan.
    }
    if (requestEpoch !== epoch() || request !== latestRequest) {
      return;
    }
    if (response !== null && sessionExpired(response)) {
      return;
    }
    if (response?.status !== 200 || !Array.isArray(body.items) || !Array.isArray(body.months)) {
      element('calendar-error').textContent = generalText(body);
      return;
    }
    render(body, today());
  };

  for (const [id, delta] of [['calendar-prev', -1], ['calendar-next', 1]]) {
    element(id).addEventListener('click', () => {
      void open(shiftMonth(shownMonth, delta));
    });
  }

  return { open, clear };
}
