/**
 * Dev-only YouTube resolver for the browser preview.
 *
 * A browser cannot read youtube.com because of cross-origin rules, so the
 * preview bridge (`lib/demo.ts`) asks this small local server instead. It uses
 * the same `electron/lib/youtube.js` path as the desktop app. It binds to
 * loopback only, and it is never part of the packaged app.
 */
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const youtube = require('../electron/lib/youtube');

const PORT = Number(process.env.STUDYFORGE_PREVIEW_PORT || 3211);

function send(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, OPTIONS',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS' });
    res.end();
    return;
  }
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  if (url.pathname !== '/inspect') {
    send(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'Use /inspect?url=<youtube link>.' } });
    return;
  }
  try {
    const target = url.searchParams.get('url') || '';
    if (!target) throw Object.assign(new Error('Paste a YouTube link first.'), { code: 'INVALID_URL' });
    const data = await youtube.inspect(target);
    send(res, 200, { ok: true, data });
  } catch (err) {
    send(res, 200, {
      ok: false,
      error: { code: err.code || 'SOURCE_UNAVAILABLE', message: err.message || String(err) },
    });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`preview resolver on http://127.0.0.1:${PORT}/inspect`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
