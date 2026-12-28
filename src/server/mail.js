import { isProduction } from './env.js';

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

// Synliga ASCII-tecken utan citattecken. Med andra tecken avvisar fetch huvudet
// med ett fel vars text innehåller nyckeln.
const KEY_PATTERN = /^[\x21\x23-\x26\x28-\x7E]+$/;
const ADDRESS_PATTERN = /^[^\s"'<>@]+@[^\s"'<>@]+$/;
const NAMED_ADDRESS_PATTERN = /^[^"'<>\x00-\x1F\x7F]+ <[^\s"'<>@]+@[^\s"'<>@]+>$/;
const ERROR_NAME_PATTERN = /^[A-Za-z0-9_]{1,50}$/;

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

export function safeName(value) {
  return typeof value === 'string' && ERROR_NAME_PATTERN.test(value) ? value : UNKNOWN_ERROR;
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

async function resendErrorName(response) {
  try {
    return safeName((await response.json())?.name);
  } catch {
    return UNKNOWN_ERROR;
  }
}

async function sendMail({ email, subject, text, terminalLine }) {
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
      body: JSON.stringify({ from: settings.from, to: [email], subject, text }),
      signal: AbortSignal.timeout(MAIL_TIMEOUT_MS)
    });
  } catch (error) {
    const name = safeName(error?.cause?.code ?? error?.name);
    console.error(`Oklart om mejlet skickades: inget svar från Resend (${name}).`);
    return 'unknown';
  }
  if (!response.ok) {
    logNotSent(`Resend svarade ${response.status} (${await resendErrorName(response)}).`);
    return 'failed';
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
  const outcome = await sendMail({
    email,
    subject: RESET_MAIL_SUBJECT,
    text: resetMailText(link),
    terminalLine: `Länk för nytt lösenord till ${email}: ${link}`
  });
  return outcome === 'sent';
}
