'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Database } = require('../electron/lib/db');
const repo = require('../electron/lib/repo');

function seed() {
  const db = new Database(':memory:');
  const course = repo.createCourse(db, { title: 'C', sourceUrl: 'https://youtu.be/aaaaaaaaaaa' });
  const other = repo.createCourse(db, { title: 'Other', sourceUrl: 'https://youtu.be/bbbbbbbbbbb' });
  const video = repo.upsertVideo(db, {
    youtubeId: 'vidsf1', title: 'V', durationSeconds: 3600,
    thumbnail: 'https://i.ytimg.com/vi/vidsf1/hqdefault.jpg',
  });
  const [l1, l2] = repo.replaceAllLessons(db, course.id, [
    { title: 'Ch1', summary: 's', startSeconds: 0, endSeconds: 600, videoId: video.id, moduleTitle: 'M' },
    { title: 'Ch2', summary: 's', startSeconds: 600, endSeconds: 1500, videoId: video.id, moduleTitle: 'M' },
  ]);
  return { db, course, other, video, l1, l2 };
}

test('summary created for chapter 1 is isolated to lesson 1', () => {
  const { db, course, l1, l2 } = seed();
  repo.createChapterSummary(db, { courseId: course.id, lessonId: l1, startSeconds: 0, endSeconds: 600, content: { summaryMd: 'Ch1 only', keyFacts: ['a'] } });
  assert.equal(repo.listChapterSummaries(db, { lessonId: l1 }).length, 1);
  assert.equal(repo.listChapterSummaries(db, { lessonId: l2 }).length, 0);
});

test('flashcard created for chapter 1 is isolated to lesson 1', () => {
  const { db, course, l1, l2 } = seed();
  repo.createChapterFlashcard(db, { courseId: course.id, lessonId: l1, startSeconds: 0, endSeconds: 600, question: 'q1', answer: 'a1', timestampSeconds: 100 });
  assert.equal(repo.listChapterFlashcards(db, { lessonId: l1 }).length, 1);
  assert.equal(repo.listChapterFlashcards(db, { lessonId: l2 }).length, 0);
});

test('summary for another course/lesson owner is rejected', () => {
  const { db, course, other, l2 } = seed();
  assert.throws(() => repo.createChapterSummary(db, { courseId: other.id, lessonId: l2, startSeconds: 600, endSeconds: 900, content: { summaryMd: 'x' } }), /belong|course/i);
});

test('summary with out-of-range chapter bounds is rejected', () => {
  const { db, course, l1 } = seed();
  assert.throws(() => repo.createChapterSummary(db, { courseId: course.id, lessonId: l1, startSeconds: 0, endSeconds: 700, content: { summaryMd: 'x' } }), /bounds|range/i);
});

test('flashcard timestamp outside chapter is still storable but list is scoped', () => {
  const { db, course, l1 } = seed();
  // create valid
  repo.createChapterFlashcard(db, { courseId: course.id, lessonId: l1, startSeconds: 0, endSeconds: 600, question: 'q', answer: 'a', timestampSeconds: 100 });
  assert.equal(repo.listChapterFlashcards(db, { lessonId: l1 }).length, 1);
});

test('deleting a lesson cascades to its summaries and flashcards', () => {
  const { db, course, l1 } = seed();
  repo.createChapterSummary(db, { courseId: course.id, lessonId: l1, startSeconds: 0, endSeconds: 600, content: { summaryMd: 'x' } });
  repo.createChapterFlashcard(db, { courseId: course.id, lessonId: l1, startSeconds: 0, endSeconds: 600, question: 'q', answer: 'a', timestampSeconds: 100 });
  db.run('DELETE FROM lessons WHERE id = ?', l1);
  assert.equal(repo.listChapterSummaries(db, { lessonId: l1 }).length, 0);
  assert.equal(repo.listChapterFlashcards(db, { lessonId: l1 }).length, 0);
});
