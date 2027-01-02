import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { COMPARISON_VISIBLE } from '../core/comparison-visible.js';
import { todayIso } from '../core/dates.js';
import { UNEXPECTED_MESSAGE, UNPARSABLE_MESSAGE, handleApiRequest } from './api.js';
import {
  ARTICLES_PATH,
  articlePaths,
  createArticleStore,
  insertArticles,
  rateCurrency,
  renderArticleList,
  renderArticlePage
} from './articles.js';
import { isTrustProxyValid, readSessionToken } from './auth.js';
import { backgroundIdle } from './background.js';
import { CALCULATOR_PATHS, EMBED_PATHS, renderCalculatorPage, renderEmbedPage } from './calculators.js';
import { redirectTarget } from './canonical-host.js';
import { CHECKLISTS_LINK, CHECKLISTS_PATH, checklistPaths, createChecklistStore, pdfPath, renderChecklistPage } from './checklists.js';
import { closeDatabase, DATABASE_MESSAGES, getDatabase, hasPostgresUrl, UpgradeError } from './db.js';
import { isProduction } from './env.js';
import { GLOSSARY_LINK, GLOSSARY_PATH, createGlossaryStore, glossaryPaths, renderGlossaryPage } from './glossary.js';
import { errorLabel, logError, requestLabel } from './log.js';
import { insertMailTexts } from './mail-texts.js';
import { MAILING_KEY_WARNING, isMailingKeyMalformed, isMailingOn } from './mailing-job.js';
import { NEWSLETTER_END_PAGE, NEWSLETTER_SCRIPT_PATH, insertNewsletter, isNewsletterPage, renderNewsletterPage } from './newsletter-pages.js';
import { canEndNewsletter, isNewsletterOpen } from './newsletter.js';
import { getArticleDir, getCoreDir, getImageDir, getWebDir } from './paths.js';
import { publicBaseUrl } from './public-url.js';
import { readCachedExchangeRates } from './rates.js';
import { sendCacheable } from './respond.js';
import { publishedReviews, refreshPublished, scheduleReread } from './reviews.js';
import { insertReviews } from './review-row.js';
import { INDEXED_PATHS, NOINDEX_PATHS, renderPage, robotsTxt, sitemapXml } from './seo.js';
import { createTipStore, insertTip } from './tips.js';
import { visits } from './visits.js';

const DEFAULT_PORT = 3000;

export function resolveHost(env = process.env) {
  if (typeof env.HOST === 'string' && env.HOST.trim() !== '') {
    return env.HOST.trim();
  }
  return env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1';
}

const START_MESSAGES = Object.freeze({
  addressInUse: (port) => `Port ${port} är upptagen. Stäng programmet som använder porten, `
    + 'eller sätt PORT till ett annat portnummer och starta om Hem och Ekonomi.',
  accessDenied: (port) => `Port ${port} gick inte att öppna: åtkomst nekades. Sätt PORT till ett annat portnummer.`,
  databaseFailed: 'Databasen gick inte att öppna. Kontrollera DATABASE_URL och försök igen.',
  upgradeFailed: 'Uppgraderingen av databasen avbröts. Inget är halvt sparat. Publicera igen. Hjälper det inte: se README.',
  missingAppUrl: 'APP_URL saknas eller är ingen giltig adress. Sätt den till appens adress med https:// först och inget efter domänen, och starta om.',
  invalidTrustProxy: 'TRUST_PROXY har ett ogiltigt värde. Använd 1 eller sista:1 till sista:5.',
  invalidDatabaseUrl: 'DATABASE_URL saknas eller har fel form. Sätt den till databasens adress, som börjar med postgresql:// i små bokstäver, utan citattecken, och starta om.',
  unexpected: (port) => `Servern kunde inte startas på port ${port}.`
});

// Längre än ett mejls tidsgräns (MAIL_TIMEOUT_MS, 10 sekunder).
const SHUTDOWN_LIMIT_MS = 15000;

// Varje svar får DEFAULT_POLICY, och sidorna byter den mot PAGE_POLICY (ARKITEKTUR.md,
// "Etapp 1", "Säkerhetshuvuden").
const DEFAULT_POLICY = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const PAGE_POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// Service workerns egna hämtningar styrs av huvudet på sw.js, inte av sidans.
const WORKER_POLICY = "default-src 'none'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// En inbäddad räknare får visas på andras sidor. Utan connect-src kan den inte anropa något.
const EMBED_POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors *";
const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()';

