'use strict';
/**
 * Grading and planning pure functions.
 * Short answers use a normalised token match — never a fake "AI grading".
 */

const STOP = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'of', 'to', 'in', 'on', 'at', 'for', 'and', 'or',
  'it', 'its', 'this', 'that', 'with', 'as', 'by', 'from', 'into', 'we', 'you', 'they', 'can', 'will',
]);

function normaliseText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s+#.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSet(value) {
  return new Set(normaliseText(value).split(' ').filter((w) => w && !STOP.has(w)));
}

function selectionMatches(correct, given) {
  const c = [...new Set((Array.isArray(correct) ? correct : [correct]).map((v) => String(v)))].sort();
  const g = [...new Set((Array.isArray(given) ? given : [given]).map((v) => String(v)))].sort();
  return c.length === g.length && c.every((v, i) => v === g[i]);
}

/**
 * @param {{type:string, correct:any}} question
 * @param {any} given
 * @returns {boolean}
 */
function gradeQuestion(question, given) {
  if (!question) return false;
  const type = question.type;
  if (type === 'mcq' || type === 'tf') {
    return String(given ?? '') === String(question.correct ?? '');
  }
  if (type === 'multi') {
    return selectionMatches(question.correct, given);
  }
  if (type === 'short') {
    const expected = Array.isArray(question.correct) ? question.correct : [question.correct];
    const answerTokens = tokenSet(given);
    if (!answerTokens.size) return false;
    return expected.some((candidate) => {
      const target = tokenSet(candidate);
      if (!target.size) return false;
      let hits = 0;
      for (const t of target) if (answerTokens.has(t)) hits += 1;
      return hits / target.size >= 0.5;
    });
  }
  return false;
}

function scoreAttempt(questions, answers) {
  let score = 0;
  const perQuestion = (questions || []).map((q) => {
    const given = answers ? answers[q.id] : undefined;
    const correct = gradeQuestion(q, given);
    if (correct) score += 1;
    return { questionId: q.id, correct, conceptTag: q.concept_tag || q.conceptTag || null };
  });
  return { score, max: (questions || []).length, perQuestion };
}

/** Deterministic day packing: never exceeds the budget unless one lesson is longer. */
function packDays(lessons, minutesPerDay) {
  const budget = Math.max(5, Number(minutesPerDay) || 30) * 60;
  const days = [];
  let current = [];
  let used = 0;
  for (const lesson of lessons || []) {
    const seconds = Math.max(0, Number(lesson.durationSeconds ?? (lesson.endSeconds - lesson.startSeconds)) || 0);
    if (lesson.skipped) continue;
    if (current.length && used + seconds > budget) {
      days.push({ lessonIds: current, seconds: used });
      current = [];
      used = 0;
    }
    current.push(lesson.id);
    used += seconds;
  }
  if (current.length) days.push({ lessonIds: current, seconds: used });
  return days;
}

/** Local calendar date, never UTC — plans must match the user's clock. */
function localDateKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dateForDay(startDate, index) {
  const [year, month, day] = String(startDate).slice(0, 10).split('-').map(Number);
  const base = new Date(year, month - 1, day, 12, 0, 0);
  base.setDate(base.getDate() + index);
  return localDateKey(base);
}

function computeStreak(dates, today) {
  const set = new Set((dates || []).filter(Boolean).map((d) => String(d).slice(0, 10)));
  const [year, month, day] = String(today).slice(0, 10).split('-').map(Number);
  const cursor = new Date(year, month - 1, day, 12, 0, 0);
  let streak = 0;
  for (;;) {
    const key = localDateKey(cursor);
    if (set.has(key)) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    } else if (streak === 0) {
      cursor.setDate(cursor.getDate() - 1);
      const prev = localDateKey(cursor);
      if (!set.has(prev)) break;
    } else {
      break;
    }
  }
  return streak;
}

/**
 * Placement: a concept is "known" at >= 70% accuracy; lessons tagged only with
 * known concepts are skipped.
 */
function evaluatePlacement(conceptResults, lessons) {
  const byConcept = new Map();
  for (const row of conceptResults || []) {
    const tag = String(row.conceptTag || row.concept || '').trim();
    if (!tag) continue;
    const entry = byConcept.get(tag) || { tag, correct: 0, total: 0 };
    entry.total += 1;
    if (row.correct) entry.correct += 1;
    byConcept.set(tag, entry);
  }
  const concepts = [...byConcept.values()].map((c) => ({
    tag: c.tag,
    score: c.total ? c.correct / c.total : 0,
    known: c.total ? c.correct / c.total >= 0.7 : false,
  }));
  const known = new Set(concepts.filter((c) => c.known).map((c) => c.tag));
  const skippedLessonIds = [];
  let reducedSeconds = 0;
  for (const lesson of lessons || []) {
    const tags = Array.isArray(lesson.concepts) ? lesson.concepts.map((t) => (typeof t === 'string' ? t : t.tag)).filter(Boolean) : [];
    if (!tags.length) continue;
    if (tags.every((t) => known.has(t))) {
      skippedLessonIds.push(lesson.id);
      reducedSeconds += Number(lesson.endSeconds) - Number(lesson.startSeconds) || 0;
    }
  }
  const remaining = (lessons || []).filter((l) => !skippedLessonIds.includes(l.id));
  return {
    concepts,
    skippedLessonIds,
    reducedSeconds,
    recommendedLessonId: remaining.length ? remaining[0].id : null,
  };
}

module.exports = {
  gradeQuestion,
  scoreAttempt,
  normaliseText,
  packDays,
  dateForDay,
  computeStreak,
  localDateKey,
  evaluatePlacement,
};
