import { bufferPlan, expenseAverage, isExpenseMonths, validateBufferDraft } from '/core/buffer.js';
import {
  PARTIAL_DATE_TEXT,
  durationText,
  growthLines,
  growthPlan,
  loanCalculation,
  savingAddedText,
  savingBudgetDraft,
  savingPeriodText,
  savingPlan,
  validateGrowthDraft,
  validateLoanCalcDraft,
  validateSavingDraft
} from '/core/calc.js';
import { carCost, validateCarDraft } from '/core/car.js';
import { monthOfIsoDate } from '/core/dates.js';
import { comparisonText, electricityCost, electricityText, validateElectricityDraft } from '/core/electricity.js';
import {
  CURRENCIES,
  RATE_OLD_TEXT,
  checkCurrencyAmount,
  conversionText,
  isExchangeRate,
  isOldRate,
  rateText
} from '/core/exchange.js';
import { formatSek } from '/core/money.js';

// Vyn Räkna (ARKITEKTUR.md, del 16 A, "Vyn (paket 4)"). Kalkylatorerna för ränta på
// ränta, lån och valuta behöver varken inloggning eller något ur app.js, så att de
// kan användas på öppna sidor. createCalcView lägger till det som hör till kontot.

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const MONTHS_PER_YEAR = 12;
const CHART_TITLE = 'Insatt belopp och totalt värde per år';
const MONTHLY_LABEL_TERM = 'Kostnad per månad';
const MONTHLY_LABEL_AMORTIZATION = 'Kostnad första månaden';
const GOAL_REACHED = 'Du har redan sparat så mycket som målet.';
const RATES_LOADING = 'Hämtar valutakurserna.';
const RATES_MISSING = 'Det gick inte att hämta valutakurserna just nu. Försök igen om en stund.';
const RATES_PATH = '/api/valutakurser';
const OVERVIEW_PATH = '/api/oversikt/';
const EXPENSES_LOADING = 'Hämtar dina utgifter.';
const EXPENSES_MISSING = 'Lägg in dina utgifter i månaden först, så räknar vi ut bufferten här.';
const FIX_FIELD = 'Rätta fältet som är markerat ovan.';

// Webbläsaren ger år som 0002 medan årtalet skrivs i datumfältet.
const FIRST_YEAR_WITH_ERROR = 1970;
const UNFINISHED_NUMBER = /[.,]\s*$/;

// Så börjar texten ur calc.js för en amortering som är för låg.
const AMORTIZATION_TOO_LOW = 'Då tar lånet mer än ';

export function element(id) {
  return document.querySelector(`#${id}`);
}

function svgElement(name, attributes) {
  const node = document.createElementNS(SVG_NAMESPACE, name);
  for (const [attribute, value] of Object.entries(attributes)) {
    node.setAttribute(attribute, value);
  }
  return node;
}

async function readJson(response) {
  try {
    return (await response.json()) ?? {};
  } catch {
    return {};
  }
}

export function tableRow(texts) {
  const row = document.createElement('tr');
  for (const text of texts) {
    const cell = document.createElement('td');
    cell.textContent = text;
    row.append(cell);
  }
  return row;
}

// Ett formulär som räknar om vid varje ändring. fields är textfälten i utkastet och
// deras id:n, selects väljarna, som inte har någon felrad. update får utkastet och
// svarar med felen. Ett fel med showBlank visas också vid ett tomt fält. onChange får
// fältet som lämnades.
export function liveForm(formId, { fields, selects = {}, onChange = () => {} }, update) {
  const form = element(formId);
  // Elementet som skrivs i just nu. Slutar dess värde på komma eller punkt är talet
  // inte färdigt: tecknet räknas inte, och fältet får inget fel förrän vid change.
  let typing = null;

  const showErrors = (draft, errors, unfinished) => {
    for (const [field, id] of Object.entries(fields)) {
      const error = errors.find((candidate) => candidate.field === field);
      const visible = error !== undefined && field !== unfinished &&
        (error.showBlank === true || draft[field].trim() !== '');
      element(`${id}-error`).textContent = visible ? error.message : '';
    }
  };

  const recalculate = () => {
    const draft = {};
    let unfinished = null;
    for (const [field, id] of Object.entries({ ...fields, ...selects })) {
      const input = element(id);
      draft[field] = input.value;
      if (input === typing && UNFINISHED_NUMBER.test(input.value)) {
        draft[field] = input.value.replace(UNFINISHED_NUMBER, '');
        unfinished = field;
      }
    }
    showErrors(draft, update(draft), unfinished);
  };

  form.addEventListener('input', (event) => {
    typing = event.target;
    recalculate();
  });
  form.addEventListener('change', (event) => {
    typing = null;
    onChange(event.target);
    recalculate();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
  });

  return {
    form,
    recalculate,
    clear() {
      typing = null;
      form.reset();
      showErrors({}, [], null);
    }
  };
}

