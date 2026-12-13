'use strict';
/**
 * Segmentation: the critical pure module.
 *
 * The observed product stores lessons as [startSeconds, endSeconds] ranges over
 * one original video. Models reliably return overlapping, non-covering or
 * absurd ranges, so everything is repaired here before it is saved:
 *   - sort, drop invalid, clamp to duration
 *   - first start = 0, last end = duration
 *   - monotonic non-overlap (gaps allowed, as observed in real data)
 *   - split > max, merge < min
 *   - snap boundaries to transcript cue starts (when close)
 *
 * Also provides a deterministic local segmenter used when no AI is configured,
 * and transcript slicing for per-lesson generation.
 */

const DEFAULTS = { minLessonSeconds: 180, maxLessonSeconds: 1800, targetLessonSeconds: 600, snapSeconds: 2 };

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normaliseLesson(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const start = num(raw.startSeconds ?? raw.start);
  const end = num(raw.endSeconds ?? raw.end);
  if (start == null || end == null) return null;
  const title = String(raw.title || '').trim();
  const summary = String(raw.summary || '').trim();
  return {
    title,
    summary,
    startSeconds: Math.round(start),
    endSeconds: Math.round(end),
    source: raw.source || 'ai',
  };
}

/** Nearest cue start within `tolerance` seconds, else the value unchanged. */
function snapToCue(seconds, cueStarts, tolerance = DEFAULTS.snapSeconds) {
  if (!cueStarts || !cueStarts.length) return seconds;
  let best = seconds;
  let bestDelta = tolerance + 0.001;
  for (const c of cueStarts) {
    const delta = Math.abs(c - seconds);
    if (delta < bestDelta) {
      bestDelta = delta;
      best = c;
    }
  }
  return Math.round(best);
}

function toCueStarts(cues) {
  if (!Array.isArray(cues)) return [];
  return [...new Set(cues.map((c) => Math.round(Number(c.start))).filter((n) => Number.isFinite(n) && n >= 0))].sort(
    (a, b) => a - b,
  );
}

/**
 * @returns {{ok:true, lessons:Array, errors:string[], repaired:boolean} |
 *           {ok:false, lessons:Array, errors:string[], repaired:boolean}}
 */
