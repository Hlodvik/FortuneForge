import { timingSafeEqual } from 'node:crypto';
import { GameError } from './service.mjs';

function send(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(JSON.stringify(body));
}
function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) throw new GameError(415, 'invalid-request', 'Send application/json');
  if (Number(request.headers['content-length']) > 4096) { request.resume(); throw new GameError(413, 'invalid-request', 'Request body is too large'); }
  return new Promise((resolve, reject) => {
    const chunks = []; let length = 0, failed = false;
    request.on('data', chunk => {
      length += chunk.length;
      if (length > 4096) { if (!failed) reject(new GameError(413, 'invalid-request', 'Request body is too large')); failed = true; chunks.length = 0; }
      else if (!failed) chunks.push(chunk);
    });
    request.on('end', () => {
      if (failed) return;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new GameError(400, 'invalid-request', 'Malformed JSON')); }
    });
    request.on('error', reject);
    request.on('aborted', () => reject(new GameError(400, 'invalid-request', 'Request body was interrupted')));
  });
}
function equalSecret(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || expected.length < 16) return false;
  const left = Buffer.from(provided), right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Returns true when this game's API handled the request; false for host routes. */
export function createGameHttpHandler({ service, authenticate, allowedOrigin }) {
  if (!service || typeof authenticate !== 'function' || typeof allowedOrigin !== 'string' || new URL(allowedOrigin).origin !== allowedOrigin) throw new TypeError('Game service, authentication and an explicit trusted origin are required');
  return async function handle(request, response) {
    let url;
    try { url = new URL(request.url, allowedOrigin); } catch { return false; }
    if (url.pathname !== '/api/game' && url.pathname !== '/api/rounds' && !url.pathname.startsWith('/api/rounds/')) return false;
    try {
      const identity = await authenticate(request);
      if (!identity?.accountId) throw new GameError(401, 'unauthenticated', 'Sign in to continue');
      if (request.method === 'GET' && url.pathname === '/api/game') {
        const session = await service.getGame(identity);
        send(response, 200, { ...session, csrfToken: identity.csrfToken });
      } else if (request.method === 'POST' && url.pathname === '/api/rounds') {
        if (request.headers.origin !== allowedOrigin || !equalSecret(request.headers['x-csrf-token'], identity.csrfToken)) throw new GameError(403, 'forbidden', 'The request origin and session token must match');
        send(response, 200, await service.play(identity, await readJson(request)));
      } else if (request.method === 'GET' && /^\/api\/rounds\/[^/]+$/.test(url.pathname)) {
        let requestId;
        try { requestId = decodeURIComponent(url.pathname.slice('/api/rounds/'.length)); } catch { throw new GameError(400, 'invalid-request', 'Malformed request identifier'); }
        send(response, 200, await service.getRound(identity, requestId));
      } else send(response, 405, { error: 'method-not-allowed', message: 'Unsupported game API method', admitted: false });
    } catch (error) {
      const known = error instanceof GameError;
      send(response, known ? error.status : 503, { error: known ? error.error : 'temporarily-unavailable', message: known ? error.message : 'The game service is temporarily unavailable', admitted: known ? error.admitted : true, ...(known && error.requestId ? { requestId: error.requestId } : {}) });
    }
    return true;
  };
}
