import { monthLabel, shiftMonth } from '/core/dates.js';
import { INTERVAL_LABELS } from '/core/entry.js';
import { formatSek } from '/core/money.js';
import { debtText } from '/core/shared.js';

// Partner (ARKITEKTUR.md, "Etapp 6.6a"): kortet i Mitt konto och vyn med partnerns
// budget. Vyn är bara till för att läsa, och uppgifterna sparas aldrig i webbläsaren.

const JSON_HEADERS = Object.freeze({ 'Content-Type': 'application/json' });
const CARD_PATH = '/api/partner';
const INVITE_PATH = '/api/partner/inbjudan';
const SHOW_PATH = '/api/partner/inbjudan/visa';
const ANSWER_PATH = '/api/partner/inbjudan/svar';

const LOADING_TEXT = 'Hämtar …';
const INTERRUPTED_TEXT = 'Anslutningen bröts. Det som visas här är det som gäller. Försök igen om det inte blev som du ville.';
const LINK_GONE_TEXT = 'Kopplingen finns inte längre.';
const EMPTY_LIST_TEXT = 'Inget här den månaden.';
const NO_BILLS_TEXT = 'Inga obetalda räkningar.';
const NO_BUDGETS_TEXT = 'Inga budgettak den månaden.';
const NO_GOALS_TEXT = 'Inga sparmål.';

// Elementen står i index.html och byts aldrig ut, så varje id söks en gång.
const elements = new Map();

function element(id) {
  if (!elements.has(id)) {
    elements.set(id, document.querySelector(`#${id}`));
  }
  return elements.get(id);
}

function textElement(tagName, className, text) {
  const node = document.createElement(tagName);
  node.className = className;
  node.textContent = text;
  return node;
}

// email är partnerns adress, null utan partner och undefined när det inte är känt.
function noBudgetText(email) {
  if (email === undefined) {
    return 'Ingen budget att visa. Du har ingen partner i appen, eller så har din partner svarat Nej. Du bjuder in under Mitt konto.';
  }
  return email === null
    ? 'Ingen budget att visa. Du har ingen partner i appen. Du bjuder in under Mitt konto.'
    : `${email} har inte valt att visa sin budget för dig. Era gemensamma utgifter finns kvar här.`;
}

function pendingText({ email, expiresAt }, isUncertain) {
  return isUncertain
    ? `Mejltjänsten svarade inte, så vi vet inte om mejlet till ${email} har skickats. Kommer det inte inom några minuter drar du tillbaka inbjudan och skickar en ny.`
    : `Vi har skickat en inbjudan till ${email}. Den gäller till och med ${expiresAt.slice(0, 10)}.`;
}

async function readBody(response) {
  try {
    return (await response.json()) ?? {};
  } catch {
    return {};
  }
}

