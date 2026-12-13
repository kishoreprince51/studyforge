'use strict';
/**
 * Course deletion (Feature C). Local single-user app.
 * Delete targets one existing course, runs in a transaction,
 * and removes no video still referenced by another course.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { Database } = require('../electron/lib/db');
const repo = require('../electron/lib/repo');

function seed() {
  const db = new Database(':memory:');
  const a = repo.createCourse(db, { title: 'Course A', sourceUrl: 'https://youtu.be/aaaaaaaaaaa' });
  const b = repo.createCourse(db, { title: 'Course B', sourceUrl: 'https://youtu.be/bbbbbbbbbbb' });
  const video = repo.upsertVideo(db, {
    youtubeId: 'sharedVideo1',
    title: 'Shared video',
    durationSeconds: 3600,
    thumbnail: 'https://i.ytimg.com/vi/sharedVideo1/hqdefault.jpg',
  });
  repo.setVideoTranscript(db, video.id, {
    source: 'timedtext',
    cues: [{ start: 0, end: 5, text: 'hello' }],
    text: 'hello',
  });
  repo.replaceAllLessons(db, a.id, [
    { title: 'A1', summary: 's', startSeconds: 0, endSeconds: 600, videoId: video.id, moduleTitle: 'M' },
  ]);
  repo.replaceAllLessons(db, b.id, [
    { title: 'B1', summary: 's', startSeconds: 600, endSeconds: 1200, videoId: video.id, moduleTitle: 'M' },
  ]);
  return { db, a, b, video };
}

test('deleting a course removes it but keeps a video shared with another course', () => {
  const { db, a, b, video } = seed();
  const lessonId = repo.getCourse(db, a.id).lessons[0].id;
  repo.setProgress(db, a.id, lessonId, { positionSeconds: 120, status: 'in_progress' });

  const res = repo.deleteCourse(db, a.id);
  assert.equal(res.deleted, true);

  assert.equal(repo.getCourse(db, a.id), null);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM lessons WHERE course_id = ?', a.id).n, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM progress WHERE course_id = ?', a.id).n, 0);
  assert.ok(repo.getCourse(db, b.id));
  assert.equal(db.get('SELECT COUNT(*) AS n FROM lessons WHERE course_id = ?', b.id).n, 1);
  assert.ok(repo.getVideo(db, video.id));
  assert.ok(repo.getTranscript(db, video.id));
});

test('orphaned videos and transcripts are removed with their last course', () => {
  const { db, a, video } = seed();
  repo.deleteCourse(db, a.id);
  repo.deleteCourse(db, repo.listCourses(db)[0].id);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM videos WHERE id = ?', video.id).n, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM transcripts WHERE video_id = ?', video.id).n, 0);
});

test('deleting a missing course throws a clear error', () => {
  const { db } = seed();
  assert.throws(() => repo.deleteCourse(db, 'crs_does-not-exist'), /not found/i);
});

test('a second delete of the same course returns not-found, not a crash', () => {
  const { db, a } = seed();
  repo.deleteCourse(db, a.id);
  assert.throws(() => repo.deleteCourse(db, a.id), /not found/i);
});

test('empty and non-string ids are rejected before any SQL runs', () => {
  const { db } = seed();
  assert.throws(() => repo.deleteCourse(db, ''), /id/i);
  assert.throws(() => repo.deleteCourse(db, null), /id/i);
  assert.throws(() => repo.deleteCourse(db, 42), /id/i);
});

test('deletion is transactional: a failure mid-way leaves the course intact', () => {
  const { db, a } = seed();
  // Use a course whose video is not shared, so the delete reaches the
  // video delete and the trigger abort rolls the whole transaction back.
  const solo = repo.createCourse(db, { title: 'Solo', sourceUrl: 'https://youtu.be/ccccccccccc' });
  const soloVideo = repo.upsertVideo(db, { youtubeId: 'soloVideo12', title: 'Solo video', durationSeconds: 600, thumbnail: 'https://i.ytimg.com/vi/soloVideo12/hqdefault.jpg' });
  repo.replaceAllLessons(db, solo.id, [{ title: 'S1', summary: 's', startSeconds: 0, endSeconds: 300, videoId: soloVideo.id, moduleTitle: 'M' }]);
  db.run(`CREATE TRIGGER boom BEFORE DELETE ON videos BEGIN SELECT RAISE(ABORT, 'boom'); END;`);
  assert.throws(() => repo.deleteCourse(db, solo.id));
  assert.ok(repo.getCourse(db, solo.id));
  assert.ok(repo.getCourse(db, a.id));
});
