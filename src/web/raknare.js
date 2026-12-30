import { formatSek } from '/core/money.js';
import { monthOfIsoDate, todayIso } from '/core/dates.js';
import { budgetAddedText, firstLastText, formatRateHundredths, incomeShareText, loanBudgetDraft, loanPlan, ringShares, validateLoanDraft } from '/core/loan.js';

// Räknaren på /raknare (ARKITEKTUR.md, spec delsteg 6). Samma kod ritar de två
// kolumnerna; varje id i en kolumn är kolumnens prefix och ett suffix.

const LOAN_PREFIXES = ['calc-', 'calc-b-'];
const LOAN_FIELDS = ['priceSek', 'downPaymentSek', 'ratePercent', 'months', 'setupFeeSek', 'monthlyFeeSek'];

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const RING_END_OVERLAP = 10;

const GENERAL_ERROR = 'Det gick inte att nå appens server. Försök igen.';
const SESSION_ENDED = 'Du är inte inloggad längre. Logga in igen och försök på nytt.';

// saveId: id:t för sparningen, som behålls så länge det är okänt om den gick igenom.
const columnStates = new Map(LOAN_PREFIXES.map((prefix) => [prefix, { plan: null, months: null, pending: false, changed: false, added: false, saveId: null }]));

// null tills den inloggades inkomst är hämtad; delarna för budgeten är dolda då.
let incomeOre = null;

// Månaden incomeOre gäller; läses varje gång inloggningen hämtas.
let currentMonth = null;

// Ökas när sidan återställs ur bakåtcachen; ett svar från tiden före skrivs inte.
let pageEpoch = 0;

// Kontot som delarna för budgeten gäller; skickas i X-Account, så att inget hämtas från
// eller sparas hos någon som har loggat in i en annan flik.
let accountId = null;

function columnElement(prefix, suffix) {
  return document.querySelector(`#${prefix}${suffix}`);
}

function svgElement(name, attributes) {
  const element = document.createElementNS(SVG_NAMESPACE, name);
  for (const [attribute, value] of Object.entries(attributes)) {
    element.setAttribute(attribute, value);
  }
  return element;
}

function ringCircle(className, share, start) {
  return svgElement('circle', {
    class: className,
    cx: '21',
    cy: '21',
    r: '15.9',
    pathLength: '1000',
    'stroke-dasharray': `${share + (share > 0 && start + share === 1000 ? RING_END_OVERLAP : 0)} 1000`,
    'stroke-dashoffset': `${-start}`
  });
}

function legendRow(boxClass, text) {
  const row = document.createElement('li');
  row.className = 'raknare-forklaring-rad';
  const box = document.createElement('span');
  box.className = boxClass;
  row.append(box, text);
  return row;
}

function planRow(row) {
  const element = document.createElement('tr');
  element.className = 'raknare-rad';
  const texts = [
    String(row.month),
    formatSek(row.paymentOre),
    formatSek(row.interestOre),
    formatSek(row.amortizationOre),
    formatSek(row.feeOre),
    formatSek(row.balanceOre)
  ];
  for (const text of texts) {
    const cell = document.createElement('td');
    cell.textContent = text;
    element.append(cell);
  }
  return element;
}

// Ett krav på ett tomt fält visas inte; då står tomtexten i resultatet i stället.
function showErrors(prefix, draft, errors) {
  for (const field of LOAN_FIELDS) {
    const error = errors.find((candidate) => candidate.field === field);
    const visible = error !== undefined && draft[field].trim() !== '';
    columnElement(prefix, `error-${field}`).textContent = visible ? error.message : '';
  }
}

function clearResult(prefix) {
  columnElement(prefix, 'empty').hidden = false;
  columnElement(prefix, 'cards').hidden = true;
  columnElement(prefix, 'monthly').textContent = '';
  columnElement(prefix, 'total').textContent = '';
  columnElement(prefix, 'cost').textContent = '';
  columnElement(prefix, 'effective').textContent = '';
  columnElement(prefix, 'first-last').textContent = '';
  columnElement(prefix, 'ring').replaceChildren();
  columnElement(prefix, 'legend').replaceChildren();
  columnElement(prefix, 'plan-body').replaceChildren();
}