// Resultatrutan och tomtexten: precis en av dem syns. Tabellen år för år, som bara
// två av kalkylatorerna har, syns med resultatet.
export function showResult(part, visible) {
  element(`calc-${part}-result`).hidden = !visible;
  element(`calc-${part}-empty`).hidden = visible;
  const details = element(`calc-${part}-details`);
  if (details !== null) {
    details.hidden = !visible;
  }
}

export function setTexts(texts) {
  for (const [id, text] of Object.entries(texts)) {
    element(id).textContent = text;
  }
}

export function createGrowthCalculator() {
  const clearResult = () => {
    showResult('growth', false);
    setTexts({ 'calc-growth-final': '', 'calc-growth-paid': '', 'calc-growth-return': '', 'calc-growth-end': '' });
    element('calc-growth-chart').replaceChildren();
    element('calc-growth-rows').replaceChildren();
  };

  const chart = (points) => {
    const svg = svgElement('svg', { viewBox: '0 0 120 60', role: 'img', class: 'calc-lines' });
    const title = svgElement('title', {});
    title.textContent = CHART_TITLE;
    const lines = growthLines(points);
    svg.append(
      title,
      svgElement('polyline', { class: 'calc-line-paid', points: lines.paid }),
      svgElement('polyline', { class: 'calc-line-value', points: lines.value })
    );
    return svg;
  };

  const live = liveForm('calc-growth-form', {
    fields: {
      startSek: 'calc-growth-start',
      monthlySek: 'calc-growth-monthly',
      ratePercent: 'calc-growth-rate',
      years: 'calc-growth-years'
    }
  }, (draft) => {
    const result = validateGrowthDraft(draft);
    if (!result.ok) {
      clearResult();
      // Fattas bara ett belopp behöver användaren få veta det, också när fältet är tomt.
      const [first] = result.errors;
      return result.errors.length === 1 && first.field === 'monthlySek' ? [{ ...first, showBlank: true }] : result.errors;
    }
    const plan = growthPlan(result.value);
    setTexts({
      'calc-growth-final': formatSek(plan.finalOre),
      'calc-growth-paid': formatSek(plan.paidOre),
      'calc-growth-return': formatSek(plan.returnOre),
      'calc-growth-end': `Om ${durationText(MONTHS_PER_YEAR * result.value.years)}`
    });
    element('calc-growth-chart').replaceChildren(chart(plan.points));
    // Punkten för år 0 är startbeloppet, som står i fältet.
    element('calc-growth-rows').replaceChildren(...plan.points.slice(1).map((point) => tableRow([
      String(point.year),
      formatSek(point.paidOre),
      formatSek(point.valueOre - point.paidOre),
      formatSek(point.valueOre)
    ])));
    showResult('growth', true);
    return [];
  });

  return {
    clear() {
      live.clear();
      clearResult();
    }
  };
}

