'use strict';
/**
 * Strict pre-flight validator for proposed lesson boundaries.
 *
 * `validateAndRepair` in segment.js repairs model output before saving. This
 * module is the independent gate from the supplementary work package: it
 * reports specific error codes instead of silently inventing lessons. It is
 * pure, deterministic and has no database or network access.
 *
 * Summary heuristic (documented, deliberately small): the first word must be in
 * CAPABILITY_VERBS, or end in -ing/-ed/-s. This catches titles and noun phrases
 * without pretending to be a grammar checker.
 */

const DEFAULTS = { minLessonSeconds: 180, maxLessonSeconds: 1800, snapToleranceSeconds: 2 };

const CAPABILITY_VERBS = new Set([
  'analyze', 'apply', 'assess', 'build', 'calculate', 'choose', 'classify', 'compare', 'configure',
  'connect', 'cover', 'covers', 'create', 'debug', 'define', 'demo', 'demonstrate', 'deploy', 'describe',
  'design', 'detect', 'determine', 'discuss', 'distinguish', 'evaluate', 'examine', 'explain', 'explore',
  'identify', 'implement', 'inspect', 'install', 'interpret', 'learn', 'list', 'measure', 'migrate',
  'name', 'optimize', 'outline', 'plan', 'practice', 'read', 'recognize', 'refactor', 'review', 'run',
  'set', 'solve', 'summarize', 'test', 'trace', 'understand', 'use', 'write',
]);

function error(code, message, index) {
  return { code, message, ...(index === undefined ? {} : { index }) };
}