function showResult(prefix, loanOre, plan) {
  const costOre = plan.totalInterestOre + plan.totalFeesOre;

  columnElement(prefix, 'empty').hidden = true;
  columnElement(prefix, 'cards').hidden = false;
  columnElement(prefix, 'monthly').textContent = formatSek(plan.regularPaymentOre);
  columnElement(prefix, 'total').textContent = formatSek(plan.totalOre);
  columnElement(prefix, 'cost').textContent = formatSek(costOre);
  columnElement(prefix, 'effective').textContent = formatRateHundredths(plan.effectiveRateHundredths);
  columnElement(prefix, 'first-last').textContent = firstLastText(plan);

  const { capitalShare, costShare } = ringShares(plan);
  const svg = svgElement('svg', { viewBox: '0 0 42 42', 'aria-hidden': 'true', focusable: 'false' });
  svg.append(
    ringCircle('raknare-ring-kapital', capitalShare, 0),
    ringCircle('raknare-ring-kostnad', costShare, capitalShare)
  );
  columnElement(prefix, 'ring').replaceChildren(svg);
  columnElement(prefix, 'legend').replaceChildren(
    legendRow('raknare-ruta raknare-ruta-kapital', `Lånebelopp ${formatSek(loanOre)}`),
    legendRow('raknare-ruta raknare-ruta-kostnad', `Ränta och avgifter ${formatSek(costOre)}`)
  );
  columnElement(prefix, 'plan-body').replaceChildren(...plan.rows.map(planRow));
}

// added: lånet är tillagt och inget fält i kolumnen har ändrats sedan det skickades.
function isBudgetBlocked({ plan, pending, added }) {
  return plan === null || plan.budgetPaymentOre < 1 || pending || added;
}

function renderMember(prefix) {
  const state = columnStates.get(prefix);
  columnElement(prefix, 'income-share').textContent =
    incomeOre === null || state.plan === null ? '' : incomeShareText(state.plan.regularPaymentOre, incomeOre, currentMonth);
  columnElement(prefix, 'budget-submit').disabled = isBudgetBlocked(state);
}

