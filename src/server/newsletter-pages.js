import { fillTemplate, shareTags } from './seo.js';

// Nyhetsbrevets delar av sidorna (ARKITEKTUR.md, "Etapp 8, paket 8.5", "Sidorna").
const FORM_PLACEHOLDER = '{{NYHETSBREV}}';
const POLICY_PLACEHOLDER = '{{NYHETSBREVPOLICY}}';
export const NEWSLETTER_END_PAGE = '/nyhetsbrev/avsluta';
export const NEWSLETTER_SCRIPT_PATH = '/nyhetsbrev.js';

const FORM_HTML = `<section class="nyhetsbrev" id="nyhetsbrev" hidden>
<div class="block block-smal">
<h2>Nyhetsbrev</h2>
<p>Ingen spam. Avprenumerera när du vill.</p>
<form class="raknare-form" id="newsletter-form" novalidate>
<div class="raknare-falt">
  <label for="newsletter-email">E-postadress</label>
  <input id="newsletter-email" name="email" type="email" inputmode="email" autocomplete="email" aria-describedby="newsletter-error" />
  <p class="raknare-fel" id="newsletter-error" role="alert"></p>
</div>
<button class="knapp knapp-fylld" id="newsletter-submit" type="submit">Prenumerera</button>
</form>
<p id="newsletter-done" role="status" tabindex="-1"></p>
<p class="artikel-not">Så hanterar vi din adress: <a href="/integritet">integritetspolicyn</a>.</p>
</div>
<script type="module" src="/nyhetsbrev.js"></script>
</section>`;

const POLICY_HTML = `<h2>Nyhetsbrevet</h2>
<p>Anmäler du dig till nyhetsbrevet sparar vi din e-postadress, när du anmälde dig och när du bekräftade. Vi gör det med ditt samtycke, och adressen används bara till nyhetsbrevet. Du behöver inget konto för att få det, och det påverkas inte om du byter adress på kontot eller tar bort det.</p>
<p>Du får inget nyhetsbrev förrän du har bekräftat med länken i mejlet vi skickar. Länken gäller i sju dagar. Bekräftar du inte tas adressen bort efter det, nästa gång någon anmäler sig eller avslutar.</p>
<p>För att stoppa den som skickar många mejl sparar vi också e-postadressen, IP-adressen och tidpunkten för varje anmälan. De rensas när ett dygn har gått, nästa gång någon anmäler sig eller begär ett mejl om sitt konto.</p>
<p>Du kan avsluta när du vill med länken som står i varje mejl. Då tas adressen bort ur databasen direkt. Mejlen skickas genom Resend, som lagrar dem i USA i 30 dagar.</p>`;

const PAGES = Object.freeze(Object.assign(Object.create(null), {
  '/nyhetsbrev/bekrafta': {
    title: 'Bekräfta nyhetsbrevet',
    description: 'Bekräfta att du vill ha nyhetsbrevet från Hem och Ekonomi.',
    action: 'bekrafta',
    button: 'Ja, jag vill ha nyhetsbrevet'
  },
  [NEWSLETTER_END_PAGE]: {
    title: 'Avsluta nyhetsbrevet',
    description: 'Avsluta nyhetsbrevet från Hem och Ekonomi.',
    action: 'avsluta',
    button: 'Avsluta nyhetsbrevet'
  }
}));

// En platshållare som inte ska synas blir ingenting. Policyn visas så länge det går att avsluta.
export function insertNewsletter(html, hasForm, hasPolicy = hasForm) {
  return html.replace(FORM_PLACEHOLDER, () => (hasForm ? FORM_HTML : '')).replace(POLICY_PLACEHOLDER, () => (hasPolicy ? POLICY_HTML : ''));
}

export function isNewsletterPage(pathname) {
  return PAGES[pathname] !== undefined;
}

// template är artiklarnas mall.html.
export function renderNewsletterPage(template, pathname) {
  const { title, description, action, button } = PAGES[pathname];
  return fillTemplate(template, {
    TITEL: `${title} | Hem och Ekonomi`,
    BESKRIVNING: description,
    SKRIPT: `<script type="module" src="${NEWSLETTER_SCRIPT_PATH}"></script>`,
    SOKVAG: pathname,
    OGTYP: 'website',
    DELNING: shareTags(null),
    JSONLD: '',
    INNEHALL: `<section class="nyhetsbrev">
<div class="block block-smal">
<h1>${title}</h1>
<button class="knapp knapp-fylld" id="newsletter-action" type="button" data-action="${action}" hidden>${button}</button>
<p id="newsletter-result" role="status" tabindex="-1"></p>
<noscript><p>Sidan behöver JavaScript.</p></noscript>
</div>
</section>`
  });
}
