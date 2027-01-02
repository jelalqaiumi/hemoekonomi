import { REVIEW_STATUSES } from '/core/review.js';

// Recensionerna under Mitt konto (ARKITEKTUR.md, "Recensioner", "Appen"): kontots egen, och
// listan där ägaren godkänner. Namn och text skrivs alltid med textContent.

const JSON_HEADERS = Object.freeze({ 'Content-Type': 'application/json' });
const REVIEW_PATH = '/api/recension';
const LIST_PATH = '/api/recensioner';
const FIELDS = Object.freeze(['stars', 'name', 'body']);

const STATUS_TEXTS = Object.freeze({
  waiting: 'Recensionen väntar på att godkännas. Den visas inte än.',
  approved: 'Recensionen är godkänd. Startsidan visar de tolv senast godkända.',
  denied: 'Recensionen godkändes inte och visas inte. Du kan ändra den och spara igen.'
});
const REMOVE_QUESTION = 'Ta bort din recension? Den försvinner från startsidan.';
const OWNER_REMOVE_QUESTION = 'Ta bort din recension?';
const LIST_LOST_TEXT = 'Valet sparades, men listan gick inte att hämta. Öppna Mitt konto igen.';
const NOT_OWNER_TEXT = 'Kontot du är inloggad med godkänner inte recensioner. Ladda om sidan.';

const EMPTY_LIST_TEXT = 'Inga.';
const APPROVE = Object.freeze({ label: 'Godkänn', status: 'approved' });
const DENY = Object.freeze({ label: 'Neka', status: 'denied' });
const UNDO = Object.freeze({ label: 'Ångra', status: 'waiting' });
const CHOICES = Object.freeze({ waiting: [APPROVE, DENY], approved: [UNDO, DENY], denied: [UNDO, APPROVE] });

// Vad som hände med hämtningen av ägarens lista.
const KNOWN = 'known';
const FAILED = 'failed';
const NOT_OWNER = 'notOwner';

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
    return await response.json();
  } catch {
    return {};
  }
}

function starsText(stars) {
  return `${stars} av 5 stjärnor`;
}

function waitingText(count) {
  return count === 1 ? '1 recension väntar på dig under Mitt konto.' : `${count} recensioner väntar på dig under Mitt konto.`;
}

function fieldValues() {
  return Object.fromEntries(FIELDS.map((field) => [field, element(`review-${field}`).value]));
}

