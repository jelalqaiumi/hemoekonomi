import { priceChange, priceChangeText } from '/core/contract.js';
import { compareMonths, monthLabel, monthOfIsoDate } from '/core/dates.js';
import { INTERVAL_LABELS } from '/core/entry.js';
import { formatSek } from '/core/money.js';

// Vyn Avtal (ARKITEKTUR.md, "Etapp 5: mål, avtal och kalender"). Allt visas ur ett
// enda svar, så att delarna inte kan visa olika tal.

const PRICE_EMPTY_TEXT = 'Inga prisändringar ännu. När du ändrar beloppet på en återkommande post från och med en viss månad sparas det gamla här.';
const COMING_PREFIX = 'Kommande, ';

function element(id) {
  return document.querySelector(`#${id}`);
}

function textElement(tagName, className, text) {
  const node = document.createElement(tagName);
  node.className = className;
  node.textContent = text;
  return node;
}

function priceRow({ name, history }, month) {
  const row = document.createElement('li');
  row.className = 'contract-row';
  const isComing = ({ fromMonth }) => compareMonths(fromMonth, month) > 0;
  const hasChanged = history.filter((price) => !isComing(price)).length >= 2;
  const list = document.createElement('ul');
  list.className = 'price-history';
  list.append(...history.map((price) => textElement(
    'li',
    '',
    `${isComing(price) ? COMING_PREFIX : ''}${monthLabel(price.fromMonth)}: ${formatSek(price.amountOre)}, ${INTERVAL_LABELS[price.interval].toLowerCase()}`
  )));
  row.append(textElement('p', 'contract-text', hasChanged ? priceChangeText(name, priceChange(history, month)) : name), list);
  return row;
}

export function createContractsView({ send, sessionExpired, epoch, today, generalText }) {
  // Ökas vid varje hämtning och när vyn töms: bara det senaste svaret skrivs.
  let latestRequest = 0;

  const renderPrices = (contracts, month) => {
    const changed = contracts.filter(({ history }) => history.length >= 2);
    element('price-list').replaceChildren(...changed.map((contract) => priceRow(contract, month)));
    element('price-empty').textContent = changed.length === 0 ? PRICE_EMPTY_TEXT : '';
  };

  const clear = () => {
    latestRequest += 1;
    element('contracts-error').textContent = '';
    element('price-list').replaceChildren();
    element('price-empty').textContent = '';
  };

  const load = async () => {
    latestRequest += 1;
    const request = latestRequest;
    const requestEpoch = epoch();
    const day = today();
    let response = null;
    let body = {};
    try {
      response = await send(`/api/avtal/${day}`);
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
    if (response?.status !== 200 || !Array.isArray(body.contracts)) {
      element('contracts-error').textContent = generalText(body);
      return;
    }
    renderPrices(body.contracts, monthOfIsoDate(day));
  };

  return {
    open() {
      clear();
      return load();
    },
    clear
  };
}
