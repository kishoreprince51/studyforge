'use strict';
/**
 * Loopback host for YouTube embeds.
 *
 * YouTube refuses to play (error 153) unless the embedding page has an
 * http(s) origin it can match against the player's `origin` parameter. The
 * packaged renderer is served from the `app://` scheme, which has no such
 * origin, and on modern Electron a Referer stamped through
 * `webRequest.onBeforeSendHeaders` is silently dropped. This host serves one
 * tiny wrapper page per video on localhost; the renderer iframes the wrapper
 * and the wrapper iframes the player. Only the wrapper gets an http origin —
 * the renderer, its storage and its backend connections stay on `app://`.
 *
 * The host name is `localhost`, not `127.0.0.1`: YouTube accepts a
 * localhost referrer but treats the bare loopback IP as an untrusted
 * embedder identity (error 152/153, "identity denied").
 */
const http = require('node:http');

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const PLAYER_HOST = 'https://www.youtube-nocookie.com';
const PASSTHROUGH = ['start', 'end', 'rel', 'modestbranding'];
const ALLOW =
  'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen';

// Bridge: the renderer posts seek/pause commands to THIS wrapper page (its
// direct frame child), but the real YouTube player is one frame deeper.
// A message addressed to youtube-nocookie.com never reaches a frame whose
// origin is the loopback wrapper, so without this relay the chapter
// commands (seekTo/pauseVideo) silently do nothing. The wrapper forwards
// only the three player commands the app uses, then re-posts the player's
// own events (infoDelivery, onError, ...) up to the app, which already
// validates their youtube origins. Nothing here evaluates message data.
//
// Registration is required: YouTube's widget protocol emits infoDelivery
// frames only after the embedder posts {"event":"listening",
// "id":<playerId>,"channel":"widget"} (with enablejsapi=1). A bare
// addEventListener 'listen' post does nothing on the current player.
// The handshake is re-posted on every frame load so it survives player
// reloads. The posted values are constants here.
const BRIDGE_SCRIPT = [
  '<script>',
  "var playerFrame = document.querySelector('iframe');",
  "window.addEventListener('message', function (event) {",
  "  var data = event.data;",
  "  var isPlayerMessage = event.origin === 'https://www.youtube-nocookie.com';",
    '  if (isPlayerMessage) {',
  // '*' reaches any parent origin (app:// renderer or http preview).
  // 'null' throws in this Chromium: "Invalid target origin 'null'".
  "    if (window.parent && window.parent !== window) window.parent.postMessage(data, '*');",
  '    return;',
  '  }',
  '  try { data = typeof data === \'string\' ? JSON.parse(data) : data; } catch (e) { return; }',
  '  var ok = data && data.event === \'command\' &&',
  "    ['pauseVideo', 'playVideo', 'seekTo'].indexOf(data.func) !== -1;",
  '  if (!ok || !playerFrame || !playerFrame.contentWindow) return;',
  "  playerFrame.contentWindow.postMessage(event.data, 'https://www.youtube-nocookie.com');",
  '});',
  'function registerListeners() {',
  '  if (!playerFrame || !playerFrame.contentWindow) return;',
  "  playerFrame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), 'https://www.youtube-nocookie.com');",
  '}',
  "playerFrame.addEventListener('load', registerListeners);",
  'registerListeners();',
  '</' + 'script>',
].join('\n');

function intParam(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 86400 ? n : null;
}

/** Build the wrapper HTML for one video. Pure function, unit-testable. */
function wrapperHtml(videoId, params, origin) {
  if (!VIDEO_ID_RE.test(String(videoId || ''))) return null;
  const query = new URLSearchParams();
  for (const key of PASSTHROUGH) {
    const n = params && params[key] != null ? intParam(params[key]) : null;
    if (n != null) query.set(key, String(n));
  }
  if (!query.has('rel')) query.set('rel', '0');
  query.set('playsinline', '1');
  query.set('enablejsapi', '1');
  query.set('origin', origin);
  const src = `${PLAYER_HOST}/embed/${videoId}?${query.toString()}`;
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="referrer" content="strict-origin-when-cross-origin">',
    '<title>YouTube player</title>',
    '<style>html,body{margin:0;height:100%;background:#000}iframe{position:absolute;inset:0;width:100%;height:100%;border:0}</style>',
    '</head>',
    '<body>',
    `<iframe src="${src}" title="YouTube video player" allow="${ALLOW}" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`,
    BRIDGE_SCRIPT,
    '</body>',
    '</html>',
  ].join('\n');
}

/**
 * Start the loopback server on an ephemeral port. Resolves with
 * { origin, close }. Only `/youtube/<11-char id>` is served, and only to
 * requests whose Host header matches this server — nothing else is exposed.
 */
function startEmbedHost() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const expectedHost = `localhost:${server.address().port}`;
      if (req.headers.host !== expectedHost) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('Not found');
        return;
      }
      const origin = `http://${expectedHost}`;
      let url;
      try {
        url = new URL(req.url, origin);
      } catch {
        res.writeHead(400, { 'content-type': 'text/plain' });
        res.end('Bad request');
        return;
      }
      const match = url.pathname.match(/^\/youtube\/([A-Za-z0-9_-]{11})$/);
      const html = match ? wrapperHtml(match[1], Object.fromEntries(url.searchParams), origin) : null;
      if (!html) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('Not found');
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        // 'unsafe-inline' is required for the message bridge only. The
        // page loads no external script and every handler is defined
        // above; app messages are validated by origin and function name.
        'content-security-policy': `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src ${PLAYER_HOST}`,
        'referrer-policy': 'strict-origin-when-cross-origin',
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
      });
      res.end(html);
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        origin: `http://localhost:${port}`,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

module.exports = { startEmbedHost, wrapperHtml, VIDEO_ID_RE };