const HTML_TYPE = 'text/html; charset=utf-8';
const CSS_TYPE = 'text/css; charset=utf-8';
const JS_TYPE = 'text/javascript; charset=utf-8';
const TEXT_TYPE = 'text/plain; charset=utf-8';
const FONT_TYPE = 'font/woff2';
const MANIFEST_TYPE = 'application/manifest+json; charset=utf-8';
const SITEMAP_TYPE = 'application/xml; charset=utf-8';
const SEO_CACHE_CONTROL = 'public, max-age=3600';

const STATIC_ROUTES = Object.freeze(Object.assign(Object.create(null), {
  '/': { file: 'landning.html', type: HTML_TYPE },
  '/app': { file: 'index.html', type: HTML_TYPE },
  '/integritet': { file: 'integritet.html', type: HTML_TYPE },
  '/villkor': { file: 'villkor.html', type: HTML_TYPE },
  '/cookies': { file: 'cookies.html', type: HTML_TYPE },
  '/tillganglighet': { file: 'tillganglighet.html', type: HTML_TYPE },
  '/kontakt': { file: 'kontakt.html', type: HTML_TYPE },
  '/vanliga-fragor': { file: 'vanliga-fragor.html', type: HTML_TYPE },
  '/raknare': { file: 'raknare.html', type: HTML_TYPE },
  '/landning.css': { file: 'landning.css', type: CSS_TYPE },
  '/tema.css': { file: 'tema.css', type: CSS_TYPE },
  '/style.css': { file: 'style.css', type: CSS_TYPE },
  '/app.js': { file: 'app.js', type: JS_TYPE },
  '/ikoner.js': { file: 'ikoner.js', type: JS_TYPE },
  '/raknare.js': { file: 'raknare.js', type: JS_TYPE },
  '/rakna.js': { file: 'rakna.js', type: JS_TYPE },
  '/avtal.js': { file: 'avtal.js', type: JS_TYPE },
  '/import.js': { file: 'import.js', type: JS_TYPE },
  '/jamforelse.js': { file: 'jamforelse.js', type: JS_TYPE },
  '/kalender.js': { file: 'kalender.js', type: JS_TYPE },
  '/partner.js': { file: 'partner.js', type: JS_TYPE },
  '/recension.js': { file: 'recension.js', type: JS_TYPE },
  '/gemensamt.js': { file: 'gemensamt.js', type: JS_TYPE },
  '/artikel.js': { file: 'artikel.js', type: JS_TYPE },
  '/raknesida.js': { file: 'raknesida.js', type: JS_TYPE },
  '/rakneregler.js': { file: 'rakneregler.js', type: JS_TYPE },
  '/sw.js': { file: 'sw.js', type: JS_TYPE, policy: WORKER_POLICY },
  '/app.webmanifest': { file: 'app.webmanifest', type: MANIFEST_TYPE },
  '/offline.html': { file: 'offline.html', type: HTML_TYPE },
  '/offline.css': { file: 'offline.css', type: CSS_TYPE },
  [NEWSLETTER_SCRIPT_PATH]: { file: 'nyhetsbrev.js', type: JS_TYPE },
  '/typsnitt/plus-jakarta-sans.woff2': { file: 'typsnitt/plus-jakarta-sans.woff2', type: FONT_TYPE },
  '/typsnitt/OFL.txt': { file: 'typsnitt/OFL.txt', type: TEXT_TYPE }
}));

const POLICY_PATH = '/integritet';

const CORE_PREFIX = '/core/';
// Talen som jämförelsen använder lämnas inte ut så länge den är avstängd.
const COMPARISON_FILE = 'consumer-costs.js';
const CORE_FILE_PATTERN = /^[a-z0-9-]+\.js$/;

const IMAGE_PREFIX = '/bilder/';
const IMAGE_FILE_PATTERN = /^[a-z0-9-]+\.(png|svg|webp)$/;
const IMAGE_TYPES = Object.freeze(Object.assign(Object.create(null), {
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp'
}));

// Filerna svarar utan kropp. En okänd sida får en kropp: Chrome visar ett tomt svar från en
// service worker som ett nätverksfel (ARKITEKTUR.md, "Rättningar efter slutprovet som användare").
const FILE_PATH = /^\/(?:core|bilder)\/|\.[^/]*$/;