function validateAndRepair(proposed, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const duration = Math.round(Number(opts.videoDuration) || 0);
  const errors = [];
  let repaired = false;
  const cueStarts = toCueStarts(opts.cues);

  if (!duration || duration < 1) {
    return { ok: false, lessons: [], errors: ['The video duration is unknown, so lessons cannot be timed.'], repaired: false };
  }
  if (!Array.isArray(proposed) || !proposed.length) {
    return { ok: false, lessons: [], errors: ['No lessons were proposed.'], repaired: false };
  }

  let items = proposed.map(normaliseLesson).filter(Boolean);
  if (!items.length) {
    return { ok: false, lessons: [], errors: ['No lesson had usable start and end times.'], repaired: false };
  }

  items.sort((a, b) => a.startSeconds - b.startSeconds || a.endSeconds - b.endSeconds);

  const before = items.length;
  items = items.filter((l) => l.endSeconds > l.startSeconds && l.startSeconds < duration);
  if (items.length !== before) {
    errors.push('Dropped lessons with an empty or out-of-range time range.');
    repaired = true;
  }
  if (!items.length) {
    return { ok: false, lessons: [], errors, repaired };
  }

  for (const lesson of items) {
    if (lesson.startSeconds < 0) {
      lesson.startSeconds = 0;
      repaired = true;
    }
    if (lesson.endSeconds > duration) {
      lesson.endSeconds = duration;
      repaired = true;
    }
    if (!lesson.title) {
      lesson.title = `Lesson ${items.indexOf(lesson) + 1}`;
      errors.push('A lesson had no title; a position title was used.');
      repaired = true;
    }
    if (!lesson.summary) {
      lesson.summary = lesson.title;
      errors.push('A lesson had no objective; the title was used as a placeholder.');
      repaired = true;
    }
  }

  // Boundaries: first starts at 0 and last ends at the exact duration.
  if (items[0].startSeconds !== 0) {
    items[0].startSeconds = 0;
    repaired = true;
  }
  const last = items[items.length - 1];
  if (last.endSeconds !== duration) {
    last.endSeconds = duration;
    repaired = true;
  }

  // Snap boundaries to nearby cue starts, then enforce monotonic non-overlap.
  for (const lesson of items) {
    const snappedStart = snapToCue(lesson.startSeconds, cueStarts, opts.snapSeconds);
    const snappedEnd = snapToCue(lesson.endSeconds, cueStarts, opts.snapSeconds);
    if (snappedStart !== lesson.startSeconds || snappedEnd !== lesson.endSeconds) repaired = true;
    lesson.startSeconds = snappedStart;
    lesson.endSeconds = snappedEnd;
  }
  items[0].startSeconds = 0;
  items[items.length - 1].endSeconds = duration;

  for (let i = 0; i < items.length; i += 1) {
    if (items[i].endSeconds > duration) items[i].endSeconds = duration;
    if (items[i].endSeconds <= items[i].startSeconds) {
      items[i].endSeconds = Math.min(duration, items[i].startSeconds + 1);
    }
    if (i > 0 && items[i].startSeconds < items[i - 1].endSeconds) {
      items[i].startSeconds = items[i - 1].endSeconds;
      repaired = true;
    }
    if (items[i].endSeconds <= items[i].startSeconds) {
      errors.push(`Lesson ${i + 1} collapsed after overlap repair.`);
    }
  }
  items = items.filter((l) => l.endSeconds > l.startSeconds);

  // Split anything too long at the cue boundary nearest the ideal split.
  const split = [];
  for (const lesson of items) {
    if (lesson.endSeconds - lesson.startSeconds > opts.maxLessonSeconds) {
      const pieces = splitLesson(lesson, opts, cueStarts);
      if (pieces.length > 1) repaired = true;
      split.push(...pieces);
    } else {
      split.push(lesson);
    }
  }
  items = split;

  // Merge anything too short into a neighbour, unless the whole source is short.
  items = mergeShort(items, opts, duration);

  // Re-assert the invariants after split/merge.
  items[0].startSeconds = 0;
  items[items.length - 1].endSeconds = duration;
  for (let i = 0; i < items.length; i += 1) {
    items[i].position = i;
    if (i > 0 && items[i].startSeconds < items[i - 1].endSeconds) {
      items[i].startSeconds = items[i - 1].endSeconds;
    }
    if (items[i].endSeconds > duration) items[i].endSeconds = duration;
  }
  items = items.filter((l) => l.endSeconds > l.startSeconds);
  items.forEach((l, i) => {
    l.position = i;
  });

  const ok = items.length > 0 && items[0].startSeconds === 0 && items[items.length - 1].endSeconds === duration;
  if (!ok) errors.push('The repaired lessons do not cover the video.');
  return { ok, lessons: items, errors, repaired };
}

function splitLesson(lesson, opts, cueStarts) {
  const pieces = [];
  const total = lesson.endSeconds - lesson.startSeconds;
  const count = Math.max(2, Math.ceil(total / opts.maxLessonSeconds));
  const ideal = total / count;
  let cursor = lesson.startSeconds;
  for (let i = 1; i < count; i += 1) {
    const target = Math.round(lesson.startSeconds + ideal * i);
    const candidates = cueStarts.filter((c) => c > cursor + opts.minLessonSeconds && c < lesson.endSeconds - 60);
    let cut = target;
    if (candidates.length) {
      cut = candidates.reduce((best, c) => (Math.abs(c - target) < Math.abs(best - target) ? c : best), candidates[0]);
    }
    if (cut <= cursor + 60 || cut >= lesson.endSeconds) continue;
    pieces.push({ ...lesson, startSeconds: cursor, endSeconds: cut, title: `${lesson.title} (${pieces.length + 1})` });
    cursor = cut;
  }
  const lastPiece = { ...lesson, startSeconds: cursor, endSeconds: lesson.endSeconds };
  if (pieces.length) lastPiece.title = `${lesson.title} (${pieces.length + 1})`;
  pieces.push(lastPiece);
  return pieces;
}

