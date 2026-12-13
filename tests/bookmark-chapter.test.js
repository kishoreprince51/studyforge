'use strict';
/** Chapter bookmarks: backend ownership + range validation, edit, dedup. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { Database } = require('../electron/lib/db');
const repo = require('../electron/lib/repo');

function seed() {
  const db = new Database(':memory:');
  const course = repo.createCourse(db, { title: 'C', sourceUrl: 'https://youtu.be/aaaaaaaaaaa' });
  const other = repo.createCourse(db, { title: 'Other', sourceUrl: 'https://youtu.be/bbbbbbbbbbb' });
  const video = repo.upsertVideo(db, {
    youtubeId: 'vidbookmark1',
    title: 'V',
    durationSeconds: 3600,
    thumbnail: 'https://i.ytimg.com/vi/vidbookmark1/hqdefault.jpg',
  });
  const [l1, l2] = repo.replaceAllLessons(db, course.id, [
    { title: 'Ch1', summary: 's', startSeconds: 0, endSeconds: 600, videoId: video.id, moduleTitle: 'M' },
    { title: 'Ch2', summary: 's', startSeconds: 600, endSeconds: 1500, videoId: video.id, moduleTitle: 'M' },
  ]);
  return { db, course, other, video, l1, l2 };
}

test('bookmark inside the chapter saves with the source timestamp and note', () => {
  const { db, course, l2 } = seed();
  const b = repo.createBookmark(db, { courseId: course.id, lessonId: l2, label: 'Key point', note: 'revise this', timestampSeconds: 805 });
  assert.equal(b.timestampSeconds, 805);
  assert.equal(b.note, 'revise this');
  assert.equal(repo.listBookmarks(db, { lessonId: l2 }).length, 1);
});

test('bookmark outside the chapter range is rejected', () => {
  const { db, course, l2 } = seed();
  assert.throws(
    () => repo.createBookmark(db, { courseId: course.id, lessonId: l2, label: 'x', timestampSeconds: 300 }),
    /chapter|lesson|outside|range/i,
  );
  assert.throws(
    () => repo.createBookmark(db, { courseId: course.id, lessonId: l2, label: 'x', timestampSeconds: 1500 }),
    /chapter|lesson|outside|range/i,
  );
});

test('bookmark for a lesson of another course is rejected', () => {
  const { db, other, l2 } = seed();
  assert.throws(
    () => repo.createBookmark(db, { courseId: other.id, lessonId: l2, label: 'x', timestampSeconds: 700 }),
    /course|lesson|belong/i,
  );
});

test('duplicate bookmark at the same second in the same chapter is rejected', () => {
  const { db, course, l2 } = seed();
  repo.createBookmark(db, { courseId: course.id, lessonId: l2, label: 'a', timestampSeconds: 700 });
  assert.throws(
    () => repo.createBookmark(db, { courseId: course.id, lessonId: l2, label: 'b', timestampSeconds: 700 }),
    /already|duplicate/i,
  );
});

test('bookmark can be edited (label and note) and persists', () => {
  const { db, course, l2 } = seed();
  const b = repo.createBookmark(db, { courseId: course.id, lessonId: l2, label: 'a', timestampSeconds: 700 });
  const edited = repo.updateBookmark(db, b.id, { label: 'Updated label', note: 'new note' });
  assert.equal(edited.label, 'Updated label');
  assert.equal(edited.note, 'new note');
  assert.equal(repo.listBookmarks(db, { lessonId: l2 })[0].label, 'Updated label');
});

test('editing a bookmark timestamp outside its chapter is rejected', () => {
  const { db, course, l2 } = seed();
  const b = repo.createBookmark(db, { courseId: course.id, lessonId: l2, label: 'a', timestampSeconds: 700 });
  assert.throws(() => repo.updateBookmark(db, b.id, { timestampSeconds: 100 }), /chapter|outside|range/i);
});

test('missing lesson or course is rejected, not silently saved', () => {
  const { db, course } = seed();
  assert.throws(() => repo.createBookmark(db, { courseId: course.id, lessonId: 'lsn_missing', label: 'x', timestampSeconds: 1 }), /not found|lesson/i);
  assert.throws(() => repo.createBookmark(db, { courseId: 'crs_missing', lessonId: null, label: 'x', timestampSeconds: 1 }), /not found|course/i);
});

test('lesson boundary edit validates range, overlap and stale notes', () => {
  const { db, course, l1, l2 } = seed();
  repo.updateLessonContent(db, l2, { notesMd: '## Notes\nlong enough content', concepts: [{ tag: 'x', timestampSeconds: 700 }] });
  assert.equal(repo.getLesson(db, l2).notesStale, false);

  assert.throws(() => repo.updateLesson(db, l2, { startSeconds: 1500, endSeconds: 600 }), /range|end|start/i);
  assert.throws(() => repo.updateLesson(db, l2, { startSeconds: 500, endSeconds: 900 }), /overlap/i);

  const edited = repo.updateLesson(db, l2, { title: 'Ch2 renamed', startSeconds: 600, endSeconds: 1400 });
  assert.equal(edited.title, 'Ch2 renamed');
  assert.equal(edited.notesStale, true);
  // Neighbour chapter untouched.
  assert.equal(repo.getLesson(db, l1).title, 'Ch1');
  assert.equal(repo.getLesson(db, l1).notesStale, false);
});
