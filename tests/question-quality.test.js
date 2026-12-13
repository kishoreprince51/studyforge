'use strict';
/** Deterministic question quality gate: no admin questions, evidence required. */
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../electron/lib/ai');
const { isNonAcademicQuestion, classifyText } = require('../electron/lib/question-quality');

const SLICE =
  '[10:00] The Constitution establishes a federal system with a strong centre. Article 370 gave special status to Jammu and Kashmir. ' +
  '[12:00] Fundamental rights in Part III protect citizens against state action. The Supreme Court in Kesavananda Bharati held that Parliament cannot alter the basic structure.';

function mcq(prompt, explanation, timestampSeconds, extra = {}) {
  return {
    type: 'mcq',
    prompt,
    options: ['Article 370 special status', 'Part III fundamental rights', 'The exam date', 'The PDF size'],
    correct: 0,
    explanation,
    conceptTag: 'constitutional provisions',
    timestampSeconds,
    ...extra,
  };
}

test('classifyText marks classroom logistics as logistics', () => {
  assert.equal(classifyText('Sorry friends, the exam date sheet has been announced and class is postponed.'), 'logistics');
  assert.equal(classifyText('Article 370 gave special status to Jammu and Kashmir.'), 'academic');
});

test('validateQuiz with a chapter range accepts an academic question inside the range', () => {
  const out = ai.validateQuiz(
    {
      questions: [
        mcq(
          'What did Article 370 provide, according to the lesson?',
          'The lesson says Article 370 gave special status to Jammu and Kashmir.',
          720,
        ),
      ],
    },
    { start: 600, end: 1500, transcript: SLICE },
  );
  assert.equal(out.ok, true, JSON.stringify(out.errors || []));
});

test('validateQuiz rejects an examination-announcement question', () => {
  const out = ai.validateQuiz(
    {
      questions: [
        mcq(
          'On what date will the examination be held as announced in class?',
          'The teacher announced the examination date in class.',
          720,
        ),
      ],
    },
    { start: 600, end: 1500, transcript: SLICE },
  );
  assert.equal(out.ok, false);
  assert.match(out.errors.join(' '), /non-academic|logistics|announcement/i);
});

test('validateQuiz rejects PDF page-count, apology, schedule and promotion questions', () => {
  const prompts = [
    'How many pages are there in the PDF notes for this chapter?',
    'Why did the teacher apologise at the start of the class?',
    'When is the next class scheduled and at what time?',
    'Which coaching platform app should students subscribe to for a discount?',
  ];
  for (const prompt of prompts) {
    assert.equal(isNonAcademicQuestion(mc(prompt)), true, prompt);
  }
  function mc(p) {
    return { prompt: p, explanation: 'The teacher mentioned it in class.', conceptTag: 'general' };
  }
});

test('validateQuiz rejects a question whose timestamp is outside the chapter', () => {
  const out = ai.validateQuiz(
    {
      questions: [
        mcq('What did Article 370 provide?', 'The lesson says Article 370 gave special status to Jammu and Kashmir.', 300),
      ],
    },
    { start: 600, end: 1500, transcript: SLICE },
  );
  assert.equal(out.ok, false);
  assert.match(out.errors.join(' '), /outside|range/i);
});

test('validateQuiz rejects a question with no evidence in the chapter slice', () => {
  const out = ai.validateQuiz(
    {
      questions: [
        mcq(
          'Which planet has the largest ring system?',
          'Jupiter dazzling moons Europa Ganymede Callisto influence tides volcanoes oceans radiation.',
          720,
        ),
      ],
    },
    { start: 600, end: 1500, transcript: SLICE },
  );
  assert.equal(out.ok, false);
  assert.match(out.errors.join(' '), /evidence|transcript/i);
});

test('without a range, schema validation still rejects non-academic questions', () => {
  const out = ai.validateQuiz({
    questions: [mcq('When will the exam be conducted, as announced today?', 'It was announced in class today.', 720)],
  });
  assert.equal(out.ok, false);
});