// token() är nyckeln ur länken i mejlet, eller null, och forgetToken() glömmer den.
export function createPartnerCard({ send, sessionExpired, epoch, generalText, askRemoval, onLateError, userStep, token, forgetToken, showBudget }) {
  // Ökas när kortet öppnas eller töms: bara den senaste öppningens svar skrivs.
  let opening = 0;
  let partner = null;
  let inviter = null;
  // Går den väntande inbjudans mejl inte att vara säker på står dess sista dag här.
  let uncertainUntil = null;

  const buttons = ['accept', 'decline', 'close', 'invite-submit', 'cancel', 'share-save', 'show', 'remove', 'retry'].map((name) => element(`partner-${name}`));
  const setBusy = (isBusy) => {
    for (const button of buttons) {
      button.disabled = isBusy;
    }
  };

  const hideParts = () => {
    for (const id of ['partner-invitation', 'partner-invite-form', 'partner-pending', 'partner-linked', 'partner-question', 'partner-retry']) {
      element(id).hidden = true;
    }
  };

  const clear = () => {
    opening += 1;
    partner = null;
    inviter = null;
    uncertainUntil = null;
    hideParts();
    setBusy(false);
    element('partner-email').value = '';
    element('partner-share-yes').checked = false;
    element('partner-share-no').checked = false;
    element('partner-question').replaceChildren();
    for (const id of ['invitation-text', 'email-error', 'pending-text', 'linked-text', 'theirs', 'status', 'error']) {
      element(`partner-${id}`).textContent = '';
    }
  };

  // Ett anrop. status är null när det avvisades. Svaret är null när det hör till en tidigare
  // öppning eller ett tidigare konto, eller när kontot inte är inloggat längre.
  const request = async (method, url, body) => {
    const requestOpening = opening;
    const requestEpoch = epoch();
    let response = null;
    try {
      response = await send(url, { method, ...(body !== undefined && { headers: JSON_HEADERS, body: JSON.stringify(body) }) });
    } catch {
      // Noteras; skrivs först efter kontrollen av kontot nedan.
    }
    const answer = response === null || response.status === 204 ? {} : await readBody(response);
    if (requestEpoch !== epoch()) {
      return null;
    }
    if (requestOpening !== opening) {
      // Kortet har öppnats på nytt under tiden och kan ha hämtat före en ändring.
      if (method !== 'GET' && url !== SHOW_PATH) {
        void reload();
      }
      return null;
    }
    if (response !== null && sessionExpired(response)) {
      return null;
    }
    return { status: response?.status ?? null, body: answer };
  };

  // Kortet och felet efter ett sent svar: felet gäller det som visas nu.
  const reload = async () => {
    const state = await load();
    if (state !== null) {
      element('partner-error').textContent = state.error;
    }
  };

  const renderPartner = () => {
    element('partner-linked-text').textContent = `Du och ${partner.email} är partner.`;
    element('partner-share-yes').checked = partner.shares === true;
    element('partner-share-no').checked = partner.shares !== true;
    element('partner-theirs').textContent = partner.partnerShares === true
      ? `${partner.email} låter dig se sin budget.`
      : `${partner.email} har inte valt att visa sin budget för dig.`;
    element('partner-show').hidden = partner.partnerShares !== true;
  };

  // Hämtar kortet, och inbjudan när ett token finns. Svaret är det servern säger gäller, med
  // felet i error, eller null när det inte ska skrivas.
  const load = async () => {
    const loadOpening = opening;
    const given = token();
    const [card, shown] = await Promise.all([
      request('GET', CARD_PATH),
      given === null ? undefined : request('POST', SHOW_PATH, { token: given })
    ]);
    if (card === null || shown === null || loadOpening !== opening) {
      return null;
    }
    hideParts();
    let error = '';
    if (shown?.status === 410) {
      forgetToken();
      error = generalText(shown.body);
    } else if (shown?.status === 200 || shown?.status === 403) {
      inviter = shown.status === 200 ? shown.body.email : null;
      element('partner-invitation-text').textContent = inviter === null
        ? generalText(shown.body)
        : `${inviter} vill bli din partner. Att tacka ja visar ingenting av din budget.`;
      element('partner-accept').hidden = inviter === null;
      element('partner-decline').hidden = inviter === null;
      element('partner-close').hidden = inviter !== null;
      element('partner-invitation').hidden = false;
    } else if (shown !== undefined) {
      error = generalText(shown.body);
      element('partner-retry').hidden = false;
    }
    if (card.status !== 200 || card.body.partner === undefined || card.body.invite === undefined) {
      partner = null;
      element('partner-retry').hidden = false;
      return { isKnown: false, isInviteGone: shown?.status === 410, error: generalText(card.body) };
    }
    const { invite } = card.body;
    partner = card.body.partner;
    if (partner !== null) {
      // Inbjudan kan vara den som just besvarades: kopplingen är svaret.
      if (shown?.status === 410) {
        error = '';
      }
      renderPartner();
      element('partner-linked').hidden = false;
    } else if (invite !== null) {
      element('partner-pending-text').textContent = pendingText(invite, invite.expiresAt === uncertainUntil);
      element('partner-pending').hidden = false;
    } else {
      element('partner-invite-form').hidden = false;
    }
    return { isKnown: true, partner, invite, isInviteGone: shown?.status === 410, error };
  };

  // Skickar ett av kortets anrop och hämtar sedan kortet, som visar det servern säger.
  // isDone svarar på om det önskade är gjort: webbläsaren kan skicka om ett anrop som
  // lyckades, och då är svaret på det andra anropet ett fel.
  const act = async (opener, { method, url, body, doneText, isDone, onAnswer = () => {} }) => {
    const actOpening = opening;
    const sentStep = userStep();
    setBusy(true);
    element('partner-status').textContent = '';
    element('partner-error').textContent = '';
    element('partner-email-error').textContent = '';
    const answer = await request(method, url, body);
    if (answer === null) {
      return;
    }
    onAnswer(answer);
    const state = await load();
    if (state === null || actOpening !== opening) {
      return;
    }
    const isSuccess = answer.status !== null && answer.status < 300;
    const isUnclear = answer.status === null || answer.status >= 500 || answer.status === 404 || answer.status === 410;
    const fieldError = Array.isArray(answer.body.fieldErrors) ? answer.body.fieldErrors.find(({ field }) => field === 'email') : undefined;
    let target = element('partner-status');
    if (isSuccess || (isUnclear && state.isKnown && isDone(state, answer))) {
      element('partner-status').textContent = doneText();
      element('partner-error').textContent = state.isKnown ? '' : state.error;
    } else if (fieldError !== undefined) {
      element('partner-email-error').textContent = fieldError.message;
      target = element('partner-email');
    } else {
      element('partner-error').textContent = errorText(answer, state);
      target = opener;
    }
    setBusy(false);
    const failure = [element('partner-error').textContent, element('partner-email-error').textContent].find((text) => text !== '');
    if (element('account-view').hidden) {
      if (failure !== undefined) {
        onLateError(`Ändringen för din partner blev inte klar: ${failure}`);
      }
      return;
    }
    // Den som har skrivit, rullat eller klickat under tiden behåller sin plats.
    if (sentStep === userStep()) {
      focus(target);
    }
  };

  // Texten i läget där inbjudan gäller en annan adress står redan i kortet.
  const errorText = (answer, state) => {
    if (!state.isKnown) {
      return state.error;
    }
    if (answer.status === 403 && !element('partner-invitation').hidden) {
      return '';
    }
    return typeof answer.body.error === 'string' ? answer.body.error : INTERRUPTED_TEXT;
  };

  // En knapp i en del som har dolts kan inte få fokus: då får beskedet det. Den som har gått
  // till ett annat kort under tiden behåller sitt.
  const focus = (target) => {
    const focused = document.activeElement;
    if (focused !== null && focused !== document.body && !element('partner-card').contains(focused)) {
      return;
    }
    target.focus();
    if (document.activeElement !== target) {
      element('partner-status').focus();
    }
  };

  const answerInvitation = (opener, accept) => {
    const from = inviter;
    void act(opener, {
      method: 'POST',
      url: ANSWER_PATH,
      body: { token: token(), accept },
      doneText: () => (accept ? 'Ni är partner nu.' : 'Du har tackat nej.'),
      isDone: (state, { status }) => (accept ? state.partner?.email === from : status === 410 || state.isInviteGone),
      onAnswer: ({ status }) => {
        if (status === 204 || status === 410) {
          forgetToken();
        }
      }
    });
  };

  const submitInvite = () => {
    const email = element('partner-email').value;
    void act(element('partner-invite-submit'), {
      method: 'POST',
      url: INVITE_PATH,
      body: { email },
      // Är mejlet osäkert säger väntläget det, och beskedet får inte säga emot.
      doneText: () => (uncertainUntil === null ? 'Inbjudan är skickad.' : ''),
      isDone: ({ invite }) => invite?.email === email.trim().toLowerCase(),
      onAnswer: ({ status, body }) => {
        if (status === 202) {
          uncertainUntil = body.uncertain === true ? body.invite.expiresAt : null;
          element('partner-email').value = '';
        }
      }
    });
  };

  const submitShare = () => {
    const { linkId, email } = partner;
    const shares = element('partner-share-yes').checked;
    void act(element('partner-share-save'), {
      method: 'PUT',
      url: CARD_PATH,
      body: { linkId, shares },
      doneText: () => (shares ? `Sparat. ${email} kan se hela din budget.` : `Sparat. ${email} kan inte se din budget.`),
      isDone: (state) => state.partner?.linkId === linkId && state.partner.shares === shares
    });
  };

  const removeLink = (linkId) => {
    element('partner-question').hidden = true;
    void act(element('partner-remove'), {
      method: 'DELETE',
      url: CARD_PATH,
      body: { linkId },
      doneText: () => 'Kopplingen är borttagen.',
      isDone: (state) => state.partner?.linkId !== linkId
    });
  };

  // Skulden hämtas när frågan ställs: partnern kan ha lagt in en rad sedan kortet öppnades.
  const askRemoveLink = async () => {
    const { linkId, email } = partner;
    const opener = element('partner-remove');
    element('partner-question').hidden = true;
    element('partner-status').textContent = '';
    element('partner-error').textContent = '';
    setBusy(true);
    const answer = await request('GET', CARD_PATH);
    if (answer === null) {
      return;
    }
    setBusy(false);
    const current = answer.status === 200 ? answer.body.partner : undefined;
    if (current !== undefined && current?.linkId !== linkId) {
      const opened = open();
      const reopening = opening;
      await opened;
      if (reopening === opening) {
        element('partner-status').textContent = LINK_GONE_TEXT;
        focus(element('partner-status'));
      }
      return;
    }
    const focused = document.activeElement;
    askRemoval(
      element('partner-question'),
      opener,
      `Ta bort kopplingen till ${email}? Ni kan inte längre se varandras budgetar. De gemensamma utgifterna finns kvar hos er båda men går inte längre att ändra.${Number.isSafeInteger(current?.balanceOre) ? ` ${debtText(email, current.balanceOre)}` : ''}`,
      () => removeLink(linkId)
    );
    // Den som har gått till ett annat kort under tiden behåller sin plats.
    if (focused !== null && focused !== document.body && !element('partner-card').contains(focused)) {
      focused.focus();
    }
  };

  const open = async ({ isFromLink = false } = {}) => {
    clear();
    const openOpening = opening;
    element('partner-status').textContent = LOADING_TEXT;
    const state = await load();
    if (state === null || openOpening !== opening) {
      return;
    }
    element('partner-status').textContent = '';
    element('partner-error').textContent = state.error;
    if (isFromLink) {
      focusInvitation();
    }
  };

  // Den som följt länken i mejlet kommer direkt till frågan, eller till varför den inte finns.
  const focusInvitation = () => {
    for (const id of ['partner-invitation', 'partner-retry', 'partner-status']) {
      element(id).focus();
      if (document.activeElement === element(id)) {
        return;
      }
    }
  };

  element('partner-accept').addEventListener('click', () => {
    answerInvitation(element('partner-accept'), true);
  });
  element('partner-decline').addEventListener('click', () => {
    answerInvitation(element('partner-decline'), false);
  });
  element('partner-close').addEventListener('click', () => {
    forgetToken();
    element('partner-invitation').hidden = true;
    element('partner-status').focus();
  });
  element('partner-invite-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!element('partner-invite-submit').disabled) {
      submitInvite();
    }
  });
  element('partner-cancel').addEventListener('click', () => {
    void act(element('partner-cancel'), {
      method: 'DELETE',
      url: INVITE_PATH,
      doneText: () => 'Inbjudan är tillbakadragen.',
      isDone: ({ invite }) => invite === null
    });
  });
  element('partner-share-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!element('partner-share-save').disabled) {
      submitShare();
    }
  });
  element('partner-show').addEventListener('click', showBudget);
  element('partner-remove').addEventListener('click', () => {
    void askRemoveLink();
  });
  element('partner-retry').addEventListener('click', () => {
    void open({ isFromLink: true });
  });

  return { open, clear };
}