export function createLoanCalculator() {
  const modeField = element('calc-loan-mode');
  const amortizationField = element('calc-loan-amortization');
  let hasLeftAmortization = false;

  const showMode = () => {
    const isAmortization = modeField.value === 'amortization';
    element('calc-loan-months-field').hidden = isAmortization;
    element('calc-loan-amortization-field').hidden = !isAmortization;
    element('calc-loan-monthly-label').textContent = isAmortization ? MONTHLY_LABEL_AMORTIZATION : MONTHLY_LABEL_TERM;
  };

  const clearResult = () => {
    showResult('loan', false);
    setTexts({
      'calc-loan-monthly': '',
      'calc-loan-interest': '',
      'calc-loan-amortized': '',
      'calc-loan-last': '',
      'calc-loan-total-interest': '',
      'calc-loan-time': ''
    });
    element('calc-loan-rows').replaceChildren();
  };

  const live = liveForm('calc-loan-form', {
    fields: {
      loanSek: 'calc-loan-amount',
      ratePercent: 'calc-loan-rate',
      months: 'calc-loan-months',
      amortizationSek: 'calc-loan-amortization'
    },
    selects: { mode: 'calc-loan-mode' },
    onChange(field) {
      hasLeftAmortization ||= field === amortizationField;
    }
  }, (draft) => {
    showMode();
    const result = validateLoanCalcDraft(draft);
    if (!result.ok) {
      clearResult();
      // De första siffrorna i 5000 är alltid för låga: beskedet väntar tills fältet har lämnats.
      return result.errors.filter(({ message }) => hasLeftAmortization || !message.startsWith(AMORTIZATION_TOO_LOW));
    }
    const plan = loanCalculation(result.value);
    setTexts({
      'calc-loan-monthly': formatSek(plan.firstPaymentOre),
      'calc-loan-interest': formatSek(plan.firstInterestOre),
      'calc-loan-amortized': formatSek(plan.firstAmortizationOre),
      'calc-loan-last': plan.lastPaymentOre === plan.firstPaymentOre
        ? ''
        : `Sista månaden är kostnaden ${formatSek(plan.lastPaymentOre)}.`,
      'calc-loan-total-interest': formatSek(plan.totalInterestOre),
      'calc-loan-time': durationText(plan.months)
    });
    element('calc-loan-rows').replaceChildren(...plan.years.map((year) => tableRow([
      String(year.year),
      formatSek(year.paymentOre),
      formatSek(year.interestOre),
      formatSek(year.amortizationOre),
      formatSek(year.balanceOre)
    ])));
    showResult('loan', true);
    return [];
  });

  return {
    clear() {
      hasLeftAmortization = false;
      live.clear();
      modeField.value = 'term';
      showMode();
      clearResult();
    }
  };
}

// today ger dagens datum. epoch ökas av den som byter konto: ett svar från före en
// ökning skrivs inte. En öppen sida har inget konto och utelämnar den. onRates får
// kurserna när de har hämtats.
export function createCurrencyCalculator({ today, epoch = () => 0, onRates = () => {} }) {
  const codeField = element('calc-currency-code');
  const directionField = element('calc-currency-direction');
  let rates = [];
  let pending = 0;
  let failed = false;

  const chosenRate = () => rates.find((rate) => rate.currency === codeField.value);

  const clearResult = () => {
    showResult('currency', false);
    element('calc-currency-value').textContent = '';
  };

  const noteText = () => {
    const rate = chosenRate();
    if (rate !== undefined) {
      return isOldRate(rate.date, today()) ? RATE_OLD_TEXT : '';
    }
    if (pending > 0) {
      return RATES_LOADING;
    }
    return failed ? RATES_MISSING : '';
  };

  const showRate = () => {
    const rate = chosenRate();
    element('calc-currency-rate').textContent = rate === undefined ? '' : rateText(rate);
    element('calc-currency-note').textContent = noteText();
  };

  const live = liveForm('calc-currency-form', {
    fields: { amount: 'calc-currency-amount' },
    selects: { direction: 'calc-currency-direction', currency: 'calc-currency-code' }
  }, (draft) => {
    showRate();
    const amount = checkCurrencyAmount(draft.amount);
    const rate = chosenRate();
    if (amount.message !== undefined || rate === undefined) {
      clearResult();
    } else {
      element('calc-currency-value').textContent = conversionText(amount.value, rate, draft.direction);
      showResult('currency', true);
    }
    return amount.message === undefined ? [] : [{ field: 'amount', message: amount.message }];
  });

  const setRates = (list) => {
    const chosen = codeField.value;
    rates = list;
    codeField.replaceChildren(...rates.map(({ currency }) => {
      const option = document.createElement('option');
      option.value = currency;
      option.textContent = `${currency} \u2013 ${CURRENCIES.find(({ code }) => code === currency).name}`;
      return option;
    }));
    codeField.value = rates.some(({ currency }) => currency === chosen) ? chosen : (rates[0]?.currency ?? '');
  };

  return {
    async load() {
      const loadEpoch = epoch();
      pending += 1;
      showRate();
      let response = null;
      try {
        response = await fetch(RATES_PATH);
      } catch {
        // Noteras; skrivs först efter kontrollen av kontot nedan.
      }
      const body = response === null ? {} : await readJson(response);
      if (loadEpoch !== epoch()) {
        return;
      }
      pending -= 1;
      const list = response?.status === 200 && Array.isArray(body.rates) ? body.rates.filter(isExchangeRate) : [];
      failed = list.length === 0;
      if (list.length > 0) {
        setRates(list);
        onRates(list);
      }
      live.recalculate();
    },
    clear() {
      live.clear();
      directionField.value = 'from-sek';
      setRates([]);
      pending = 0;
      failed = false;
      clearResult();
      showRate();
    }
  };
}