function mergeShort(items, opts, duration) {
  if (items.length < 2) return items;
  const out = items.map((l) => ({ ...l }));
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < out.length; i += 1) {
      const len = out[i].endSeconds - out[i].startSeconds;
      if (len >= opts.minLessonSeconds) continue;
      if (out.length === 1 || duration <= opts.minLessonSeconds) break;
      const prev = out[i - 1];
      const next = out[i + 1];
      if (prev && (prev.endSeconds - prev.startSeconds) + len <= opts.maxLessonSeconds) {
        prev.endSeconds = out[i].endSeconds;
        out.splice(i, 1);
      } else if (next && (next.endSeconds - next.startSeconds) + len <= opts.maxLessonSeconds) {
        next.startSeconds = out[i].startSeconds;
        out.splice(i, 1);
      } else if (prev) {
        prev.endSeconds = out[i].endSeconds;
        out.splice(i, 1);
      } else if (next) {
        next.startSeconds = out[i].startSeconds;
        out.splice(i, 1);
      }
      changed = true;
      break;
    }
  }
  return out;
}

/**
 * Deterministic segmenter for the no-AI path. Chapter-aware, duration-bounded,
 * snapped to cue starts — the same shape observed from the reference product,
 * but built locally and labelled as such in the UI.
 */
function heuristicSegment(input = {}) {
  const duration = Math.round(Number(input.duration) || 0);
  const cues = input.cues || [];
  const chapters = [...(input.chapters || [])]
    .map((c) => ({ seconds: Math.round(Number(c.seconds)), title: String(c.title || '').trim() }))
    .filter((c) => Number.isFinite(c.seconds) && c.seconds > 0 && c.seconds < duration)
    .sort((a, b) => a.seconds - b.seconds);
  const cueStarts = toCueStarts(cues);
  const opts = { ...DEFAULTS, ...(input.options || {}) };

  if (!duration) return { ok: false, lessons: [], errors: ['The video duration is unknown.'] };

  let cuts;
  if (chapters.length >= 2) {
    cuts = chapters.map((c) => ({ at: c.seconds, title: c.title }));
  } else {
    cuts = [];
    const step = opts.targetLessonSeconds;
    for (let t = step; t < duration - opts.minLessonSeconds; t += step) {
      cuts.push({ at: t, title: '' });
    }
  }

  const bounds = [0, ...cuts.map((c) => c.at).filter((n) => n > 0 && n < duration).sort((a, b) => a - b), duration];
  const unique = [...new Set(bounds)];
  const raw = [];
  for (let i = 0; i < unique.length - 1; i += 1) {
    const start = unique[i];
    const end = unique[i + 1];
    if (end <= start) continue;
    const chapter = cuts.find((c) => Math.abs(c.at - start) < 1);
    raw.push({
      title: chapter && chapter.title ? tidyTitle(chapter.title) : `Part ${i + 1}`,
      summary: chapter && chapter.title ? `Covers ${lowerLeadingWord(chapter.title)}.` : 'A segment of the source video.',
      startSeconds: start,
      endSeconds: end,
      source: 'local',
    });
  }

  const result = validateAndRepair(raw, { ...opts, videoDuration: duration, cues });
  if (result.ok) {
    for (const lesson of result.lessons) {
      if (lesson.summary === 'A segment of the source video.' || !lesson.summary) {
        lesson.summary = summaryForLesson(cues, lesson.startSeconds, lesson.endSeconds, lesson.title);
      }
      lesson.summary = cleanSummary(lesson.summary);
    }
  }
  return { ...result, mode: 'local' };
}

/**
 * Builds a readable one-sentence summary from the transcript slice.
 * Caption timestamps are removed, overlapping rolling-caption fragments are
 * merged, and the cut always lands on a sentence or word boundary.
 */
