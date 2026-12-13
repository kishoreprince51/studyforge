'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../electron/lib/ai');
const { architectPrompt, validateArchitect } = ai;
const { validateLessons } = require('../electron/lib/segment-validate');

const cues = [
  { start: 0, end: 12.4, text: 'Welcome to the course.' },
  { start: 12.4, end: 40.2, text: 'First idea.' },
  { start: 40.2, end: 95.7, text: 'Second idea.' },
  { start: 95.7, end: 140.1, text: 'Third idea.' },
];

const proposal = (startCue, endCue) => ({
  modules: [
    {
      title: 'Foundations',
      lessons: [
        { title: 'Explain the first idea', summary: 'Explain the first idea plainly.', startCue, endCue },
        { title: 'Build the second idea', summary: 'Build the second idea from the example.', startCue: 3, endCue: 3 },
      ],
    },
  ],
});

test('architect prompt numbers transcript cues and asks for cue indexes', () => {
  const prompt = architectPrompt({ title: 'Test video', duration: 140, cues, chapters: [] });
  assert.match(prompt.system, /startCue and endCue/);
  assert.match(prompt.system, /"startCue":number,"endCue":number/);
  assert.match(prompt.user, /0\t0\tWelcome to the course\./);
  assert.match(prompt.user, /3\t96\tThird idea\./);
  assert.doesNotMatch(prompt.system, /startSeconds/);
});

test('cue indexes resolve to inclusive cue ranges in seconds', () => {
  const result = validateArchitect(proposal(0, 1), cues);
  assert.equal(result.ok, true);
  assert.equal(result.value.lessons[0].startSeconds, 0);
  assert.equal(result.value.lessons[0].endSeconds, 40);
  assert.equal(result.value.lessons[1].startSeconds, 96);
  assert.equal(result.value.lessons[1].endSeconds, 140);
  assert.equal(result.value.lessons[0].moduleTitle, 'Foundations');
});

test('a cue index outside the supplied transcript is rejected', () => {
  const result = validateArchitect(proposal(0, 4), cues);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /outside the supplied transcript/);
});

test('a reversed cue range is rejected', () => {
  const result = validateArchitect(proposal(2, 1), cues);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /outside the supplied transcript/);
});

test('topicBoundariesPrompt asks for cue numbers and topic titles', () => {
  const prompt = ai.topicBoundariesPrompt({ title: 'Test video', chunkStart: 0, chunkEnd: 600, cues });
  assert.match(prompt.system, /topic boundaries/);
  assert.match(prompt.system, /boundaries.*cue.*title/);
  assert.match(prompt.user, /0\t0\tWelcome to the course\./);
});

test('validateTopicBoundaries resolves cue numbers to seconds', () => {
  const result = ai.validateTopicBoundaries({ boundaries: [{ cue: 0, title: 'Intro' }, { cue: 2, title: 'Second idea' }] }, cues);
  assert.equal(result.ok, true);
  assert.equal(result.value.boundaries[0].seconds, 0);
  assert.equal(result.value.boundaries[1].seconds, 40);
  assert.equal(result.value.boundaries[0].title, 'Intro');
});

test('validateTopicBoundaries rejects out-of-range cues', () => {
  const result = ai.validateTopicBoundaries({ boundaries: [{ cue: 99, title: 'Bad' }] }, cues);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /out of range/);
});

test('legacy startSeconds/endSeconds still validate when no cue field is set', () => {
  const legacy = {
    modules: [
      {
        title: 'Foundations',
        lessons: [{ title: 'Explain it', summary: 'Explain the idea plainly.', startSeconds: 0, endSeconds: 140 }],
      },
    ],
  };
  const result = validateArchitect(legacy, cues);
  assert.equal(result.ok, true);
  assert.equal(result.value.lessons[0].endSeconds, 140);
});

test('cue-resolved lessons pass the strict validator gate', () => {
  const resolved = validateArchitect(proposal(0, 3), cues);
  assert.equal(resolved.ok, true);
  const strict = validateLessons({
    videoDuration: 140,
    cueStarts: cues.map((c) => c.start),
    proposed: resolved.value.lessons,
    limits: { minLessonSeconds: 60, maxLessonSeconds: 1800, snapToleranceSeconds: 2 },
  });
  assert.equal(strict.ok, true);
  assert.equal(strict.lessons[0].startSeconds, 0);
  assert.equal(strict.lessons[strict.lessons.length - 1].endSeconds, 140);
});
