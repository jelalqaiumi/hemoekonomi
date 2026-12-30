import { isValidIsoDate, monthLabel, monthOfIsoDate } from '/core/dates.js';
import { formatSek, oreToSek } from '/core/money.js';
import { debtText, validateSharedDraft } from '/core/shared.js';

// Gemensamma utgifter i vyn Partner (ARKITEKTUR.md, "Etapp 6.6b"): listan med den
// nuvarande partnern, formuläret för en utgift eller en betalning, och de avslutade listorna.

const PATH = '/api/partner/gemensamt';
const LIST_PATH = '/api/partner/gemensamt/listor/';

const EXPENSE_NOTE = 'Lägg in det du själv har betalat. Din partner ser raden, också om du har svarat Nej om budgeten.';
const PAYMENT_NOTE = 'Appen flyttar inga pengar. Raden visar bara att du har betalat.';
const REMOVE_ENTRY_QUESTION = 'Ta bort raden? Den försvinner för er båda, och det ni är skyldiga räknas om.';
const REMOVE_LIST_QUESTION = 'Ta bort listan? Den försvinner bara för dig. Din tidigare partners lista ändras inte, och du kan inte få tillbaka din.';
const EMPTY_TEXT = 'Inga gemensamma utgifter än.';
const DEFAULT_PERCENT = '50';

// Elementen står i index.html och byts aldrig ut, så varje id söks en gång.
const elements = new Map();

function element(id) {
  if (!elements.has(id)) {
    elements.set(id, document.querySelector(`#${id}`));
  }
  return elements.get(id);
}

async function readBody(response) {
  try {
    return (await response.json()) ?? {};
  } catch {
    return {};
  }
}

function isList(list) {
  return typeof list?.linkId === 'string' && Array.isArray(list.entries) && typeof list.summary === 'object' && list.summary !== null;
}

function isAnswer({ shared, former }) {
  return (shared === null || (isList(shared) && typeof shared.email === 'string')) && Array.isArray(former) && former.every(isList);
}

