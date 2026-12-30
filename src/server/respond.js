import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

// Svaren som webbläsaren får spara (ARKITEKTUR.md, "Etapp 2, paket 2.2",
// "Cache och komprimering"). Svar från api.js går aldrig hit: en komprimerad
// längd kan läcka hemliga uppgifter (BREACH).
const REVALIDATE = 'no-cache';
const COMPRESSED_TYPE_PATTERN = /^(text\/(html|css|javascript)|image\/svg\+xml)(;|$)/;

// Förvalet 11 är för långsamt för ett svar som komprimeras vid varje anrop.
const BROTLI_QUALITY = 5;

const ENCODERS = Object.freeze({
  br: (body) => promisify(brotliCompress)(body, { params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY } }),
  gzip: (body) => promisify(gzip)(body)
});

export function etagOf(body) {
  return `W/"${createHash('sha256').update(body).digest('base64url')}"`;
}

export function matchesEtag(header, etag) {
  if (typeof header !== 'string') {
    return false;
  }
  const value = (tag) => tag.trim().replace(/^W\//, '');
  return header.split(',').some((tag) => tag.trim() === '*' || value(tag) === value(etag));
}

export function chooseEncoding(header) {
  if (typeof header !== 'string') {
    return null;
  }
  const accepted = header.toLowerCase().split(',')
    .map((part) => part.split(';').map((word) => word.trim()))
    .filter(([, ...params]) => !params.some((param) => /^q\s*=\s*0(\.0*)?$/.test(param)))
    .map(([name]) => name);
  return ['br', 'gzip'].find((name) => accepted.includes(name)) ?? null;
}

// headers har minst Content-Type. Samma huvuden följer med ett 304, eftersom
// webbläsaren får uppdatera den sparade sidans huvuden ur det. Med stored: false sparas
// svaret inte, inte heller i bakåtcachen, och kan därför aldrig bli ett 304.
export async function sendCacheable(req, res, body, headers, { stored = true } = {}) {
  const etag = etagOf(body);
  const compressible = COMPRESSED_TYPE_PATTERN.test(headers['Content-Type']);
  const shared = {
    ...headers,
    ...(stored ? { 'Cache-Control': REVALIDATE, ETag: etag } : { 'Cache-Control': 'no-store' }),
    ...(compressible ? { Vary: 'Accept-Encoding' } : {})
  };
  if (stored && ['GET', 'HEAD'].includes(req.method) && matchesEtag(req.headers['if-none-match'], etag)) {
    res.writeHead(304, shared);
    res.end();
    return;
  }
  const encoding = compressible ? chooseEncoding(req.headers['accept-encoding']) : null;
  const sent = encoding === null ? body : await ENCODERS[encoding](body);
  res.writeHead(200, {
    ...shared,
    ...(encoding === null ? {} : { 'Content-Encoding': encoding }),
    'Content-Length': Buffer.byteLength(sent)
  });
  res.end(sent);
}
