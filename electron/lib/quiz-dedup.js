'use strict';
/**
 * Quiz question de-duplication.
 *
 * Models repeat prompts in several ways: exact copies, spacing/case changes,
 * a re-worded question about the same caption line, or the same fact asked as
 * true/false and again as multiple choice. This module compares meaning with a
 * conservative rule set so genuinely different questions about one topic are
 * kept.
 *
 * Pure: no database, no network, no AI calls.
 */

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'do', 'does', 'did',
  'of', 'to', 'in', 'on', 'at', 'for', 'from', 'by', 'with', 'about', 'into', 'over',
  'and', 'or', 'but', 'if', 'then', 'than', 'that', 'this', 'these', 'those', 'it', 'its',
  'as', 'so', 'such', 'can', 'could', 'should', 'would', 'will', 'may', 'might', 'must',
  'what', 'which', 'who', 'whom', 'whose', 'when', 'where', 'why', 'how', 'all', 'any',
  'each', 'other', 'some', 'no', 'not', 'only', 'own', 'same', 'too', 'very', 'just',
  'there', 'their', 'they', 'them', 'you', 'your', 'we', 'our', 'i', 'me', 'my', 'he',
  'she', 'his', 'her', 'have', 'has', 'had', 'also', 'according', 'following', 'true',
  'false', 'statement', 'question', 'answer', 'correct', 'incorrect',
]);

/** Lowercase, strip numbering, keep words/numbers, collapse whitespace. */
function normalizePrompt(input) {
  let text = String(input == null ? '' : input).toLowerCase();
  text = text.normalize('NFKC');
  // Leading list markers and optional "Q1:" / "1." prefixes.
  text = text.replace(/^\s*(?:q\s*\d+[\s.:)-]*|\d+[\s.:)-]+)/i, '');
  // Harmless punctuation becomes a space; arithmetic/comparison signs are kept.
  text = text.replace(/[^\p{L}\p{N}\s+\-*/^=<>%]/gu, ' ');
  return text.replace(/\s+/g, ' ').trim();
}

/** Meaningful words, used for similarity. */
function tokens(input) {
  return normalizePrompt(input)
    .split(' ')
    .filter((word) => word.length > 1 && !STOPWORDS.has(word));
}

function jaccard(a, b) {
  const left = new Set(a);
  const right = new Set(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const item of left) if (right.has(item)) shared += 1;
  return shared / (left.size + right.size - shared);
}

function sortedTokens(input) {
  return tokens(input).sort();
}

function asSeconds(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/**
 * Returns { duplicate: boolean, reason?: string, similarity: number }.
 * `candidate` and `kept` are validated question objects.
 */
function compareQuestions(a, b) {
  const na = normalizePrompt(a.prompt);
  const nb = normalizePrompt(b.prompt);
  if (na && na === nb) return { duplicate: true, reason: 'identical wording', similarity: 1 };

  const sa = sortedTokens(a.prompt);
  const sb = sortedTokens(b.prompt);
  const similarity = jaccard(sa, sb);

  const sameConcept =
    Boolean(a.conceptTag) && Boolean(b.conceptTag) && String(a.conceptTag).toLowerCase() === String(b.conceptTag).toLowerCase();
  const ta = asSeconds(a.timestampSeconds);
  const tb = asSeconds(b.timestampSeconds);
  const sameMoment = ta != null && tb != null && Math.abs(ta - tb) <= 20;

  // Same caption moment and similar wording: almost certainly one fact asked twice.
  if (sameMoment && similarity >= 0.5) {
    return { duplicate: true, reason: 'same transcript moment and similar wording', similarity };
  }
  // Near-identical wording, even with different concept tags.
  if (similarity >= 0.85) return { duplicate: true, reason: 'near-identical wording', similarity };
  // Same concept, differently worded but clearly the same statement.
  if (sameConcept && similarity >= 0.8) {
    return { duplicate: true, reason: 'same concept and near-identical wording', similarity };
  }
  return { duplicate: false, similarity };
}

/**
 * Removes duplicates and keeps input order. The first occurrence wins.
 * @returns {{questions:Array, removed:Array<{index:number, reason:string, prompt:string}>}}
 */
function dedupeQuestions(questions) {
  const list = Array.isArray(questions) ? questions.filter((q) => q && typeof q.prompt === 'string') : [];
  const kept = [];
  const removed = [];
  for (const question of list) {
    let duplicate = null;
    for (const existing of kept) {
      const check = compareQuestions(question, existing);
      if (check.duplicate) {
        duplicate = check;
        break;
      }
    }
    if (duplicate) {
      removed.push({ index: list.indexOf(question), reason: duplicate.reason, prompt: question.prompt });
    } else {
      kept.push(question);
    }
  }
  return { questions: kept, removed };
}

/** Short prompts for a follow-up request: "do not repeat these". */
function avoidList(questions, limit = 12) {
  return (questions || [])
    .map((q) => String(q.prompt || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, limit);
}

/** Diversity check used by tests and the generator: how many distinct concepts. */
function distinctConcepts(questions) {
  return new Set((questions || []).map((q) => String(q.conceptTag || '').toLowerCase()).filter(Boolean)).size;
}

module.exports = {
  normalizePrompt,
  tokens,
  jaccard,
  compareQuestions,
  dedupeQuestions,
  avoidList,
  distinctConcepts,
  STOPWORDS,
};
