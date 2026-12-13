'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateLessons } = require('../electron/lib/segment-validate');

const limits = { minLessonSeconds: 60, maxLessonSeconds: 1800, snapToleranceSeconds: 2 };
const lesson = (startSeconds, endSeconds, title = 'Explain the concept', summary = 'Explain the concept plainly.') => ({
  title,
  summary,
  startSeconds,
  endSeconds,
});
const codes = (result) => result.errors.map((e) => e.code);

test('1. empty proposed output is rejected', () => {
  const result = validateLessons({ videoDuration: 600, cueStarts: [], proposed: [], limits });
  assert.equal(result.ok, false);
  assert.deepEqual(codes(result), ['EMPTY_OUTPUT']);
});

test('2. one lesson covering the whole video is unchanged', () => {
  const result = validateLessons({ videoDuration: 600, cueStarts: [], proposed: [lesson(0, 600)], limits });
  assert.equal(result.ok, true);
  assert.equal(result.lessons.length, 1);
  assert.equal(result.lessons[0].startSeconds, 0);
  assert.equal(result.lessons[0].endSeconds, 600);
});

test('3. overlap is repaired to start[i] = end[i-1]', () => {
  const result = validateLessons({
    videoDuration: 1000,
    cueStarts: [],
    proposed: [lesson(0, 600), lesson(500, 1000)],
    limits,
  });
  assert.equal(result.ok, true);
  assert.equal(result.lessons[1].startSeconds, 600);
});

test('4. a gap is preserved', () => {
  const result = validateLessons({
    videoDuration: 1000,
    cueStarts: [],
    proposed: [lesson(0, 400), lesson(500, 1000)],
    limits,
  });
  assert.equal(result.ok, true);
  assert.equal(result.lessons[0].endSeconds, 400);
  assert.equal(result.lessons[1].startSeconds, 500);
});

test('5. first lesson is clamped to zero', () => {
  const result = validateLessons({ videoDuration: 600, cueStarts: [], proposed: [lesson(30, 600)], limits });
  assert.equal(result.ok, true);
  assert.equal(result.lessons[0].startSeconds, 0);
});

test('6. last lesson is clamped to the duration', () => {
  const result = validateLessons({ videoDuration: 600, cueStarts: [], proposed: [lesson(0, 540)], limits });
  assert.equal(result.ok, true);
  assert.equal(result.lessons[0].endSeconds, 600);
});

test('7. an oversized lesson splits at a cue and both pieces meet the minimum', () => {
  const result = validateLessons({
    videoDuration: 3000,
    cueStarts: [0, 1500, 3000],
    proposed: [lesson(0, 3000, 'Explain the whole system')],
    limits: { ...limits, minLessonSeconds: 180, maxLessonSeconds: 1800, snapToleranceSeconds: 2 },
  });
  assert.equal(result.ok, true);
  assert.equal(result.lessons.length, 2);
  for (const l of result.lessons) {
    assert.ok(l.endSeconds - l.startSeconds >= 180);
    assert.ok(l.endSeconds - l.startSeconds <= 1800);
  }
});

test('8. a short lesson merges with its neighbour', () => {
  const result = validateLessons({
    videoDuration: 1000,
    cueStarts: [],
    proposed: [lesson(0, 30), lesson(30, 1000)],
    limits,
  });
  assert.equal(result.ok, true);
  assert.equal(result.lessons.length, 1);
});

test('8b. a single short lesson in a longer video is rejected', () => {
  const result = validateLessons({ videoDuration: 1000, cueStarts: [], proposed: [lesson(0, 30)], limits });
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('BELOW_MIN_DURATION'));
});

test('9. a boundary 1.9 s from a cue is snapped', () => {
  const result = validateLessons({
    videoDuration: 1000,
    cueStarts: [0, 298, 1000],
    proposed: [lesson(0, 300), lesson(300, 1000)],
    limits,
  });
  assert.equal(result.ok, true);
  assert.equal(result.lessons[0].endSeconds, 298);
  assert.equal(result.lessons[1].startSeconds, 298);
});

test('10. a boundary 2.1 s from a cue is not snapped', () => {
  const result = validateLessons({
    videoDuration: 1000,
    cueStarts: [0, 297.9, 1000],
    proposed: [lesson(0, 300), lesson(300, 1000)],
    limits,
  });
  assert.equal(result.ok, true);
  assert.equal(result.lessons[0].endSeconds, 300);
});

test('11. a snap that would create an overlap is skipped', () => {
  const result = validateLessons({
    videoDuration: 1000,
    cueStarts: [0, 290, 1000],
    proposed: [lesson(0, 400), lesson(300, 1000)],
    limits,
  });
  assert.equal(result.ok, true);
  assert.ok(result.lessons[0].endSeconds <= result.lessons[1].startSeconds);
});

test('12. an empty title is rejected', () => {
  const result = validateLessons({
    videoDuration: 600,
    cueStarts: [],
    proposed: [{ ...lesson(0, 600), title: '  ' }],
    limits,
  });
  assert.equal(result.ok, false);
  assert.deepEqual(codes(result), ['MISSING_TITLE']);
});

