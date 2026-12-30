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
import { isTrustProxyValid } from './auth.js';
import { backgroundIdle } from './background.js';
import { redirectTarget } from './canonical-host.js';
import { closeDatabase, DATABASE_MESSAGES, getDatabase } from './db.js';
import { errorLabel, logError, requestLabel } from './log.js';
import { getArticleDir, getCoreDir, getImageDir, getWebDir } from './paths.js';
import { publicBaseUrl } from './public-url.js';
import { readCachedExchangeRates } from './rates.js';
import { sendCacheable } from './respond.js';
import { INDEXED_PATHS, NOINDEX_PATHS, renderPage, robotsTxt, sitemapXml } from './seo.js';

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
  missingAppUrl: 'APP_URL saknas eller är ingen giltig adress. Sätt den till appens adress med https:// först och inget efter domänen, och starta om.',
  invalidTrustProxy: 'TRUST_PROXY har ett ogiltigt värde. Använd 1 eller sista:1 till sista:5.',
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
  '/artikel.js': { file: 'artikel.js', type: JS_TYPE },
  '/sw.js': { file: 'sw.js', type: JS_TYPE, policy: WORKER_POLICY },
  '/app.webmanifest': { file: 'app.webmanifest', type: MANIFEST_TYPE },
  '/offline.html': { file: 'offline.html', type: HTML_TYPE },
  '/offline.css': { file: 'offline.css', type: CSS_TYPE },
  '/typsnitt/plus-jakarta-sans.woff2': { file: 'typsnitt/plus-jakarta-sans.woff2', type: FONT_TYPE },
  '/typsnitt/OFL.txt': { file: 'typsnitt/OFL.txt', type: TEXT_TYPE }
}));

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

function sendNotFound(res) {
  res.writeHead(404);
  res.end();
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

async function serveStatic(req, res, pathname, today, store, comparisonVisible) {
  const target = resolveStaticFile(pathname, comparisonVisible);
  const content = target === null ? null : await readOrNull(target.filePath);
  if (content === null) {
    sendNotFound(res);
    return;
  }
  const headers = { 'Content-Type': target.type };
  const policy = target.type === HTML_TYPE ? PAGE_POLICY : target.policy;
  if (policy !== undefined) {
    headers['Content-Security-Policy'] = policy;
  }
  let body = content;
  if (INDEXED_PATHS.includes(pathname)) {
    const text = insertArticles(content.toString('utf8'), await store.read());
    body = renderPage(text, publicBaseUrl(req), today().slice(0, 4));
  }
  if (NOINDEX_PATHS.includes(pathname)) {
    headers['X-Robots-Tag'] = 'noindex';
  }
  await sendCacheable(req, res, body, headers);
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

// Svarar med true när sökvägen hör till artiklarna (ARKITEKTUR.md del 16 B, "Vägarna").
// Namnet i sökvägen jämförs bara med listan och blir aldrig en del av en filsökväg.
async function serveArticles(req, res, pathname, today, store) {
  if (pathname !== ARTICLES_PATH && !pathname.startsWith(`${ARTICLES_PATH}/`)) {
    return false;
  }
  const articles = await store.read();
  const sendArticlePage = async (render, indexed) => {
    const template = await fs.readFile(path.join(getArticleDir(), 'mall.html'), 'utf8');
    const html = renderPage(insertArticles(render(template), articles), publicBaseUrl(req), today().slice(0, 4));
    await sendCacheable(req, res, html, {
      'Content-Type': HTML_TYPE,
      'Content-Security-Policy': PAGE_POLICY,
      ...(indexed ? {} : { 'X-Robots-Tag': 'noindex' })
    });
  };

  if (pathname === ARTICLES_PATH) {
    await sendArticlePage((template) => renderArticleList(template, articles), articlePaths(articles).length > 0);
    return true;
  }
  const name = pathname.slice(ARTICLES_PATH.length + 1);
  const article = articles.find((article) => article.slug === name);
  if (article !== undefined) {
    const rate = await readArticleRate(article);
    await sendArticlePage((template) => renderArticlePage(template, article, { rate, today: today() }), !article.draft);
    return true;
  }
  const illustrated = articles.find((article) => article.image === name);
  const image = illustrated === undefined ? null : await readOrNull(path.join(store.dir, illustrated.image));
  if (image === null) {
    sendNotFound(res);
    return true;
  }
  await sendCacheable(req, res, image, {
    'Content-Type': IMAGE_TYPES[path.extname(illustrated.image).slice(1)],
    'Content-Security-Policy': ARTICLE_IMAGE_POLICY
  });
  return true;
}

async function handleRequest(req, res, today, articles, comparisonVisible) {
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
      sendNotFound(res);
      return;
    }
    sendSeoText(res, SITEMAP_TYPE, sitemapXml(base, articlePaths(await articles.read())));
    return;
  }

  if (await handleApiRequest(req, res, pathname)) {
    return;
  }

  if (await serveArticles(req, res, pathname, today, articles)) {
    return;
  }

  await serveStatic(req, res, pathname, today, articles, comparisonVisible);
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

// Dagen kommer som en funktion med todayIso som förval (ARKITEKTUR.md del 12,
// beslut 2), så att klockan bara läses i todayIso och ett test kan injicera den.
export function createRequestHandler(today = todayIso, { articles = createArticleStore(), comparisonVisible = COMPARISON_VISIBLE } = {}) {
  return (req, res) => handleRequest(req, res, today, articles, comparisonVisible);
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

export async function start(port = resolvePort(process.env), host = resolveHost(process.env)) {
  if (publicBaseUrl(null) === null) {
    throw new ServerStartError(START_MESSAGES.missingAppUrl);
  }
  if (!isTrustProxyValid()) {
    throw new ServerStartError(START_MESSAGES.invalidTrustProxy);
  }
  try {
    await getDatabase();
    // Läses före listen, så att en trasig artikel syns i startloggen.
    const articles = createArticleStore();
    await articles.read();
    const server = createServer(createRequestHandler(todayIso, { articles }));
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, resolve);
    });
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
        // Mejl som skickas efter svaret hinner klart innan databasen stängs.
        backgroundIdle().then(closeDatabase).finally(() => process.exit(0));
      });
      setTimeout(() => process.exit(0), SHUTDOWN_LIMIT_MS).unref();
    };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    if (error.message === START_MESSAGES.databaseFailed) {
      process.stderr.write(`Orsak: ${errorLabel(error.cause)}.\n`);
    }
    process.exitCode = 1;
  }
}
