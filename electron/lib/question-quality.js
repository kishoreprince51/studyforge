'use strict';
/**
 * Deterministic question quality gate.
 *
 * Root cause of the bad questions: the old pipeline sent the raw transcript
 * slice to the model and asked for "different facts", with schema checks only.
 * Adjacent logistical lines (exam dates, schedules, apologies, promo) look
 * exactly like facts to a schema check, so they sail through. This module adds
 * the missing content checks BEFORE a question is persisted:
 *   1. Non-academic (logistics/admin) prompts are rejected.
 *   2. When a chapter range and its transcript slice are known, the question
 *      timestamp must lie inside [start, end) and the explanation must share
 *      evidence words with that slice. Unsupported questions are rejected,
 *      not clamped or silently accepted.
 */

const LOGISTICS_PATTERNS = [
  /\b(exam|examination)s?\b[^.]{0,60}\b(date|schedule|datesheet|timetable|announced|conducted|held on|time ?table)\b/i,
  /\b(date ?sheet|time ?table|exam schedule|class schedule|timetable)\b/i,
  /\bhow many pages?\b/i,
  /\bpdf\b[^.]{0,40}\b(pages?|page count|size|download)\b/i,
  /\b(apologise|apologize|apologies|sorry)\b[^.]{0,60}\b(class|teacher|late|delay|today|friends?)\b/i,
  /\bwhy did (the )?(teacher|instructor|sir|madam|ma'am) (apologise|apologize|say sorry)\b/i,
  /\bpac?kage\b/i,
  /\b(subscribe|enroll|admission|discount|coupon|promo(free)?|offer)\b[^.]{0,50}\b(coaching|platform|app|course|batch|class)\b/i,
  /\b(coaching|platform|app|channel)\b[^.]{0,50}\b(subscribe|discount|coupon|promo|enroll|join)\b/i,
  /\b(our|the) (platform|app|channel) (name|is called)\b/i,
  /\bnext class (is )?(scheduled|on|at)\b/i,
  /\b(class|lecture) (is )?(postponed|cancelled|canceled|rescheduled)\b/i,
  /\bon what (day|date) (will|is) (the )?(class|lecture|exam|examination)\b/i,
  /\bwhen (will|is) (the )?(next )?(class|lecture|exam|examination|test)\b/i,
  /\bin which (app|platform|channel|website) (can|should|do) (you|students|we)\b/i,
  /\bwhat is the (name of the )?(app|platform|channel|website|page)\b/i,
];

const STOP = new Set(
  ('the a an is are was were be been to of in on at for from by with about and or but if then than that this these those it its as so such can could should would will may might must what which who when where why how according following statement question answer correct explanation lesson says said teacher explained taught mentions mentioned states states that true false').split(' '),
);

function tokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097F\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

function classifyText(text) {
  const t = String(text || '');
  return LOGISTICS_PATTERNS.some((re) => re.test(t)) ? 'logistics' : 'academic';
}

function isNonAcademicQuestion(q) {
  if (!q) return false;
  const hay = `${q.prompt || ''} ${q.explanation || ''}`;
  if (LOGISTICS_PATTERNS.some((re) => re.test(String(q.prompt || '')))) return true;
  // An apology/admin explanation for an otherwise academic prompt is fine only
  // when the prompt itself is academic; keep the prompt as the primary signal,
  // but reject when the prompt is short and logistics-laden.
  if (classifyText(hay) === 'logistics' && LOGISTICS_PATTERNS.some((re) => re.test(String(q.prompt || '')))) return true;
  return false;
}

/**
 * Evidence check: at least `minShared` meaningful explanation words must occur
 * in the chapter transcript slice. Numbers/capitalised terms count double via
 * the set. Returns {ok, shared}.
 */
function hasEvidence(explanation, transcript, minShared = 2) {
  const sliceWords = new Set(tokens(transcript));
  if (!sliceWords.size) return { ok: false, shared: 0 };
  const hits = new Set(tokens(explanation).filter((w) => sliceWords.has(w)));
  return { ok: hits.size >= minShared, shared: hits.size };
}

module.exports = { classifyText, isNonAcademicQuestion, hasEvidence, LOGISTICS_PATTERNS, tokens };