function summaryForLesson(cues, startSeconds, endSeconds, title) {
  const sentences = summarySentences(cues, startSeconds, endSeconds);
  if (sentences.length) {
    let text = '';
    for (const sentence of sentences) {
      if (text && text.length + 1 + sentence.length > 200) break;
      text = text ? `${text} ${sentence}` : sentence;
    }
    return cleanSummary(ensureSentence(capitalise(text)));
  }
  const cleanTitle = stripTimestamps(title || '').trim();
  return cleanTitle ? ensureSentence(`Covers ${lowerLeadingWord(cleanTitle)}`) : 'Covers this part of the video.';
}

function tidyTitle(title) {
  const clean = String(title).replace(/^[-–—:|)\s]+/, '').trim();
  return clean.length > 90 ? `${clean.slice(0, 87)}…` : clean || 'Untitled';
}

/**
 * Keeps the leading word exactly as written. Lowercasing broke acronyms
 * ("Covers aI pipeline") and brand names such as Gmail. Title case reads
 * correctly after "Covers" and never changes technical notation.
 */
function lowerLeadingWord(text) {
  const s = String(text || '').trim().replace(/[.。]+$/, '');
  return s || 'this topic';
}

function capitalise(text) {
  const s = String(text || '').trim();
  if (!s) return s;
  const first = s.split(/\s+/)[0].replace(/[^\p{L}]/gu, '');
  if (first.length > 1 && /^[A-Z]+$/.test(first)) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const NON_SPEECH_TAG = /\[(?:music|applause|laughter|inaudible|silence|noise|sound effects?|background noise)\]/gi;
const MUSIC_NOTE = /[♪♫♬]+/g;
const BRACKETED_TIMESTAMP = /[[(（]\s*\d{1,3}:\d{2}(?::\d{2})?\s*[)\]}）]/g;
const EDGE_TIMESTAMP = /^\s*[[(（]?\s*\d{1,3}:\d{2}(?::\d{2})?\s*[)\]}）]?\s*/;
const EDGE_TIMESTAMP_END = /\s*[[(（]?\s*\d{1,3}:\d{2}(?::\d{2})?\s*[)\]}）]?[.,;:!?]?\s*$/;

/**
 * Removes caption clock markers only. Ordinary brackets such as [Music] or
 * [see the diagram] are not timestamps and stay unless they are non-speech
 * tags, which are dropped from summaries.
 */