// Texten där resultatet ska stå: emptyText, eller det enda som fattas när någon har börjat
// fylla i. Ett fel som inte hör till ett enda fält, till exempel cost, räknas som något
// som fattas. Ett ifyllt fält med fel har sin egen text, och då hjälper det inte att fylla i mer.
// ownTexts begränsar vilka fält som visar sitt fel här; de andra ger emptyText.
export function missingText(draft, errors, emptyText, ownTexts = null) {
  const isBlank = (value) => value === undefined || value.trim() === '';
  if (errors.some(({ field }) => !isBlank(draft[field]))) {
    return FIX_FIELD;
  }
  const [first] = errors;
  const isOnlyMissing = errors.length === 1 && !Object.values(draft).every(isBlank) &&
    (ownTexts === null || ownTexts.includes(first.field));
  return isOnlyMissing ? first.message : emptyText;
}

export function createElectricityCalculator() {
  const rows = element('calc-electricity-rows');
  const emptyText = element('calc-electricity-empty').textContent;

  liveForm('calc-electricity-form', {
    fields: {
      usageKwh: 'calc-electricity-usage',
      fixedPrice: 'calc-electricity-fixed-price',
      fixedFeeSek: 'calc-electricity-fixed-fee',
      variablePrice: 'calc-electricity-variable-price',
      variableFeeSek: 'calc-electricity-variable-fee'
    }
  }, (draft) => {
    const result = validateElectricityDraft(draft);
    if (!result.ok) {
      showResult('electricity', false);
      rows.replaceChildren();
      setTexts({
        'calc-electricity-comparison': '',
        'calc-electricity-empty': missingText(draft, result.errors, emptyText)
      });
      return result.errors;
    }
    const costs = electricityCost(result.value);
    const contracts = [['Fast avtal', costs.fixed], ['Rörligt avtal', costs.variable]].filter(([, cost]) => cost !== null);
    rows.replaceChildren(...contracts.map(([name, cost]) => {
      const row = document.createElement('li');
      row.textContent = electricityText(name, cost);
      return row;
    }));
    setTexts({ 'calc-electricity-comparison': comparisonText(costs) });
    showResult('electricity', true);
    return [];
  });
}

export function createCarCalculator() {
  const rows = element('calc-car-rows');
  const emptyText = element('calc-car-empty').textContent;

  liveForm('calc-car-form', {
    fields: {
      mil: 'calc-car-mil',
      consumption: 'calc-car-consumption',
      fuelPrice: 'calc-car-fuel-price',
      insuranceSek: 'calc-car-insurance',
      interestSek: 'calc-car-interest',
      taxSek: 'calc-car-tax',
      depreciationSek: 'calc-car-depreciation',
      otherSek: 'calc-car-other'
    }
  }, (draft) => {
    const result = validateCarDraft(draft);
    if (!result.ok) {
      showResult('car', false);
      rows.replaceChildren();
      setTexts({
        'calc-car-per-mil': '',
        'calc-car-month': '',
        'calc-car-year': '',
        'calc-car-empty': missingText(draft, result.errors, emptyText)
      });
      return result.errors;
    }
    const cost = carCost(result.value);
    setTexts({
      'calc-car-per-mil': formatSek(cost.perMilOre),
      'calc-car-month': formatSek(cost.monthOre),
      'calc-car-year': formatSek(cost.yearOre)
    });
    rows.replaceChildren(...cost.parts.map(({ label, ore }) => tableRow([label, formatSek(ore)])));
    showResult('car', true);
    return [];
  });
}

