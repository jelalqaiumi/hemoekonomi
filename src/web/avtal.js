import { STANDARD_CATEGORIES } from '/core/category.js';
import {
  SUBSCRIPTION_CATEGORIES,
  cancelText,
  isBound,
  isSubscription,
  needsUsageAnswer,
  priceChange,
  priceChangeText,
  remainingOre,
  sameQuarter,
  savedOre,
  subscriptionTotals,
  whatIfTotals
} from '/core/contract.js';
import { approxMonthlyText } from '/core/cost.js';
import { compareMonths, monthLabel, monthOfIsoDate } from '/core/dates.js';
import { INTERVAL_LABELS } from '/core/entry.js';
import { formatSek } from '/core/money.js';

// Vyn Avtal (ARKITEKTUR.md, "Etapp 5: mål, avtal och kalender"). Allt visas ur ett
// enda svar, så att delarna inte kan visa olika tal.

const PARTS = Object.freeze(['subscriptions', 'whatif', 'prices']);
const JSON_HEADERS = Object.freeze({ 'Content-Type': 'application/json' });
const QUESTION_TEXT = 'Har du använt den här?';
const USED_TEXT = 'Du har svarat att du använder den.';
const UNUSED_TEXT = 'Du använder den inte.';
const CANCELLED_TEXT = 'Den är redan uppsagd.';
const AFTER_BINDING_TEXT = ' Det gäller efter bindningstiden.';
const KINDS = Object.freeze(['income', 'expense', 'saving']);
const WHAT_IF_EMPTY_TEXT = 'Inga återkommande poster ännu. Lägg till en i månaden så kan du prova här.';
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
    `${isComing(price) ? `${COMING_PREFIX}${monthLabel(price.fromMonth).toLowerCase()}` : monthLabel(price.fromMonth)}: ${formatSek(price.amountOre)}, ${INTERVAL_LABELS[price.interval].toLowerCase()}`
  )));
  row.append(textElement('p', 'contract-text', hasChanged ? priceChangeText(name, priceChange(history, month)) : name), list);
  return row;
}

// Namnen på abonnemangens kategorier, som kontot kan ha döpt om.
function categoryNames(categories, lastWord) {
  const names = SUBSCRIPTION_CATEGORIES.map((key) => (
    (categories.find((category) => category.key === key) ?? STANDARD_CATEGORIES.find((category) => category.key === key)).name
  ));
  return `${names.slice(0, -1).join(', ')} ${lastWord} ${names.at(-1)}`;
}

function costText(contract, day) {
  const { amountOre, interval } = contract;
  return `${formatSek(remainingOre(contract, day, 12))} per år, ${approxMonthlyText(amountOre, interval) ?? `${formatSek(amountOre)}/mån`}`;
}

function endText(endMonth) {
  return `Slutar i ${monthLabel(endMonth).toLowerCase()}.`;
}

function unusedText(contract, day) {
  const saved = savedOre(contract, day);
  if (saved === 0) {
    return `${UNUSED_TEXT} ${CANCELLED_TEXT}`;
  }
  const text = `${UNUSED_TEXT} Säger du upp den sparar du ${formatSek(saved)} per år.`;
  return isBound(contract.bindingUntil, day) ? `${text}${AFTER_BINDING_TEXT}` : text;
}

