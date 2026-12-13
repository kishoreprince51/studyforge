'use strict';
/** Chapter isolation: a cue belongs to [start, end) by its start point. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { sliceCues, cuesForRange, validateChapterRange } = require('../electron/lib/segment');

const CUES = [
  { start: 0, end: 10, text: 'chapter one alpha' },
  { start: 590, end: 615, text: 'crossing cue from chapter one' },
  { start: 600, end: 610, text: 'chapter two beta' },
  { start: 900, end: 910, text: 'chapter two gamma' },
  { start: 1500, end: 1510, text: 'chapter three delta' },
  { start: 1490, end: 1520, text: 'crossing cue tail line' },
];

test('chapter 2 slice contains only chapter 2 cues', () => {
  const slice = sliceCues(CUES, 600, 1500);
  assert.match(slice, /chapter two beta/);
  assert.match(slice, /chapter two gamma/);
  assert.doesNotMatch(slice, /chapter one/);
  assert.doesNotMatch(slice, /chapter three/);
});

test('a cue that starts before the chapter never leaks in, even if it ends inside', () => {
  assert.doesNotMatch(sliceCues(CUES, 600, 1500), /crossing cue from chapter one/);
});

test('a cue that starts inside but ends after the end is included by start point, and the next chapter cue is not', () => {
  const rows = cuesForRange(CUES, 1400, 1500);
  assert.equal(rows.length, 1);
  assert.match(rows[0].text, /crossing cue tail/);
  const rows2 = cuesForRange(
    [
      { start: 1495, end: 1530, text: 'starts inside ends outside' },
      { start: 1500, end: 1510, text: 'next chapter starts at end' },
    ],
    1400,
    1500,
  );
  assert.equal(rows2.length, 1);
  assert.match(rows2[0].text, /starts inside/);
});

test('cuesForRange keeps original transcript indexes as segment ids', () => {
  const rows = cuesForRange(CUES, 600, 1500);
  assert.deepEqual(rows.map((r) => r.segmentIndex), [2, 3, 5]);
});

test('validateChapterRange accepts valid half-open ranges and rejects bad ones', () => {
  assert.equal(validateChapterRange(600, 1500).ok, true);
  assert.equal(validateChapterRange(1500, 600).ok, false);
  assert.equal(validateChapterRange(600, 600).ok, false);
  assert.equal(validateChapterRange(-1, 600).ok, false);
  assert.equal(validateChapterRange(NaN, 600).ok, false);
});

test('empty range produces an empty slice, not neighbouring content', () => {
  assert.equal(sliceCues(CUES, 3000, 4000), '');
  assert.equal(sliceCues(CUES, 1500, 600), '');
});
