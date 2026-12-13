'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  gradeQuestion,
  scoreAttempt,
  packDays,
  evaluatePlacement,
  computeStreak,
  dateForDay,
  normaliseText,
} = require('../electron/lib/grading');

test('mcq grades the selected index', () => {
  const q = { type: 'mcq', correct: 2 };
  assert.equal(gradeQuestion(q, 2), true);
  assert.equal(gradeQuestion(q, '2'), true);
  assert.equal(gradeQuestion(q, 1), false);
  assert.equal(gradeQuestion(q, undefined), false);
});

test('true/false grades booleans and string forms', () => {
  const q = { type: 'tf', correct: true };
  assert.equal(gradeQuestion(q, true), true);
  assert.equal(gradeQuestion(q, false), false);
});

test('multi-select requires the exact set regardless of order', () => {
  const q = { type: 'multi', correct: [0, 2] };
  assert.equal(gradeQuestion(q, [2, 0]), true);
  assert.equal(gradeQuestion(q, [0]), false);
  assert.equal(gradeQuestion(q, [0, 1, 2]), false);
  assert.equal(gradeQuestion(q, [0, 1]), false);
});

test('short answers use a normalised token match, not exact string equality', () => {
  const q = { type: 'short', correct: ['fine-tuning changes behaviour'] };
  assert.equal(gradeQuestion(q, 'It changes behaviour of the model'), true);
  // One incidental content word out of three is not a match.
  assert.equal(gradeQuestion(q, 'Behaviour!'), false);
  assert.equal(gradeQuestion(q, 'retrieval adds citations'), false);
  assert.equal(gradeQuestion(q, ''), false);
});

test('short answers accept any listed alternative', () => {
  const q = { type: 'short', correct: ['index', 'vector store'] };
  assert.equal(gradeQuestion(q, 'a vector database'), true);
});

test('normaliseText strips punctuation and case', () => {
  assert.equal(normaliseText('  Fine-Tuning, really! '), 'fine-tuning really');
});

test('scoreAttempt reports per-question results and concept tags', () => {
  const questions = [
    { id: 'a', type: 'mcq', correct: 0, concept_tag: 'retrieval' },
    { id: 'b', type: 'tf', correct: false, concept_tag: 'citations' },
    { id: 'c', type: 'short', correct: ['index'], concept_tag: 'retrieval' },
  ];
  const result = scoreAttempt(questions, { a: 0, b: true, c: 'the index' });
  assert.equal(result.score, 2);
  assert.equal(result.max, 3);
  assert.deepEqual(
    result.perQuestion.map((q) => q.correct),
    [true, false, true],
  );
  assert.equal(result.perQuestion[0].conceptTag, 'retrieval');
});

test('packDays respects the budget and course order', () => {
  const lessons = [
    { id: '1', durationSeconds: 600 },
    { id: '2', durationSeconds: 600 },
    { id: '3', durationSeconds: 600 },
    { id: '4', durationSeconds: 600 },
  ];
  const days = packDays(lessons, 20);
  assert.deepEqual(days.map((d) => d.lessonIds), [
    ['1', '2'],
    ['3', '4'],
  ]);
  assert.deepEqual(days.map((d) => d.seconds), [1200, 1200]);
});

test('a single lesson longer than the budget gets its own day', () => {
  const days = packDays(
    [
      { id: 'a', durationSeconds: 300 },
      { id: 'b', durationSeconds: 4000 },
      { id: 'c', durationSeconds: 300 },
    ],
    30,
  );
  assert.deepEqual(days.map((d) => d.lessonIds), [['a'], ['b'], ['c']]);
});

test('skipped lessons are left out of the plan', () => {
  const days = packDays(
    [
      { id: 'a', durationSeconds: 600 },
      { id: 'b', durationSeconds: 600, skipped: true },
      { id: 'c', durationSeconds: 600 },
    ],
    30,
  );
  assert.deepEqual(days[0].lessonIds, ['a', 'c']);
});

test('placement marks lessons whose concepts are all known', () => {
  const lessons = [
    { id: 'l1', concepts: [{ tag: 'a' }], startSeconds: 0, endSeconds: 600 },
    { id: 'l2', concepts: [{ tag: 'b' }], startSeconds: 600, endSeconds: 1200 },
    { id: 'l3', concepts: [{ tag: 'a' }, { tag: 'b' }], startSeconds: 1200, endSeconds: 1800 },
  ];
  const result = evaluatePlacement(
    [
      { conceptTag: 'a', correct: true },
      { conceptTag: 'a', correct: true },
      { conceptTag: 'b', correct: false },
    ],
    lessons,
  );
  assert.deepEqual(result.skippedLessonIds, ['l1']);
  assert.equal(result.reducedSeconds, 600);
  assert.equal(result.recommendedLessonId, 'l2');
  const a = result.concepts.find((c) => c.tag === 'a');
  assert.equal(a.known, true);
  assert.equal(result.concepts.find((c) => c.tag === 'b').known, false);
});

test('placement skips nothing when every concept is weak', () => {
  const result = evaluatePlacement(
    [{ conceptTag: 'x', correct: false }],
    [{ id: 'l1', concepts: [{ tag: 'x' }], startSeconds: 0, endSeconds: 100 }],
  );
  assert.deepEqual(result.skippedLessonIds, []);
  assert.equal(result.recommendedLessonId, 'l1');
});

test('dateForDay advances calendar days', () => {
  assert.equal(dateForDay('2026-12-07', 0), '2026-12-07');
  assert.equal(dateForDay('2026-12-07', 1), '2026-12-08');
  assert.equal(dateForDay('2026-12-31', 1), '2027-01-01');
});

test('computeStreak counts consecutive days ending today or yesterday', () => {
  assert.equal(computeStreak(['2026-12-07', '2026-12-06', '2026-12-05'], '2026-12-07'), 3);
  assert.equal(computeStreak(['2026-12-06', '2026-12-05'], '2026-12-07'), 2);
  assert.equal(computeStreak(['2026-12-01'], '2026-12-07'), 0);
});
