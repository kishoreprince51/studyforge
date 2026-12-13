'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startEmbedHost, wrapperHtml } = require('../electron/lib/embed-host');

function get(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path, headers }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
  });
}

test('wrapperHtml rejects bad ids and embeds with the host origin', () => {
  assert.equal(wrapperHtml('abc', {}, 'http://127.0.0.1:9'), null);
  assert.equal(wrapperHtml('dQw4w9WgXcQ<script>', {}, 'http://127.0.0.1:9'), null);
  const html = wrapperHtml('dQw4w9WgXcQ', { start: '10', end: '213', rel: '0', modestbranding: '1', evil: 'x' }, 'http://localhost:9');
  assert.match(html, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/);
  assert.match(html, /origin=http%3A%2F%2Flocalhost%3A9/);
  assert.match(html, /start=10/);
  assert.doesNotMatch(html, /evil/);
  assert.match(html, /referrerpolicy="strict-origin-when-cross-origin"/);
  assert.match(html, /web-share/);
});

test('wrapper forwards app commands to the player and re-posts player events', () => {
  // The renderer posts seek/pause commands to the wrapper (its direct frame).
  // The real YouTube player is one frame deeper, so the wrapper must relay:
  // app -> wrapper -> player (targetOrigin youtube-nocookie), and
  // wrap the player's events (event: infoDelivery/onError) back to the app.
  const html = wrapperHtml('dQw4w9WgXcQ', {}, 'http://localhost:9');
  assert.match(html, /addEventListener\('message'/);
  assert.match(html, /event\.origin === 'https:\/\/www\.youtube-nocookie\.com'/);
  assert.match(html, /window\.parent\.postMessage\(data, '\*'\)/);
  assert.doesNotMatch(html, /postMessage\(data, 'null'\)/);
  assert.match(html, /contentWindow\.postMessage\(event\.data, 'https:\/\/www\.youtube-nocookie\.com'\)/);
  // Only JSON player commands are forwarded; nothing else runs.
  assert.match(html, /'pauseVideo'/);
  assert.match(html, /'seekTo'/);
  assert.match(html, /'playVideo'/);
  // The player only emits infoDelivery after the widget 'listening' handshake.
  assert.match(html, /registerListeners/);
  assert.match(html, /event: 'listening'/);
  assert.match(html, /channel: 'widget'/);
  assert.doesNotMatch(html, /event: 'listen', func: 'addEventListener'/);
  assert.doesNotMatch(html, /innerHTML/);
});

test('loopback host serves the wrapper and refuses other paths/hosts', async () => {
  const host = await startEmbedHost();
  try {
    const { port } = new URL(host.origin);
    assert.equal(new URL(host.origin).hostname, 'localhost');
    const ok = await get(Number(port), '/youtube/dQw4w9WgXcQ?start=5&end=60', { host: `localhost:${port}` });
    assert.equal(ok.status, 200);
    assert.match(ok.body, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
    assert.match(ok.body, new RegExp(`origin=http%3A%2F%2Flocalhost%3A${port}`));
    assert.match(ok.headers['content-security-policy'], /frame-src https:\/\/www\.youtube-nocookie\.com/);
    assert.equal(ok.headers['referrer-policy'], 'strict-origin-when-cross-origin');

    const badPath = await get(Number(port), '/etc/passwd', { host: `localhost:${port}` });
    assert.equal(badPath.status, 404);
    const badHost = await get(Number(port), '/youtube/dQw4w9WgXcQ', { host: 'evil.example' });
    assert.equal(badHost.status, 404);
    const ipHost = await get(Number(port), '/youtube/dQw4w9WgXcQ', { host: `127.0.0.1:${port}` });
    assert.equal(ipHost.status, 404);
    const badId = await get(Number(port), '/youtube/short', { host: `localhost:${port}` });
    assert.equal(badId.status, 404);
  } finally {
    await host.close();
  }
});