// Svaret beror bara på adressens form och på vad webbläsaren ber om, aldrig på om det finns ett
// utkast eller en stängd sida. Den som öppnar en adress ber om text/html; en bild, en stilmall
// eller ett skript gör det inte.
async function sendNotFound(req, res, pathname) {
  const wantsPage = !FILE_PATH.test(pathname) || (req.headers.accept ?? '').includes('text/html');
  if (!wantsPage || !['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(404);
    res.end();
    return;
  }
  const page = await fs.readFile(path.join(getArticleDir(), 'saknas.html'));
  res.writeHead(404, {
    'Content-Type': HTML_TYPE,
    'Content-Length': page.length,
    'Content-Security-Policy': PAGE_POLICY,
    'X-Robots-Tag': 'noindex'
  });
  res.end(page);
}

function sendSeoText(res, type, text) {
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': SEO_CACHE_CONTROL
  });
  res.end(text);
}

function sendJsonError(res, status, message) {
  const text = JSON.stringify({ error: message });
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text)
  });
  res.end(text);
}

function sendUnexpectedError(req, res, error) {
  logError(requestLabel(req), error);
  if (res.headersSent) {
    res.destroy();
    return;
  }
  sendJsonError(res, 500, UNEXPECTED_MESSAGE);
}

function resolveStaticFile(pathname, comparisonVisible) {
  const route = STATIC_ROUTES[pathname];
  if (route !== undefined) {
    return { filePath: path.join(getWebDir(), route.file), type: route.type, policy: route.policy };
  }

  if (pathname.startsWith(CORE_PREFIX)) {
    const name = pathname.slice(CORE_PREFIX.length);
    if (!CORE_FILE_PATTERN.test(name) || (name === COMPARISON_FILE && !comparisonVisible)) {
      return null;
    }
    return { filePath: path.join(getCoreDir(), name), type: JS_TYPE };
  }

  if (pathname.startsWith(IMAGE_PREFIX)) {
    const name = pathname.slice(IMAGE_PREFIX.length);
    const imageMatch = IMAGE_FILE_PATTERN.exec(name);
    if (imageMatch === null) {
      return null;
    }
    return { filePath: path.join(getImageDir(), name), type: IMAGE_TYPES[imageMatch[1]] };
  }

  return null;
}

async function readOrNull(filePath) {
  try {
    return await fs.readFile(filePath);
  } catch {
    return null;
  }
}

// Bakåtcachen sparar sidan med de kontouppgifter som skriptet har fyllt i
// (ARKITEKTUR.md, "Cache och komprimering").
function showsAccount(req, pathname) {
  return pathname === '/app' || (pathname === '/raknare' && readSessionToken(req) !== null);
}

async function serveStatic(req, res, pathname, today, stores, comparisonVisible) {
  const isClosed = pathname === NEWSLETTER_SCRIPT_PATH && !canEndNewsletter();
  const target = isClosed ? null : resolveStaticFile(pathname, comparisonVisible);
  const content = target === null ? null : await readOrNull(target.filePath);
  if (content === null) {
    await sendNotFound(req, res, pathname);
    return;
  }
  const headers = { 'Content-Type': target.type };
  const policy = target.type === HTML_TYPE ? PAGE_POLICY : target.policy;
  if (policy !== undefined) {
    headers['Content-Security-Policy'] = policy;
  }
  let body = content;
  if (INDEXED_PATHS.includes(pathname)) {
    const day = today();
    const source = content.toString('utf8');
    const page = insertArticles(pathname === POLICY_PATH ? insertMailTexts(source, isMailingOn()) : source, await stores.articles.read());
    const text = insertNewsletter(insertTip(page, await stores.tips.read(), day), isNewsletterOpen(), canEndNewsletter());
    const rendered = renderPage(text, publicBaseUrl(req), day.slice(0, 4));
    // Efter renderPage: det någon har skrivit i en recension får aldrig läsas som en platshållare.
    body = pathname === '/' ? insertReviews(rendered, await stores.reviews.read()) : rendered;
  }
  if (NOINDEX_PATHS.includes(pathname)) {
    headers['X-Robots-Tag'] = 'noindex';
  }
  await sendCacheable(req, res, body, headers, { stored: !showsAccount(req, pathname) });
  if (INDEXED_PATHS.includes(pathname)) {
    visits.countPage(req, pathname);
  }
}