function finite(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function cleanTitle(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function cleanSummary(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function sortCues(input) {
  if (!Array.isArray(input)) return [];
  return [...new Set(input.map(Number).filter((n) => Number.isFinite(n) && n >= 0))].sort((a, b) => a - b);
}

function capabilitySummary(summary) {
  const first = summary.split(/\s+/)[0] || '';
  const word = first.toLowerCase().replace(/[^a-z-]/g, '');
  if (!word) return false;
  if (CAPABILITY_VERBS.has(word)) return true;
  return /(ing|ed|s)$/.test(word);
}

function nearestCue(target, cues, lo, hi, tolerance) {
  let best = null;
  let bestDelta = tolerance + 0.0001;
  for (const cue of cues) {
    if (cue < lo || cue > hi) continue;
    const delta = Math.abs(cue - target);
    if (delta < bestDelta) {
      bestDelta = delta;
      best = cue;
    }
  }
  return best;
}

function normalise(input) {
  if (!Array.isArray(input)) return [];
  return input
    .map((raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const start = finite(raw.startSeconds);
      const end = finite(raw.endSeconds);
      if (start == null || end == null) return null;
      return {
        title: cleanTitle(raw.title),
        summary: cleanSummary(raw.summary),
        startSeconds: Math.round(start),
        endSeconds: Math.round(end),
      };
    })
    .filter(Boolean);
}

/** Clamp, drop zero-length lessons, sort and force coverage of the video. */
function geometry(items, duration, errors) {
  let dropped = false;
  const out = [];
  for (const item of items) {
    const start = Math.max(0, Math.min(duration, item.startSeconds));
    const end = Math.max(0, Math.min(duration, item.endSeconds));
    if (start >= end) {
      dropped = true;
      continue;
    }
    out.push({ ...item, startSeconds: start, endSeconds: end });
  }
  if (dropped) errors.push(error('ZERO_LENGTH', 'A lesson was dropped because startSeconds >= endSeconds.'));
  if (!out.length) return out;

  out.sort((a, b) => a.startSeconds - b.startSeconds || a.endSeconds - b.endSeconds);
  for (let i = 1; i < out.length; i += 1) {
    if (out[i].startSeconds < out[i - 1].endSeconds) out[i].startSeconds = out[i - 1].endSeconds;
  }
  out[0].startSeconds = 0;
  const last = out[out.length - 1];
  last.endSeconds = duration;
  return out.filter((l) => l.endSeconds > l.startSeconds);
}

/** Snap interior boundaries to cue starts when that cannot create an overlap. */
function snapBoundaries(items, cues, tolerance) {
  if (!cues.length) return;
  // A shared boundary is snapped once. The next lesson follows it only when the
  // two lessons were contiguous; a real gap stays a gap.
  for (let i = 0; i < items.length - 1; i += 1) {
    const lesson = items[i];
    const next = items[i + 1];
    const oldEnd = lesson.endSeconds;
    const cue = nearestCue(oldEnd, cues, lesson.startSeconds + 1, next.endSeconds - 1, tolerance);
    if (cue == null) continue;
    lesson.endSeconds = cue;
    if (next.startSeconds === oldEnd) next.startSeconds = cue;
  }
}

function splitLong(items, limits, cues) {
  const out = [];
  for (const lesson of items) {
    let cursor = lesson.startSeconds;
    let piece = 1;
    const parts = [];
    while (lesson.endSeconds - cursor > limits.maxLessonSeconds) {
      const target = cursor + limits.maxLessonSeconds;
      const lo = cursor + limits.minLessonSeconds;
      const hi = Math.min(lesson.endSeconds - limits.minLessonSeconds, target);
      const cue = nearestCue(target, cues, lo, hi, limits.maxLessonSeconds);
      const cut = cue != null ? cue : target;
      if (cut <= cursor || cut >= lesson.endSeconds || cut - cursor < limits.minLessonSeconds) {
        return { error: error('UNSPLITTABLE_LESSON', `Lesson "${lesson.title}" is too long and has no usable split point.`) };
      }
      parts.push({ ...lesson, startSeconds: cursor, endSeconds: cut, title: `${lesson.title} (${piece})` });
      cursor = cut;
      piece += 1;
    }
    parts.push({ ...lesson, startSeconds: cursor, endSeconds: lesson.endSeconds, title: parts.length ? `${lesson.title} (${piece})` : lesson.title });
    if (parts.length > 1) {
      for (const part of parts) {
        if (part.endSeconds - part.startSeconds < limits.minLessonSeconds) {
          return { error: error('UNSPLITTABLE_LESSON', `Splitting "${lesson.title}" would leave a lesson below the minimum.`) };
        }
      }
    }
    out.push(...parts);
  }
  return { items: out };
}

function mergeShort(items, limits, duration) {
  const out = items.map((l) => ({ ...l }));
  let guard = 0;
  while (out.length > 1 && guard < 200) {
    guard += 1;
    const index = out.findIndex((l) => l.endSeconds - l.startSeconds < limits.minLessonSeconds);
    if (index === -1) break;
    const current = out[index];
    const prev = index > 0 ? out[index - 1] : null;
    const next = index + 1 < out.length ? out[index + 1] : null;
    const candidates = [next, prev].filter(Boolean);
    let merged = false;
    for (const neighbour of candidates) {
      const start = Math.min(current.startSeconds, neighbour.startSeconds);
      const end = Math.max(current.endSeconds, neighbour.endSeconds);
      if (end - start > limits.maxLessonSeconds) continue;
      neighbour.startSeconds = start;
      neighbour.endSeconds = end;
      out.splice(index, 1);
      merged = true;
      break;
    }
    if (!merged) {
      return { error: error('BELOW_MIN_DURATION', `Lesson "${current.title}" is below the minimum and cannot merge without exceeding the maximum.`) };
    }
  }
  const only = out.length === 1 ? out[0] : null;
  if (only && only.endSeconds - only.startSeconds < limits.minLessonSeconds && duration > limits.minLessonSeconds) {
    return { error: error('BELOW_MIN_DURATION', 'The only lesson is below the minimum duration.') };
  }
  return { items: out };
}

function validateLessons(input = {}) {
  const errors = [];
  const duration = Math.round(finite(input.videoDuration) || 0);
  const limits = { ...DEFAULTS, ...(input.limits || {}) };
  const cues = sortCues(input.cueStarts);
  const proposed = normalise(input.proposed);

  if (!duration || duration < 1) return { ok: false, errors: [error('INVALID_DURATION', 'videoDuration must be a positive number.')] };
  if (!proposed.length) return { ok: false, errors: [error('EMPTY_OUTPUT', 'No lessons were proposed.')] };
  if (
    proposed.length === 1 &&
    proposed[0].endSeconds - proposed[0].startSeconds < limits.minLessonSeconds &&
    duration > limits.minLessonSeconds
  ) {
    return { ok: false, errors: [error('BELOW_MIN_DURATION', 'The only lesson is below the minimum duration.')] };
  }

  let items = geometry(proposed, duration, errors);
  if (!items.length) return { ok: false, errors: errors.length ? errors : [error('EMPTY_OUTPUT', 'No usable lessons remain.')] };

  snapBoundaries(items, cues, limits.snapToleranceSeconds);

  for (let i = 1; i < items.length; i += 1) {
    if (items[i].startSeconds < items[i - 1].endSeconds) items[i].startSeconds = items[i - 1].endSeconds;
  }
  items = items.filter((l) => l.endSeconds > l.startSeconds);
  if (items.length) {
    items[0].startSeconds = 0;
    items[items.length - 1].endSeconds = duration;
  }
  items = items.filter((l) => l.endSeconds > l.startSeconds);
  if (!items.length) return { ok: false, errors: [...errors, error('ZERO_LENGTH', 'Every lesson collapsed.')] };

  for (const [index, lesson] of items.entries()) {
    if (!lesson.title) errors.push(error('MISSING_TITLE', 'Every lesson needs a title.', index));
    if (!lesson.summary) {
      errors.push(error('SUMMARY_NOT_CAPABILITY', 'Every lesson needs a capability-style summary.', index));
    } else if (!capabilitySummary(lesson.summary)) {
      errors.push(error('SUMMARY_NOT_CAPABILITY', `Summary "${lesson.summary}" does not start with a capability verb.`, index));
    }
  }
  if (errors.some((e) => e.code === 'MISSING_TITLE' || e.code === 'SUMMARY_NOT_CAPABILITY')) {
    return { ok: false, errors };
  }

  const split = splitLong(items, limits, cues);
  if (split.error) return { ok: false, errors: [split.error] };
  items = split.items;

  const merged = mergeShort(items, limits, duration);
  if (merged.error) return { ok: false, errors: [merged.error] };
  items = merged.items;

  items.sort((a, b) => a.startSeconds - b.startSeconds);
  items[0].startSeconds = 0;
  items[items.length - 1].endSeconds = duration;
  for (let i = 1; i < items.length; i += 1) {
    if (items[i].startSeconds < items[i - 1].endSeconds) items[i].startSeconds = items[i - 1].endSeconds;
  }
  if (items.some((l) => l.endSeconds <= l.startSeconds)) {
    return { ok: false, errors: [...errors, error('ZERO_LENGTH', 'A lesson collapsed after repair.')] };
  }
  if (items.some((l) => l.endSeconds - l.startSeconds > limits.maxLessonSeconds) && duration > limits.maxLessonSeconds) {
    return { ok: false, errors: [...errors, error('UNSPLITTABLE_LESSON', 'A lesson still exceeds the maximum after splitting.')] };
  }

  return {
    ok: true,
    warnings: errors,
    lessons: items.map((l, position) => ({
      title: l.title,
      summary: l.summary,
      startSeconds: l.startSeconds,
      endSeconds: l.endSeconds,
      position,
    })),
  };
}

module.exports = { validateLessons, capabilitySummary, CAPABILITY_VERBS, DEFAULTS };
