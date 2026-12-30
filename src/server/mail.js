import { monthName } from '../core/dates.js';
import { isProduction } from './env.js';
import { safeName } from './log.js';

// Ägare av alla utskick (ARKITEKTUR.md del 14, "Mejlen: src/server/mail.js").
// Loggen innehåller aldrig adress, kod, länk, nyckel, error.message eller
// Resends message, utom terminalraden utanför drift.
export const MAIL_TIMEOUT_MS = 10000;

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const SENDER_NAME = 'Hem och Ekonomi';
const CODE_MAIL_SUBJECT = 'Din kod till Hem och Ekonomi';
const ACCOUNT_EXISTS_MAIL_SUBJECT = 'Du har redan ett konto i Hem och Ekonomi';
const RESET_MAIL_SUBJECT = 'Nytt lösenord till Hem och Ekonomi';

const KEY_MISSING = 'RESEND_API_KEY saknas.';
const KEY_INVALID = 'RESEND_API_KEY innehåller otillåtna tecken.';
const FROM_MISSING = 'RESEND_FROM saknas.';
const FROM_INVALID = 'RESEND_FROM är ingen giltig avsändare.';
const UNKNOWN_ERROR = 'okänt fel';
const REQUEST_TIMEOUT = 408;
const TOO_MANY_REQUESTS = 429;
// Svaren som gäller mottagaren, inte nyckeln, domänen eller kvoten.
const RECIPIENT_STATUSES = Object.freeze([400, 422]);
const INVALID_SENDER = 'invalid_from_address';

// Synliga ASCII-tecken utan citattecken. Med andra tecken avvisar fetch huvudet
// med ett fel vars text innehåller nyckeln.
const KEY_PATTERN = /^[\x21\x23-\x26\x28-\x7E]+$/;
const ADDRESS_PATTERN = /^[^\s"'<>@]+@[^\s"'<>@]+$/;
const NAMED_ADDRESS_PATTERN = /^[^"'<>\x00-\x1F\x7F]+ <[^\s"'<>@]+@[^\s"'<>@]+>$/;

function trimmed(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function mailSettings(env = process.env) {
  const key = trimmed(env.RESEND_API_KEY);
  if (key === '') {
    return { message: KEY_MISSING };
  }
  if (!KEY_PATTERN.test(key)) {
    return { message: KEY_INVALID };
  }
  const from = trimmed(env.RESEND_FROM);
  if (from === '') {
    return { message: FROM_MISSING };
  }
  if (ADDRESS_PATTERN.test(from)) {
    return { key, from: `${SENDER_NAME} <${from}>` };
  }
  if (NAMED_ADDRESS_PATTERN.test(from)) {
    return { key, from };
  }
  return { message: FROM_INVALID };
}

function codeMailText(code) {
  return [
    'Hej!',
    '',
    'Din kod för att skapa ett konto i Hem och Ekonomi är:',
    '',
    code,
    '',
    'Skriv in den på sidan där du skapar kontot. Den gäller i 15 minuter och kan bara användas en gång.',
    '',
    'Har du inte försökt skapa ett konto kan du strunta i det här mejlet. Inget konto skapas utan koden. Lämna inte ut den till någon.'
  ].join('\n');
}

function accountExistsMailText(link) {
  return [
    'Hej!',
    '',
    'Någon (förhoppningsvis du) har försökt skapa ett konto med din e-postadress. Du har redan ett konto, så inget nytt har skapats och ditt lösenord är oförändrat.',
    '',
    'Logga in här:',
    '',
    link,
    '',
    'Har du glömt lösenordet klickar du på Glömt lösenordet? på samma sida.',
    '',
    'Var det inte du kan du strunta i det här mejlet.'
  ].join('\n');
}

function resetMailText(link) {
  return [
    'Hej!',
    '',
    'Någon (förhoppningsvis du) har bett om ett nytt lösenord till Hem och Ekonomi.',
    'Öppna länken nedan för att välja ett nytt lösenord. Länken gäller i en timme.',
    '',
    link,
    '',
    'Har du inte bett om det kan du strunta i det här mejlet. Ditt lösenord är oförändrat.'
  ].join('\n');
}

function logNotSent(message) {
  console.error(`Mejlet skickades inte: ${message}`);
}

function isRefusal(status) {
  return status >= 400 && status < 500 && status !== REQUEST_TIMEOUT;
}

async function resendErrorName(response) {
  try {
    return safeName((await response.json())?.name);
  } catch {
    return UNKNOWN_ERROR;
  }
}

function mailingOutcome(status, name) {
  if (status === TOO_MANY_REQUESTS) {
    return 'limited';
  }
  return RECIPIENT_STATUSES.includes(status) && name !== INVALID_SENDER ? 'refused' : 'failed';
}

// isMailing gäller påminnelser och månadsrapporter: bara för dem ger 429 utfallet limited,
// ett nej om mottagaren refused och ett svar som inte är ett tydligt nej unknown. Allt annat
// får failed för varje felsvar.
async function sendMail({ email, subject, text, terminalLine, headers, isMailing = false }) {
  const settings = mailSettings();
  if (settings.message === KEY_MISSING && !isProduction()) {
    console.log(terminalLine);
    return 'sent';
  }
  if (settings.message !== undefined) {
    logNotSent(settings.message);
    return 'failed';
  }
  let response;
  try {
    response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${settings.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: settings.from, to: [email], subject, text, headers }),
      signal: AbortSignal.timeout(MAIL_TIMEOUT_MS)
    });
  } catch (error) {
    const name = safeName(error?.cause?.code ?? error?.name);
    console.error(`Oklart om mejlet skickades: inget svar från Resend (${name}).`);
    return 'unknown';
  }
  if (!response.ok) {
    const name = await resendErrorName(response);
    const answer = `Resend svarade ${response.status} (${name}).`;
    if (isMailing && !isRefusal(response.status)) {
      console.error(`Oklart om mejlet skickades: ${answer}`);
      return 'unknown';
    }
    logNotSent(answer);
    return isMailing ? mailingOutcome(response.status, name) : 'failed';
  }
  return 'sent';
}