// En SVG som öppnas för sig själv får inte köra skript eller hämta något.
const ARTICLE_IMAGE_POLICY = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

async function readArticleRate(article) {
  const currency = rateCurrency(article);
  if (currency === null) {
    return null;
  }
  try {
    const rates = await readCachedExchangeRates(await getDatabase());
    return rates.find((rate) => rate.currency === currency) ?? null;
  } catch {
    return null;
  }
}

// Skickar en sida byggd ur sidmallen. render får mallen och svarar { html, indexed }, eller
// null när sidan inte finns. Bara en sida som får indexeras räknas, alltså aldrig ett utkast.
async function sendTemplatePage(req, res, pathname, today, stores, render) {
  const page = render(await fs.readFile(path.join(getArticleDir(), 'mall.html'), 'utf8'));
  if (page === null) {
    await sendNotFound(req, res, pathname);
    return;
  }
  const html = renderPage(insertArticles(page.html, await stores.articles.read()), publicBaseUrl(req), today().slice(0, 4));
  await sendCacheable(req, res, html, {
    'Content-Type': HTML_TYPE,
    'Content-Security-Policy': PAGE_POLICY,
    ...(page.indexed ? {} : { 'X-Robots-Tag': 'noindex' })
  });
  if (page.indexed) {
    visits.countPage(req, pathname);
  }
}

// Svarar med true när sökvägen är exakt en av räknarnas (ARKITEKTUR.md, "Etapp 3").
async function serveCalculators(req, res, pathname, today, stores) {
  if (!CALCULATOR_PATHS.includes(pathname)) {
    return false;
  }
  const words = await stores.glossary.read();
  await sendTemplatePage(req, res, pathname, today, stores, (template) => (
    { html: renderCalculatorPage(template, pathname, today(), { baseUrl: publicBaseUrl(req), words }), indexed: true }));
  return true;
}

// Svarar med true när sökvägen är exakt en av de inbäddade räknarnas. Skyddet mot ramar
// släpps först då. Sidan läser varken kakan eller databasen.
async function serveEmbeds(req, res, pathname, today) {
  if (!EMBED_PATHS.includes(pathname)) {
    return false;
  }
  const template = await fs.readFile(path.join(getArticleDir(), 'inbaddad.html'), 'utf8');
  res.removeHeader('X-Frame-Options');
  await sendCacheable(req, res, renderEmbedPage(template, pathname, today()), {
    'Content-Type': HTML_TYPE,
    'Content-Security-Policy': EMBED_POLICY,
    'X-Robots-Tag': 'noindex'
  });
  return true;
}

// Svarar med true när sökvägen hör till ordlistan. Sökvägen jämförs bara med orden som finns.
async function serveGlossary(req, res, pathname, today, stores) {
  if (pathname !== GLOSSARY_PATH && !pathname.startsWith(`${GLOSSARY_PATH}/`)) {
    return false;
  }
  const words = await stores.glossary.read();
  await sendTemplatePage(req, res, pathname, today, stores, (template) => renderGlossaryPage(template, pathname, words));
  return true;
}

// Svarar med true när sökvägen hör till checklistorna. PDF:en skickas som en bilaga, eftersom
// webbläsarens visare kan stoppas av skyddet på svaret.
async function serveChecklists(req, res, pathname, today, stores) {
  if (pathname !== CHECKLISTS_PATH && !pathname.startsWith(`${CHECKLISTS_PATH}/`)) {
    return false;
  }
  const checklists = await stores.checklists.read();
  const printed = checklists.find((checklist) => pdfPath(checklist) === pathname);
  const pdf = printed === undefined ? null : await readOrNull(path.join(stores.checklists.dir, `${printed.slug}.pdf`));
  if (pdf !== null) {
    await sendCacheable(req, res, pdf, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${printed.slug}.pdf"`
    });
    return true;
  }
  await sendTemplatePage(req, res, pathname, today, stores, (template) => renderChecklistPage(template, pathname, checklists));
  return true;
}