function createGoalCalculator({ generalText, sessionExpired, send, epoch, today, onAdded }) {
  const budgetForm = element('calc-goal-budget-form');
  const nameField = element('calc-goal-name');
  const submitButton = element('calc-goal-submit');
  // added: posten är tillagd och inget fält har ändrats sedan den skickades.
  // saveId: id:t för sparningen, som behålls så länge det är okänt om den gick igenom.
  const state = { plan: null, pending: false, changed: false, added: false, saveId: null };

  const isBlocked = () => state.plan === null || state.plan.perMonthOre < 1 || state.pending || state.added;

  const showButton = () => {
    submitButton.disabled = isBlocked();
  };

  const showMessages = ({ name = '', error = '', done = '' }) => {
    setTexts({ 'calc-goal-name-error': name, 'calc-goal-budget-error': error, 'calc-goal-budget-done': done });
  };

  const clearResult = () => {
    showResult('goal', false);
    setTexts({ 'calc-goal-monthly': '', 'calc-goal-period': '' });
  };

  const live = liveForm('calc-goal-form', {
    fields: { targetSek: 'calc-goal-target', targetDate: 'calc-goal-date', startSek: 'calc-goal-start' }
  }, (draft) => {
    const result = validateSavingDraft(draft, today());
    state.plan = result.ok ? savingPlan(result.value) : null;
    showButton();
    const dateField = element('calc-goal-date');
    if (dateField.validity?.badInput === true && document.activeElement !== dateField) {
      clearResult();
      return [...result.errors.filter(({ field }) => field !== 'targetDate'), { field: 'targetDate', message: PARTIAL_DATE_TEXT, showBlank: true }];
    }
    if (!result.ok) {
      clearResult();
      return Number(draft.targetDate.slice(0, 4)) < FIRST_YEAR_WITH_ERROR
        ? result.errors.filter(({ field }) => field !== 'targetDate')
        : result.errors;
    }
    const { plan } = state;
    const isReached = plan.leftOre === 0;
    setTexts({
      'calc-goal-monthly': formatSek(plan.perMonthOre),
      'calc-goal-period': isReached
        ? GOAL_REACHED
        : `${durationText(plan.months)}, ${savingPeriodText(plan.startMonth, plan.endMonth)}.`
    });
    budgetForm.hidden = isReached;
    showResult('goal', true);
    return [];
  });

  // Ett halvt datum ger ingen change, eftersom värdet är tomt hela tiden.
  element('calc-goal-date').addEventListener('blur', live.recalculate);

  // En ändring gör posten till en ny post, och beskeden gäller den förra.
  const allowNew = () => {
    state.changed = true;
    state.added = false;
    showMessages({});
    showButton();
  };

  const submit = async () => {
    if (isBlocked()) {
      return;
    }
    const { plan } = state;
    const draft = savingBudgetDraft({ name: nameField.value, plan });
    if (!draft.ok) {
      showMessages({ name: draft.errors[0].message });
      return;
    }
    const submitEpoch = epoch();
    state.pending = true;
    state.changed = false;
    state.saveId ??= crypto.randomUUID();
    showMessages({});
    showButton();

    const { month, body: post } = draft.value;
    let response = null;
    try {
      response = await send(`/api/mallar/${month}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Save-Id': state.saveId },
        body: JSON.stringify(post)
      });
    } catch {
      // Noteras; skrivs först efter kontrollen av kontot nedan.
    }
    const body = response === null ? {} : await readJson(response);
    if (submitEpoch !== epoch()) {
      return;
    }
    state.pending = false;
    if (response !== null && sessionExpired(response)) {
      return;
    }
    if ([201, 410, 422].includes(response?.status)) {
      state.saveId = null;
    }
    if (response?.status === 201) {
      state.added = !state.changed;
      showMessages({ done: savingAddedText(post.name, plan) });
      showButton();
      onAdded();
      return;
    }
    const fieldErrors = response?.status === 400 && Array.isArray(body.fieldErrors) ? body.fieldErrors : [];
    const nameError = fieldErrors.find(({ field }) => field === 'name');
    showMessages(nameError === undefined ? { error: generalText(body) } : { name: nameError.message });
    showButton();
    // Ett tidigare försök är redan sparat, eller sparat och borttaget: visa det som finns.
    if ([410, 422].includes(response?.status)) { onAdded(); }
  };

  live.form.addEventListener('input', allowNew);
  budgetForm.addEventListener('input', allowNew);
  budgetForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void submit();
  });
  showButton();

  return {
    clear() {
      live.clear();
      budgetForm.reset();
      budgetForm.hidden = false;
      Object.assign(state, { plan: null, pending: false, changed: false, added: false, saveId: null });
      clearResult();
      showMessages({});
      showButton();
    }
  };
}

// Bufferten räknas på utgifterna i budgeten, som hämtas varje gång knappen trycks.
function createBufferCalculator({ generalText, sessionExpired, send, epoch, today }) {
  // average är null tills utgifterna finns, och då säger emptyText varför.
  const state = { average: null, emptyText: EXPENSES_LOADING };
  let latestRequest = 0;

  const showPlan = ({ averageOre, from, to, isCurrent }, savedOre) => {
    const plan = bufferPlan({ averageOre, savedOre });
    const period = savingPeriodText(from, to);
    const average = from === to ? `Snitt för ${period}.` : `Snitt ${period}.`;
    setTexts({
      'calc-buffer-average': formatSek(averageOre),
      'calc-buffer-low': formatSek(plan.lowOre),
      'calc-buffer-high': formatSek(plan.highOre),
      'calc-buffer-left-low': formatSek(plan.leftLowOre),
      'calc-buffer-left-high': formatSek(plan.leftHighOre),
      'calc-buffer-cover': `${Math.floor(plan.coverTenths / 10)},${plan.coverTenths % 10} månader`,
      'calc-buffer-period': isCurrent ? `Bygger bara på ${period}, som inte är slut än.` : average
    });
    showResult('buffer', true);
  };

  const showEmpty = (text) => {
    showResult('buffer', false);
    setTexts({
      'calc-buffer-average': '',
      'calc-buffer-low': '',
      'calc-buffer-high': '',
      'calc-buffer-left-low': '',
      'calc-buffer-left-high': '',
      'calc-buffer-cover': '',
      'calc-buffer-period': '',
      'calc-buffer-empty': text
    });
  };

  const live = liveForm('calc-buffer-form', { fields: { savedSek: 'calc-buffer-saved' } }, (draft) => {
    const result = validateBufferDraft(draft);
    if (state.average === null) {
      showEmpty(state.emptyText);
    } else if (result.ok) {
      showPlan(state.average, result.value.savedOre);
    } else {
      showEmpty(FIX_FIELD);
    }
    return result.ok ? [] : result.errors;
  });

  const update = (average, emptyText) => {
    Object.assign(state, { average, emptyText });
    live.recalculate();
  };

  return {
    async load() {
      const loadEpoch = epoch();
      latestRequest += 1;
      const request = latestRequest;
      const currentMonth = monthOfIsoDate(today());
      update(null, EXPENSES_LOADING);
      let response = null;
      try {
        response = await send(`${OVERVIEW_PATH}${currentMonth}`);
      } catch {
        // Noteras; skrivs först efter kontrollen av kontot och trycket nedan.
      }
      const body = response === null ? {} : await readJson(response);
      if (loadEpoch !== epoch() || request !== latestRequest) {
        return;
      }
      if (response !== null && sessionExpired(response)) {
        return;
      }
      if (response?.status === 200 && isExpenseMonths(body.months)) {
        update(expenseAverage(body.months, currentMonth), EXPENSES_MISSING);
      } else {
        update(null, generalText(body));
      }
    },
    clear() {
      live.clear();
      Object.assign(state, { average: null, emptyText: EXPENSES_LOADING });
      showEmpty(EXPENSES_LOADING);
    }
  };
}

const PARTS = Object.freeze(['growth', 'loan', 'goal', 'currency', 'buffer']);

export function createCalcView({ generalText, sessionExpired, send, epoch, today, onAdded }) {
  const currency = createCurrencyCalculator({ today, epoch });
  const buffer = createBufferCalculator({ generalText, sessionExpired, send, epoch, today });
  const calculators = [
    createGrowthCalculator(),
    createLoanCalculator(),
    createGoalCalculator({ generalText, sessionExpired, send, epoch, today, onAdded }),
    currency,
    buffer
  ];

  let isBufferChosen = false;

  const showPart = (chosen) => {
    isBufferChosen = chosen === 'buffer';
    for (const part of PARTS) {
      element(`calc-${part}`).hidden = part !== chosen;
      element(`calc-show-${part}`).setAttribute('aria-pressed', String(part === chosen));
    }
  };

  for (const part of PARTS) {
    element(`calc-show-${part}`).addEventListener('click', () => {
      showPart(part);
    });
  }
  element('calc-show-buffer').addEventListener('click', () => {
    void buffer.load();
  });

  return {
    async open() {
      // Utgifterna kan ha ändrats sedan vyn visades senast.
      await Promise.all([currency.load(), ...(isBufferChosen ? [buffer.load()] : [])]);
    },
    clear() {
      for (const calculator of calculators) {
        calculator.clear();
      }
      showPart('growth');
    }
  };
}
