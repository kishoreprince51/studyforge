'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseTranscriptText, synthesiseCues, JSON3ToCues, cuesToText, cueSeconds, fetchTimedText, pickCaptionTrack } = require('../electron/lib/transcripts');

test('parses SRT with multi-line cues', () => {
  const srt = `1
00:00:01,000 --> 00:00:04,000
Hello and welcome
to the course.

2
00:00:04,500 --> 00:00:08,000
Today we build a pipeline.`;
  const cues = parseTranscriptText(srt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].start, 1);
  assert.equal(cues[0].text, 'Hello and welcome to the course.');
  assert.equal(cues[1].start, 4.5);
});

test('parses WebVTT with a header and inline tags', () => {
  const vtt = `WEBVTT

NOTE this is a comment

00:00:00.000 --> 00:00:02.500
<v Speaker>First line</v>

00:00:02.500 --> 00:00:06.000
Second line`;
  const cues = parseTranscriptText(vtt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, 'First line');
  assert.equal(cues[1].end, 6);
});

test('parses YouTube copy-transcript timestamp pairs', () => {
  const text = `0:12
So retrieval is the layer

0:19
that stays fresh

1:02:05
and that is the wrap up`;
  const cues = parseTranscriptText(text);
  assert.equal(cues.length, 3);
  assert.equal(cues[0].start, 12);
  assert.equal(cues[1].start, 19);
  assert.equal(cues[2].start, 3725);
  assert.ok(cues[2].end > cues[2].start);
});

test('plain prose becomes usable cues', () => {
  const text = 'First sentence here. Second sentence follows. A third one ends it.';
  const cues = parseTranscriptText(text);
  assert.equal(cues.length, 3);
  assert.equal(cues[0].start, 0);
  assert.equal(cues[1].start, 6);
});

test('empty and whitespace-only input yields no cues', () => {
  assert.deepEqual(parseTranscriptText(''), []);
  assert.deepEqual(parseTranscriptText('   \n\n '), []);
  assert.deepEqual(parseTranscriptText(null), []);
});

test('synthesiseCues distributes sentences across the duration', () => {
  const cues = synthesiseCues('One. Two. Three. Four.', 100);
  assert.equal(cues.length, 4);
  assert.equal(cues[0].start, 0);
  assert.equal(cues[3].end, 100);
  assert.equal(cues[1].start, 25);
  assert.equal(cues[2].start, 50);
});

test('synthesiseCues handles zero duration', () => {
  const cues = synthesiseCues('One. Two.', 0);
  assert.equal(cues.length, 2);
  assert.ok(cues[1].end > 0);
});

test('JSON3 events become cues with times', () => {
  const payload = {
    events: [
      { tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: 'Hello' }, { utf8: ' world' }] },
      { tStartMs: 3500, dDurationMs: 1500, segs: [{ utf8: 'Second line' }] },
      { tStartMs: 5000, segs: [{ utf8: '\n' }] },
    ],
  };
  const cues = JSON3ToCues(payload);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].start, 1);
  assert.equal(cues[0].text, 'Hello world');
  assert.equal(cues[1].start, 3.5);
});

test('cuesToText joins without losing words', () => {
  assert.equal(cuesToText([{ text: 'a b' }, { text: 'c' }]), 'a b c');
});

test('cueSeconds handles both separators', () => {
  assert.equal(cueSeconds('00:01:02,500'), 62.5);
  assert.equal(cueSeconds('01:02.500'), 62.5);
});

test('pickCaptionTrack prefers English manual, then English ASR, and skips PO-token URLs', () => {
  const tracks = [
    { languageCode: 'hi', kind: 'asr', baseUrl: 'https://x/hi' },
    { languageCode: 'en', kind: 'asr', baseUrl: 'https://x/en-asr' },
    { languageCode: 'en', baseUrl: 'https://x/en-manual' },
    { languageCode: 'en', baseUrl: 'https://x/en-xpe&exp=xpe' },
  ];
  assert.equal(pickCaptionTrack(tracks).baseUrl, 'https://x/en-manual');
  assert.equal(pickCaptionTrack([tracks[3], tracks[1]]).baseUrl, 'https://x/en-asr');
  assert.equal(pickCaptionTrack([tracks[3]]), null);
});

test('fetchTimedText reads caption tracks from the player endpoint', async () => {
  const calls = [];
  const fakeFetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET' });
    if (url.includes('/watch?v=')) return new Response('<html>"INNERTUBE_API_KEY":"TEST_KEY"</html>', { status: 200 });
    if (url.includes('/youtubei/v1/player')) {
      return Response.json({
        captions: {
          playerCaptionsTracklistRenderer: {
            captionTracks: [{ languageCode: 'en', kind: 'asr', baseUrl: 'https://cap/asr' }],
          },
        },
      });
    }
    if (url.startsWith('https://cap/asr')) {
      return Response.json({
        events: [
          { tStartMs: 0, dDurationMs: 1500, segs: [{ utf8: 'Real caption line' }] },
          { tStartMs: 1500, dDurationMs: 2000, segs: [{ utf8: 'Second line' }] },
        ],
      });
    }
    return new Response('', { status: 404 });
  };
  const result = await fetchTimedText('abcdefghijk', fakeFetch);
  assert.equal(result.ok, true);
  assert.equal(result.cues.length, 2);
  assert.equal(result.cues[0].text, 'Real caption line');
  assert.equal(calls.length, 3);
  assert.equal(calls[1].method, 'POST');
  assert.match(calls[2].url, /fmt=json3/);
});

test('fetchTimedText falls back to timedtext when the player has no tracks', async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    if (url.includes('/watch?v=')) return new Response('<html>"INNERTUBE_API_KEY":"TEST_KEY"</html>', { status: 200 });
    if (url.includes('/youtubei/v1/player')) return Response.json({ playabilityStatus: { status: 'OK' } });
    if (url.includes('/api/timedtext')) {
      return Response.json({ events: [{ tStartMs: 0, dDurationMs: 1200, segs: [{ utf8: 'Legacy line' }] }] });
    }
    return new Response('', { status: 404 });
  };
  const result = await fetchTimedText('abcdefghijk', fakeFetch);
  assert.equal(result.ok, true);
  assert.equal(result.cues[0].text, 'Legacy line');
  // Watch page, player POST, then one timedtext call that returned cues.
  assert.equal(calls.length, 3);
});
