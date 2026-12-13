'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateAndRepair,
  heuristicSegment,
  snapToCue,
  sliceCues,
  toCueStarts,
  formatClock,
} = require('../electron/lib/segment');

function ranges(lessons) {
  return lessons.map((l) => [l.startSeconds, l.endSeconds]);
}

test('rejects a missing duration instead of inventing one', () => {
  const result = validateAndRepair([{ title: 'A', summary: 'Do a thing.', startSeconds: 0, endSeconds: 10 }], { videoDuration: 0 });
  assert.equal(result.ok, false);
  assert.match(result.errors[0], /duration/i);
});

test('rejects an empty proposal', () => {
  const result = validateAndRepair([], { videoDuration: 600 });
  assert.equal(result.ok, false);
});

test('enforces first start 0 and last end exactly the duration', () => {
  const result = validateAndRepair(
    [
      { title: 'One', summary: 'Learn one thing.', startSeconds: 30, endSeconds: 300 },
      { title: 'Two', summary: 'Learn two things.', startSeconds: 300, endSeconds: 850 },
    ],
    { videoDuration: 900 },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(ranges(result.lessons), [
    [0, 300],
    [300, 900],
  ]);
});

test('repairs overlaps into monotonic ranges', () => {
  const result = validateAndRepair(
    [
      { title: 'One', summary: 'First.', startSeconds: 0, endSeconds: 500 },
      { title: 'Two', summary: 'Second.', startSeconds: 400, endSeconds: 950 },
    ],
    { videoDuration: 1000, minLessonSeconds: 60 },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(ranges(result.lessons), [
    [0, 500],
    [500, 1000],
  ]);
  assert.equal(result.repaired, true);
});

test('keeps a gap between lessons, as the real product does', () => {
  const result = validateAndRepair(
    [
      { title: 'One', summary: 'First.', startSeconds: 0, endSeconds: 400 },
      { title: 'Two', summary: 'Second.', startSeconds: 500, endSeconds: 1000 },
    ],
    { videoDuration: 1000 },
  );
  assert.deepEqual(ranges(result.lessons), [
    [0, 400],
    [500, 1000],
  ]);
});

test('drops an out-of-range range and still covers the video', () => {
  const result = validateAndRepair(
    [
      { title: 'One', summary: 'First.', startSeconds: 0, endSeconds: 400 },
      { title: 'Bad', summary: 'Impossible.', startSeconds: 5000, endSeconds: 6000 },
      { title: 'Two', summary: 'Second.', startSeconds: 400, endSeconds: 900 },
    ],
    { videoDuration: 900, minLessonSeconds: 60 },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(ranges(result.lessons), [
    [0, 400],
    [400, 900],
  ]);
});

test('splits lessons longer than the maximum', () => {
  const result = validateAndRepair([{ title: 'Long', summary: 'A long block.', startSeconds: 0, endSeconds: 3600 }], {
    videoDuration: 3600,
    maxLessonSeconds: 1800,
    minLessonSeconds: 180,
  });
  assert.equal(result.ok, true);
  assert.equal(result.lessons.length, 2);
  assert.equal(result.lessons[0].startSeconds, 0);
  assert.equal(result.lessons[1].endSeconds, 3600);
  for (const lesson of result.lessons) {
    assert.ok(lesson.endSeconds - lesson.startSeconds <= 1800);
  }
});

test('merges lessons shorter than the minimum', () => {
  const result = validateAndRepair(
    [
      { title: 'Short', summary: 'Very short.', startSeconds: 0, endSeconds: 60 },
      { title: 'Main', summary: 'The main block.', startSeconds: 60, endSeconds: 900 },
      { title: 'Tail', summary: 'Short tail.', startSeconds: 900, endSeconds: 960 },
    ],
    { videoDuration: 960, minLessonSeconds: 180 },
  );
  assert.equal(result.ok, true);
  assert.equal(result.lessons.length, 1);
  assert.deepEqual(ranges(result.lessons), [[0, 960]]);
});

test('snaps a boundary to a nearby cue start', () => {
  const cues = [
    { start: 0, end: 10, text: 'a' },
    { start: 301, end: 310, text: 'b' },
    { start: 700, end: 710, text: 'c' },
  ];
  assert.equal(snapToCue(300, toCueStarts(cues), 2), 301);
  assert.equal(snapToCue(300, toCueStarts(cues), 0.5), 300);
});

test('snapping never breaks monotonic coverage', () => {
  const cues = [
    { start: 0, end: 10, text: 'a' },
    { start: 302, end: 310, text: 'b' },
    { start: 600, end: 610, text: 'c' },
  ];
  const result = validateAndRepair(
    [
      { title: 'One', summary: 'First.', startSeconds: 0, endSeconds: 300 },
      { title: 'Two', summary: 'Second.', startSeconds: 300, endSeconds: 600 },
    ],
    { videoDuration: 600, cues, minLessonSeconds: 60 },
  );
  assert.deepEqual(ranges(result.lessons), [
    [0, 302],
    [302, 600],
  ]);
});

test('a lesson missing a title or summary is repaired and reported', () => {
  const result = validateAndRepair([{ title: '', summary: '', startSeconds: 0, endSeconds: 600 }], { videoDuration: 600 });
  assert.equal(result.ok, true);
  assert.ok(result.lessons[0].title);
  assert.ok(result.lessons[0].summary);
  assert.ok(result.errors.length >= 1);
});

test('heuristic segmenter uses chapters and covers the video exactly', () => {
  const chapters = [0, 600, 1200, 1800, 2400, 3000].map((seconds, i) => ({ seconds, title: `Chapter ${i + 1}` }));
  const result = heuristicSegment({ duration: 3600, chapters, cues: [], options: { minLessonSeconds: 180, maxLessonSeconds: 1800 } });
  assert.equal(result.ok, true);
  assert.equal(result.lessons[0].startSeconds, 0);
  assert.equal(result.lessons[result.lessons.length - 1].endSeconds, 3600);
  assert.equal(result.lessons.length, 6);
  assert.equal(result.lessons[1].title, 'Chapter 2');
  assert.equal(result.mode, 'local');
});

test('heuristic segmenter falls back to even parts without chapters', () => {
  const result = heuristicSegment({ duration: 3600, chapters: [], cues: [], options: { minLessonSeconds: 180, maxLessonSeconds: 1800, targetLessonSeconds: 600 } });
  assert.equal(result.ok, true);
  assert.equal(result.lessons.length, 6);
  assert.equal(result.lessons[0].startSeconds, 0);
  assert.equal(result.lessons[5].endSeconds, 3600);
});

test('heuristic segmenter keeps a short source as a single lesson', () => {
  const result = heuristicSegment({ duration: 120, chapters: [], cues: [] });
  assert.equal(result.ok, true);
  assert.equal(result.lessons.length, 1);
  assert.deepEqual(ranges(result.lessons), [[0, 120]]);
});

test('heuristic segmenter snaps chapter starts to cue times', () => {
  const cues = [
    { start: 0, end: 20, text: 'a' },
    { start: 602, end: 620, text: 'b' },
    { start: 1198, end: 1220, text: 'c' },
  ];
  const result = heuristicSegment({
    duration: 1800,
    chapters: [
      { seconds: 600, title: 'Two' },
      { seconds: 1200, title: 'Three' },
    ],
    cues,
    options: { minLessonSeconds: 180, maxLessonSeconds: 1800 },
  });
  const starts = result.lessons.map((l) => l.startSeconds);
  assert.ok(starts.includes(602));
  assert.ok(starts.includes(1198));
});

test('sliceCues keeps timestamps inside the requested range', () => {
  const cues = [
    { start: 0, end: 10, text: 'before' },
    { start: 100, end: 110, text: 'inside' },
    { start: 200, end: 210, text: 'after' },
  ];
  const slice = sliceCues(cues, 50, 150);
  assert.match(slice, /inside/);
  assert.doesNotMatch(slice, /before/);
  assert.doesNotMatch(slice, /after/);
  assert.match(slice, /^\[1:40\]/);
});

test('formatClock renders hours only when needed', () => {
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(125), '2:05');
  assert.equal(formatClock(3725), '1:02:05');
});
