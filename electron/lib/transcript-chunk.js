'use strict';
/**
 * Hierarchical transcript processing for full-video AI segmentation.
 *
 * Splits a long transcript into overlapping chunks, detects topic boundaries
 * within each chunk, consolidates them globally, and validates the result.
 *
 * Pure functions — no database or network access.
 */

const DEFAULT_CHUNK_SECONDS = 600; // 10 minutes
const DEFAULT_OVERLAP_SECONDS = 60; // 1 minute overlap

/**
 * Split transcript cues into overlapping time-based chunks.
 *
 * @param {Array} cues - transcript cues with {start, end, text}
 * @param {Object} options - {chunkSeconds, overlapSeconds, duration}
 * @returns {Array} chunks, each with {startSeconds, endSeconds, cues, index}
 */
function chunkTranscript(cues, options = {}) {
  const chunkSeconds = options.chunkSeconds || DEFAULT_CHUNK_SECONDS;
  const overlapSeconds = options.overlapSeconds || DEFAULT_OVERLAP_SECONDS;
  const duration = options.duration || (cues.length ? Math.ceil(cues[cues.length - 1].end) : 0);

  if (!Array.isArray(cues) || !cues.length) return [];
  if (duration <= chunkSeconds) {
    return [{ index: 0, startSeconds: 0, endSeconds: duration, cues: [...cues] }];
  }

  const chunks = [];
  let start = 0;
  let index = 0;
  while (start < duration) {
    const end = Math.min(start + chunkSeconds, duration);
    const chunkCues = cues.filter((c) => c.end > start && c.start < end);
    if (chunkCues.length) {
      chunks.push({ index, startSeconds: start, endSeconds: end, cues: chunkCues });
    }
    if (end >= duration) break;
    start = Math.max(0, end - overlapSeconds);
    index += 1;
  }
  return chunks;
}

/**
 * Deduplicate boundaries that fall within the overlap zone.
 *
 * @param {Array} boundaries - array of {seconds, title, chunkIndex}
 * @param {number} toleranceSeconds - boundaries within this distance are merged
 * @returns {Array} deduplicated boundaries sorted by seconds
 */
function deduplicateBoundaries(boundaries, toleranceSeconds = 30) {
  if (!Array.isArray(boundaries) || !boundaries.length) return [];
  const sorted = [...boundaries].sort((a, b) => a.seconds - b.seconds);
  const result = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const last = result[result.length - 1];
    if (Math.abs(sorted[i].seconds - last.seconds) <= toleranceSeconds) {
      // Keep the one with a title, or the later one
      if (sorted[i].title && !last.title) {
        result[result.length - 1] = sorted[i];
      }
    } else {
      result.push(sorted[i]);
    }
  }
  return result;
}

/**
 * Consolidate chunk-level boundaries into a global boundary list.
 *
 * @param {Array} chunkResults - array of {chunkIndex, boundaries: [{seconds, title}]}
 * @param {number} duration - total video duration
 * @param {number} toleranceSeconds - dedup tolerance
 * @returns {Array} global boundaries sorted by seconds, with 0 and duration implied
 */
function consolidateBoundaries(chunkResults, duration, toleranceSeconds = 30) {
  const all = [];
  for (const cr of chunkResults) {
    for (const b of (cr.boundaries || [])) {
      all.push({ seconds: b.seconds, title: b.title || '', chunkIndex: cr.chunkIndex });
    }
  }
  const deduped = deduplicateBoundaries(all, toleranceSeconds);
  // Ensure 0 and duration are boundaries
  const result = [{ seconds: 0, title: '' }];
  for (const b of deduped) {
    if (b.seconds > 0 && b.seconds < duration) {
      result.push(b);
    }
  }
  result.push({ seconds: duration, title: '' });
  // Remove duplicates at 0 and duration
  const unique = [];
  const seen = new Set();
  for (const b of result) {
    if (seen.has(b.seconds)) continue;
    seen.add(b.seconds);
    unique.push(b);
  }
  return unique.sort((a, b) => a.seconds - b.seconds);
}

/**
 * Convert global boundaries into lesson ranges.
 *
 * @param {Array} boundaries - sorted boundaries with {seconds, title}
 * @param {number} duration - total video duration
 * @returns {Array} lessons with {title, startSeconds, endSeconds}
 */
function boundariesToLessons(boundaries, duration) {
  const lessons = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i].seconds;
    const end = boundaries[i + 1].seconds;
    if (end <= start) continue;
    const title = boundaries[i + 1].title || boundaries[i].title || `Part ${i + 1}`;
    const cleanTitle = title.trim() || `Part ${i + 1}`;
    lessons.push({
      title: cleanTitle,
      summary: `Covers ${cleanTitle.toLowerCase()}.`,
      startSeconds: start,
      endSeconds: end,
    });
  }
  return lessons;
}

/**
 * Estimate the number of chunks needed for a given duration.
 */
function estimateChunkCount(duration, chunkSeconds = DEFAULT_CHUNK_SECONDS) {
  if (duration <= chunkSeconds) return 1;
  return Math.ceil(duration / (chunkSeconds - DEFAULT_OVERLAP_SECONDS));
}

module.exports = {
  DEFAULT_CHUNK_SECONDS,
  DEFAULT_OVERLAP_SECONDS,
  chunkTranscript,
  deduplicateBoundaries,
  consolidateBoundaries,
  boundariesToLessons,
  estimateChunkCount,
};