const ITEM_LISTS = Object.freeze({ income: 'partner-income-list', expense: 'partner-expense-list', saving: 'partner-saving-list' });
const LISTS = Object.freeze([...Object.values(ITEM_LISTS), 'partner-bill-list', 'partner-budget-list', 'partner-goal-list']);

function row(name, amountOre, details) {
  const node = document.createElement('li');
  node.className = 'contract-row calendar-row';
  node.append(
    textElement('span', 'contract-text', name),
    textElement('span', 'item-amount', formatSek(amountOre)),
    ...details.filter((text) => text !== null).map((text) => textElement('p', 'calendar-status', text))
  );
  return node;
}

function recurringText({ recurring, interval, toMonth }) {
  if (!recurring) {
    return null;
  }
  return toMonth === null ? INTERVAL_LABELS[interval] : `${INTERVAL_LABELS[interval]} till och med ${monthLabel(toMonth).toLowerCase()}`;
}

function billText({ isBill, paid, dueDate }) {
  if (!isBill) {
    return null;
  }
  return paid ? `Räkning, förfallodag ${dueDate}, betald` : `Räkning, förfallodag ${dueDate}, inte betald`;
}

function referenceText({ billReference }) {
  return billReference === null ? null : `OCR-nummer eller bankgiro: ${billReference}`;
}

