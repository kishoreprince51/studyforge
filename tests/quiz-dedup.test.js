'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizePrompt,
  jaccard,
  compareQuestions,
  dedupeQuestions,
  distinctConcepts,
} = require('../electron/lib/quiz-dedup');

const q = (prompt, extra = {}) => ({
  type: 'tf',
  prompt,
  options: ['True', 'False'],
  correct: true,
  explanation: 'Because the transcript says so at this point.',
  conceptTag: 'setup',
  timestampSeconds: 240,
  ...extra,
});

test('normalization ignores case, spacing, numbering and harmless punctuation', () => {
  assert.equal(normalizePrompt('  Q1: Is   the project SETUP ready? '), 'is the project setup ready');
  assert.equal(normalizePrompt('1) Is the project setup ready.'), 'is the project setup ready');
  assert.equal(normalizePrompt('Is the project setup ready!'), 'is the project setup ready');
  // Technical notation survives.
  assert.match(normalizePrompt('What is 2^8 + 4?'), /2\^8 \+ 4/);
});

test('exact duplicates are removed and the first one wins', () => {
  const questions = [q('Is setup included?'), q('Is setup included?', { timestampSeconds: 900 })];
  const result = dedupeQuestions(questions);
  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].timestampSeconds, 240);
  assert.equal(result.removed.length, 1);
  assert.match(result.removed[0].reason, /identical/);
});

test('formatting-only variations count as duplicates', () => {
  const questions = [
    q('Is the project setup included in the free guide?'),
    q('  is the PROJECT setup included in the free guide  '),
    q('IS THE PROJECT SETUP INCLUDED IN THE FREE GUIDE?'),
  ];
  const result = dedupeQuestions(questions);
  assert.equal(result.questions.length, 1);
  assert.equal(result.removed.length, 2);
});

test('a re-worded question at the same transcript moment is rejected', () => {
  const a = q('Does the free guide include project setup and Gmail access?', { conceptTag: 'setup', timestampSeconds: 240 });
  const b = q('Are project setup and Gmail access part of the free guide?', { conceptTag: 'setup', timestampSeconds: 245 });
  const result = dedupeQuestions([a, b]);
  assert.equal(result.questions.length, 1, 'same fact at the same moment must not be asked twice');
  assert.match(result.removed[0].reason, /moment/);
});

test('near-identical wording is rejected even with another concept tag', () => {
  const a = q('Which service reads the incoming customer email?', { conceptTag: 'gmail' });
  const b = q('Which service reads incoming customer email?', { conceptTag: 'support' });
  const result = dedupeQuestions([a, b]);
  assert.equal(result.questions.length, 1);
});

test('distinct questions on the same broad topic are kept', () => {
  const questions = [
    q('Which service reads the incoming customer email?', { conceptTag: 'gmail', timestampSeconds: 300 }),
    q('Which file stores the OAuth client secret?', { conceptTag: 'gmail', timestampSeconds: 640 }),
    q('What happens when the model returns an empty reply?', { conceptTag: 'gmail', timestampSeconds: 900 }),
  ];
  const result = dedupeQuestions(questions);
  assert.equal(result.questions.length, 3);
  assert.equal(result.removed.length, 0);
});

test('same topic with different perspectives is kept when the wording differs', () => {
  const a = q('What does the poller check every minute?', { conceptTag: 'poller', timestampSeconds: 600 });
  const b = q('Why does the poller retry a failed message twice?', { conceptTag: 'poller', timestampSeconds: 780 });
  assert.equal(dedupeQuestions([a, b]).questions.length, 2);
});

test('similarity is conservative: unrelated questions score low', () => {
  assert.ok(jaccard(['gmail', 'api', 'access'], ['vector', 'database', 'index']) < 0.2);
  const check = compareQuestions(q('What is a database index?'), q('Which service sends email?'));
  assert.equal(check.duplicate, false);
});

test('concept spread can be counted for the honest-limit message', () => {
  const questions = [q('A?', { conceptTag: 'one' }), q('B?', { conceptTag: 'one' }), q('C?', { conceptTag: 'two' })];
  assert.equal(distinctConcepts(questions), 2);
});

test('the dedupe result is stable and does not mutate the input', () => {
  const input = [q('One question about setup?'), q('Another question about setup?')];
  const before = JSON.stringify(input);
  dedupeQuestions(input);
  assert.equal(JSON.stringify(input), before);
});
