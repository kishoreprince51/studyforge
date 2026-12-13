'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { unzipSync } = require('fflate');
const { Database } = require('../electron/lib/db');
const repo = require('../electron/lib/repo');
const exportsLib = require('../electron/lib/exports');

function seed() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyforge-export-'));
  const db = new Database(path.join(dir, 'studyforge.db'));
  const course = repo.createCourse(db, {
    title: 'Export Test <Course>',
    description: 'A course with a title that needs escaping.',
    minutesPerDay: 30,
  });
  const video = repo.upsertVideo(db, { youtubeId: 'XzjSx7u9mGw', title: 'Source', durationSeconds: 1200 });
  repo.setVideoTranscript(db, video.id, {
    source: 'imported',
    cues: [{ start: 0, end: 20, text: 'A cue about retrieval.' }],
    text: 'A cue about retrieval.',
  });
  const [lessonId] = repo.replaceAllLessons(db, course.id, [
    { title: 'Retrieval', summary: 'Explain retrieval.', videoId: video.id, startSeconds: 0, endSeconds: 600, source: 'ai', moduleTitle: 'Foundations' },
    { title: 'Tuning', summary: 'Explain tuning.', videoId: video.id, startSeconds: 600, endSeconds: 1200, source: 'ai', moduleTitle: 'Foundations' },
  ]);
  repo.updateLessonContent(db, lessonId, {
    notesMd: '## Retrieval\n\nA **layer** over the model.\n\n- fresh facts\n- citations\n',
    revisionMd: '- one\n- two',
    concepts: [{ tag: 'retrieval', timestampSeconds: 10 }],
    takeaways: ['fresh facts win'],
    examples: [],
    faq: [{ q: 'Why?', a: 'Because facts change.' }],
  });
  repo.createNote(db, { courseId: course.id, lessonId, body: 'My own note about retrieval.', timestampSeconds: 12 });
  return { dir, db, course, lessonId };
}

test('markdown export includes lessons, notes and provenance', () => {
  const { dir, db, course } = seed();
  const md = exportsLib.buildMarkdown(db, course.id);
  assert.match(md, /^# Export Test <Course>/m);
  assert.match(md, /## Retrieval/);
  assert.match(md, /A \*\*layer\*\*/);
  assert.match(md, /My own note about retrieval\./);
  assert.match(md, /Takeaways/);
  assert.match(md, /0:00 – 10:00/);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('description-only courses carry the banner into exports', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyforge-export-desc-'));
  const db = new Database(path.join(dir, 'studyforge.db'));
  const course = repo.createCourse(db, { title: 'Description course', minutesPerDay: 30 });
  const video = repo.upsertVideo(db, { youtubeId: 'descOnly123', title: 'Source', durationSeconds: 600 });
  repo.setVideoTranscript(db, video.id, { error: 'No public captions.' });
  repo.replaceAllLessons(db, course.id, [
    { title: 'Explain chapters', summary: 'Explain the chapters.', videoId: video.id, startSeconds: 0, endSeconds: 600, source: 'local', moduleTitle: 'Lessons' },
  ]);
  const markdown = exportsLib.buildMarkdown(db, course.id);
  assert.match(markdown, /Description only — not transcript-derived/);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('DOCX export is a valid OOXML zip', () => {
  const { dir, db, course } = seed();
  const markdown = exportsLib.buildMarkdown(db, course.id);
  const buffer = exportsLib.buildDocx(markdown);
  assert.ok(buffer.length > 500);
  assert.equal(buffer[0], 0x50);
  assert.equal(buffer[1], 0x4b);
  const files = unzipSync(new Uint8Array(buffer));
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/_rels/document.xml.rels']) {
    assert.ok(files[name], `missing ${name}`);
  }
  const documentXml = Buffer.from(files['word/document.xml']).toString('utf8');
  assert.match(documentXml, /Export Test &lt;Course&gt;/);
  assert.match(documentXml, /<w:p>/);
  assert.doesNotMatch(documentXml, /<script/i);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('HTML for PDF escapes content and renders headings', () => {
  const html = exportsLib.buildHtml('# Title <x>\n\n- one\n- two\n\n**bold** and `code`', 'Title');
  assert.match(html, /<h1>Title &lt;x&gt;<\/h1>/);
  assert.match(html, /<li>one<\/li>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<code>code<\/code>/);
});

test('backup creates a zip with a valid snapshot and restore validates it', () => {
  const { dir, db, course } = seed();
  const paths = {
    root: dir,
    backups: path.join(dir, 'backups'),
    exports: path.join(dir, 'exports'),
  };
  const backup = exportsLib.createBackup(db, paths);
  assert.ok(fs.existsSync(backup.path));
  assert.ok(backup.sizeBytes > 0);
  assert.equal(backup.manifest.courses, 1);
  const archive = unzipSync(new Uint8Array(fs.readFileSync(backup.path)));
  assert.ok(archive['manifest.json']);
  assert.ok(archive[backup.manifest.dbFile]);

  const restored = exportsLib.restoreBackup(db, backup.path, paths);
  assert.ok(fs.existsSync(restored.staging));
  assert.equal(restored.manifest.format, 'studyforge.backup');
  assert.deepEqual(restored.check, ['ok']);
  fs.rmSync(restored.staging, { force: true });
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('restore refuses a corrupt archive without touching live data', () => {
  const { dir, db } = seed();
  const paths = { root: dir, backups: path.join(dir, 'backups'), exports: path.join(dir, 'exports') };
  const bad = path.join(dir, 'bad.zip');
  fs.writeFileSync(bad, 'not a zip at all');
  assert.throws(() => exportsLib.restoreBackup(db, bad, paths), /not a readable backup/);
  assert.equal(repo.listCourses(db).length, 1);

  const missing = path.join(dir, 'missing.zip');
  assert.throws(() => exportsLib.restoreBackup(db, missing, paths), /does not exist/);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