export async function sendCodeMail(email, code) {
  return sendMail({
    email,
    subject: CODE_MAIL_SUBJECT,
    text: codeMailText(code),
    terminalLine: `Kod för nytt konto till ${email}: ${code}`
  });
}

export async function sendAccountExistsMail(email, link) {
  return sendMail({
    email,
    subject: ACCOUNT_EXISTS_MAIL_SUBJECT,
    text: accountExistsMailText(link),
    terminalLine: `Adressen ${email} har redan ett konto. Logga in: ${link}`
  });
}

export async function sendResetMail(email, link) {
  return sendMail({
    email,
    subject: RESET_MAIL_SUBJECT,
    text: resetMailText(link),
    terminalLine: `Länk för nytt lösenord till ${email}: ${link}`
  });
}

// Mejlen för kontots koder (ARKITEKTUR.md, "Etapp 1", "Mejlen").
function paragraphs(...parts) {
  return ['Hej!', ...parts].join('\n\n');
}

export async function sendDeleteCodeMail(email, code) {
  return sendMail({
    email,
    subject: 'Kod för att ta bort ditt konto i Hem och Ekonomi',
    text: paragraphs(
      `Din kod för att ta bort kontot ${email} i Hem och Ekonomi är:`,
      code,
      'Skriv in den under Mitt konto. Den gäller i 15 minuter. När du bekräftar tas kontot och allt du har sparat bort för gott.',
      'Har du inte bett om det kan någon annan ditt lösenord. Lämna inte ut koden. Välj ett nytt lösenord med Glömt lösenordet? på inloggningssidan, så loggas alla ut.'
    ),
    terminalLine: `Kod för att ta bort kontot ${email}: ${code}`
  });
}

export async function sendOldEmailCodeMail(email, code) {
  return sendMail({
    email,
    subject: 'Kod för att byta e-postadress i Hem och Ekonomi',
    text: paragraphs(
      `Någon (förhoppningsvis du) vill byta e-postadress för kontot ${email} i Hem och Ekonomi. Koden från den här adressen är:`,
      code,
      'Skriv in den under Mitt konto, tillsammans med koden som har skickats till den nya adressen. Den gäller i 15 minuter.',
      'Har du inte bett om det är någon annan inloggad på ditt konto. Lämna inte ut koden. Välj ett nytt lösenord med Glömt lösenordet? på inloggningssidan, så loggas alla ut.'
    ),
    terminalLine: `Kod till den gamla adressen ${email}: ${code}`
  });
}