// Svarar med true när sökvägen hör till artiklarna (ARKITEKTUR.md del 16 B, "Vägarna").
// Namnet i sökvägen jämförs bara med listan och blir aldrig en del av en filsökväg.
async function serveArticles(req, res, pathname, today, stores) {
  if (pathname !== ARTICLES_PATH && !pathname.startsWith(`${ARTICLES_PATH}/`)) {
    return false;
  }
  const articles = await stores.articles.read();
  if (pathname === ARTICLES_PATH) {
    const links = [
      ...((await stores.glossary.read()).length > 0 ? [GLOSSARY_LINK] : []),
      ...((await stores.checklists.read()).length > 0 ? [CHECKLISTS_LINK] : [])
    ];
    await sendTemplatePage(req, res, pathname, today, stores, (template) => (
      { html: renderArticleList(template, articles, links), indexed: articlePaths(articles).length > 0 }));
    return true;
  }
  const name = pathname.slice(ARTICLES_PATH.length + 1);
  const article = articles.find((article) => article.slug === name);
  if (article !== undefined) {
    const rate = await readArticleRate(article);
    await sendTemplatePage(req, res, pathname, today, stores, (template) => (
      { html: renderArticlePage(template, article, { rate, today: today() }), indexed: !article.draft }));
    return true;
  }
  const fileName = articles.flatMap(({ image, share }) => [image, share]).find((image) => image === name);
  const image = fileName === undefined ? null : await readOrNull(path.join(stores.articles.dir, fileName));
  if (image === null) {
    await sendNotFound(req, res, pathname);
    return true;
  }
  await sendCacheable(req, res, image, {
    'Content-Type': IMAGE_TYPES[path.extname(fileName).slice(1)],
    'Content-Security-Policy': ARTICLE_IMAGE_POLICY
  });
  return true;
}

// Sidorna som länkarna i nyhetsbrevets mejl leder till. Stängt är de okända adresser.
async function serveNewsletterPage(req, res, pathname, today, stores) {
  const isServed = pathname === NEWSLETTER_END_PAGE ? canEndNewsletter() : isNewsletterOpen();
  if (!isNewsletterPage(pathname) || !isServed) {
    return false;
  }
  const template = await fs.readFile(path.join(getArticleDir(), 'mall.html'), 'utf8');
  const html = insertArticles(renderNewsletterPage(template, pathname), await stores.articles.read());
  await sendCacheable(req, res, renderPage(html, publicBaseUrl(req), today().slice(0, 4)), {
    'Content-Type': HTML_TYPE,
    'Content-Security-Policy': PAGE_POLICY,
    'X-Robots-Tag': 'noindex'
  });
  return true;
}

async function handleRequest(req, res, today, stores, comparisonVisible) {
  let url;
  try {
    url = new URL(req.url, 'http://127.0.0.1');
  } catch {
    sendJsonError(res, 400, UNPARSABLE_MESSAGE);
    return;
  }
  const { pathname } = url;
  // Utan snedstrecket skulle sökvägen bli en del av värdnamnet i omdirigeringen.
  if (!pathname.startsWith('/')) {
    sendJsonError(res, 400, UNPARSABLE_MESSAGE);
    return;
  }

  const redirect = redirectTarget(req, url);
  if (redirect !== null) {
    res.writeHead(308, { Location: redirect, 'Content-Length': 0 });
    res.end();
    return;
  }

  if (pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('ok');
    return;
  }

  if (pathname === '/robots.txt') {
    sendSeoText(res, TEXT_TYPE, robotsTxt(publicBaseUrl(req)));
    return;
  }

  if (pathname === '/sitemap.xml') {
    const base = publicBaseUrl(req);
    if (base === null) {
      await sendNotFound(req, res, pathname);
      return;
    }
    sendSeoText(res, SITEMAP_TYPE, sitemapXml(base, [
      ...CALCULATOR_PATHS,
      ...articlePaths(await stores.articles.read()),
      ...glossaryPaths(await stores.glossary.read()),
      ...checklistPaths(await stores.checklists.read())
    ]));
    return;
  }

  if (await handleApiRequest(req, res, pathname)) {
    return;
  }

  if (await serveCalculators(req, res, pathname, today, stores)) {
    return;
  }

  if (await serveEmbeds(req, res, pathname, today)) {
    return;
  }

  if (await serveArticles(req, res, pathname, today, stores)) {
    return;
  }

  if (await serveGlossary(req, res, pathname, today, stores)) {
    return;
  }

  if (await serveChecklists(req, res, pathname, today, stores)) {
    return;
  }

  if (await serveNewsletterPage(req, res, pathname, today, stores)) {
    return;
  }

  await serveStatic(req, res, pathname, today, stores, comparisonVisible);
}

function setSecurityHeaders(res) {
  // Förvalet: en väg som ingen har tänkt på blir aldrig sparad.
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', DEFAULT_POLICY);
  res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
}

