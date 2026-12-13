'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  chunkTranscript,
  deduplicateBoundaries,
  consolidateBoundaries,
  boundariesToLessons,
  estimateChunkCount,
} = require('../electron/lib/transcript-chunk');

// Helper to create cues
function makeCues(count, startOffset = 0) {
  const cues = [];
  for (let i = 0; i < count; i++) {
    const start = startOffset + i * 5;
    cues.push({ start, end: start + 4, text: `Cue ${i}` });
  }
  return cues;
}

test('chunkTranscript: short video returns single chunk', () => {
  const cues = makeCues(10); // 50 seconds
  const chunks = chunkTranscript(cues, { duration: 50, chunkSeconds: 600 });
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].startSeconds, 0);
  assert.equal(chunks[0].endSeconds, 50);
});

test('chunkTranscript: long video creates multiple overlapping chunks', () => {
  const cues = makeCues(200); // 1000 seconds
  const chunks = chunkTranscript(cues, { duration: 1000, chunkSeconds: 300, overlapSeconds: 60 });
  assert.ok(chunks.length >= 3);
  // First chunk starts at 0
  assert.equal(chunks[0].startSeconds, 0);
  // Last chunk ends at duration
  assert.equal(chunks[chunks.length - 1].endSeconds, 1000);
  // Chunks overlap
  for (let i = 1; i < chunks.length; i++) {
    assert.ok(chunks[i].startSeconds < chunks[i - 1].endSeconds, 'chunks should overlap');
  }
});

test('chunkTranscript: empty cues returns empty', () => {
  const chunks = chunkTranscript([], { duration: 100 });
  assert.deepEqual(chunks, []);
});

test('chunkTranscript: each chunk has cues', () => {
  const cues = makeCues(200);
  const chunks = chunkTranscript(cues, { duration: 1000, chunkSeconds: 300, overlapSeconds: 60 });
  for (const chunk of chunks) {
    assert.ok(chunk.cues.length > 0, `chunk ${chunk.index} should have cues`);
  }
});

test('deduplicateBoundaries: merges close boundaries', () => {
  const boundaries = [
    { seconds: 100, title: 'Topic A' },
    { seconds: 115, title: '' },
    { seconds: 500, title: 'Topic B' },
  ];
  const result = deduplicateBoundaries(boundaries, 30);
  assert.equal(result.length, 2);
  assert.equal(result[0].seconds, 100);
  assert.equal(result[1].seconds, 500);
});

test('deduplicateBoundaries: keeps titled boundary over untitled', () => {
  const boundaries = [
    { seconds: 100, title: '' },
    { seconds: 110, title: 'Topic A' },
  ];
  const result = deduplicateBoundaries(boundaries, 30);
  assert.equal(result.length, 1);
  assert.equal(result[0].title, 'Topic A');
});

test('consolidateBoundaries: includes 0 and duration', () => {
  const chunkResults = [
    { chunkIndex: 0, boundaries: [{ seconds: 300, title: 'Topic A' }] },
    { chunkIndex: 1, boundaries: [{ seconds: 700, title: 'Topic B' }] },
  ];
  const result = consolidateBoundaries(chunkResults, 1000, 30);
  assert.equal(result[0].seconds, 0);
  assert.equal(result[result.length - 1].seconds, 1000);
  assert.ok(result.some((b) => b.seconds === 300));
  assert.ok(result.some((b) => b.seconds === 700));
});

test('consolidateBoundaries: deduplicates across chunks', () => {
  const chunkResults = [
    { chunkIndex: 0, boundaries: [{ seconds: 590, title: 'Topic A' }] },
    { chunkIndex: 1, boundaries: [{ seconds: 610, title: 'Topic A' }] },
  ];
  const result = consolidateBoundaries(chunkResults, 1000, 30);
  const midBoundaries = result.filter((b) => b.seconds > 0 && b.seconds < 1000);
  assert.equal(midBoundaries.length, 1);
});

test('boundariesToLessons: converts boundaries to lessons', () => {
  const boundaries = [
    { seconds: 0, title: '' },
    { seconds: 300, title: 'Introduction' },
    { seconds: 700, title: 'Main Topic' },
    { seconds: 1000, title: '' },
  ];
  const lessons = boundariesToLessons(boundaries, 1000);
  assert.equal(lessons.length, 3);
  assert.equal(lessons[0].startSeconds, 0);
  assert.equal(lessons[0].endSeconds, 300);
  assert.equal(lessons[1].startSeconds, 300);
  assert.equal(lessons[1].endSeconds, 700);
  assert.equal(lessons[2].startSeconds, 700);
  assert.equal(lessons[2].endSeconds, 1000);
});

test('boundariesToLessons: skips zero-length ranges', () => {
  const boundaries = [
    { seconds: 0, title: '' },
    { seconds: 0, title: '' },
    { seconds: 500, title: 'Topic' },
    { seconds: 1000, title: '' },
  ];
  const lessons = boundariesToLessons(boundaries, 1000);
  assert.ok(lessons.length >= 1);
  for (const l of lessons) {
    assert.ok(l.endSeconds > l.startSeconds);
  }
});

test('estimateChunkCount: single chunk for short video', () => {
  assert.equal(estimateChunkCount(300), 1);
});

test('estimateChunkCount: multiple chunks for long video', () => {
  assert.ok(estimateChunkCount(3600) > 1);
});
