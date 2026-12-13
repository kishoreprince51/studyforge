'use strict';
/**
 * Chapter (lesson) playback bounds. Pure functions shared by the renderer
 * (LessonView) and the unit tests.
 *
 * A lesson is a time range [startSeconds, endSeconds] inside one YouTube
 * video. YouTube's `end` embed parameter and its native timeline cannot be
 * trusted to stop at the end, so the app enforces the bounds itself:
 * every seek is clamped, and a playing time sample at or past the end
 * produces a pause command. Helpers never throw on bad data — an invalid
 * range is reported with `valid: false` and treated as a single point at
 * its start.
 */

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

/** Normalise a lesson-like object to {start, end, duration, valid}. */
function normalizeLesson(lesson) {
  const src = lesson && typeof lesson === 'object' ? lesson : {};
  const rawStart = num(src.startSeconds != null ? src.startSeconds : src.start);
  const rawEnd = num(src.endSeconds != null ? src.endSeconds : src.end);
  const start = Number.isFinite(rawStart) ? Math.max(0, Math.round(rawStart)) : 0;
  let end = Number.isFinite(rawEnd) ? Math.max(0, Math.round(rawEnd)) : start;
  const valid = Number.isFinite(rawStart) && Number.isFinite(rawEnd) && end > start;
  if (!valid) end = start;
  return { start, end, duration: end - start, valid };
}

function clampTime(time, lesson) {
  const { start, end } = normalizeLesson(lesson);
  const t = num(time);
  if (!Number.isFinite(t)) return start;
  return Math.min(end, Math.max(start, t));
}

/** 0 before the chapter, 1 at/after its end, fractional inside. */
function chapterProgress(time, lesson) {
  const { start, duration, valid } = normalizeLesson(lesson);
  if (!valid || duration <= 0) return 0;
  const t = num(time);
  if (!Number.isFinite(t)) return 0;
  return Math.min(1, Math.max(0, (t - start) / duration));
}

/** Seconds watched inside the chapter, clamped to [0, duration]. */
function elapsedInChapter(time, lesson) {
  const { start, duration } = normalizeLesson(lesson);
  const t = num(time);
  if (!Number.isFinite(t)) return 0;
  return Math.min(duration, Math.max(0, Math.round(t - start)));
}

/** Seconds left inside the chapter, clamped to [0, duration]. */
function secondsLeftInChapter(time, lesson) {
  const { duration } = normalizeLesson(lesson);
  return Math.max(0, duration - elapsedInChapter(time, lesson));
}

/** Clamp any seek target into the chapter. Invalid ranges fall back to start. */
function clampSeekTarget(seconds, lesson) {
  const { start, end, valid } = normalizeLesson(lesson);
  const t = num(seconds);
  if (!Number.isFinite(t)) return start;
  if (!valid) return start;
  return Math.min(end, Math.max(start, Math.round(t)));
}

function pauseCommand() {
  return { event: 'command', func: 'pauseVideo', args: [] };
}

function playCommand() {
  return { event: 'command', func: 'playVideo', args: [] };
}

/** seekTo command; clamped into the chapter when a lesson is supplied. */
function seekCommand(seconds, lesson) {
  const target = lesson ? clampSeekTarget(seconds, lesson) : Math.max(0, Math.round(num(seconds) || 0));
  return { event: 'command', func: 'seekTo', args: [target, true] };
}

/**
 * Decide what to do with one player time sample.
 *
 * @param {number} time current player time (full-video seconds)
 * @param {object} lesson lesson-like range
 * @param {boolean} playing whether the player reports playback
 * @param {{lessonId?: string, expectedLessonId?: string}} [opts]
 *        When both ids are given and differ, the sample belongs to the
 *        previous chapter (rapid switching) and is ignored as stale.
 */
function evaluateTimeSample(time, lesson, playing, opts = {}) {
  const { start, end, duration, valid } = normalizeLesson(lesson);
  const stale = Boolean(
    opts && opts.lessonId != null && opts.expectedLessonId != null && String(opts.lessonId) !== String(opts.expectedLessonId),
  );
  const t = num(time);
  const base = {
    stale,
    valid,
    start,
    end,
    duration,
    atEnd: false,
    shouldPause: false,
    shouldSeekTo: null,
    progress: chapterProgress(t, lesson),
    elapsed: elapsedInChapter(t, lesson),
    remaining: secondsLeftInChapter(t, lesson),
    clampedTime: Number.isFinite(t) ? clampTime(t, lesson) : start,
  };
  if (stale) return base;
  if (!Number.isFinite(t)) return base;
  if (!valid) return base;
  if (t >= end) {
    base.atEnd = true;
    base.shouldPause = Boolean(playing);
    return base;
  }
  if (playing && t < start) {
    base.shouldSeekTo = start;
    return base;
  }
  return base;
}

/**
 * Where playback should begin: an explicit initial time (clamped into the
 * chapter), else saved progress when it lies strictly inside the chapter
 * and the lesson is not done, else the chapter start.
 */
function startOffset(lesson, initialSeconds) {
  const { start, end, valid } = normalizeLesson(lesson);
  const initial = num(initialSeconds);
  if (Number.isFinite(initial) && initial > 0) {
    return valid ? clampSeekTarget(initial, lesson) : start;
  }
  const saved = num(lesson && lesson.progressSeconds);
  if (valid && Number.isFinite(saved) && saved > start && saved < end && !(lesson && lesson.done)) {
    return Math.round(saved);
  }
  return start;
}

module.exports = {
  normalizeLesson,
  clampTime,
  chapterProgress,
  elapsedInChapter,
  secondsLeftInChapter,
  clampSeekTarget,
  pauseCommand,
  playCommand,
  seekCommand,
  evaluateTimeSample,
  startOffset,
};
