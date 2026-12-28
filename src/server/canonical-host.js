import { isProduction } from './env.js';
import { publicBaseUrl } from './public-url.js';

const RENDER_SUFFIX = '.onrender.com';

// Adressen ett anrop till Renders subdomän ska vidare till, eller null (ARKITEKTUR.md,
// "Etapp 1", "En enda adress"). url är det URL-objekt handleRequest har byggt.
// Värden kommer alltid ur publicBaseUrl, aldrig ur anropet.
export function redirectTarget(req, url) {
  if (!isProduction() || url.pathname === '/healthz') {
    return null;
  }
  const base = publicBaseUrl(req);
  if (base === null) {
    return null;
  }
  const host = String(req.headers.host).toLowerCase().replace(/:\d+$/, '');
  if (!host.endsWith(RENDER_SUFFIX) || host === new URL(base).hostname) {
    return null;
  }
  return `${base}${url.pathname}${url.search}`;
}
