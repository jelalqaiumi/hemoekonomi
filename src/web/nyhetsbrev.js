// Nyhetsbrevet (ARKITEKTUR.md, "Etapp 8, paket 8.5"): formuläret på startsidan och knappen
// på sidorna som länkarna i mejlet leder till. Det som inte fungerar utan skript är dolt
// tills lyssnaren finns.
const GENERAL_ERROR = 'Det gick inte att nå servern. Försök igen.';
const SHOWN_ERRORS = [400, 404, 410, 429];
const DONE_TEXTS = {
  bekrafta: 'Klart. Du får nyhetsbrevet.',
  avsluta: 'Klart. Adressen är borttagen och du får inga fler nyhetsbrev.'
};

const element = (id) => document.querySelector(`#${id}`);

// Svaret är texten för felet, eller null när servern svarade med doneStatus.
async function send(path, body, doneStatus) {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (response.status === doneStatus) {
      return null;
    }
    const answer = SHOWN_ERRORS.includes(response.status) ? await response.json() : null;
    return typeof answer?.error === 'string' ? answer.error : GENERAL_ERROR;
  } catch {
    return GENERAL_ERROR;
  }
}

function showForm() {
  const form = element('newsletter-form');
  const field = element('newsletter-email');
  const button = element('newsletter-submit');
  const error = element('newsletter-error');
  const done = element('newsletter-done');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) {
      return;
    }
    button.disabled = true;
    error.textContent = '';
    const text = await send('/api/nyhetsbrev', { email: field.value }, 202);
    button.disabled = false;
    if (text !== null) {
      error.textContent = text;
      field.focus();
      return;
    }
    form.hidden = true;
    done.textContent = 'Kolla din mejl. Är adressen inte redan med får du snart en länk att bekräfta med.';
    done.focus();
  });
  element('nyhetsbrev').hidden = false;
}

function showAction() {
  const button = element('newsletter-action');
  const result = element('newsletter-result');
  const action = button.getAttribute('data-action');
  // Länken som visas. Ett nytt objekt per länk, så att ett sent svar för en äldre känns igen.
  let link;

  const readLink = () => {
    const token = new URLSearchParams(location.hash.slice(1)).get('token');
    history.replaceState(null, '', location.pathname);
    link = { token };
    const isComplete = token !== null && token !== '';
    button.hidden = !isComplete;
    button.disabled = false;
    result.textContent = isComplete ? '' : 'Länken är inte komplett. Öppna den direkt från mejlet.';
  };

  button.addEventListener('click', async () => {
    const sentLink = link;
    button.disabled = true;
    result.textContent = '';
    const text = await send(`/api/nyhetsbrev/${action}`, { token: sentLink.token }, 204);
    if (link !== sentLink) {
      return;
    }
    button.disabled = false;
    result.textContent = text ?? DONE_TEXTS[action];
    if (text !== null) {
      button.focus();
      return;
    }
    button.hidden = true;
    result.focus();
  });
  // En länk som öppnas i samma flik ändrar bara delen efter #, och då laddas sidan inte om.
  window.addEventListener('hashchange', readLink);
  readLink();
}

if (element('newsletter-form') !== null) {
  showForm();
} else {
  showAction();
}
