'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Database, MIGRATIONS } = require('../electron/lib/db');
const repo = require('../electron/lib/repo');

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyforge-test-'));
  return { dir, file: path.join(dir, 'studyforge.db') };
}

test('migrations create the 24-table schema', () => {
  const { dir, file } = tempDb();
  const db = new Database(file);
  const tables = db
    .all("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    .map((r) => r.name)
    .filter((name) => !name.startsWith('sqlite_') && !name.endsWith('_fts') && !name.endsWith('_fts_data') && !name.endsWith('_fts_idx') && !name.endsWith('_fts_docsize') && !name.endsWith('_fts_config'));
  const expected = [
    'backups', 'bookmarks', 'courses', 'jobs', 'learning_plans', 'lesson_versions', 'lessons', 'modules',
    'plan_days', 'placement_results', 'placement_tests', 'progress', 'question_history', 'questions',
    'quiz_attempts', 'quizzes', 'roadmap_stages', 'roadmaps', 'schema_migrations', 'settings',
    'study_sessions', 'transcripts', 'user_notes', 'videos',
  ];
  for (const name of expected) assert.ok(tables.includes(name), `missing table ${name}`);
  assert.equal(expected.length, 24);
  assert.equal(db.get('PRAGMA journal_mode').journal_mode, 'wal');
  assert.equal(db.get('PRAGMA foreign_keys').foreign_keys, 1);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM schema_migrations').n, MIGRATIONS.length);
  assert.ok(db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='lessons_fts'"));
  assert.ok(db.get("SELECT name FROM sqlite_master WHERE type='trigger' AND name='lessons_ai'"));
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('two connections migrate and write without deadlocking', () => {
  const { dir, file } = tempDb();
  const first = new Database(file);
  const second = new Database(file);
  repo.createCourse(first, { title: 'First connection' });
  repo.createCourse(second, { title: 'Second connection' });
  assert.equal(first.get('SELECT COUNT(*) AS n FROM courses').n, 2);
  assert.equal(second.get('SELECT COUNT(*) AS n FROM courses').n, 2);
  assert.equal(first.get('SELECT COUNT(*) AS n FROM schema_migrations').n, MIGRATIONS.length);
  first.close();
  second.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('migrations are idempotent across reopens and data survives', () => {
  const { dir, file } = tempDb();
  let db = new Database(file);
  const course = repo.createCourse(db, { title: 'Test Course', sourceUrl: 'https://www.youtube.com/watch?v=XzjSx7u9mGw' });
  assert.ok(course.id);
  assert.match(course.slug, /^test-course-/);
  db.close();

  db = new Database(file);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM schema_migrations').n, MIGRATIONS.length);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM courses').n, 1);
  assert.equal(db.get('SELECT title FROM courses').title, 'Test Course');
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('course, video, transcript, lessons, notes and search round-trip', () => {
  const { dir, file } = tempDb();
  const db = new Database(file);
  const course = repo.createCourse(db, { title: 'Applied AI', description: 'A test course.', minutesPerDay: 20 });
  const video = repo.upsertVideo(db, { youtubeId: 'XzjSx7u9mGw', title: 'Source video', durationSeconds: 1200, channel: 'Test' });
  assert.equal(video.youtubeId, 'XzjSx7u9mGw');

  repo.setVideoTranscript(db, video.id, {
    source: 'imported',
    cues: [
      { start: 0, end: 10, text: 'retrieval is a layer' },
      { start: 600, end: 610, text: 'fine tuning changes behaviour' },
    ],
    text: 'retrieval is a layer fine tuning changes behaviour',
  });
  const transcript = repo.getTranscript(db, video.id);
  assert.equal(transcript.source, 'imported');
  assert.equal(transcript.cues.length, 2);
  assert.equal(transcript.path1Outcome, null);
  assert.equal(repo.getVideo(db, video.id).transcriptStatus, 'imported');

  const ids = repo.replaceAllLessons(db, course.id, [
    { title: 'Retrieval', summary: 'Explain retrieval.', videoId: video.id, startSeconds: 0, endSeconds: 600, source: 'ai', moduleTitle: 'Foundations' },
    { title: 'Fine-tuning', summary: 'Explain tuning.', videoId: video.id, startSeconds: 600, endSeconds: 1200, source: 'ai', moduleTitle: 'Foundations' },
  ]);
  assert.equal(ids.length, 2);

  const lesson = repo.getLesson(db, ids[0]);
  assert.equal(lesson.durationSeconds, 600);
  assert.equal(lesson.day, 1);
  assert.equal(lesson.course.title, 'Applied AI');
  assert.equal(lesson.course.lessons.length, 2);

  repo.updateLessonContent(db, ids[0], {
    notesMd: '## Retrieval\n\nA layer over the model.',
    revisionMd: '- one',
    concepts: [{ tag: 'retrieval', timestampSeconds: 12 }],
    takeaways: ['fresh facts'],
    examples: [],
    faq: [{ q: 'Why?', a: 'Because facts change.' }],
  });
  const updated = repo.getLesson(db, ids[0]);
  assert.match(updated.notesMd, /A layer/);
  assert.equal(updated.concepts[0].tag, 'retrieval');
  assert.equal(updated.faq.length, 1);

  const note = repo.createNote(db, { courseId: course.id, lessonId: ids[0], body: 'retrieval beats fine tuning for changing facts', timestampSeconds: 12 });
  assert.ok(note.id);
  assert.equal(repo.searchNotes(db, 'retrieval').length, 1);
  assert.equal(repo.searchNotes(db, 'nonexistentterm').length, 0);
  repo.updateNote(db, note.id, 'edited body');
  assert.equal(repo.searchNotes(db, 'edited').length, 1);
  repo.deleteNote(db, note.id);
  assert.equal(repo.listNotes(db, { lessonId: ids[0] }).length, 0);

  const bookmark = repo.createBookmark(db, { courseId: course.id, lessonId: ids[0], label: 'Important', timestampSeconds: 42 });
  assert.equal(repo.listBookmarks(db, { lessonId: ids[0] }).length, 1);
  repo.deleteBookmark(db, bookmark.id);

  repo.setProgress(db, course.id, ids[0], { positionSeconds: 120, status: 'in_progress' });
  assert.equal(repo.getProgress(db, course.id)[0].positionSeconds, 120);
  repo.setLessonFlag(db, ids[0], 'done', true);
  assert.equal(repo.getLesson(db, ids[0]).done, true);

  const integrity = db.checkIntegrity();
  assert.equal(integrity.ok, true);
  assert.deepEqual(integrity.result, ['ok']);

  const listing = repo.listCourses(db);
  assert.equal(listing.length, 1);
  assert.equal(listing[0].lessonCount, 2);
  assert.equal(listing[0].doneCount, 1);

  const exported = repo.exportCourseJson(db, course.id);
  assert.equal(exported.format, 'studyforge.course');
  assert.equal(exported.course.lessons.length, 2);
  assert.ok(exported.transcripts.XzjSx7u9mGw);

  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('quiz, attempt history and concept accuracy persist', () => {
  const { dir, file } = tempDb();
  const db = new Database(file);
  const course = repo.createCourse(db, { title: 'Quiz Course' });
  const [lessonId] = repo.replaceAllLessons(db, course.id, [
    { title: 'One', summary: 'One.', startSeconds: 0, endSeconds: 600, source: 'ai', moduleTitle: 'M' },
  ]);
  const quizId = repo.createQuiz(db, {
    courseId: course.id,
    lessonId,
    kind: 'lesson',
    title: 'Quiz',
    questions: [
      { type: 'mcq', prompt: 'Which?', options: ['A', 'B'], correct: 1, explanation: 'B is right.', conceptTag: 'c1', timestampSeconds: 10 },
      { type: 'tf', prompt: 'True?', options: ['True', 'False'], correct: true, explanation: 'True.', conceptTag: 'c2', timestampSeconds: 20 },
    ],
  });
  const quiz = repo.getQuizWithAnswers(db, quizId);
  assert.equal(quiz.questions.length, 2);

  const saved = repo.recordAttempt(db, {
    quiz,
    answers: {},
    score: 1,
    max: 2,
    perQuestion: [
      { questionId: quiz.questions[0].id, correct: true, conceptTag: 'c1' },
      { questionId: quiz.questions[1].id, correct: false, conceptTag: 'c2' },
    ],
  });
  assert.ok(saved.attemptId);
  assert.equal(repo.quizHistory(db, quizId).length, 1);
  const accuracy = repo.conceptAccuracy(db, course.id);
  assert.equal(accuracy.find((a) => a.tag === 'c1').accuracy, 1);
  assert.equal(accuracy.find((a) => a.tag === 'c2').accuracy, 0);
  assert.equal(repo.getLesson(db, lessonId).quizDone, true);

  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('VACUUM INTO creates a valid standalone snapshot', () => {
  const { dir, file } = tempDb();
  const db = new Database(file);
  repo.createCourse(db, { title: 'Snapshot Course' });
  const target = path.join(dir, 'snapshot.db');
  const size = db.snapshotTo(target);
  assert.ok(size > 0);
  const { DatabaseSync } = require('node:sqlite');
  const probe = new DatabaseSync(target, { readOnly: true });
  assert.equal(probe.prepare('PRAGMA integrity_check').all()[0].integrity_check, 'ok');
  assert.equal(probe.prepare('SELECT COUNT(*) AS n FROM courses').all()[0].n, 1);
  probe.close();
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
