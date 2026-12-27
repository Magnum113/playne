import { createRequire } from 'node:module';
import { racePagePolicy } from '../race-policy.mjs';
const require = createRequire(import.meta.url);
const ORIGIN = 'https://playne.ru';
const SHARE_ORIGIN = 'https://playne-results.vercel.app';
const productionRenderer = data => require('../lib/preview.cjs').renderChallengePng(data);

const productionRaceRenderer = data => require('../lib/preview.cjs').renderRacePng(data);

// Only existing public challenge pages, their PNGs and the public analytics script.
// Never forward credentials, cookies, arbitrary destinations or user query strings.
export function upstreamPath(path) {
  if (/^\/r\/[A-Za-z0-9_-]{12}(?:\/image\.png)?$/.test(path)) return path;
  if (/^\/c\/[A-Za-z0-9_-]{16}$/.test(path)) return path;
  if (/^\/challenge\/[A-Za-z0-9_-]{43}$/.test(path)) return path;
  if (/^\/api\/challenges\/[A-Za-z0-9_-]{43}\/image\.png$/.test(path)) return path;
  if (path === '/api/challenges/analytics.js') return path;
  return null;
}

export function gatewayHtml(html, shareOrigin = SHARE_ORIGIN) {
  return html
    .replace(/(property="og:url" content=")https:\/\/(?:playne\.ru|go\.playne\.ru|playne-results\.vercel\.app)/g, `$1${shareOrigin}`)
    .replace(/((?:property="og:image"|name="twitter:image") content=")https:\/\/playne\.ru/g, `$1${shareOrigin}`)
    .replace(/href="\//g, `href="${ORIGIN}/`)
    .replace('<script src="/api/challenges/analytics.js" defer>', '<script src="/api/continue.js" defer>');
}

// A stalled cross-region connection must not consume the whole preview window.
// Retry only idempotent race reads, including an interrupted response body.
// Expired, revoked and rate-limited links are final and never served from cache.
async function readSource(fetcher, sourcePath, race) {
  const deadlines = race ? [1900, 2500, 3500] : [6000];
  for (const [i, timeout] of deadlines.entries()) {
    const last = i === deadlines.length - 1;
    try {
      const upstream = await fetcher(ORIGIN + sourcePath, {
        redirect: 'error', signal: AbortSignal.timeout(timeout),
        headers: { 'User-Agent': 'Playne-Share-Gateway/1.0' },
      });
      if (!upstream.ok) {
        if (last || upstream.status < 500) return { upstream };
        await upstream.body?.cancel();
        continue;
      }
      return { upstream, bytes: Buffer.from(await upstream.arrayBuffer()) };
    } catch (error) {
      if (last) throw error;
    }
  }
}

export async function handle(request, response, fetcher = fetch, renderPng = productionRenderer, renderRace = productionRaceRenderer) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.setHeader('Allow', 'GET, HEAD');
    response.statusCode = 405;
    return response.end();
  }
  const requestedPath = request.url.startsWith('/') && !request.url.startsWith('//')
    ? new URL(request.url, SHARE_ORIGIN).pathname : null;
  if (requestedPath === '/api/continue.js') {
    response.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    response.statusCode = 200;
    // Browsers continue on the main site, preserving login and existing analytics.
    // Social crawlers read the HTML/PNG without executing JavaScript.
    return response.end(request.method === 'HEAD' ? undefined : `if (/^\\/(?:c\\/[A-Za-z0-9_-]{16}|challenge\\/[A-Za-z0-9_-]{43})$/.test(location.pathname)) location.replace('https://playne.ru' + location.pathname);`);
  }
  const path = requestedPath && upstreamPath(requestedPath);
  if (!path) {
    response.statusCode = 404;
    return response.end('Not found');
  }
  try {
    const image = path.endsWith('/image.png');
    // Transferring the source PNG across regions proved unreliable. Read the
    // small public metadata response and render the same artwork here instead.
    const race = path.startsWith('/r/');
    const sourcePath = race
      ? '/api/race/links/' + path.split('/')[2] + (image ? '/card' : '')
      : image ? path.slice(0, -'/image.png'.length) : path;
    const { upstream, bytes } = await readSource(fetcher, sourcePath, race);
    // Do not cache revoked/missing challenges or upstream failures.
    if (!upstream.ok) {
      response.statusCode = upstream.status === 404 ? 404 : 503;
      if (race && !image && response.statusCode === 404) {
        response.setHeader('Content-Type','text/html; charset=utf-8');
        return response.end(request.method === 'HEAD' ? undefined :
          '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Гонки · Playne</title><body style="background:#171523;color:white;font:18px system-ui;padding:8vw"><h1>Вызов недоступен</h1><p>Запись удалена или срок гостевой ссылки истёк.</p><a style="color:#61d7c1" href="https://playne.ru/race/">Перейти к гонкам →</a></body></html>');
      }
      return response.end('Challenge unavailable');
    }
    const type = image ? 'image/png' : path.endsWith('.js') ? 'application/javascript' : 'text/html';
    if (!(upstream.headers.get('content-type') || '').startsWith(image ? 'application/json' : type)) throw new Error('Unexpected content');
    if (bytes.length > (image ? 64 * 1024 : 1024 * 1024)) throw new Error('Response too large');
    const shareOrigin = request.headers?.host === 'go.playne.ru' ? 'https://go.playne.ru' : SHARE_ORIGIN;
    let body;
    if (image) {
      const data = JSON.parse(bytes.toString('utf8'));
      if (race) {
        if (sourcePath !== `/api/race/links/${data.code}/card`
            || !Number.isSafeInteger(data.ms) || data.ms <= 0
            || !Number.isInteger(data.vehicle) || typeof data.city !== 'boolean'
            || typeof data.nickname !== 'string') throw new Error('Invalid race');
        body = await renderRace(data);
      } else {
        if (sourcePath !== `/api/challenges/${data.token}` || !Number.isFinite(data.score)) throw new Error('Invalid challenge');
        body = await renderPng(data);
      }
      if (body.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Invalid PNG');
    } else {
      body = type === 'text/html' ? Buffer.from(gatewayHtml(bytes.toString('utf8'), shareOrigin)) : bytes;
    }
    response.setHeader('Content-Type', type === 'image/png' ? type : `${type}; charset=utf-8`);
    // /api/ has an additional deny-all policy on the main host. On go.playne.ru
    // serve the dedicated policy for the one fixed script in the race landing.
    const csp = race && !image ? racePagePolicy : upstream.headers.get('content-security-policy');
    if (csp) response.setHeader('Content-Security-Policy', csp);
    response.setHeader('Content-Length', body.length);
    response.statusCode = 200;
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.statusCode = 503;
    response.end('Challenge unavailable');
  }
}

export default handle;