function createStores() {
  return { articles: createArticleStore(), glossary: createGlossaryStore(), checklists: createChecklistStore(), tips: createTipStore(), reviews: { read: async () => publishedReviews() } };
}

// Dagen kommer som en funktion med todayIso som förval (ARKITEKTUR.md del 12,
// beslut 2), så att klockan bara läses i todayIso och ett test kan injicera den.
// De övriga alternativen är innehållet som ska användas i stället för projektets egna filer.
export function createRequestHandler(today = todayIso, { comparisonVisible = COMPARISON_VISIBLE, ...stores } = {}) {
  const all = { ...createStores(), ...stores };
  return (req, res) => handleRequest(req, res, today, all, comparisonVisible);
}

export function createServer(handler = createRequestHandler()) {
  return http.createServer((req, res) => {
    setSecurityHeaders(res);
    try {
      const result = handler(req, res);
      if (typeof result?.then !== 'function') {
        throw new TypeError('hanteraren gav inget löfte');
      }
      result.then(undefined, (error) => sendUnexpectedError(req, res, error));
    } catch (error) {
      sendUnexpectedError(req, res, error);
    }
  });
}

export function resolvePort(env = process.env) {
  return Number(env.PORT) || DEFAULT_PORT;
}

export function isDirectRun(argv1, moduleUrl) {
  return argv1 !== undefined && path.resolve(argv1) === fileURLToPath(moduleUrl);
}

export class ServerStartError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'ServerStartError';
  }
}

export function asStartError(port, error) {
  if (error instanceof UpgradeError) {
    return new ServerStartError(START_MESSAGES.upgradeFailed, { cause: error });
  }
  if (error?.name === 'DatabaseError') {
    const message = error.message === DATABASE_MESSAGES.passwordsMissing ? error.message : START_MESSAGES.databaseFailed;
    return new ServerStartError(message, { cause: error });
  }
  if (error?.code === 'EADDRINUSE') {
    return new ServerStartError(START_MESSAGES.addressInUse(port), { cause: error });
  }
  if (error?.code === 'EACCES') {
    return new ServerStartError(START_MESSAGES.accessDenied(port), { cause: error });
  }
  return new ServerStartError(START_MESSAGES.unexpected(port), { cause: error });
}

// timers är setTimer och clearTimer för omläsningen av recensionerna, så att ett test kan skicka in sina egna.
export async function start(port = resolvePort(process.env), host = resolveHost(process.env), timers = {}) {
  if (publicBaseUrl(null) === null) {
    throw new ServerStartError(START_MESSAGES.missingAppUrl);
  }
  if (!isTrustProxyValid()) {
    throw new ServerStartError(START_MESSAGES.invalidTrustProxy);
  }
  // En lokal databas i drift försvinner när servern startar om.
  if (isProduction() && !hasPostgresUrl()) {
    throw new ServerStartError(START_MESSAGES.invalidDatabaseUrl);
  }
  if (isMailingKeyMalformed()) {
    console.error(MAILING_KEY_WARNING);
  }
  try {
    await getDatabase();
    // Läses före listen, så att en trasig fil syns i startloggen.
    const stores = createStores();
    await Promise.all(Object.values(stores).map((store) => store.read()));
    await refreshPublished(getDatabase());
    const server = createServer(createRequestHandler(todayIso, stores));
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, resolve);
    });
    server.once('close', scheduleReread(timers));
    return server;
  } catch (error) {
    throw asStartError(port, error);
  }
}

if (isDirectRun(process.argv[1], import.meta.url)) {
  try {
    const host = resolveHost(process.env);
    const server = await start(resolvePort(process.env), host);
    const { port } = server.address();
    console.log(`Hem och Ekonomi kör på http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    const shutdown = () => {
      server.close(() => {
        // Mejl som skickas efter svaret hinner klart, och statistiken skrivs, innan databasen stängs.
        backgroundIdle().then(() => visits.flush()).then(closeDatabase).finally(() => process.exit(0));
      });
      setTimeout(() => process.exit(0), SHUTDOWN_LIMIT_MS).unref();
    };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    if ([START_MESSAGES.databaseFailed, START_MESSAGES.upgradeFailed].includes(error.message)) {
      process.stderr.write(`Orsak: ${errorLabel(error.cause)}.\n`);
    }
    process.exitCode = 1;
  }
}
