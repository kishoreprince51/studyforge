'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Database } = require('../electron/lib/db');
const repo = require('../electron/lib/repo');

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyforge-quiz-test-'));
  const db = new Database(path.join(dir, 'studyforge.db'));
  const course = repo.createCourse(db, { title: 'Quiz course', sourceUrl: 'https://www.youtube.com/watch?v=XzjSx7u9mGw' });
  const [lessonId] = repo.replaceAllLessons(db, course.id, [
    { title: 'Part 1', summary: 'Explain the setup.', startSeconds: 0, endSeconds: 300, source: 'local' },
  ]);
  return { db, dir, course, lessonId };
}

const question = (prompt, timestampSeconds = 60) => ({
  type: 'mcq',
  prompt,
  options: ['A', 'B', 'C'],
  correct: 1,
  explanation: 'The transcript says so at this point.',
  conceptTag: 'setup',
  timestampSeconds,
});

test('the persistence layer rejects duplicate questions and keeps the note', () => {
  const { db, dir, course, lessonId } = tempDb();
  const quizId = repo.createQuiz(db, {
    courseId: course.id,
    lessonId,
    kind: 'lesson',
    title: 'Part 1 — quiz',
    note: 'Only 2 distinct questions were possible.',
    questions: [
      question('Is the project setup included in the free guide?'),
      question('  is the PROJECT setup included in the free guide?  ', 90),
      question('Which environment variable stores the API key?', 120),
      question('What does the poller do every minute?', 200),
    ],
  });
  const quiz = repo.getQuiz(db, quizId, false);
  assert.equal(quiz.questions.length, 3);
  assert.equal(quiz.note, 'Only 2 distinct questions were possible.');

  const prompts = new Set(quiz.questions.map((q) => q.prompt.toLowerCase().replace(/\s+/g, ' ').trim()));
  assert.equal(prompts.size, 3);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a quiz whose questions are all invalid is not saved', () => {
  const { db, dir, course, lessonId } = tempDb();
  assert.throws(
    () =>
      repo.createQuiz(db, {
        courseId: course.id,
        lessonId,
        questions: [{ type: 'tf', options: ['True', 'False'], correct: true }, { type: 'tf' }],
      }),
    /No distinct quiz questions/,
  );
  assert.equal(db.get('SELECT COUNT(*) AS n FROM quizzes').n, 0);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('generation lifecycle is persisted and readable with the lesson', () => {
  const { db, dir, lessonId } = tempDb();
  assert.equal(typeof repo.setLessonGeneration, 'function');
  assert.equal(typeof repo.setLessonQuizStatus, 'function');
  repo.setLessonGeneration(db, lessonId, { status: 'running', error: null });
  assert.equal(repo.getLesson(db, lessonId).generationStatus, 'running');
  repo.setLessonGeneration(db, lessonId, { status: 'failed', error: 'The AI provider returned HTTP 404.' });
  const failed = repo.getLesson(db, lessonId);
  assert.equal(failed.generationStatus, 'failed');
  assert.match(failed.generationError, /404/);
  repo.setLessonQuizStatus(db, lessonId, { status: 'failed', error: 'Model not installed.' });
  assert.equal(repo.getLesson(db, lessonId).quizStatus, 'failed');
  assert.match(repo.getLesson(db, lessonId).quizError, /not installed/);
  repo.updateLessonContent(db, lessonId, { notesMd: 'Article text that is long enough to pass.', concepts: [] });
  assert.equal(repo.getLesson(db, lessonId).generationStatus, 'complete');
  assert.equal(repo.getLesson(db, lessonId).generationError, '');
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('regenerating keeps the old quiz when an attempt exists', () => {
  const { db, dir, course, lessonId } = tempDb();
  const firstId = repo.createQuiz(db, {
    courseId: course.id,
    lessonId,
    questions: [question('First version question?', 60)],
  });
  const quiz = repo.getQuizWithAnswers(db, firstId);
  repo.recordAttempt(db, {
    quiz,
    answers: { [quiz.questions[0].id]: 1 },
    score: 1,
    max: 1,
    perQuestion: [{ questionId: quiz.questions[0].id, correct: true, conceptTag: 'setup' }],
  });

  const secondId = repo.createQuiz(db, {
    courseId: course.id,
    lessonId,
    questions: [question('Second version question?', 120)],
  });
  assert.notEqual(secondId, firstId);
  assert.ok(repo.getQuiz(db, firstId, false), 'the quiz with history must survive');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM quiz_attempts').n, 1);
  assert.equal(repo.getLessonQuiz(db, lessonId).id, secondId);

  const regenerated = repo.getQuiz(db, secondId, false);
  assert.equal(regenerated.questions.length, 1);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
