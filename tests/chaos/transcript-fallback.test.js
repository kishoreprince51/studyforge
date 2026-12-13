'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchTimedText } = require('../../electron/lib/transcripts');
const ai = require('../../electron/lib/ai');

test('chaos J: a 0-byte timed-text response falls through and stops after one retry', async () => {
  const original = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return new Response('', { status: 200 });
  };
  const result = await fetchTimedText('XzjSx7u9mGw');
  assert.deepEqual(result, { ok: false, reason: 'empty' });
  // One watch page GET, then the default track plus one ASR retry.
  assert.equal(calls, 3, 'never a loop');
  global.fetch = original;
});

test('chaos J: HTTP 429 is reported as rate-limited without a retry', async () => {
  const original = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return new Response('', { status: 429 });
  };
  const result = await fetchTimedText('XzjSx7u9mGw');
  assert.deepEqual(result, { ok: false, reason: 'rate-limited' });
  assert.equal(calls, 1);
  global.fetch = original;
});

test('description-only notes carry the not-transcript-derived system instruction', () => {
  const prompt = ai.lessonPrompt({
    title: 'Explain the topic',
    summary: 'Explain the topic from the description.',
    start: 0,
    end: 600,
    transcript: '',
    courseTitle: 'Description course',
  });
  assert.match(prompt.system, /NOT TRANSCRIPT-DERIVED — description only/);
  const withTranscript = ai.lessonPrompt({
    title: 'Explain the topic',
    summary: 'Explain the topic from the transcript.',
    start: 0,
    end: 600,
    transcript: '[0:00] real caption text',
    courseTitle: 'Transcript course',
  });
  assert.doesNotMatch(withTranscript.system, /NOT TRANSCRIPT-DERIVED/);
});