export function createContractsView({
  send, sessionExpired, epoch, today, generalText, categories, badge, onLateError, userStep, onSingleClick, setCardAmount
}) {
  const actionButton = (text, onClick) => {
    const button = textElement('button', 'secondary', text);
    button.type = 'button';
    onSingleClick(button, onClick);
    return button;
  };

  // Ökas vid varje hämtning och när vyn töms: bara det senaste svaret skrivs.
  let latestRequest = 0;
  // Ökas när vyn öppnas eller töms, så att ett svar från förra öppningen inte skriver sitt fel.
  let opening = 0;
  let day = null;
  // Raderna där Ändra svaret visar frågan igen, och raderna vars svar sparas.
  const reopened = new Set();
  const saving = new Set();
  // Felet när ett svar inte sparades, per serie. Det står i raden tills den besvaras igen.
  const rowErrors = new Map();
  // Tänk om: posterna i det senaste svaret och de urkryssade. Kryssen sparas inte.
  let shown = [];
  const off = new Set();

  const showPart = (chosen) => {
    for (const part of PARTS) {
      element(`contracts-${part}`).hidden = part !== chosen;
      element(`contracts-show-${part}`).setAttribute('aria-pressed', String(part === chosen));
    }
  };

  const usageElements = (contract, row) => {
    const { seriesId, usage } = contract;
    const isAnswered = usage !== null && sameQuarter(usage.answeredOn, day);
    if (needsUsageAnswer(contract, day) || (isAnswered && reopened.has(seriesId))) {
      const answers = document.createElement('div');
      answers.className = 'contract-answers';
      answers.append(...[['Ja', true], ['Nej', false]].map(([text, used]) => {
        const button = actionButton(text, () => {
          void saveUsage(contract, used, row);
        });
        button.setAttribute('aria-label', `${text}, ${contract.name}`);
        button.disabled = saving.has(seriesId);
        return button;
      }));
      if (!rowErrors.has(seriesId)) {
        return [textElement('p', '', QUESTION_TEXT), answers];
      }
      const error = textElement('p', 'form-error', rowErrors.get(seriesId));
      error.setAttribute('role', 'alert');
      return [textElement('p', '', QUESTION_TEXT), answers, error];
    }
    if (!isAnswered) {
      return [];
    }
    const change = document.createElement('div');
    change.className = 'contract-answers';
    const changeButton = actionButton('Ändra svaret', () => {
      reopened.add(seriesId);
      fillSubscription(row, contract);
      row.querySelector('button').focus();
    });
    changeButton.setAttribute('aria-label', `Ändra svaret, ${contract.name}`);
    change.append(changeButton);
    return [textElement('p', '', usage.used ? USED_TEXT : unusedText(contract, day)), change];
  };

  const fillSubscription = (row, contract) => {
    row.replaceChildren(
      textElement('p', 'contract-text', contract.name),
      badge(contract.category),
      textElement('p', '', costText(contract, day)),
      ...(contract.endMonth === null ? [] : [textElement('p', '', endText(contract.endMonth))]),
      ...(savedOre(contract, day) === 0 ? [] : [textElement('p', '', cancelText(contract.bindingUntil, day))]),
      ...usageElements(contract, row)
    );
  };

  const renderSubscriptions = (contracts) => {
    const subscriptions = contracts.filter(isSubscription);
    const totals = subscriptionTotals(subscriptions, day);
    element('subscription-lead').textContent = `Återkommande utgifter i ${categoryNames(categories(), 'och')}.`;
    element('subscription-empty').textContent = subscriptions.length === 0
      ? `Inga abonnemang ännu. Lägg till en återkommande utgift i ${categoryNames(categories(), 'eller')} så visas den här.`
      : '';
    element('subscription-result').hidden = subscriptions.length === 0;
    setCardAmount(element('subscription-year'), formatSek(totals.yearOre));
    setCardAmount(element('subscription-month'), formatSek(totals.monthOre));
    element('subscription-list').replaceChildren(...subscriptions.map((contract) => {
      const row = document.createElement('li');
      row.className = 'contract-row';
      row.setAttribute('data-series', contract.seriesId);
      fillSubscription(row, contract);
      return row;
    }));
  };

  const renderWhatIfTotals = () => {
    const isChanged = shown.some(({ seriesId }) => off.has(seriesId));
    const totals = whatIfTotals(shown, off, day);
    for (const [id, amountOre, changeOre] of [
      ['month', totals.monthOre, totals.changeMonthOre],
      ['year', totals.yearOre, totals.changeYearOre],
      ['five', totals.fiveYearsOre, totals.changeFiveYearsOre]
    ]) {
      setCardAmount(element(`whatif-${id}`), formatSek(amountOre));
      element(`whatif-${id}-change`).textContent = isChanged ? `${changeOre > 0 ? '+' : ''}${formatSek(changeOre)} mot i dag` : '';
    }
    element('whatif-reset').disabled = !isChanged;
  };

  const whatIfRow = (contract) => {
    const row = document.createElement('li');
    row.className = 'contract-row whatif-row';
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !off.has(contract.seriesId);
    box.addEventListener('change', () => {
      if (box.checked) {
        off.delete(contract.seriesId);
      } else {
        off.add(contract.seriesId);
      }
      renderWhatIfTotals();
    });
    const text = document.createElement('span');
    text.append(textElement('span', 'contract-text', contract.name), textElement('span', '', costText(contract, day)), ...(contract.endMonth === null ? [] : [textElement('span', '', endText(contract.endMonth))]));
    label.append(box, text);
    row.append(label);
    return row;
  };

  const renderWhatIf = () => {
    element('whatif-empty').textContent = shown.length === 0 ? WHAT_IF_EMPTY_TEXT : '';
    element('whatif-result').hidden = shown.length === 0;
    for (const kind of KINDS) {
      const rows = shown.filter((contract) => contract.kind === kind);
      element(`whatif-${kind}`).hidden = rows.length === 0;
      element(`whatif-${kind}-list`).replaceChildren(...rows.map(whatIfRow));
    }
    renderWhatIfTotals();
  };

  const renderPrices = (contracts) => {
    const month = monthOfIsoDate(day);
    const changed = contracts.filter(({ history }) => history.length >= 2);
    element('price-list').replaceChildren(...changed.map((contract) => priceRow(contract, month)));
    element('price-empty').textContent = changed.length === 0 ? PRICE_EMPTY_TEXT : '';
  };

  const clear = () => {
    latestRequest += 1;
    opening += 1;
    reopened.clear();
    saving.clear();
    rowErrors.clear();
    off.clear();
    shown = [];
    for (const id of [
      'contracts-error', 'subscription-lead', 'subscription-empty', 'subscription-year', 'subscription-month', 'whatif-empty', 'price-empty',
      ...['month', 'year', 'five'].flatMap((card) => [`whatif-${card}`, `whatif-${card}-change`])
    ]) {
      element(id).textContent = '';
    }
    element('subscription-result').hidden = true;
    element('whatif-result').hidden = true;
    element('whatif-reset').disabled = true;
    for (const kind of KINDS) {
      element(`whatif-${kind}-list`).replaceChildren();
    }
    element('subscription-list').replaceChildren();
    element('price-list').replaceChildren();
    showPart(PARTS[0]);
  };

  // Ger 'superseded' när en nyare hämtning gäller: då har svaret inte skrivit något, och
  // inget annat får heller göra det.
  const load = async (beforeRender = () => {}) => {
    latestRequest += 1;
    const request = latestRequest;
    const requestEpoch = epoch();
    const requestDay = today();
    let response = null;
    let body = {};
    try {
      response = await send(`/api/avtal/${requestDay}`);
      body = (await response.json()) ?? {};
    } catch {
      // Ett avvisat anrop och en kropp som inte är JSON ger den allmänna texten nedan.
    }
    if (requestEpoch !== epoch() || request !== latestRequest) {
      return 'superseded';
    }
    if (response !== null && sessionExpired(response)) {
      return 'superseded';
    }
    if (response?.status !== 200 || !Array.isArray(body.contracts)) {
      element('contracts-error').textContent = generalText(body);
      return 'failed';
    }
    day = requestDay;
    beforeRender();
    element('contracts-error').textContent = '';
    renderSubscriptions(body.contracts);
    shown = body.contracts;
    renderWhatIf();
    renderPrices(body.contracts);
    return 'written';
  };

  const rowFor = (seriesId) => [...element('subscription-list').children].find((row) => row.getAttribute('data-series') === seriesId);

  // Raderna ur det senaste svaret, med knapparna på igen. En rad användaren har gått
  // till ritas inte om.
  const refillSubscriptions = (answeredId) => {
    for (const contract of shown.filter(isSubscription)) {
      const row = rowFor(contract.seriesId);
      if (contract.seriesId === answeredId || !row.contains(document.activeElement)) {
        fillSubscription(row, contract);
      }
    }
  };

  // Sant när fokus får flyttas till raden: användaren har inte gjort något sedan svaret skickades.
  const isFocusFree = (seriesId, sentStep) => {
    if (sentStep !== userStep()) {
      return false;
    }
    const focused = document.activeElement;
    return focused === null || focused === document.body || (rowFor(seriesId)?.contains(focused) ?? false);
  };

  const saveUsage = async (contract, used, clickedRow) => {
    const { seriesId } = contract;
    const saveEpoch = epoch();
    const saveOpening = opening;
    const sentStep = userStep();
    saving.add(seriesId);
    rowErrors.delete(seriesId);
    fillSubscription(clickedRow, contract);
    let response = null;
    let body = {};
    try {
      response = await send(`/api/avtal/${encodeURIComponent(seriesId)}/anvandning`, {
        method: 'PUT',
        headers: JSON_HEADERS,
        body: JSON.stringify({ used, today: today() })
      });
      body = response.status === 204 ? {} : (await response.json()) ?? {};
    } catch {
      // Ett avvisat anrop och en kropp som inte är JSON ger den allmänna texten nedan.
    }
    if (saveEpoch !== epoch()) {
      return;
    }
    if (response !== null && sessionExpired(response)) {
      return;
    }
    if (response?.status !== 204 && element('contracts-view').hidden) {
      saving.delete(seriesId);
      onLateError(`Svaret för ${contract.name} sparades inte: ${generalText(body)}`);
      return;
    }
    if (saveOpening !== opening) {
      // Vyn har öppnats på nytt under tiden och kan ha hämtat före svaret.
      if (response?.status === 204) {
        void load();
        return;
      }
      // Ett nyare svar på samma rad har sin egen text.
      if (!saving.has(seriesId)) {
        reopened.add(seriesId);
        rowErrors.set(seriesId, generalText(body));
        refillSubscriptions(seriesId);
      }
      return;
    }
    saving.delete(seriesId);
    let movesFocus = isFocusFree(seriesId, sentStep);
    if (response?.status === 204) {
      reopened.delete(seriesId);
    } else {
      rowErrors.set(seriesId, generalText(body));
    }
    if (response?.status === 204 || response?.status === 404) {
      const outcome = await load(() => {
        movesFocus = isFocusFree(seriesId, sentStep);
      });
      if (outcome === 'superseded' || saveEpoch !== epoch() || saveOpening !== opening) {
        return;
      }
      if (outcome === 'failed') {
        refillSubscriptions(seriesId);
      }
    } else {
      refillSubscriptions(seriesId);
    }
    if (movesFocus) {
      rowFor(seriesId)?.querySelector('button')?.focus();
    }
  };

  for (const part of PARTS) {
    element(`contracts-show-${part}`).addEventListener('click', () => {
      showPart(part);
    });
  }

  // Knappen stängs av av sitt eget klick, så fokus går till den första rutan.
  element('whatif-reset').addEventListener('click', () => {
    off.clear();
    renderWhatIf();
    element('whatif-result').querySelector('input').focus();
  });

  return {
    open() {
      clear();
      return load();
    },
    clear
  };
}