function updateLoan(prefix, form) {
  const state = columnStates.get(prefix);
  const draft = {};
  for (const field of LOAN_FIELDS) {
    draft[field] = form.elements[field].value;
  }
  const result = validateLoanDraft(draft);
  if (!result.ok) {
    showErrors(prefix, draft, result.errors);
    clearResult(prefix);
    state.plan = null;
    renderMember(prefix);
    return;
  }
  showErrors(prefix, draft, []);
  state.plan = loanPlan(result.value);
  state.months = result.value.months;
  showResult(prefix, result.value.loanOre, state.plan);
  renderMember(prefix);
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function loadIncome(isRestored = false) {
  const incomeEpoch = pageEpoch;
  currentMonth = monthOfIsoDate(todayIso());
  let response;
  try {
    const me = await fetch('/api/mig');
    const id = me.status === 200 ? (await readJson(me))?.id : null;
    if (incomeEpoch !== pageEpoch || typeof id !== 'string') {
      return;
    }
    // Sidan kan vara hämtad före inloggningen. Ifylld skulle bakåtcachen spara kontots uppgifter.
    if (isRestored) {
      location.reload();
      return;
    }
    accountId = id;
    response = await fetch(`/api/manad/${currentMonth}`, { headers: { 'X-Account': accountId } });
  } catch {
    return;
  }
  if (response.status !== 200) {
    return;
  }
  const income = (await readJson(response))?.totals?.incomeOre;
  if (incomeEpoch !== pageEpoch || !Number.isSafeInteger(income) || income < 0) {
    return;
  }
  incomeOre = income;
  for (const prefix of LOAN_PREFIXES) {
    columnElement(prefix, 'budget-start').value = currentMonth;
    renderMember(prefix);
    columnElement(prefix, 'member').hidden = false;
  }
}

function showBudgetMessages(prefix, { name = '', startMonth = '', error = '', done = '' }) {
  columnElement(prefix, 'error-name').textContent = name;
  columnElement(prefix, 'error-startMonth').textContent = startMonth;
  columnElement(prefix, 'budget-error').textContent = error;
  columnElement(prefix, 'budget-done').textContent = done;
}

function budgetFailure(status, body) {
  if (status === 401) {
    return { error: SESSION_ENDED };
  }
  if (status === 400 && Array.isArray(body.fieldErrors)) {
    const messageOf = (matches) => body.fieldErrors.find(matches)?.message;
    return {
      name: messageOf(({ field }) => field === 'name'),
      startMonth: messageOf(({ field }) => field === 'toMonth'),
      error: messageOf(({ field }) => field !== 'name' && field !== 'toMonth')
    };
  }
  return { error: typeof body.error === 'string' ? body.error : GENERAL_ERROR };
}

// En kropp som är null eller inte är JSON ger nätverkstexten, utom vid 401.
async function postBudget({ month, endMonth, body }, saveId) {
  try {
    const response = await fetch(`/api/mallar/${month}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Account': accountId, 'X-Save-Id': saveId },
      body: JSON.stringify(body)
    });
    const messages = response.status === 201
      ? { done: budgetAddedText(body.name.trim(), month, endMonth) }
      : budgetFailure(response.status, await readJson(response));
    return { ...messages, isSaveIdSpent: [201, 410, 422].includes(response.status) };
  } catch {
    return { error: GENERAL_ERROR };
  }
}

async function submitBudget(prefix, form) {
  const state = columnStates.get(prefix);
  if (isBudgetBlocked(state)) {
    return;
  }
  const draft = loanBudgetDraft({
    name: form.elements.name.value,
    startMonth: form.elements.startMonth.value,
    plan: state.plan,
    months: state.months
  });
  if (!draft.ok) {
    showBudgetMessages(prefix, { startMonth: draft.errors[0].message });
    return;
  }
  state.pending = true;
  state.changed = false;
  state.saveId ??= crypto.randomUUID();
  renderMember(prefix);
  showBudgetMessages(prefix, {});
  const budgetEpoch = pageEpoch;
  const messages = await postBudget(draft.value, state.saveId);
  if (budgetEpoch !== pageEpoch) {
    return;
  }
  if (messages.isSaveIdSpent) {
    state.saveId = null;
  }
  showBudgetMessages(prefix, messages);
  state.pending = false;
  state.added = messages.done !== undefined && !state.changed;
  renderMember(prefix);
}

function allowNewBudget(prefix) {
  const state = columnStates.get(prefix);
  state.changed = true;
  if (state.added) {
    state.added = false;
    showBudgetMessages(prefix, {});
    renderMember(prefix);
  }
}

function clearMember(prefix) {
  columnElement(prefix, 'member').hidden = true;
  columnElement(prefix, 'budget-name').value = '';
  columnElement(prefix, 'budget-start').value = '';
  showBudgetMessages(prefix, {});
  Object.assign(columnStates.get(prefix), { pending: false, added: false });
  renderMember(prefix);
}

for (const prefix of LOAN_PREFIXES) {
  const form = columnElement(prefix, 'form');
  form.addEventListener('input', () => {
    allowNewBudget(prefix);
    updateLoan(prefix, form);
  });

  const budgetForm = columnElement(prefix, 'budget-form');
  budgetForm.addEventListener('input', () => {
    allowNewBudget(prefix);
  });
  budgetForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void submitBudget(prefix, budgetForm);
  });
}

// Bakåtcachen visar sidan som den var, också efter en utloggning.
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) {
    return;
  }
  pageEpoch += 1;
  incomeOre = null;
  accountId = null;
  LOAN_PREFIXES.forEach(clearMember);
  void loadIncome(true);
});

void loadIncome();
