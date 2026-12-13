'use strict';
/**
 * Chapter-restricted player logic (Feature A). Pure functions from
 * electron/lib/chapter.js — the same module LessonView uses.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const ch = require('../electron/lib/chapter');

const LESSON = { startSeconds: 598, endSeconds: 1200, durationSeconds: 602 };

test('normalizeLesson defaults a missing end to start (zero-length guard)', () => {
  const r = ch.normalizeLesson({ startSeconds: 100, endSeconds: 0 });
  assert.equal(r.start, 100);
  assert.equal(r.end, 100);
  assert.equal(r.valid, false);
});

test('valid ranges pass through; inverted ranges are flagged invalid', () => {
  const ok = ch.normalizeLesson(LESSON);
  assert.equal(ok.valid, true);
  assert.equal(ok.start, 598);
  assert.equal(ok.end, 1200);
  const bad = ch.normalizeLesson({ startSeconds: 1200, endSeconds: 598 });
  assert.equal(bad.valid, false);
});

test('progress within the chapter is chapter-relative, not full-video', () => {
  assert.equal(ch.chapterProgress(598, LESSON), 0);
  assert.equal(ch.chapterProgress(899, LESSON), 0.5);
  assert.equal(ch.chapterProgress(1200, LESSON), 1);
});

test('progress clamps before start and after end', () => {
  assert.equal(ch.chapterProgress(0, LESSON), 0);
  assert.equal(ch.chapterProgress(598 * 4, LESSON), 1);
});

test('elapsed and remaining are chapter-relative', () => {
  assert.equal(ch.elapsedInChapter(899, LESSON), 301);
  assert.equal(ch.secondsLeftInChapter(899, LESSON), 301);
  assert.equal(ch.secondsLeftInChapter(5000, LESSON), 0);
});

test('clampSeekTarget confines seeks to the chapter', () => {
  assert.equal(ch.clampSeekTarget(0, LESSON), 598);
  assert.equal(ch.clampSeekTarget(900, LESSON), 900);
  assert.equal(ch.clampSeekTarget(99999, LESSON), 1200);
});

test('clamp with an invalid range falls back to start', () => {
  assert.equal(ch.clampSeekTarget(500, { startSeconds: 100, endSeconds: 0 }), 100);
  assert.equal(ch.clampSeekTarget(500, { startSeconds: -5, endSeconds: NaN }), 0);
});

test('evaluateTimeSample: playing past the end must pause', () => {
  const r = ch.evaluateTimeSample(1200.5, LESSON, true);
  assert.equal(r.shouldPause, true);
  assert.equal(r.atEnd, true);
});

test('evaluateTimeSample: inside the chapter never pauses', () => {
  assert.equal(ch.evaluateTimeSample(900, LESSON, true).shouldPause, false);
  assert.equal(ch.evaluateTimeSample(900, LESSON, false).shouldPause, false);
});

test('evaluateTimeSample: before start while playing pulls back to start', () => {
  const r = ch.evaluateTimeSample(10, LESSON, true);
  assert.equal(r.shouldSeekTo, 598);
  assert.equal(r.shouldPause, false);
});

test('evaluateTimeSample: a stale sample from previous chapter is ignored', () => {
  const r = ch.evaluateTimeSample(5000, LESSON, true, { lessonId: 'lsn_old', expectedLessonId: 'lsn_new' });
  assert.equal(r.stale, true);
  assert.equal(r.shouldPause, false);
});

test('evaluateTimeSample: invalid range never auto-pauses', () => {
  const r = ch.evaluateTimeSample(5000, { startSeconds: 100, endSeconds: 100 }, true);
  assert.equal(r.shouldPause, false);
  assert.equal(r.valid, false);
});

test('pause and seek command shapes', () => {
  assert.deepEqual(ch.pauseCommand(), { event: 'command', func: 'pauseVideo', args: [] });
  assert.deepEqual(ch.seekCommand(899.6), { event: 'command', func: 'seekTo', args: [900, true] });
});

test('seekCommand clamps when given the lesson', () => {
  const cmd = ch.seekCommand(99999, LESSON);
  assert.deepEqual(cmd.args, [1200, true]);
});

test('startOffset picks resume only within the chapter', () => {
  const lesson = { ...LESSON, progressSeconds: 900 };
  assert.equal(ch.startOffset(lesson, 0), 900);
  assert.equal(ch.startOffset({ ...LESSON }, 0), 598);
  assert.equal(ch.startOffset({ ...LESSON, progressSeconds: 99999 }, 0), 598);
  assert.equal(ch.startOffset(lesson, 700), 700);
});