function itemRow(item, depositText) {
  return row(item.name, item.amountOre, [
    item.category,
    item.deposit ? depositText : null,
    // En räkning visar samma dag som förfallodag.
    item.isBill ? null : item.occurredOn,
    recurringText(item),
    billText(item),
    referenceText(item),
    item.bindingUntil === null ? null : `Bindningstid till ${item.bindingUntil}`,
    item.note
  ]);
}

function billRow(bill) {
  return row(bill.name, bill.amountOre, [
    bill.category,
    bill.status === 'forfallen' ? `Förfallen sedan ${bill.dueDate}` : `Förfaller ${bill.dueDate}`,
    referenceText(bill)
  ]);
}

function budgetRow(line) {
  const left = line.leftOre < 0 ? `${formatSek(-line.leftOre)} över taket` : `${formatSek(line.leftOre)} kvar`;
  return row(line.category, line.amountOre, [`${formatSek(line.spentOre)} använt, ${left}`]);
}

function goalRow(goal) {
  return row(goal.name, goal.targetOre, [
    `${formatSek(goal.savedOre)} sparat av ${formatSek(goal.targetOre)}`,
    goal.targetDate === null ? null : `Klart till ${goal.targetDate}`
  ]);
}

function isBudget(budget) {
  return typeof budget?.email === 'string' && typeof budget.totals === 'object' && budget.totals !== null
    && ['items', 'bills', 'budgets', 'goals'].every((list) => Array.isArray(budget[list]));
}