function stripTimestamps(input) {
  const text = String(input == null ? '' : input).replace(/\r\n?/g, '\n');
  return text
    .split('\n')
    .map((line) => line.replace(EDGE_TIMESTAMP, '').replace(EDGE_TIMESTAMP_END, '').replace(BRACKETED_TIMESTAMP, ' '))
    .join('\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** Removes non-speech caption tags such as [Music] and lyric music notes. */
function stripNonSpeech(text) {
  return String(text || '').replace(NON_SPEECH_TAG, ' ').replace(MUSIC_NOTE, ' ');
}

/**
 * Clean, ordered sentences from one lesson slice. Rolling captions repeat the
 * previous line; identical and suffix-overlapping lines are merged once.
 */
function summarySentences(cues, startSeconds, endSeconds) {
  if (!Array.isArray(cues) || !cues.length) return [];
  const rows = cues
    .filter((c) => c && Number.isFinite(Number(c.start)) && Number(c.start) >= startSeconds && Number(c.start) < endSeconds)
    .sort((a, b) => Number(a.start) - Number(b.start));
  const lines = [];
  for (const cue of rows) {
    const text = stripNonSpeech(stripTimestamps(cue.text)).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (!lines.length) {
      lines.push(text);
      continue;
    }
    const previous = lines[lines.length - 1];
    if (text === previous || previous.endsWith(` ${text}`) || text.startsWith(`${previous} `)) {
      if (text.length > previous.length) lines[lines.length - 1] = text;
      continue;
    }
    lines.push(text);
  }
  const prose = lines.join(' ').replace(/\s+/g, ' ').trim();
  if (!prose) return [];
  // A summary must be a complete sentence. Trailing text without a terminator
  // (common in music captions and raw ASR) is dropped; the caller then falls
  // back to a clean title sentence instead of clipping mid-thought.
  const sentences = prose
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 3 && /[.!?]$/.test(s));
  // Drop adjacent repeats that came from duplicated caption blocks.
  const unique = [];
  for (const sentence of sentences) {
    const key = sentence.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (unique.length && unique[unique.length - 1].key === key) continue;
    unique.push({ key, sentence });
  }
  return unique.map((row) => row.sentence);
}

/** Repairs any summary text: timestamps out, no ellipsis clip, terminal punctuation. */
function cleanSummary(input) {
  let text = stripNonSpeech(stripTimestamps(input)).replace(/\s+/g, ' ').trim();
  if (!text) return '';
  // Only keep complete sentences; a stray fragment at the end is removed.
  const parts = text.split(/(?<=[.!?])\s+/);
  const complete = parts.filter((part) => /[.!?]$/.test(part.trim()));
  if (complete.length) text = complete.join(' ');
  text = text.replace(/[\u2026]+$/g, '').trim();
  if (text.length > 220) {
    const clipped = text.slice(0, 217);
    const cut = Math.max(clipped.lastIndexOf('. '), clipped.lastIndexOf('? '), clipped.lastIndexOf('! '));
    if (cut >= 80) text = clipped.slice(0, cut + 1).trim();
    else {
      const words = clipped.split(' ');
      words.pop();
      text = words.join(' ').replace(/[,;:\-–—]+$/, '').trim();
    }
  }
  return ensureSentence(text);
}

function ensureSentence(text) {
  const s = String(text || '').trim();
  if (!s) return 'Covers this part of the video.';
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

/** A cue belongs to [start, end) by its START point only. A cue that begins
 * before the chapter belongs to the previous chapter even if it ends inside;
 * a cue at exactly `end` belongs to the next chapter. This is the strict
 * half-open rule the generation and bookmark code rely on.
 */
function validateChapterRange(startSeconds, endSeconds) {
  const start = Number(startSeconds);
  const end = Number(endSeconds);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { ok: false, errors: ['Chapter start and end must be finite numbers.'] };
  if (start < 0) return { ok: false, errors: ['Chapter start cannot be negative.'] };
  if (end <= start) return { ok: false, errors: ['Chapter end must be after chapter start.'] };
  return { ok: true, startSeconds: Math.round(start), endSeconds: Math.round(end) };
}

function cueInChapter(c, startSeconds, endSeconds) {
  const s = Number(c && c.start);
  return Number.isFinite(s) && s >= startSeconds && s < endSeconds;
}

/** Cues in [start, end) with their original transcript index (segment id). */
function cuesForRange(cues, startSeconds, endSeconds) {
  if (!Array.isArray(cues) || !cues.length) return [];
  if (!validateChapterRange(startSeconds, endSeconds).ok) return [];
  return cues
    .map((c, segmentIndex) => ({ ...c, segmentIndex }))
    .filter((c) => cueInChapter(c, startSeconds, endSeconds));
}

/** Transcript slice as readable text with [m:ss] markers. */
function sliceCues(cues, startSeconds, endSeconds) {
  const rows = cuesForRange(cues, startSeconds, endSeconds);
  return rows.map((c) => `[${formatClock(c.start)}] ${c.text}`).join('\n');
}

function sliceText(cues, startSeconds, endSeconds) {
  return cuesForRange(cues, startSeconds, endSeconds)
    .map((c) => c.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

module.exports = {
  DEFAULTS,
  validateAndRepair,
  heuristicSegment,
  validateChapterRange,
  cueInChapter,
  cuesForRange,
  snapToCue,
  toCueStarts,
  sliceCues,
  sliceText,
  formatClock,
  splitLesson,
  stripTimestamps,
  stripNonSpeech,
  summarySentences,
  summaryForLesson,
  cleanSummary,
  lowerLeadingWord,
};
