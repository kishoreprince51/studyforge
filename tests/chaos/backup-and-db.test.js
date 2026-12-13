'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zipSync, unzipSync, strToU8 } = require('fflate');
const { Database } = require('../../electron/lib/db');
const repo = require('../../electron/lib/repo');
const exportsLib = require('../../electron/lib/exports');

function seed() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyforge-chaos-'));
  const db = new Database(path.join(dir, 'studyforge.db'));
  const course = repo.createCourse(db, { title: 'Chaos course', description: 'Live data.', minutesPerDay: 30 });
  const paths = { root: dir, backups: path.join(dir, 'backups'), exports: path.join(dir, 'exports') };
  return { dir, db, course, paths };
}

test('chaos 11: a backup truncated to 50% is refused and live data is untouched', () => {
  const { dir, db, paths } = seed();
  const backup = exportsLib.createBackup(db, paths);
  const bytes = fs.readFileSync(backup.path);
  fs.writeFileSync(backup.path, bytes.subarray(0, Math.floor(bytes.length / 2)));
  assert.throws(() => exportsLib.restoreBackup(db, backup.path, paths), (err) => err.code === 'BACKUP_CORRUPT');
  assert.equal(repo.listCourses(db).length, 1);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('chaos 12: a backup from a newer schema is refused with MIGRATION_REQUIRED', () => {
  const { dir, db, paths } = seed();
  const backup = exportsLib.createBackup(db, paths);
  const archive = unzipSync(new Uint8Array(fs.readFileSync(backup.path)));
  const manifest = JSON.parse(Buffer.from(archive['manifest.json']).toString('utf8'));
  manifest.schemaVersion = 999;
  const next = { ...archive, 'manifest.json': strToU8(JSON.stringify(manifest)) };
  fs.writeFileSync(backup.path, Buffer.from(zipSync(next)));
  assert.throws(() => exportsLib.restoreBackup(db, backup.path, paths), (err) => err.code === 'MIGRATION_REQUIRED');
  assert.equal(repo.listCourses(db).length, 1);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('chaos 3: a corrupt SQLite file is not silently replaced by an empty database', () => {
  const { dir, file } = (() => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'studyforge-corrupt-'));
    return { dir: d, file: path.join(d, 'studyforge.db') };
  })();
  const db = new Database(file);
  repo.createCourse(db, { title: 'Original data' });
  db.close();

  // A byte flip in a free page can still pass SQLite's checks and loses no data.
  // The failure this test targets is structural corruption, so the header is
  // destroyed. This is the "app must not silently create a new database" case.
  const bytes = fs.readFileSync(file);
  for (let i = 0; i < 16; i += 1) bytes[i] = 0xff;
  fs.writeFileSync(file, bytes);

  let opened = null;
  try {
    opened = new Database(file);
  } catch (err) {
    assert.match(String(err.message), /malformed|not a database|corrupt|disk image/i);
  }
  if (opened) {
    const check = opened.checkIntegrity();
    assert.equal(check.ok, false, 'a corrupted database opened and passed integrity; it must not be accepted');
    opened.close();
  }
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows keeps the corrupt handle until the process exits; the test result is unaffected.
  }
});

test('chaos 13: importing the same title twice keeps two distinct courses and slugs', () => {
  const { dir, db, course: first } = seed();
  const second = repo.createCourse(db, { title: 'Chaos course', description: 'Imported copy.' });
  const courses = repo.listCourses(db);
  const slugs = new Set(courses.map((c) => c.slug));
  assert.equal(courses.length, 2);
  assert.equal(slugs.size, 2);
  assert.notEqual(second.id, first.id);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('chaos: path 1 failures record why captions were unavailable', () => {
  const { dir, db } = seed();
  const video = repo.upsertVideo(db, { youtubeId: 'XzjSx7u9mGw', title: 'Source' });
  repo.setVideoTranscript(db, video.id, { error: 'No public caption track was returned.', path1Outcome: 'empty_body' });
  assert.equal(repo.getVideo(db, video.id).path1Outcome, 'empty_body');
  assert.equal(repo.getVideo(db, video.id).transcriptStatus, 'unavailable');

  const second = repo.upsertVideo(db, { youtubeId: 'dQw4w9WgXcQ', title: 'Second' });
  const transcript = repo.setVideoTranscript(db, second.id, {
    source: 'imported',
    cues: [{ start: 0, end: 10, text: 'Imported after captions failed.' }],
    text: 'Imported after captions failed.',
    path1Outcome: 'rate_limited',
  });
  assert.equal(transcript.path1Outcome, 'rate_limited');
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
