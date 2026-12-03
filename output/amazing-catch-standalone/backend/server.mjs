import http from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FileStore } from './store.mjs';
import { GameError, LocalTestWallet, RoundService } from './service.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cookieName = 'ac_session';
const sessionAgeSeconds = 30 * 24 * 60 * 60;
const bodyLimit = 4096;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp',
  '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.atlas': 'text/plain; charset=utf-8' };
const hash = token => createHash('sha256').update(token).digest('hex');
const equal = (left, right) => typeof left === 'string' && typeof right === 'string'
  && Buffer.byteLength(left) === Buffer.byteLength(right) && timingSafeEqual(Buffer.from(left), Buffer.from(right));
const fail = (status, code, message) => { throw new GameError(status, code, message); };
const cookie = request => {
  const values = (request.headers.cookie ?? '').split(';').map(value => value.trim()).filter(value => value.startsWith(`${cookieName}=`));
  return values.length === 1 && /^[a-f0-9]{64}$/.test(values[0].slice(cookieName.length + 1)) ? values[0].slice(cookieName.length + 1) : null;
};

function json(response, status, body, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', ...headers });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? ''))
    fail(415, 'json-required', 'Send the request as application/json.');
  if (request.headers['content-encoding']) fail(415, 'encoding-unsupported', 'Compressed request bodies are not supported.');
  const declared = request.headers['content-length'];
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > bodyLimit)) fail(413, 'request-too-large', 'The game request is too large.');
  const raw = await new Promise((resolveBody, reject) => {
    const chunks = []; let size = 0; let rejected = false;
    request.on('data', chunk => {
      if (rejected) return;
      size += chunk.length;
      if (size > bodyLimit) { rejected = true; reject(new GameError(413, 'request-too-large', 'The game request is too large.')); return; }
      chunks.push(chunk);
    });
    request.on('end', () => { if (!rejected) resolveBody(Buffer.concat(chunks).toString('utf8')); });
    request.on('error', reject);
  });
  try { return JSON.parse(raw); } catch { fail(400, 'invalid-json', 'The request body is not valid JSON.'); }
}

/** Loopback-only independent application. No FortuneForge module or real wallet is loaded. */
export async function createApplication({ port = Number(process.env.AC_PORT ?? process.env.PORT ?? 5188),
  storePath = process.env.AC_STORE_PATH ?? resolve(projectRoot, '.local', 'game-state.json'),
  initialBalanceCents = Number(process.env.AC_TEST_BALANCE_CENTS ?? 100000),
  production = process.env.NODE_ENV === 'production' || process.argv.includes('--production'), frontend = true,
  service: suppliedService, store: suppliedStore } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid loopback port.');
  const store = suppliedStore ?? new FileStore(storePath);
  const service = suppliedService ?? new RoundService({ store, wallet: new LocalTestWallet(initialBalanceCents) });
  let vite;
  let boundPort = port;
  const allowedHost = request => [`127.0.0.1:${boundPort}`, `localhost:${boundPort}`].includes(request.headers.host);
  const authenticate = async (request, create) => {
    const token = cookie(request);
    return store.transaction(document => {
      document.sessions ??= {};
      const existing = token ? document.sessions[hash(token)] : null;
      if (existing && existing.expiresAt > Date.now()) return { session: existing, token: null };
      if (!create) fail(401, 'session-required', 'Open the game to establish its local session.');
      const nextToken = randomBytes(32).toString('hex');
      const session = { accountId: 'local-test-player', csrfToken: randomBytes(32).toString('hex'),
        expiresAt: Date.now() + sessionAgeSeconds * 1000 };
      document.sessions[hash(nextToken)] = session;
      return { session, token: nextToken };
    });
  };

  const server = http.createServer(async (request, response) => {
    let submittingRound = false;
    try {
      if (!allowedHost(request)) fail(403, 'host-rejected', 'Use the loopback address shown by this server.');
      if (request.headers['sec-fetch-site'] === 'cross-site') fail(403, 'origin-rejected', 'The game accepts same-origin requests only.');
      const path = new URL(request.url, `http://127.0.0.1:${boundPort}`).pathname;
      if (path.startsWith('/api/')) {
        if (path === '/api/session' && request.method === 'GET') {
          const { session, token } = await authenticate(request, true);
          return json(response, 200, { ...await service.session(session.accountId), csrfToken: session.csrfToken }, token
            ? { 'Set-Cookie': `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${sessionAgeSeconds}` } : {});
        }
        const { session } = await authenticate(request, false);
        if (path === '/api/rounds' && request.method === 'POST') {
          if (request.headers.origin !== `http://${request.headers.host}`)
            fail(403, 'origin-rejected', 'The game accepts same-origin requests only.');
          if (!equal(request.headers['x-csrf-token'], session.csrfToken)) fail(403, 'csrf-rejected', 'Refresh the game session before submitting a wager.');
          const command = await readJson(request);
          submittingRound = true;
          return json(response, 200, await service.spin(session.accountId, command));
        }
        if (path.startsWith('/api/operations/') && request.method === 'GET') {
          const operationId = decodeURIComponent(path.slice('/api/operations/'.length));
          return json(response, 200, await service.operation(session.accountId, operationId));
        }
        fail(404, 'not-found', 'This API route does not exist.');
      }
      if (!frontend) fail(404, 'not-found', 'This resource does not exist.');
      if (!production) {
        vite.middlewares(request, response, () => json(response, 404, { error: 'not-found', message: 'This resource does not exist.' }));
        return;
      }
      if (!['GET', 'HEAD'].includes(request.method)) fail(405, 'method-rejected', 'This resource supports GET only.');
      const root = resolve(projectRoot, 'dist');
      const decoded = decodeURIComponent(path);
      let file = resolve(root, `.${decoded}`);
      if (file !== root && !file.startsWith(`${root}${sep}`)) fail(403, 'path-rejected', 'Invalid resource path.');
      try { if (!(await stat(file)).isFile()) file = resolve(root, 'index.html'); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        if (extname(decoded)) fail(404, 'not-found', 'This resource does not exist.');
        file = resolve(root, 'index.html');
      }
      const bytes = await readFile(file);
      response.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'no-cache' });
      response.end(request.method === 'HEAD' ? undefined : bytes);
    } catch (error) {
      if (response.headersSent) { response.destroy(); return; }
      const known = error instanceof GameError;
      const status = known ? error.status : 503;
      // Uncertain storage/settlement errors retain the saved intent on the client.
      json(response, status, { error: known ? error.code : 'retry-required', message: known ? error.message
        : 'The saved play could not be completed. Resume the same operation to recover it.',
      ...(submittingRound || request.method === 'POST' ? { admitted: submittingRound ? error.admitted ?? true : true } : {}) });
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  server.maxHeadersCount = 60;
  if (frontend && !production) {
    const { createServer } = await import('vite');
    vite = await createServer({ root: projectRoot, appType: 'spa', server: { middlewareMode: true,
      hmr: { server }, allowedHosts: ['localhost', '127.0.0.1'] } });
  }
  return { server, service, store,
    async listen() {
      await new Promise((accept, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', accept); });
      boundPort = server.address().port;
      return `http://127.0.0.1:${boundPort}`;
    },
    async close() { await vite?.close(); await new Promise((done, reject) => server.close(error => error ? reject(error) : done())); },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const application = await createApplication();
  const url = await application.listen();
  console.log(`Amazing Catch independent local application: ${url}`);
  console.log('Isolated local test funds. Independent weighted math; reference RTP is not reproduced.');
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => application.close().then(() => process.exit(0)));
}