export function createReviews({ send, sessionExpired, epoch, generalText, askRemoval, describedButton, cell, isFocusFree, onLateError, userStep }) {
  // Ökas när korten öppnas eller töms: ett svar till en tidigare öppning skrivs inte.
  let opening = 0;
  // Ökas vid varje hämtning, och när ett sparat svar gör en tidigare hämtning gammal.
  let latestReview = 0;
  let latestList = 0;
  let isOwner = false;
  // Det servern senast fyllde fälten med. Ett fält som skiljer sig har användaren ändrat.
  let filled = {};
  let rowButtons = [];
  // Sant när ägarens felrad gäller hämtningen av listan. Bara det felet tar nästa hämtning bort.
  let isListError = false;

  const setBusy = (isBusy) => {
    for (const id of ['review-submit', 'review-remove', 'review-retry']) {
      element(id).disabled = isBusy;
    }
  };

  const clearErrors = () => {
    element('review-error').textContent = '';
    for (const field of FIELDS) {
      element(`error-review-${field}`).textContent = '';
    }
  };

  const reset = () => {
    opening += 1;
    rowButtons = [];
    isListError = false;
    filled = Object.fromEntries(FIELDS.map((field) => [field, '']));
    setBusy(false);
    clearErrors();
    for (const field of FIELDS) {
      element(`review-${field}`).value = '';
      element(`review-own-${field}`).textContent = '';
    }
    for (const id of ['review-status', 'review-admin-error']) {
      element(id).textContent = '';
    }
    element('review-question').replaceChildren();
    for (const status of REVIEW_STATUSES) {
      element(`review-admin-${status}`).replaceChildren();
      element(`review-admin-${status}-empty`).textContent = '';
    }
    for (const id of ['review-status', 'review-form', 'review-own', 'review-remove', 'review-question', 'review-retry', 'review-admin-lists']) {
      element(id).hidden = true;
    }
  };

  const renderWaiting = (count) => {
    element('review-waiting').textContent = count === 0 ? '' : waitingText(count);
    element('review-waiting').hidden = count === 0;
  };

  const clear = () => {
    reset();
    isOwner = false;
    renderWaiting(0);
    element('review-card').hidden = true;
    element('review-admin-card').hidden = true;
  };

  // Ett anrop. status är null när det avvisades. Svaret är null när det hör till en tidigare
  // öppning eller ett tidigare konto, eller när kontot inte är inloggat längre. onStale får
  // svaret på en ändring som en tidigare öppning av samma konto skickade.
  const request = async (method, url, { body, onStale, isExpired = sessionExpired } = {}) => {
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
      void onStale?.({ status: response?.status ?? null, body: answer });
      return null;
    }
    if (response !== null && isExpired(response)) {
      return null;
    }
    return { status: response?.status ?? null, body: answer };
  };

  // known är fältens värden när anropet skickades: det som har ändrats sedan dess står kvar.
  const renderReview = (review, known) => {
    const hasReview = review !== null;
    element('review-card').hidden = isOwner && !hasReview;
    element('review-remove').hidden = !hasReview;
    element('review-own').hidden = !isOwner || !hasReview;
    element('review-form').hidden = isOwner;
    if (isOwner) {
      element('review-own-stars').textContent = hasReview ? starsText(review.stars) : '';
      element('review-own-name').textContent = hasReview ? review.name : '';
      element('review-own-body').textContent = hasReview ? review.body : '';
      return;
    }
    element('review-status').textContent = hasReview ? STATUS_TEXTS[review.status] : '';
    element('review-status').hidden = !hasReview;
    const now = fieldValues();
    filled = Object.fromEntries(FIELDS.map((field) => [field, hasReview ? String(review[field]) : '']));
    for (const field of FIELDS.filter((name) => now[name] === known[name])) {
      element(`review-${field}`).value = filled[field];
    }
  };

  const loadReview = async () => {
    latestReview += 1;
    const reviewRequest = latestReview;
    const answer = await request('GET', REVIEW_PATH);
    if (answer === null || reviewRequest !== latestReview) {
      return;
    }
    if (answer.status !== 200 || answer.body.review === undefined) {
      element('review-card').hidden = false;
      element('review-error').textContent = generalText(answer.body);
      element('review-retry').hidden = false;
      return;
    }
    if (!element('review-retry').hidden) {
      element('review-retry').hidden = true;
      element('review-error').textContent = '';
    }
    renderReview(answer.body.review, filled);
  };

  // Hämtar om efter ett svar till en tidigare öppning, som kan ha hämtat före ändringen, och
  // säger sedan till om ändringen inte gick igenom. failure ger felet, eller tom text.
  const lateAnswer = (load, label, failure, show) => async (answer) => {
    const lateEpoch = epoch();
    const text = failure(answer, await load());
    if (text === '' || lateEpoch !== epoch()) {
      return;
    }
    if (element('account-view').hidden) {
      onLateError(`${label}: ${text}`);
    } else {
      show(text, `${label}: ${text}`);
    }
  };

  const focusFirst = (...targets) => {
    for (const target of targets) {
      target.focus();
      if (document.activeElement === target) {
        return;
      }
    }
  };

  // Sparar eller tar bort. Webbläsaren kan skicka om en borttagning som lyckades, och då är
  // svaret 404: med isMissingDone räknas det som gjort.
  const change = async (opener, method, { body, isMissingDone = false, failed }) => {
    const sent = fieldValues();
    const sentStep = userStep();
    element('review-question').hidden = true;
    clearErrors();
    setBusy(true);
    const isRemovedBy = ({ status }) => status === 204 || (isMissingDone && status === 404);
    const answer = await request(method, REVIEW_PATH, {
      body,
      onStale: lateAnswer(
        loadReview,
        failed,
        // 401 och 409, ett annat konto, visar hämtningen.
        (late) => (isRemovedBy(late) || [200, 401, 409].includes(late.status) ? '' : generalText(late.body)),
        (text, labelled) => {
          element('review-error').textContent = labelled;
        }
      )
    });
    if (answer === null) {
      return;
    }
    setBusy(false);
    const isRemoved = isRemovedBy(answer);
    const isSaved = answer.status === 200 && answer.body.review !== undefined;
    const targets = [element('review-status'), element('review-title'), element('review-admin-title')];
    let failure = '';
    if (isRemoved || isSaved) {
      latestReview += 1;
      element('review-retry').hidden = true;
      renderReview(isRemoved ? null : answer.body.review, sent);
    } else {
      const fieldErrors = Array.isArray(answer.body.fieldErrors) ? answer.body.fieldErrors.filter(({ field }) => FIELDS.includes(field)) : [];
      for (const { field, message } of fieldErrors) {
        element(`error-review-${field}`).textContent = message;
      }
      if (fieldErrors.length === 0) {
        element('review-error').textContent = generalText(answer.body);
      }
      failure = generalText(answer.body);
      targets.unshift(fieldErrors.length === 0 ? opener : element(`review-${fieldErrors[0].field}`));
    }
    if (element('account-view').hidden) {
      if (failure !== '') {
        onLateError(`${failed}: ${failure}`);
      }
      return;
    }
    if (isFocusFree(element('review-card'), sentStep)) {
      focusFirst(...targets);
    }
  };

  const setListBusy = (isBusy) => {
    for (const button of rowButtons) {
      button.disabled = isBusy;
    }
  };

  const adminRow = (review, number) => {
    const row = cell('review-row', '', 'li');
    row.append(
      cell('review-row-stars', starsText(review.stars), 'p'),
      cell('review-row-name', review.name, 'p'),
      cell('review-row-body', review.body, 'p'),
      cell('review-row-written', `Skriven ${review.updatedAt.slice(0, 10)}`, 'p'),
      ...CHOICES[review.status].map(({ label, status }) => (
        describedButton('secondary', label, `${label} recension ${number} av ${review.name}`, (button) => {
          void judge(button, review, status);
        })
      ))
    );
    return row;
  };

  // Utan svar visas ingenting: gamla rader får inte avgöras.
  const renderList = (reviews) => {
    element('review-admin-lists').hidden = reviews === null;
    const rows = (reviews ?? []).map((review, index) => ({ status: review.status, node: adminRow(review, index + 1) }));
    rowButtons = rows.flatMap(({ node }) => [...node.children].filter(({ type }) => type === 'button'));
    for (const status of REVIEW_STATUSES) {
      const nodes = rows.filter((row) => row.status === status).map(({ node }) => node);
      element(`review-admin-${status}`).replaceChildren(...nodes);
      element(`review-admin-${status}-empty`).textContent = nodes.length === 0 ? EMPTY_LIST_TEXT : '';
    }
  };

  // Kontot godkänner inte recensioner, eller inte längre.
  const showNotOwner = () => {
    renderWaiting(0);
    renderList(null);
    element('review-admin-error').textContent = NOT_OWNER_TEXT;
  };

  // Ger null när svaret inte ska skrivas, annars KNOWN, FAILED eller NOT_OWNER.
  const loadList = async () => {
    latestList += 1;
    const listRequest = latestList;
    const answer = await request('GET', LIST_PATH);
    if (answer === null || listRequest !== latestList) {
      return null;
    }
    if (answer.status === 404) {
      isListError = true;
      showNotOwner();
      return NOT_OWNER;
    }
    const isKnown = answer.status === 200 && Array.isArray(answer.body.reviews) && Number.isSafeInteger(answer.body.waiting);
    renderWaiting(isKnown ? answer.body.waiting : 0);
    renderList(isKnown ? answer.body.reviews : null);
    if (!isKnown || isListError) {
      element('review-admin-error').textContent = isKnown ? '' : generalText(answer.body);
      isListError = !isKnown;
    }
    return isKnown ? KNOWN : FAILED;
  };

  // Vad ägaren ska få veta efter avgörandet och hämtningen av listan, eller tom text.
  const judgeFailure = ({ status, body }, listState) => {
    if (status === 404 || listState === NOT_OWNER) {
      return NOT_OWNER_TEXT;
    }
    if (status === 204) {
      return listState === FAILED ? LIST_LOST_TEXT : '';
    }
    // Texten för 409 säger att listan är hämtad. Är den inte det gäller felet från hämtningen.
    return status === 409 && listState === FAILED ? element('review-admin-error').textContent : generalText(body);
  };

  const showJudgeFailure = (text, shown = text) => {
    if (text === NOT_OWNER_TEXT) {
      showNotOwner();
    } else {
      element('review-admin-error').textContent = text === LIST_LOST_TEXT ? text : shown;
    }
  };

  const judge = async (button, review, status) => {
    const sentStep = userStep();
    setListBusy(true);
    element('review-admin-error').textContent = '';
    const answer = await request('PUT', `${LIST_PATH}/${encodeURIComponent(review.id)}`, {
      body: { status },
      onStale: lateAnswer(
        loadList,
        `Recensionen av ${review.name}`,
        (late, listState) => (late.status === 401 ? '' : judgeFailure(late, listState)),
        showJudgeFailure
      ),
      // 409 betyder här att recensionen har ändrats. Hör kakan till ett annat konto säger
      // hämtningen av listan det.
      isExpired: (response) => response.status !== 409 && sessionExpired(response)
    });
    if (answer === null) {
      return;
    }
    let listState = KNOWN;
    if (answer.status === 204 || answer.status === 409) {
      listState = await loadList();
      if (listState === null) {
        return;
      }
    }
    const failure = judgeFailure(answer, listState);
    showJudgeFailure(failure);
    setListBusy(false);
    const target = [204, 404, 409].includes(answer.status) ? element('review-admin-title') : button;
    if (element('account-view').hidden) {
      if (failure !== '') {
        onLateError(`Recensionen av ${review.name}: ${failure}`);
      }
      return;
    }
    if (isFocusFree(element('review-admin-card'), sentStep)) {
      target.focus();
    }
  };

  // Anropas när kontot är känt. Ägaren får veta hur många som väntar.
  const start = (owner) => {
    isOwner = owner;
    if (isOwner) {
      void loadList();
    }
  };

  const open = () => {
    reset();
    element('review-intro').hidden = isOwner;
    element('review-card').hidden = isOwner;
    element('review-admin-card').hidden = !isOwner;
    if (isOwner) {
      void loadList();
    }
    void loadReview();
  };

  element('review-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!element('review-submit').disabled) {
      void change(element('review-submit'), 'PUT', { body: fieldValues(), failed: 'Recensionen sparades inte' });
    }
  });
  element('review-remove').addEventListener('click', () => {
    askRemoval(element('review-question'), element('review-remove'), isOwner ? OWNER_REMOVE_QUESTION : REMOVE_QUESTION, () => {
      void change(element('review-remove'), 'DELETE', { isMissingDone: true, failed: 'Recensionen togs inte bort' });
    });
  });
  element('review-retry').addEventListener('click', () => {
    element('review-retry').hidden = true;
    element('review-error').textContent = '';
    element('review-title').focus();
    void loadReview();
  });

  return { start, open, clear };
}