// month() är månaden som visas i vyn, och onLateError(text) skriver ett fel som kommer först
// när vyn är stängd. onPartner(email) får partnerns adress, null utan partner och undefined
// medan det är okänt.
export function createSharedView({
  send, sessionExpired, epoch, today, generalText, month, userStep, onLateError,
  onPartner, askRemoval, questionBox, describedButton, cell, formOpening, saveHeaders, isSaveIdSpent, isFocusFree
}) {
  // Ökas vid varje hämtning och när vyn töms: bara det senaste svaret skrivs.
  let latestRequest = 0;
  let isOpen = false;
  let shared = null;
  let formOpener = null;
  let kind = 'expense';
  let form = formOpening();

  const closeForm = () => {
    form = formOpening();
    element('shared-form').hidden = true;
    element('shared-form').reset();
    element('shared-budget').replaceChildren();
    element('shared-split').textContent = '';
    element('shared-form-error').textContent = '';
    element('shared-submit').disabled = false;
  };

  // Ett ifyllt formulär står kvar när kopplingen är borta, men en ny rad går inte att lägga in.
  const showCard = () => {
    element('shared-card').hidden = shared === null && element('shared-form').hidden;
    for (const id of ['shared-add', 'shared-settle']) {
      element(id).hidden = shared === null;
    }
  };

  const clearLists = () => {
    shared = null;
    onPartner(undefined);
    element('shared-card').hidden = true;
    element('former-card').hidden = true;
    for (const id of ['shared-debt', 'shared-paid', 'shared-list-empty']) {
      element(id).textContent = '';
    }
    element('shared-list').replaceChildren();
    element('former-lists').replaceChildren();
  };

  const clear = () => {
    latestRequest += 1;
    isOpen = false;
    closeForm();
    clearLists();
    element('shared-status').textContent = '';
    element('shared-error').textContent = '';
  };

  // Raden hör till partnern som formuläret öppnades för, aldrig till en ny.
  const isForOther = ({ linkId }) => linkId !== shared?.linkId;
  const lostText = (opening) => {
    const lost = shared?.email === opening.email && isForOther(opening)
      ? `Kopplingen till ${opening.email} har gjorts om sedan du började.`
      : `Du och ${opening.email} är inte längre partner.`;
    return `${lost} ${opening.kind === 'expense' ? 'Utgiften' : 'Betalningen'} sparades inte.`;
  };

  // Efter en borttagning finns knappen inte kvar. Beskedet får fokus, om inte användaren har
  // gått vidare till något annat under tiden.
  const focusMessage = (id, sentStep) => {
    if (isFocusFree(element('shared-part'), sentStep)) {
      element(id).focus();
    }
  };

  const titleOf = (entry, email) => {
    if (entry.kind === 'expense') {
      return entry.name;
    }
    if (email === null) {
      return entry.mine ? 'Betalning till din tidigare partner' : 'Betalning från din tidigare partner';
    }
    return entry.mine ? `Betalning till ${email}` : `Betalning från ${email}`;
  };

  // buttons är radens knappar, som bara finns i den öppna listan.
  const entryRow = (entry, email, buttons = []) => {
    const node = cell('contract-row calendar-row', '', 'li');
    const payer = entry.mine ? 'Du betalade' : `${email ?? 'Din tidigare partner'} betalade`;
    const details = [entry.spentOn, payer];
    if (entry.kind === 'expense') {
      details.push(`${entry.mine ? 'Din partners del' : 'Din del'}: ${formatSek(entry.partnerShareOre)}`);
    }
    node.append(
      cell('contract-text', titleOf(entry, email)),
      cell('item-amount', formatSek(entry.amountOre)),
      ...details.map((text) => cell('calendar-status', text, 'p')),
      ...buttons
    );
    return node;
  };

  // Tar bort raden eller listan och hämtar sedan listorna, som visar det servern säger.
  // isGone svarar på om det önskade är gjort: ett anrop som webbläsaren skickade om får 404.
  const remove = async (button, url, isGone, doneText) => {
    const removeEpoch = epoch();
    const sentStep = userStep();
    button.disabled = true;
    element('shared-status').textContent = '';
    element('shared-error').textContent = '';
    let response = null;
    try {
      response = await send(url, { method: 'DELETE' });
    } catch {
      // Noteras; skrivs först efter kontrollen av kontot nedan.
    }
    const answer = response === null || response.status === 204 ? {} : await readBody(response);
    if (removeEpoch !== epoch() || (response !== null && sessionExpired(response)) || !isOpen) {
      return;
    }
    const lists = await load();
    if (lists === null) {
      return;
    }
    if (isGone(lists)) {
      element('shared-status').textContent = doneText;
      focusMessage('shared-status', sentStep);
    } else {
      element('shared-error').textContent = generalText(answer);
      focusMessage('shared-error', sentStep);
    }
  };

  const openEntryRow = (entry, email) => {
    if (!entry.mine) {
      return entryRow(entry, email);
    }
    const question = questionBox();
    const button = describedButton('remove', 'Ta bort', `Ta bort ${titleOf(entry, email)}`, () => {
      askRemoval(question, button, REMOVE_ENTRY_QUESTION, () => {
        question.hidden = true;
        const hasEntry = (list) => list.entries.some(({ id }) => id === entry.id);
        void remove(button, `${PATH}/${entry.id}`, (lists) => ![...lists.former, ...(lists.shared === null ? [] : [lists.shared])].some(hasEntry), 'Raden är borttagen.');
      });
    });
    return entryRow(entry, email, [button, question]);
  };

  const formerList = ({ linkId, email, summary, entries }) => {
    const node = cell('former-list', '', 'section');
    const list = cell('contract-list', '', 'ul');
    list.append(...entries.map((entry) => entryRow(entry, email)));
    const question = questionBox();
    const heading = email === null ? 'Med en tidigare partner' : `Med ${email}`;
    const button = describedButton('secondary', 'Ta bort listan', `Ta bort listan ${heading.toLowerCase()}`, () => {
      askRemoval(question, button, REMOVE_LIST_QUESTION, () => {
        question.hidden = true;
        void remove(button, `${LIST_PATH}${linkId}`, (lists) => !lists.former.some((other) => other.linkId === linkId), 'Listan är borttagen.');
      });
    });
    node.append(
      cell('', heading, 'h4'),
      cell('lead', 'Avslutad. Du kan läsa listan men inte ändra den.', 'p'),
      cell('lead', debtText(email, summary.balanceOre), 'p'),
      list,
      button,
      question
    );
    return node;
  };

  const render = (answer) => {
    clearLists();
    shared = answer.shared;
    onPartner(shared?.email ?? null);
    if (shared !== null) {
      const { email, summary, entries } = shared;
      element('shared-debt').textContent = debtText(email, summary.balanceOre);
      element('shared-paid').textContent = `Du har betalat ${formatSek(summary.paidByMeOre)}. ${email} har betalat ${formatSek(summary.paidByPartnerOre)}.`;
      element('shared-list').replaceChildren(...entries.map((entry) => openEntryRow(entry, email)));
      element('shared-list-empty').textContent = entries.length === 0 ? EMPTY_TEXT : '';
    }
    showCard();
    if (!element('shared-form').hidden && !form.pending && isForOther(form)) {
      element('shared-form-error').textContent = lostText(form);
    }
    element('former-lists').replaceChildren(...answer.former.map(formerList));
    element('former-card').hidden = answer.former.length === 0;
  };

  // Hämtar och ritar listorna. Ger svaret, eller null när det inte ska användas.
  const load = async () => {
    latestRequest += 1;
    const request = latestRequest;
    const requestEpoch = epoch();
    let response = null;
    let body = {};
    try {
      response = await send(PATH);
      body = await readBody(response);
    } catch {
      // Ett avvisat anrop ger den allmänna texten nedan.
    }
    if (requestEpoch !== epoch() || request !== latestRequest || (response !== null && sessionExpired(response))) {
      return null;
    }
    if (response?.status === 200 && isAnswer(body)) {
      render(body);
      return body;
    }
    // Gamla rader och en gammal skuld får inte stå kvar. Ett ifyllt formulär får det.
    const known = shared;
    clearLists();
    if (!element('shared-form').hidden) {
      shared = known;
      showCard();
    }
    element('shared-error').textContent = generalText(body);
    return null;
  };

  const open = () => {
    clear();
    isOpen = true;
    return load();
  };

  const draft = () => ({
    kind,
    name: element('shared-name').value,
    amountSek: element('shared-amount').value,
    spentOn: element('shared-date').value,
    percent: element('shared-percent').value
  });

  const renderSplit = () => {
    const result = validateSharedDraft({ ...draft(), name: 'x', spentOn: today() });
    element('shared-split').textContent = kind === 'expense' && result.ok
      ? `Din partners del: ${formatSek(result.value.partnerShareOre)}. Din del: ${formatSek(result.value.amountOre - result.value.partnerShareOre)}.`
      : '';
  };

  const fillBudget = (label, items) => {
    const option = (value, text) => {
      const node = cell('', text, 'option');
      node.value = value;
      return node;
    };
    element('shared-budget').replaceChildren(
      option('', label),
      ...items.map((item, index) => option(String(index), `${item.name}, ${formatSek(item.amountOre)}`))
    );
    element('shared-budget').value = '';
    element('shared-budget').disabled = items.length === 0;
  };

  // Kontots egna utgifter i månaden som visas.
  let budgetItems = [];
  const loadBudget = async () => {
    const budgetForm = form;
    const budgetEpoch = epoch();
    const shownMonth = month();
    const label = monthLabel(shownMonth).toLowerCase();
    budgetItems = [];
    fillBudget('Hämtar utgifterna', []);
    let response = null;
    let body = {};
    try {
      response = await send(`/api/manad/${shownMonth}`);
      body = await readBody(response);
    } catch {
      // Utgiften går att skriva in för hand.
    }
    if (budgetEpoch !== epoch() || budgetForm !== form || (response !== null && sessionExpired(response))) {
      return;
    }
    if (response?.status !== 200 || !Array.isArray(body.items)) {
      fillBudget('Din budget gick inte att hämta', []);
      return;
    }
    budgetItems = body.items.filter((item) => item.kind === 'expense');
    fillBudget(budgetItems.length === 0 ? `Inga utgifter i ${label}` : `Välj en utgift i ${label}`, budgetItems);
  };

  const openForm = (opener, newKind) => {
    closeForm();
    formOpener = opener;
    kind = newKind;
    form = { ...formOpening(crypto.randomUUID()), kind, linkId: shared.linkId, email: shared.email };
    const isExpense = kind === 'expense';
    element('shared-note').textContent = isExpense ? EXPENSE_NOTE : PAYMENT_NOTE;
    for (const id of ['shared-budget-field', 'shared-name-field', 'shared-percent-field']) {
      element(id).hidden = !isExpense;
    }
    element('shared-date').value = today();
    element('shared-percent').value = isExpense ? DEFAULT_PERCENT : '';
    const debtOre = -shared.summary.balanceOre;
    element('shared-amount').value = !isExpense && debtOre > 0 ? String(oreToSek(debtOre)) : '';
    element('shared-form').hidden = false;
    element(isExpense ? 'shared-name' : 'shared-amount').focus();
    if (isExpense) {
      void loadBudget();
    }
  };

  // Ett fel för ett formulär som har stängts säger vad det gäller.
  const writeLateError = ({ name, spentOn }, text) => {
    const row = `${name}${!isValidIsoDate(spentOn) ? '' : `, ${monthLabel(monthOfIsoDate(spentOn)).toLowerCase()}`}: ${text}`;
    if (isOpen) {
      element('shared-error').textContent = row;
    } else {
      onLateError(row);
    }
  };

  const submit = async () => {
    const submitEpoch = epoch();
    const sentStep = userStep();
    const opening = form;
    const values = draft();
    const label = { name: kind === 'expense' ? values.name : 'Betalningen', spentOn: values.spentOn };
    const body = kind === 'expense' ? values : { kind, amountSek: values.amountSek, spentOn: values.spentOn };
    element('shared-form-error').textContent = '';
    element('shared-error').textContent = '';
    element('shared-status').textContent = '';
    opening.pending = true;
    element('shared-submit').disabled = true;
    let response = null;
    try {
      response = await send(PATH, { method: 'POST', headers: saveHeaders(opening.saveId), body: JSON.stringify({ linkId: opening.linkId, ...body }) });
    } catch {
      // Noteras; skrivs först efter kontrollen av kontot nedan.
    }
    const answer = response === null ? {} : await readBody(response);
    if (submitEpoch !== epoch() || (response !== null && sessionExpired(response))) {
      return;
    }
    opening.pending = false;
    const isCurrent = opening === form;
    if (isCurrent) {
      element('shared-submit').disabled = false;
    }
    const isSaved = response?.status === 201;
    // 404: kopplingen som formuläret öppnades för är borta.
    const isLost = response?.status === 404;
    const failure = () => (isLost ? lostText(opening) : generalText(answer));
    if (isCurrent && isSaved) {
      const moveFocus = isFocusFree(element('shared-form'), sentStep);
      closeForm();
      if (moveFocus) {
        element('shared-add').focus();
      }
    }
    const isSpent = response !== null && isSaveIdSpent(response);
    if (isSpent) {
      opening.saveId = crypto.randomUUID();
    }
    if (isCurrent && !isSaved) {
      element('shared-form-error').textContent = failure();
    }
    if (isOpen && (isSaved || isLost || isSpent)) {
      await load();
      if (submitEpoch !== epoch()) {
        return;
      }
    }
    if (!isSaved && !isCurrent) {
      writeLateError(label, failure());
    }
    // Att försöka igen hjälper inte här, så felet får fokus i stället för knappen.
    if (isLost && isFocusFree(element('shared-form'), sentStep)) {
      element('shared-form-error').focus();
    }
  };

  element('shared-add').addEventListener('click', () => {
    openForm(element('shared-add'), 'expense');
  });
  element('shared-settle').addEventListener('click', () => {
    openForm(element('shared-settle'), 'payment');
  });
  element('shared-cancel').addEventListener('click', () => {
    closeForm();
    showCard();
    (shared === null ? element('back-from-partner') : formOpener).focus();
  });
  element('shared-budget').addEventListener('change', () => {
    const item = budgetItems[Number(element('shared-budget').value)];
    if (element('shared-budget').value === '' || item === undefined) {
      return;
    }
    element('shared-name').value = item.name;
    element('shared-amount').value = String(oreToSek(item.amountOre));
    element('shared-date').value = item.occurredOn ?? item.dueDate ?? today();
    renderSplit();
  });
  for (const id of ['shared-amount', 'shared-percent']) {
    element(id).addEventListener('input', renderSplit);
  }
  element('shared-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.pending) {
      void submit();
    }
  });

  return { open, clear };
}
