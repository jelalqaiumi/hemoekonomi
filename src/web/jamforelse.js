import { compareCosts, householdSize } from '/core/comparison.js';
import { monthOfIsoDate, shiftMonth } from '/core/dates.js';
import { formatSek } from '/core/money.js';

// Kortet med Konsumentverkets beräkningar i Översikt (ARKITEKTUR.md, "Etapp 6.5").
// Hushållet finns bara här i minnet och skickas aldrig. Talen laddas först när kortet
// öppnas, så att de aldrig hämtas så länge jämförelsen är avstängd.

const MONTHS = 3;
const CHOOSE_TEXT = 'Välj vilka som bor i hushållet.';
const NO_EXPENSES_TEXT = 'Det finns inga utgifter att jämföra de senaste tre månaderna.';

function element(id) {
  return document.querySelector(`#${id}`);
}

function textElement(tagName, text) {
  const node = document.createElement(tagName);
  node.textContent = text;
  return node;
}

// Under 640 px står etiketten intill värdet i stället för i kolumnens rubrik.
function valueCell(label, text) {
  const cell = textElement('td', text);
  cell.setAttribute('role', 'cell');
  cell.setAttribute('data-label', label);
  return cell;
}

function differenceText({ yoursOre, theirsOre, differenceOre }) {
  if (theirsOre === null) {
    return '';
  }
  if (yoursOre === 0) {
    return 'Inget inlagt';
  }
  if (differenceOre === 0) {
    return 'Lika';
  }
  return `${formatSek(Math.abs(differenceOre))} ${differenceOre > 0 ? 'mer' : 'mindre'}`;
}

export function createComparison({ visible, send, sessionExpired, today, generalText }) {
  // Ökas vid varje hämtning och när kortet töms, också vid ett kontobyte: bara det senaste
  // svaret skrivs.
  let latestRequest = 0;
  let report = null;
  // CONSUMER_COSTS, när de är laddade.
  let costs = null;
  const household = {};

  const showResult = (rows) => {
    element('comparison-result').hidden = rows.length === 0;
    element('comparison-young').hidden = rows.every(({ theirsOre }) => theirsOre !== null);
    element('comparison-rows').replaceChildren(...rows.map((row) => {
      const line = document.createElement('tr');
      const name = textElement('th', row.label);
      name.setAttribute('scope', 'row');
      name.setAttribute('role', 'rowheader');
      line.setAttribute('role', 'row');
      line.append(
        name,
        valueCell('Ditt snitt', formatSek(row.yoursOre)),
        valueCell('Konsumentverket', row.theirsOre === null ? 'Jämförs inte' : formatSek(row.theirsOre)),
        valueCell('Skillnad', differenceText(row))
      );
      return line;
    }));
  };

  const render = () => {
    let message = '';
    let rows = [];
    if (report !== null) {
      const size = householdSize(household);
      const isEmpty = !report.rows.some(({ kind, perMonthOre }) => kind === 'expense' && perMonthOre.some((ore) => ore > 0));
      if (isEmpty) {
        message = NO_EXPENSES_TEXT;
      } else if (size === 0) {
        message = CHOOSE_TEXT;
      } else if (size > costs.maxHousehold) {
        message = `Beräkningarna finns för högst ${costs.maxHousehold} personer.`;
      } else {
        rows = compareCosts(report.rows, report.months, household, costs);
      }
    }
    element('comparison-message').textContent = message;
    showResult(rows);
  };

  const showPeople = () => {
    element('comparison-people').replaceChildren(...costs.people.map(({ key, label }) => {
      const field = document.createElement('label');
      const select = document.createElement('select');
      for (let count = 0; count <= costs.maxHousehold; count += 1) {
        const option = textElement('option', String(count));
        option.value = String(count);
        select.append(option);
      }
      select.value = String(household[key] ?? 0);
      select.addEventListener('change', () => {
        household[key] = Number(select.value);
        render();
      });
      field.className = 'field';
      field.append(textElement('span', label), select);
      return field;
    }));
  };

  const showSource = () => {
    const { year, source, page, url, checked } = costs;
    const thisYear = Number(today().slice(0, 4));
    element('comparison-lead').textContent = `Beräkningarna gäller ${year} och ett hushåll i lägenhet. De är uppskattningar, inte ett facit. Boende, transporter, vård och restaurangbesök ingår inte.`;
    element('comparison-year').textContent = year < thisYear ? `Siffrorna för ${thisYear} är inte inlagda ännu.` : '';
    element('comparison-source').textContent = `Källa: ${source}, ${page}, hämtad ${checked}.`;
    element('comparison-source').setAttribute('href', url);
  };

  const clear = () => {
    latestRequest += 1;
    report = null;
    for (const key of Object.keys(household)) {
      delete household[key];
    }
    element('comparison-card').hidden = true;
    element('comparison-people').replaceChildren();
    element('comparison-error').textContent = '';
    element('comparison-retry').hidden = true;
    render();
  };

  const load = async () => {
    latestRequest += 1;
    const request = latestRequest;
    report = null;
    element('comparison-error').textContent = '';
    element('comparison-retry').hidden = true;
    render();
    let response = null;
    let body = {};
    try {
      if (costs === null) {
        ({ CONSUMER_COSTS: costs } = await import('/core/consumer-costs.js'));
      }
      if (request !== latestRequest) {
        return;
      }
      showSource();
      showPeople();
      response = await send(`/api/rapport/${shiftMonth(monthOfIsoDate(today()), -1)}/${MONTHS}`);
      body = (await response.json()) ?? {};
    } catch {
      // Talen som inte går att ladda, ett avvisat anrop och en kropp som inte är JSON ger den allmänna texten nedan.
    }
    if (request !== latestRequest || (response !== null && sessionExpired(response))) {
      return;
    }
    if (response?.status !== 200 || !Array.isArray(body.rows) || !Array.isArray(body.months)) {
      element('comparison-error').textContent = generalText(body);
      element('comparison-retry').hidden = false;
      return;
    }
    report = body;
    render();
  };

  const open = () => {
    if (!visible) {
      return;
    }
    element('comparison-card').hidden = false;
    void load();
  };

  element('comparison-retry').addEventListener('click', () => {
    void load();
  });

  return { open, clear };
}