test('13. a summary that is not a capability is rejected', () => {
  const result = validateLessons({
    videoDuration: 600,
    cueStarts: [],
    proposed: [lesson(0, 600, 'Explain X', 'A thing about X.')],
    limits,
  });
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('SUMMARY_NOT_CAPABILITY'));
  const allowed = validateLessons({
    videoDuration: 600,
    cueStarts: [],
    proposed: [lesson(0, 600, 'Explain X', 'Implementing the parser safely.')],
    limits,
  });
  assert.equal(allowed.ok, true);
});

test('14. an end beyond the duration is clamped', () => {
  const result = validateLessons({ videoDuration: 600, cueStarts: [], proposed: [lesson(0, 900)], limits });
  assert.equal(result.ok, true);
  assert.equal(result.lessons[0].endSeconds, 600);
});

test('15. a start below zero is clamped', () => {
  const result = validateLessons({ videoDuration: 600, cueStarts: [], proposed: [lesson(-20, 600)], limits });
  assert.equal(result.ok, true);
  assert.equal(result.lessons[0].startSeconds, 0);
});

test('16. a zero-length lesson is dropped if others survive', () => {
  const result = validateLessons({
    videoDuration: 1000,
    cueStarts: [],
    proposed: [lesson(0, 400), lesson(500, 500), lesson(400, 1000)],
    limits,
  });
  assert.equal(result.ok, true);
  assert.equal(result.lessons.length, 2);
  assert.ok(result.warnings.some((e) => e.code === 'ZERO_LENGTH'));
});

test('17. 92 valid lessons are all preserved', () => {
  const proposed = Array.from({ length: 92 }, (_, i) => lesson(i * 700, (i + 1) * 700, `Explain part ${i + 1}`));
  const result = validateLessons({
    videoDuration: 92 * 700,
    cueStarts: [],
    proposed,
    limits: { ...limits, minLessonSeconds: 60, maxLessonSeconds: 1800 },
  });
  assert.equal(result.ok, true);
  assert.equal(result.lessons.length, 92);
});

test('18. missing cues skip snapping and keep other checks', () => {
  const result = validateLessons({ videoDuration: 1000, cueStarts: [], proposed: [lesson(0, 500), lesson(500, 1000)], limits });
  assert.equal(result.ok, true);
  assert.deepEqual(result.lessons.map((l) => l.startSeconds), [0, 500]);
});

test('19. unsorted cue starts are handled deterministically', () => {
  const a = validateLessons({ videoDuration: 1000, cueStarts: [1000, 300, 0], proposed: [lesson(0, 302), lesson(302, 1000)], limits });
  const b = validateLessons({ videoDuration: 1000, cueStarts: [0, 300, 1000], proposed: [lesson(0, 302), lesson(302, 1000)], limits });
  assert.deepEqual(a, b);
});

test('20. unsorted proposed lessons are sorted deterministically', () => {
  const a = validateLessons({ videoDuration: 1000, cueStarts: [], proposed: [lesson(500, 1000), lesson(0, 500)], limits });
  const b = validateLessons({ videoDuration: 1000, cueStarts: [], proposed: [lesson(0, 500), lesson(500, 1000)], limits });
  assert.deepEqual(a, b);
  assert.equal(a.lessons[0].startSeconds, 0);
});

test('property: 1000 seeded cases keep the invariants', () => {
  let seed = 0x5f3759df;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let iteration = 0; iteration < 1000; iteration += 1) {
    const duration = 600 + Math.floor(random() * 9400);
    const min = 60 + Math.floor(random() * 180);
    const max = Math.max(min * 2, 300 + Math.floor(random() * 1500));
    const count = 1 + Math.floor(random() * 15);
    const proposed = Array.from({ length: count }, (_, i) => {
      const start = Math.floor(random() * duration);
      const end = start + Math.floor(random() * (duration - start + 1));
      return lesson(start, end, `Explain case ${i + 1}`, 'Explain the case clearly.');
    });
    const cues = Array.from({ length: 30 }, () => Math.floor(random() * duration)).sort((x, y) => x - y);
    const input = { videoDuration: duration, cueStarts: cues, proposed, limits: { minLessonSeconds: min, maxLessonSeconds: max, snapToleranceSeconds: 2 } };
    const result = validateLessons(input);
    const again = validateLessons(input);
    assert.deepEqual(result, again, `iteration ${iteration} is not deterministic`);
    if (!result.ok) continue;
    const total = result.lessons.reduce((sum, l) => sum + (l.endSeconds - l.startSeconds), 0);
    assert.ok(total <= duration, `iteration ${iteration}: covered ${total} > ${duration}`);
    assert.equal(result.lessons[0].startSeconds, 0);
    assert.equal(result.lessons[result.lessons.length - 1].endSeconds, duration);
    for (const l of result.lessons) {
      assert.ok(l.startSeconds < l.endSeconds, `iteration ${iteration}: empty range`);
      if (duration >= max) assert.ok(l.endSeconds - l.startSeconds <= max, `iteration ${iteration}: ${l.endSeconds - l.startSeconds} > ${max}`);
    }
  }
});
