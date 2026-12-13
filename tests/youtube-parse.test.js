'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSource, parseChapters, extractPlaylistVideoIds, parseWatchPage, toSeconds } = require('../electron/lib/youtube-parse');

test('parses a standard watch URL', () => {
  assert.deepEqual(parseSource('https://www.youtube.com/watch?v=XzjSx7u9mGw'), { kind: 'video', videoId: 'XzjSx7u9mGw' });
});

test('parses youtu.be with tracking parameters', () => {
  assert.deepEqual(parseSource('https://youtu.be/XzjSx7u9mGw?si=abc123'), { kind: 'video', videoId: 'XzjSx7u9mGw' });
});

test('parses shorts, live, embed and short v paths', () => {
  for (const url of [
    'https://www.youtube.com/shorts/XzjSx7u9mGw',
    'https://www.youtube.com/live/XzjSx7u9mGw',
    'https://www.youtube.com/embed/XzjSx7u9mGw',
    'https://m.youtube.com/watch?v=XzjSx7u9mGw',
  ]) {
    const parsed = parseSource(url);
    assert.equal(parsed.kind, 'video');
    assert.equal(parsed.videoId, 'XzjSx7u9mGw');
  }
});

test('parses a playlist URL', () => {
  const parsed = parseSource('https://www.youtube.com/playlist?list=PL1234567890abcdef');
  assert.equal(parsed.kind, 'playlist');
  assert.equal(parsed.playlistId, 'PL1234567890abcdef');
});

test('a watch URL with a list parameter is a playlist', () => {
  const parsed = parseSource('https://www.youtube.com/watch?v=XzjSx7u9mGw&list=PL1234567890abcdef&index=3');
  assert.equal(parsed.kind, 'playlist');
  assert.equal(parsed.playlistId, 'PL1234567890abcdef');
  assert.equal(parsed.videoId, 'XzjSx7u9mGw');
});

test('accepts a bare URL without a scheme', () => {
  const parsed = parseSource('youtube.com/watch?v=XzjSx7u9mGw');
  assert.equal(parsed.videoId, 'XzjSx7u9mGw');
});

test('rejects non-YouTube hosts', () => {
  assert.throws(() => parseSource('https://vimeo.com/12345'), /YouTube/);
  assert.throws(() => parseSource('https://example.com/watch?v=XzjSx7u9mGw'), /YouTube/);
});

test('rejects a malformed video id', () => {
  assert.throws(() => parseSource('https://www.youtube.com/watch?v=short'), /video id/);
  assert.throws(() => parseSource('https://youtu.be/'), /video id/);
});

test('rejects empty input', () => {
  assert.throws(() => parseSource(''), /required/);
  assert.throws(() => parseSource('   '), /required/);
});

test('parses chapter timestamps in several formats', () => {
  const description = [
    'Welcome to the course',
    '',
    '0:00 Intro',
    '6:57 Project setup',
    '- 20:37 Typed settings',
    '* 1:02:05 Deployment',
    'Not a timestamp: hello 9:99',
    '3:05:19 - Wrap up',
  ].join('\n');
  const chapters = parseChapters(description);
  assert.deepEqual(
    chapters.map((c) => [c.seconds, c.title]),
    [
      [0, 'Intro'],
      [417, 'Project setup'],
      [1237, 'Typed settings'],
      [3725, 'Deployment'],
      [11119, 'Wrap up'],
    ],
  );
});

test('ignores duplicate chapter times and URLs', () => {
  const chapters = parseChapters('0:00 Intro\n0:00 Again\n1:00 https://example.com');
  assert.deepEqual(chapters, [{ seconds: 0, title: 'Intro' }]);
});

test('toSeconds handles mm:ss and hh:mm:ss', () => {
  assert.equal(toSeconds('2:05'), 125);
  assert.equal(toSeconds('1:02:05'), 3725);
  assert.ok(Number.isNaN(toSeconds('nope')));
});

test('extracts ordered, de-duplicated playlist video ids', () => {
  const html = `
    "playlistVideoRenderer":{"videoId":"AAAAAAAAAAA","title":{}},
    "playlistVideoRenderer":{"videoId":"BBBBBBBBBBB","title":{}},
    "playlistVideoRenderer":{"videoId":"AAAAAAAAAAA","title":{}},
    "playlistVideoRenderer":{"videoId":"CCCCCCCCCCC","title":{}}
  `;
  assert.deepEqual(extractPlaylistVideoIds(html), ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC']);
});

test('returns an empty list for a page with no videos', () => {
  assert.deepEqual(extractPlaylistVideoIds('<html>nothing</html>'), []);
  assert.deepEqual(extractPlaylistVideoIds(''), []);
});

test('reads length, title and chapters from a watch page', () => {
  const html = `<!doctype html><html><head><meta name="title" content="Test video"></head><body>
    <script>var ytInitialPlayerResponse = {"videoDetails":{"videoId":"XzjSx7u9mGw","title":"Test video","lengthSeconds":"11407","author":"Someone","shortDescription":"0:00 Intro\\n6:57 Setup\\n20:37 Settings"}};</script>
  </body></html>`;
  const parsed = parseWatchPage(html, 'fallback');
  assert.equal(parsed.lengthSeconds, 11407);
  assert.equal(parsed.title, 'Test video');
  assert.equal(parsed.chapters.length, 3);
  assert.equal(parsed.chapters[1].seconds, 417);
});

test('watch page parsing degrades safely', () => {
  assert.equal(parseWatchPage('', 'x'), null);
  const parsed = parseWatchPage('<html></html>', 'Fallback title');
  assert.equal(parsed.title, 'Fallback title');
  assert.equal(parsed.lengthSeconds, 0);
});