export async function sendNewEmailCodeMail(email, code) {
  return sendMail({
    email,
    subject: 'Bekräfta din nya e-postadress i Hem och Ekonomi',
    text: paragraphs(
      'Någon (förhoppningsvis du) vill använda den här adressen för sitt konto i Hem och Ekonomi. Koden från den här adressen är:',
      code,
      'Skriv in den under Mitt konto, tillsammans med koden som har skickats till den gamla adressen. Den gäller i 15 minuter.',
      'Var det inte du kan du strunta i det här mejlet. Lämna inte ut koden till någon.'
    ),
    terminalLine: `Kod till den nya adressen ${email}: ${code}`
  });
}

export async function sendNewEmailTakenMail(email) {
  return sendMail({
    email,
    subject: 'Adressen har redan ett konto i Hem och Ekonomi',
    text: paragraphs(
      'Någon (förhoppningsvis du) har försökt byta till den här adressen för ett konto i Hem och Ekonomi. Adressen har redan ett eget konto, så bytet går inte att göra.',
      'Var det du kan du logga in på det andra kontot, eller välja en annan adress. Var det inte du kan du strunta i det här mejlet.'
    ),
    terminalLine: `Adressen ${email} har redan ett konto, så bytet går inte att göra.`
  });
}

export async function sendEmailChangedMail(email) {
  return sendMail({
    email,
    subject: 'Din e-postadress i Hem och Ekonomi har bytts',
    text: paragraphs(
      `E-postadressen för kontot ${email} i Hem och Ekonomi har bytts. Du loggar nu in med den nya adressen, och den här adressen används inte längre.`,
      'Var det inte du? Skriv till info@hemochekonomi.se så fort du kan.'
    ),
    terminalLine: `Adressen till kontot har bytts. Besked till ${email}.`
  });
}

// Inbjudan till en partner (ARKITEKTUR.md, "Etapp 6.6a", "Mejlet").
export async function sendPartnerInviteMail(email, { inviter, link }) {
  return sendMail({
    email,
    subject: 'Inbjudan till Hem och Ekonomi',
    text: paragraphs(
      `${inviter} vill koppla ihop sitt konto i Hem och Ekonomi med ditt, som partner.`,
      'Öppna länken för att svara. Logga in eller skapa ett konto med den här e-postadressen. Länken gäller i sju dagar.',
      link,
      'Att tacka ja visar ingenting av din budget. Var och en väljer sedan själv om partnern får se den.',
      'Känner du inte igen adressen kan du strunta i det här mejlet. Då händer ingenting.'
    ),
    terminalLine: `Inbjudan till ${email}: ${link}`
  });
}

export async function sendNewsletterConfirmMail(email, confirmLink, endLink) {
  return sendMail({
    email,
    subject: 'Bekräfta nyhetsbrevet från Hem och Ekonomi',
    text: paragraphs(
      'Någon (förhoppningsvis du) har anmält den här adressen till nyhetsbrevet från Hem och Ekonomi. Öppna länken för att bekräfta. Den gäller i sju dagar.',
      confirmLink,
      'Var det inte du kan du strunta i det här mejlet. Du får inget nyhetsbrev utan att bekräfta.',
      `Du kan avsluta när du vill med den här länken:\n${endLink}`
    ),
    terminalLine: `Bekräfta nyhetsbrevet för ${email}: ${confirmLink}`
  });
}

// Mejlen ur utskicken (ARKITEKTUR.md, "Etapp 5.7"). Terminalraden saknar adress och
// innehåll, eftersom de bär uppgifter ur budgeten.
async function sendMailing({ email, subject, text, terminalLine, unsubscribeUrl }) {
  return sendMail({
    email,
    subject,
    text,
    terminalLine,
    headers: {
      'List-Unsubscribe': `<${unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
    },
    isMailing: true
  });
}

export async function sendReminderMail(email, { text, unsubscribeUrl }) {
  return sendMailing({
    email,
    subject: 'Påminnelse från Hem och Ekonomi',
    text,
    terminalLine: 'En påminnelse skulle ha mejlats.',
    unsubscribeUrl
  });
}

export async function sendReportMail(email, { month, text, unsubscribeUrl }) {
  return sendMailing({
    email,
    subject: `Din månadsrapport för ${monthName(month)} ${month.slice(0, 4)}`,
    text,
    terminalLine: 'En månadsrapport skulle ha mejlats.',
    unsubscribeUrl
  });
}
