'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  stripTimestamps,
  cleanSummary,
  summaryForLesson,
  heuristicSegment,
  lowerLeadingWord,
} = require('../electron/lib/segment');

const cues = (lines) => lines.map((text, index) => ({ start: index * 5, end: index * 5 + 5, text }));

test('timestamp markers are removed at line start, middle and end', () => {
  assert.equal(stripTimestamps('[0:00] Hello there.'), 'Hello there.');
  assert.equal(stripTimestamps('[00:02] A customer emails.'), 'A customer emails.');
  assert.equal(stripTimestamps('Hello [1:02:03] world.'), 'Hello world.');
  assert.equal(stripTimestamps('The answer is here 4:20'), 'The answer is here');
  assert.equal(stripTimestamps('[Music] stays in the raw text'), '[Music] stays in the raw text');
});

test('ordinary bracketed text and numbers are preserved', () => {
  assert.equal(stripTimestamps('Use [2, 3] as the indexes, not 12:30.'), 'Use [2, 3] as the indexes, not');
});

test('summaries have no caption markers and no ellipsis clipping', () => {
  const slice = cues([
    '[0:00] This is an AI customer support workflow.',
    '[0:02] A customer emails a question about their order.',
    '[0:05] The agent reads the email and drafts a reply.',
  ]);
  const summary = summaryForLesson(slice, 0, 30, 'Part 1');
  assert.doesNotMatch(summary, /\[\d/);
  assert.doesNotMatch(summary, /…/);
  assert.match(summary, /^[A-Z]/);
  assert.match(summary, /\.$/);
  assert.match(summary, /customer/i);
});

test('rolling captions that repeat the previous line are merged', () => {
  const slice = cues([
    'This is an AI customer support workflow.',
    'This is an AI customer support workflow. A customer emails a question.',
    'A customer emails a question. The agent reads it.',
  ]);
  const summary = summaryForLesson(slice, 0, 20, 'Part 1');
  const repeats = summary.match(/This is an AI customer support workflow/g) || [];
  assert.equal(repeats.length, 1);
});

test('long sentences are cut at a sentence or word boundary, never mid-word', () => {
  const long = `${'word '.repeat(60)}end.`;
  const summary = summaryForLesson(cues([long]), 0, 10, 'Long');
  assert.ok(summary.length <= 240);
  assert.match(summary, /\.$/);
  assert.doesNotMatch(summary, /…/);
  const lastWord = summary.replace(/\.$/, '').split(' ').pop();
  assert.ok(lastWord === 'end' || lastWord === 'word', `unexpected cut word: ${lastWord}`);
});

test('empty, short and malformed transcripts fall back cleanly', () => {
  assert.equal(summaryForLesson([], 0, 10, 'AI pipeline'), 'Covers AI pipeline.');
  assert.equal(summaryForLesson(cues(['yes.']), 0, 10, 'Intro'), 'Covers Intro.');
  assert.equal(summaryForLesson([{ start: 'x', end: 'y', text: 'bad' }], 0, 10, ''), 'Covers this part of the video.');
});

test('non-speech caption tags are dropped from summaries', () => {
  const summary = summaryForLesson(cues(['[Music]', '[Applause]', 'The agent sends a reply to the customer.']), 0, 20, 'Intro');
  assert.doesNotMatch(summary, /music|applause|\[/i);
  assert.match(summary, /agent sends a reply/);
});

test('music captions without sentence punctuation fall back to the title', () => {
  const summary = summaryForLesson(
    cues(['[♪♪♪] ♪ We are no strangers to love ♪ You know the rules and so do I ♪ Gotta make you understand']),
    0,
    20,
    'Part 1',
  );
  assert.equal(summary, 'Covers Part 1.');
  assert.doesNotMatch(summary, /♪/);
});

test('a summary never keeps a truncated trailing fragment', () => {
  assert.equal(cleanSummary('The agent reads the email. Gotta make'), 'The agent reads the email.');
});

test('acronyms keep their capitals after Covers', () => {
  assert.equal(lowerLeadingWord('AI pipeline'), 'AI pipeline');
  assert.equal(lowerLeadingWord('Gmail API access'), 'Gmail API access');
  assert.equal(lowerLeadingWord('Project setup'), 'Project setup');
});

test('a chapter title is turned into a complete readable sentence', () => {
  const result = heuristicSegment({
    duration: 1200,
    chapters: [
      { seconds: 1, title: 'AI pipeline' },
      { seconds: 600, title: 'Gmail API access' },
    ],
    cues: cues(['Intro words here.', 'More words here.']),
  });
  assert.ok(result.ok);
  assert.equal(result.lessons[0].summary, 'Covers AI pipeline.');
  for (const lesson of result.lessons) {
    assert.doesNotMatch(lesson.summary, /\[|…/);
    assert.match(lesson.summary, /\.$/);
  }
});

test('cleanSummary removes markers and repairs a clipped tail', () => {
  assert.equal(cleanSummary('[00:02] A customer emails a question about their order…'), 'A customer emails a question about their order.');
  assert.equal(cleanSummary(''), '');
});
