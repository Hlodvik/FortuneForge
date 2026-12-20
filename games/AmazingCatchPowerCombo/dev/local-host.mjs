import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME_ID } from '../shared/contract.mjs';
import { createLocalPlatform } from './local-platform.mjs';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const contentTypes = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'], ['.png', 'image/png'], ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'], ['.webp', 'image/webp'], ['.svg', 'image/svg+xml'],
  ['.opus', 'audio/ogg'], ['.ogg', 'audio/ogg'], ['.mp3', 'audio/mpeg'],
  ['.woff', 'font/woff'], ['.woff2', 'font/woff2'], ['.ttf', 'font/ttf'], ['.atlas', 'application/octet-stream'],
]);

/** Local composition only: paid production game service, isolated accounts and funds. */
export async function createLocalHost({ port = 5194, release = false,
  dataFile = path.join(packageRoot, '.local/platform-v2.json'), initialBalanceMinor = 1000000 } = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new TypeError('Invalid local port.');
  const { createGameService, createGameHttpHandler } = release
    ? await import('../dist/server/power-combo.mjs') : await import('../server/index.mjs');
  const origin = `http://127.0.0.1:${port}`;
  const platform = await createLocalPlatform({ filePath: path.resolve(dataFile), namespace: GAME_ID,
    initialAccounts: { 'local-player': { balanceMinor: initialBalanceMinor, currency: 'USD' } } });
  const sessions = new Map();
  const service = createGameService({ wallet: platform.wallet, store: platform.store });
  function identity(req) {
    const token = /(?:^|;\s*)acpc_local=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
    const session = sessions.get(token);
    if (!session || session.expiresAt < Date.now()) return null;
    return { accountId: session.accountId, currency: session.currency, csrfToken: session.csrfToken };
  }
  const gameHandler = createGameHttpHandler({ service, authenticate: identity, allowedOrigin: origin });
  const vite = release ? null : await (await import('vite')).createServer({
    configFile: path.join(packageRoot, 'client/vite.config.mjs'),
    server: { middlewareMode: true, hmr: false }, appType: 'mpa',
  });
  const webRoot = path.join(packageRoot, 'dist/client');
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.headers.host !== `127.0.0.1:${port}`) {
      res.writeHead(400, { 'Content-Type': 'text/plain' }); res.end(`Use ${origin}`); return;
    }
    try {
      const url = new URL(req.url, origin);
      if (url.pathname === '/healthz') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true })); return;
      }
      if (url.pathname === '/local/session' && req.method === 'GET') {
        if (req.headers.origin && req.headers.origin !== origin) { res.writeHead(403); res.end(); return; }
        const token = randomBytes(32).toString('hex');
        const session = { accountId: 'local-player', currency: 'USD', csrfToken: randomBytes(32).toString('hex'),
          expiresAt: Date.now() + 12 * 60 * 60 * 1000 };
        sessions.set(token, session);
        for (const [key, value] of sessions) if (value.expiresAt < Date.now()) sessions.delete(key);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
          'Set-Cookie': `acpc_local=${token}; Path=/; HttpOnly; SameSite=Strict` });
        res.end(JSON.stringify({ csrfToken: session.csrfToken })); return;
      }
      if (url.pathname.startsWith('/api/')) {
        res.setHeader('Cache-Control', 'no-store');
        if (!await gameHandler(req, res)) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'not-found', message: 'API route not found.', admitted: false }));
        }
        return;
      }
      if (url.pathname === '/') {
        res.writeHead(302, { Location: '/client/index.html' }); res.end(); return;
      }
      if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return; }
      if (vite) {
        vite.middlewares(req, res, () => { res.writeHead(404); res.end('Not found'); }); return;
      }
      const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const target = path.resolve(webRoot, relative);
      if (!target.startsWith(`${webRoot}${path.sep}`) || !(await stat(target).catch(() => null))?.isFile()) {
        res.writeHead(404); res.end('Not found'); return;
      }
      const body = await readFile(target);
      res.writeHead(200, { 'Content-Type': contentTypes.get(path.extname(target)) ?? 'application/octet-stream',
        'Content-Length': body.length, 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) {
      console.error(error);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      if (!res.writableEnded) res.end(JSON.stringify({ error: 'local-host-error', message: 'The local host could not complete the request.' }));
    }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { origin, server, platform, service, async close() {
    await new Promise(resolve => server.close(resolve));
    await vite?.close(); await platform.flush();
  } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.POWER_COMBO_PORT ?? 5194);
  const host = await createLocalHost({ port, release: process.argv.includes('--release'),
    ...(process.env.POWER_COMBO_LOCAL_DATA ? { dataFile: path.resolve(process.env.POWER_COMBO_LOCAL_DATA) } : {}) });
  console.log(`Amazing Catch Power Combo: ${host.origin}`);
  console.log('Loopback host with isolated accounts/test funds; production game admission and settlement are active.');
  let closing = false;
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => {
    if (closing) return; closing = true; await host.close(); process.exit(0);
  });
}