export function createPartnerView({ send, sessionExpired, epoch, today, generalText, setCardAmount, depositText }) {
  // Ökas vid varje hämtning och när vyn töms: bara det senaste svaret skrivs.
  let latestRequest = 0;
  let shownMonth = null;
  let partnerEmail;

  const clear = () => {
    latestRequest += 1;
    shownMonth = null;
    for (const id of ['owner', 'label', 'view-error', 'view-empty', 'income', 'expense', 'saving', 'left']) {
      element(`partner-${id}`).textContent = '';
    }
    for (const id of LISTS) {
      element(id).replaceChildren();
      element(`${id}-empty`).textContent = '';
    }
    for (const id of ['owner', 'view-empty', 'content']) {
      element(`partner-${id}`).hidden = true;
    }
    for (const id of ['partner-prev', 'partner-next']) {
      element(id).hidden = false;
    }
  };

  const renderList = (id, rows, emptyText) => {
    element(id).replaceChildren(...rows);
    element(`${id}-empty`).textContent = rows.length === 0 ? emptyText : '';
  };

  const render = (budget) => {
    // Adressen ur samma svar som beloppen, så att bandet alltid säger vems de är.
    element('partner-owner').textContent = `Budgeten tillhör ${budget.email}. Du kan titta men inte ändra något.`;
    element('partner-owner').hidden = false;
    element('partner-content').hidden = false;
    for (const name of ['income', 'expense', 'saving', 'left']) {
      setCardAmount(element(`partner-${name}`), formatSek(budget.totals[`${name}Ore`]));
    }
    for (const [kind, id] of Object.entries(ITEM_LISTS)) {
      renderList(id, budget.items.filter((item) => item.kind === kind).map((item) => itemRow(item, depositText)), EMPTY_LIST_TEXT);
    }
    renderList('partner-bill-list', budget.bills.map(billRow), NO_BILLS_TEXT);
    renderList('partner-budget-list', budget.budgets.map(budgetRow), NO_BUDGETS_TEXT);
    renderList('partner-goal-list', budget.goals.map(goalRow), NO_GOALS_TEXT);
  };

  const renderNothing = () => {
    const buttons = [element('partner-prev'), element('partner-next')];
    const hadFocus = buttons.includes(document.activeElement);
    element('partner-view-empty').textContent = noBudgetText(partnerEmail);
    element('partner-view-empty').hidden = false;
    for (const button of buttons) {
      button.hidden = true;
    }
    if (hadFocus) {
      element('back-from-partner').focus();
    }
  };

  // De två hämtningarna i vyn kan svara i vilken ordning som helst.
  const setPartner = (email) => {
    partnerEmail = email;
    if (!element('partner-view-empty').hidden) {
      element('partner-view-empty').textContent = noBudgetText(email);
    }
  };

  const open = async (month) => {
    clear();
    shownMonth = month;
    element('partner-label').textContent = monthLabel(month);
    const request = latestRequest;
    const requestEpoch = epoch();
    let response = null;
    let body = {};
    try {
      response = await send(`/api/partner/budget/${month}/${today()}`);
      body = await readBody(response);
    } catch {
      // Ett avvisat anrop ger den allmänna texten nedan.
    }
    if (requestEpoch !== epoch() || request !== latestRequest) {
      return;
    }
    if (response !== null && sessionExpired(response)) {
      return;
    }
    if (response?.status === 200 && body.budget === null) {
      renderNothing();
    } else if (response?.status === 200 && isBudget(body.budget)) {
      render(body.budget);
    } else {
      element('partner-view-error').textContent = generalText(body);
    }
  };

  for (const [id, delta] of [['partner-prev', -1], ['partner-next', 1]]) {
    element(id).addEventListener('click', () => {
      void open(shiftMonth(shownMonth, delta));
    });
  }

  return { open, clear, setPartner, month: () => shownMonth };
}
