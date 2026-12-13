'use strict';
/**
 * AI-based course naming (Feature B). Validator + prompt only — no network.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../electron/lib/ai');

test('validator accepts the structured naming schema', () => {
  const r = ai.validateCourseNaming({
    course_name: 'Python Programming Fundamentals',
    main_subject: 'Python Programming',
    course_category: 'Programming',
    difficulty_level: 'Beginner',
    learning_outcome: 'Understand Python variables, loops, functions and OOP.',
  });
  assert.equal(r.ok, true);
  assert.equal(r.value.courseName, 'Python Programming Fundamentals');
  assert.equal(r.value.mainSubject, 'Python Programming');
});

test('validator rejects a name copied from the first spoken words', () => {
  const r = ai.validateCourseNaming({
    course_name: 'Hello everyone welcome back',
    main_subject: 'Hello everyone welcome back',
    course_category: 'General',
    difficulty_level: 'Beginner',
    learning_outcome: 'Welcome.',
  });
  assert.equal(r.ok, false);
});

test('validator rejects empty and malformed responses', () => {
  assert.equal(ai.validateCourseNaming(null).ok, false);
  assert.equal(ai.validateCourseNaming({}).ok, false);
  assert.equal(ai.validateCourseNaming('nope').ok, false);
  assert.equal(ai.validateCourseNaming({ course_name: 'x' }).ok, false);
});

test('validator accepts Hindi/Hinglish names (no language gate)', () => {
  const r = ai.validateCourseNaming({
    course_name: 'Python mein Variables aur Loops — Beginner Course',
    main_subject: 'Python Programming',
    course_category: 'प्रोग्रामिंग',
    difficulty_level: 'शुरुआती',
    learning_outcome: 'Python ke basic concepts samajhna.',
  });
  assert.equal(r.ok, true);
});

test('validator trims and caps lengths', () => {
  const r = ai.validateCourseNaming({
    course_name: '  ' + 'A'.repeat(300) + '  ',
    main_subject: 'S',
    course_category: 'C',
    difficulty_level: 'Beginner',
    learning_outcome: 'O',
  });
  assert.equal(r.ok, true);
  assert.ok(r.value.courseName.length <= 120);
});

test('prompt tells the model the title may mislead and forbids snippet names', () => {
  const { system, user } = ai.courseNamingPrompt({
    title: 'You will not believe what he teaches!!',
    description: 'In this video we learn Python variables, loops and functions.',
    chapters: [{ title: 'Variables' }, { title: 'Loops' }],
    lessonTitles: ['Variables deep dive'],
    concepts: ['variables', 'loops'],
    transcriptSample: 'toh aaj hum python mein variables dekhenge',
  });
  assert.match(system, /mislead/i);
  assert.match(system, /first transcript sentence/i);
  assert.match(user, /You will not believe/);
  assert.match(user, /Variables/);
  assert.match(user, /variables, loops/);
  assert.match(user, /course_name/);
});

test('prompt works with an empty transcript', () => {
  const { user } = ai.courseNamingPrompt({
    title: 'Some video',
    description: '',
    chapters: [],
    lessonTitles: [],
    concepts: [],
    transcriptSample: '',
  });
  assert.match(user, /Some video/);
});

test('updateCourse keeps the manual flag when a build updates other fields', () => {
  // Regression: build.js calls updateCourse without a title on rebuild.
  // `titleManual === false` used to clear the manual flag, so the AI
  // overwrote a hand-typed name on the very next rebuild.
  const { Database } = require('../electron/lib/db');
  const repo = require('../electron/lib/repo');
  const db = new Database(':memory:');
  try {
    const course = repo.createCourse(db, { title: 'AI Name', sourceTitle: 'Raw video title' });
    repo.updateCourse(db, course.id, { title: 'My Hand-Typed Name' });
    assert.equal(repo.getCourse(db, course.id).titleManual, true);
    // A build writes status/detail fields only — the flag must survive.
    repo.updateCourse(db, course.id, { status: 'building', statusDetail: 'Resolving source', building: 1 });
    assert.equal(repo.getCourse(db, course.id).titleManual, true);
    assert.equal(repo.getCourse(db, course.id).title, 'My Hand-Typed Name');
    // Naming fields also survive a manual rename.
    repo.updateCourse(db, course.id, { title: 'Still Mine', titleManual: false });
    assert.equal(repo.getCourse(db, course.id).titleManual, false);
  } finally {
    db.close();
  }
});
