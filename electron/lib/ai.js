'use strict';
/**
 * Provider-agnostic AI layer. No hardcoded keys; configuration comes from the
 * local settings table. JSON-mode + schema validation + exactly one repair
 * attempt. Calls are never logged with credentials (log.redact handles it).
 */

const { createLogger } = require('./log');
const { formatClock, cleanSummary } = require('./segment');

const log = createLogger('ai');

const DEFAULT_TIMEOUT_MS = 180000;
const MIN_TIMEOUT_MS = 30000;
const MAX_TIMEOUT_MS = 900000;

function clampTimeout(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_TIMEOUT_MS;
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.round(n)));
}

class AIError extends Error {
  constructor(code, message, detail) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

function getConfig(db) {
  const rows = db.all('SELECT key, value FROM settings WHERE key LIKE ?', 'ai.%');
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const provider = map['ai.provider'] || 'none';
  return {
    provider,
    baseUrl: map['ai.baseUrl'] || (provider === 'ollama' ? 'http://127.0.0.1:11434' : ''),
    model: map['ai.model'] || '',
    hasKey: Boolean(map['ai.apiKey']),
    apiKey: map['ai.apiKey'] || '',
    timeoutMs: clampTimeout(map['ai.timeoutMs']),
  };
}

function publicConfig(db) {
  const cfg = getConfig(db);
  return { provider: cfg.provider, baseUrl: cfg.baseUrl, model: cfg.model, hasKey: cfg.hasKey, timeoutMs: cfg.timeoutMs };
}

function setConfig(db, patch) {
  const allowed = {
    provider: 'ai.provider',
    baseUrl: 'ai.baseUrl',
    model: 'ai.model',
    apiKey: 'ai.apiKey',
    timeoutMs: 'ai.timeoutMs',
  };
  const now = new Date().toISOString();
  db.transaction(() => {
    for (const [field, key] of Object.entries(allowed)) {
      if (!(field in patch)) continue;
      let value = patch[field] == null ? '' : String(patch[field]).trim();
      if (field === 'apiKey' && value === '') continue; // empty means "leave unchanged"
      if (field === 'provider' && !['none', 'ollama', 'openai-compatible'].includes(value)) {
        throw new AIError('NOT_CONFIGURED', 'Unknown AI provider.');
      }
      if (field === 'timeoutMs') value = String(clampTimeout(value));
      if (field === 'baseUrl') value = normalizeBaseUrl(patch.provider || getConfig(db).provider, value);
      db.run(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
        key,
        value,
        now,
      );
    }
  });
  return publicConfig(db);
}

const OLLAMA_DEFAULT = 'http://127.0.0.1:11434';

/**
 * Normalizes a provider URL. Ollama's native API lives at the root (`/api/*`),
 * so a trailing `/v1` is removed for that provider only. OpenAI-compatible
 * endpoints always keep exactly one `/v1` segment.
 */
function normalizeBaseUrl(provider, raw) {
  let base = String(raw == null ? '' : raw).trim();
  if (!base) return '';
  if (!/^https?:\/\//i.test(base)) base = `http://${base}`;
  base = base.replace(/\/+$/, '').replace(/\/api$/i, '');
  if (provider === 'ollama') {
    base = base.replace(/\/v1$/i, '');
    return base;
  }
  if (provider === 'openai-compatible') {
    if (/\/v\d+$/i.test(base)) return base;
    return `${base}/v1`;
  }
  return base;
}

function endpointFor(cfg) {
  const base = normalizeBaseUrl(cfg.provider, cfg.baseUrl);
  if (!base) throw new AIError('NOT_CONFIGURED', 'Set the AI base URL in Settings.');
  if (cfg.provider === 'ollama') return { base, url: `${base}/api/chat`, kind: 'ollama' };
  return { base, url: `${base}/chat/completions`, kind: 'openai' };
}

function classifyFetchError(err, url) {
  const cause = err && err.cause && err.cause.code ? String(err.cause.code) : '';
  const message = String((err && err.message) || '');
  if (err && err.name === 'TimeoutError') {
    return new AIError('AI_TIMEOUT', `The AI provider at ${url} did not answer in time. Try a smaller model, a shorter lesson, or a larger timeout in Settings.`);
  }
  if (err && err.name === 'AbortError') return new AIError('CANCELLED', 'Generation cancelled.');
  if (cause === 'ECONNREFUSED' || /ECONNREFUSED/.test(message)) {
    return new AIError('AI_UNREACHABLE', `Nothing is listening at ${url}. Start the AI service, or check the base URL in Settings.`);
  }
  if (cause === 'ENOTFOUND' || /ENOTFOUND|getaddrinfo/.test(message)) {
    return new AIError('AI_UNREACHABLE', `The AI host in ${url} could not be found. Check the base URL.`);
  }
  if (cause === 'ECONNRESET' || /ECONNRESET|socket hang up/i.test(message)) {
    return new AIError('AI_UNREACHABLE', `The connection to ${url} was reset. Check the provider and try again.`);
  }
  return new AIError('AI_UNREACHABLE', `Could not reach the AI endpoint at ${url}.`);
}

function httpError(status, body, cfg, url) {
  const text = String(body || '');
  if (status === 401 || status === 403) {
    return new AIError('AI_UNREACHABLE', cfg.provider === 'ollama'
      ? `Ollama refused the request (HTTP ${status}). Check that ${url} is an Ollama server.`
      : `The AI provider rejected the API key (HTTP ${status}).`);
  }
  if (status === 404) {
    if (cfg.provider === 'ollama' && /model/i.test(text)) {
      return new AIError('MODEL_MISSING', `The model "${cfg.model}" is not installed in Ollama. Run: ollama pull ${cfg.model}`);
    }
    if (cfg.provider === 'ollama') {
      return new AIError('AI_UNREACHABLE', `Ollama did not find ${url}. Check that the base URL points to the Ollama root, for example ${OLLAMA_DEFAULT}.`);
    }
    return new AIError('AI_UNREACHABLE', `The endpoint ${url} returned 404. Check the base URL and model name.`);
  }
  if (status === 429) return new AIError('RATE_LIMITED', 'The AI provider is rate limiting requests. Wait, then retry.');
  if (status >= 500) return new AIError('AI_UNREACHABLE', `The AI provider failed with HTTP ${status}. Check its logs, then retry.`);
  if (cfg.provider === 'ollama' && /model/i.test(text) && /not found|missing/i.test(text)) {
    return new AIError('MODEL_MISSING', `The model "${cfg.model}" is not installed in Ollama. Run: ollama pull ${cfg.model}`);
  }
  return new AIError('AI_UNREACHABLE', `The AI provider returned HTTP ${status}.`);
}

async function chat(db, messages, { temperature = 0.2, timeoutMs, signal } = {}) {
  const cfg = getConfig(db);
  if (cfg.provider === 'none') throw new AIError('NOT_CONFIGURED', 'No AI provider is configured. Open Settings to add one.');
  if (!cfg.model) throw new AIError('NOT_CONFIGURED', 'No model is selected. Open Settings and choose an installed model.');
  const { url, kind } = endpointFor(cfg);
  const budget = clampTimeout(timeoutMs == null ? cfg.timeoutMs : timeoutMs);
  const body =
    kind === 'ollama'
      ? { model: cfg.model, messages, stream: false, format: 'json', options: { temperature } }
      : {
          model: cfg.model,
          messages,
          temperature,
          response_format: { type: 'json_object' },
        };
  const headers = { 'content-type': 'application/json' };
  if (cfg.apiKey) headers.authorization = `Bearer ${cfg.apiKey}`;

  const timeoutSignal = AbortSignal.timeout(budget);
  const combined = signal ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal;
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: combined });
  } catch (err) {
    if (signal && signal.aborted) throw new AIError('CANCELLED', 'Generation cancelled.');
    log.error('ai request failed', { url, error: String(err), timeoutMs: budget });
    throw classifyFetchError(err, url);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    log.error('ai http error', { status: res.status, body: text.slice(0, 500), provider: cfg.provider });
    throw httpError(res.status, text, cfg, url);
  }
  const data = await res.json().catch(() => null);
  const content =
    kind === 'ollama'
      ? data?.message?.content
      : data?.choices?.[0]?.message?.content;
  if (!content) throw new AIError('AI_INVALID_JSON', 'The AI provider returned an empty response.');
  return String(content);
}

function extractJson(text) {
  let s = String(text).trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first !== -1 && last > first) s = s.slice(first, last + 1);
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/**
 * Calls the model and validates. On a schema failure it makes one repair call
 * that includes the exact error, then fails with AI_SCHEMA_VIOLATION.
 */
async function completeJson(db, { system, user, validate, temperature, timeoutMs, signal }) {
  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  const first = await chat(db, messages, { temperature, timeoutMs, signal });
  const parsed = extractJson(first);
  const check = parsed ? validate(parsed) : { ok: false, errors: ['The response was not valid JSON.'] };
  if (check.ok) return check.value;

  const repair = await chat(
    db,
    [
      ...messages,
      { role: 'assistant', content: first.slice(0, 12000) },
      {
        role: 'user',
        content: `That response failed validation:\n- ${check.errors.slice(0, 6).join('\n- ')}\nReturn corrected JSON only, matching the schema exactly.`,
      },
    ],
    { temperature: 0, timeoutMs, signal },
  );
  const repaired = extractJson(repair);
  const second = repaired ? validate(repaired) : { ok: false, errors: ['The repair response was not valid JSON.'] };
  if (second.ok) return second.value;
  throw new AIError('AI_SCHEMA_VIOLATION', `The AI response did not match the schema: ${second.errors.slice(0, 3).join('; ')}`);
}

async function testConnection(db) {
  await chat(db, [
    { role: 'system', content: 'Reply with the single JSON object {"ok":true}.' },
    { role: 'user', content: 'Connection test.' },
  ], { timeoutMs: 30000, temperature: 0 });
  return { ok: true };
}

/** Native Ollama GET, already independent of the OpenAI-compatible path. */
async function ollamaRequest(db, pathname, init = {}, timeoutMs = 12000, baseUrlOverride) {
  const cfg = getConfig(db);
  if (cfg.provider !== 'ollama' && !baseUrlOverride) {
    throw new AIError('NOT_CONFIGURED', 'Choose Ollama as the provider, or type its base URL in Settings.');
  }
  const base = normalizeBaseUrl('ollama', baseUrlOverride || cfg.baseUrl || OLLAMA_DEFAULT);
  if (!base) throw new AIError('NOT_CONFIGURED', 'Set the Ollama base URL in Settings.');
  const url = `${base}${pathname}`;
  let res;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    log.error('ollama request failed', { url, error: String(err) });
    throw classifyFetchError(err, url);
  }
  return { res, url, base };
}

/** Installed model tags from the native /api/tags endpoint. */
async function listModels(db, { baseUrl } = {}) {
  const { res, url, base } = await ollamaRequest(db, '/api/tags', {}, 12000, baseUrl);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw httpError(res.status, text, getConfig(db), url);
  }
  const data = await res.json().catch(() => null);
  const models = Array.isArray(data?.models) ? data.models : [];
  return {
    baseUrl: base,
    models: models.map((model) => ({
      name: String(model.name || model.model || ''),
      size: Number(model.size) || 0,
      modifiedAt: model.modified_at || '',
      family: model.details?.family || '',
      parameters: model.details?.parameter_size || '',
    })).filter((model) => model.name),
  };
}

/** Confirms one exact tag with the native /api/show endpoint. */
async function validateModel(db, model, { baseUrl } = {}) {
  const tag = String(model || '').trim();
  if (!tag) throw new AIError('MODEL_MISSING', 'Choose a model tag first, for example qwen3:4b.');
  const { res, url, base } = await ollamaRequest(
    db,
    '/api/show',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: tag }),
    },
    12000,
    baseUrl,
  );
  if (res.ok) return { ok: true, model: tag, baseUrl: base };
  const text = await res.text().catch(() => '');
  if (res.status === 404) {
    throw new AIError('MODEL_MISSING', `Ollama does not have "${tag}". Run: ollama pull ${tag}`);
  }
  throw httpError(res.status, text, getConfig(db), url);
}

/* ------------------------------- schemas -------------------------------- */

/**
 * Resolve one proposed lesson to seconds. Cue indexes are the primary form:
 * both are inclusive line numbers from the numbered transcript. Legacy
 * startSeconds/endSeconds are still accepted when both cue fields are absent.
 */
function resolveLessonRange(l, cues) {
  const startCue = Number(l.startCue);
  const endCue = Number(l.endCue);
  const usesCues = l.startCue != null || l.endCue != null;
  if (usesCues) {
    if (!Number.isInteger(startCue) || !Number.isInteger(endCue)) {
      return { error: 'needs integer startCue and endCue line numbers' };
    }
    if (startCue < 0 || endCue < startCue || endCue >= cues.length) {
      return { error: `cue range ${startCue}-${endCue} is outside the supplied transcript (0-${cues.length - 1})` };
    }
    const start = Math.round(Number(cues[startCue].start));
    const end = Math.round(Number(cues[endCue].end));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      return { error: 'resolved cue range has no duration' };
    }
    return { startSeconds: start, endSeconds: end };
  }
  const start = Number(l.startSeconds);
  const end = Number(l.endSeconds);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return { error: 'needs cue numbers (startCue/endCue) or numeric startSeconds < endSeconds' };
  }
  return { startSeconds: Math.round(start), endSeconds: Math.round(end) };
}

function validateArchitect(obj, cues = []) {
  const errors = [];
  if (!obj || typeof obj !== 'object') return { ok: false, errors: ['Not an object.'] };
  const modules = Array.isArray(obj.modules) ? obj.modules : [];
  if (!modules.length) return { ok: false, errors: ['modules must be a non-empty array.'] };
  const lessons = [];
  for (const [mi, mod] of modules.entries()) {
    if (!mod || typeof mod.title !== 'string' || !mod.title.trim()) errors.push(`modules[${mi}].title is required.`);
    if (!Array.isArray(mod.lessons) || !mod.lessons.length) {
      errors.push(`modules[${mi}].lessons must be a non-empty array.`);
      continue;
    }
    for (const [li, l] of mod.lessons.entries()) {
      const path = `modules[${mi}].lessons[${li}]`;
      if (!l || typeof l !== 'object') {
        errors.push(`${path} is not an object.`);
        continue;
      }
      if (typeof l.title !== 'string' || !l.title.trim()) errors.push(`${path}.title is required.`);
      if (typeof l.summary !== 'string' || l.summary.trim().split(/\s+/).length < 3) {
        errors.push(`${path}.summary must be a one-sentence objective.`);
      }
      const range = resolveLessonRange(l, cues);
      if (range.error) {
        errors.push(`${path} ${range.error}.`);
        continue;
      }
      lessons.push({
        title: String(l.title || '').trim(),
        summary: cleanSummary(String(l.summary || '').trim()),
        startSeconds: range.startSeconds,
        endSeconds: range.endSeconds,
        moduleTitle: String(mod.title || '').trim(),
      });
    }
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { modules, lessons } };
}

function validateLessonNotes(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object') return { ok: false, errors: ['Not an object.'] };
  if (typeof obj.notesMd !== 'string' || obj.notesMd.trim().length < 40) errors.push('notesMd must be markdown of at least a paragraph.');
  if (typeof obj.revisionMd !== 'string') errors.push('revisionMd must be a string (may be empty).');
  const concepts = Array.isArray(obj.concepts)
    ? obj.concepts
        .map((c) => ({ tag: String(c?.tag || '').trim(), timestampSeconds: Number(c?.timestampSeconds) }))
        .filter((c) => c.tag)
    : [];
  if (!concepts.length) errors.push('concepts must contain at least one {tag, timestampSeconds}.');
  for (const t of ['takeaways', 'examples', 'formulas']) {
    if (obj[t] != null && !Array.isArray(obj[t])) errors.push(`${t} must be an array of strings.`);
  }
  const faq = Array.isArray(obj.faq)
    ? obj.faq.filter((f) => f && typeof f.q === 'string' && typeof f.a === 'string').map((f) => ({ q: f.q.trim(), a: f.a.trim() }))
    : [];
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      notesMd: obj.notesMd,
      revisionMd: obj.revisionMd || '',
      concepts,
      takeaways: (obj.takeaways || []).map(String),
      examples: (obj.examples || []).map(String),
      formulas: (obj.formulas || []).map(String),
      faq,
    },
  };
}

/* --------------------------- course naming (B) ------------------------- */

const SNIPPET_NAME_RE = /^(hello|hi|hey|welcome|namaste|good (morning|afternoon|evening)|toh|aaj|this video|in this video|let'?s (start|begin|see))\b/i;

function capField(v, max) {
  return String(v == null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, max);
}

/**
 * Validates the structured course-naming response. Rejects greeting/snippet
 * names and demands a real subject. No language gate: Hindi, Hinglish and
 * English names are all accepted.
 */
function validateCourseNaming(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object') return { ok: false, errors: ['Not an object.'] };
  const courseName = capField(obj.course_name ?? obj.courseName, 120);
  const mainSubject = capField(obj.main_subject ?? obj.mainSubject, 120);
  const courseCategory = capField(obj.course_category ?? obj.courseCategory, 80);
  const difficultyLevel = capField(obj.difficulty_level ?? obj.difficultyLevel ?? obj.difficulty, 40);
  const learningOutcome = capField(obj.learning_outcome ?? obj.learningOutcome, 300);
  if (!courseName) errors.push('course_name is required.');
  if (!mainSubject) errors.push('main_subject is required.');
  if (!learningOutcome) errors.push('learning_outcome is required.');
  if (SNIPPET_NAME_RE.test(courseName)) errors.push('course_name must name the subject, not a greeting or transcript snippet.');
  if (SNIPPET_NAME_RE.test(mainSubject)) errors.push('main_subject must name the subject, not a greeting or transcript snippet.');
  if (/^(part|lesson|chapter)\s*\d+/i.test(courseName)) errors.push('course_name must not be a part number.');
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      courseName,
      mainSubject,
      courseCategory: courseCategory || 'General',
      difficultyLevel: difficultyLevel || 'Beginner',
      learningOutcome,
    },
  };
}

function courseNamingPrompt({ title, description, chapters, lessonTitles, concepts, transcriptSample } = {}) {
  const chapterBlock = (chapters || []).map((c) => (typeof c === 'string' ? c : c?.title || '')).filter(Boolean).join(', ');
  const conceptBlock = (concepts || []).map((c) => (typeof c === 'string' ? c : c?.tag || '')).filter(Boolean).join(', ');
  return {
    system: [
      'You name a course from the material of one or more instructional videos.',
      'Name the actual educational subject the learner studies. The video title may mislead; judge by the description, chapter titles, concepts and transcript content.',
      'Never name the course after the first transcript sentence, a greeting, a random snippet, or a part number.',
      'Write in the language of the material: English, Hindi (Devanagari) or Hinglish (Roman Hindi mixed with English) are all acceptable.',
      JSON_RULES,
      'Schema: {"course_name":string,"main_subject":string,"course_category":string,"difficulty_level":string,"learning_outcome":string}.',
    ].join(' '),
    user: [
      `Video title (may mislead): ${title || ''}`,
      `Description: ${String(description || '').slice(0, 2000)}`,
      `Chapter titles: ${chapterBlock || 'none'}`,
      `Lesson titles: ${(lessonTitles || []).join(', ') || 'none'}`,
      `Key concepts: ${conceptBlock || 'none'}`,
      '',
      'Transcript sample (context only, never copy its opening words as the name):',
      String(transcriptSample || '').slice(0, 4000) || '(no transcript available)',
      '',
      'Reply with the course_name and the other schema fields only.',
    ].join('\n'),
  };
}

function validateQuiz(obj, chapter) {
  const errors = [];
  const list = Array.isArray(obj?.questions) ? obj.questions : [];
  if (!list.length) return { ok: false, errors: ['questions must be a non-empty array.'] };
  // Quality gate (see question-quality.js): no admin/logistics questions, and
  // when the caller knows the chapter, the timestamp and the evidence must
  // belong to that chapter. `chapter` is optional for back-compat callers
  // (placement), but the non-academic rejection always applies.
  const { isNonAcademicQuestion, hasEvidence } = require('./question-quality');
  const questions = [];
  for (const [i, q] of list.entries()) {
    const path = `questions[${i}]`;
    const type = String(q?.type || '');
    if (!['mcq', 'tf', 'multi', 'short'].includes(type)) {
      errors.push(`${path}.type must be mcq, tf, multi or short.`);
      continue;
    }
    if (typeof q.prompt !== 'string' || q.prompt.trim().length < 8) errors.push(`${path}.prompt is too short.`);
    if (typeof q.explanation !== 'string' || q.explanation.trim().length < 8) errors.push(`${path}.explanation is required.`);
    if (!Number.isFinite(Number(q.timestampSeconds))) errors.push(`${path}.timestampSeconds is required.`);
    if (!q.conceptTag) errors.push(`${path}.conceptTag is required.`);
    let options = [];
    let correct = q.correct;
    if (type === 'mcq' || type === 'multi') {
      options = Array.isArray(q.options) ? q.options.map(String) : [];
      if (options.length < 2) errors.push(`${path}.options needs at least two choices.`);
      const picks = Array.isArray(q.correct) ? q.correct.map(Number) : [Number(q.correct)];
      if (type === 'multi' && picks.length < 2) errors.push(`${path} multi-select needs at least two correct indexes.`);
      if (picks.some((p) => !Number.isInteger(p) || p < 0 || p >= options.length)) errors.push(`${path}.correct indexes are out of range.`);
      correct = type === 'mcq' ? picks[0] : picks;
    } else if (type === 'tf') {
      correct = q.correct === true || q.correct === 'true' || q.correct === 1 || q.correct === '1';
      options = ['True', 'False'];
    } else {
      correct = Array.isArray(q.correct) ? q.correct.map(String) : [String(q.correct ?? '')].filter(Boolean);
      if (!correct.length) errors.push(`${path}.correct answer text is required.`);
    }
    questions.push({
      type,
      prompt: String(q.prompt).trim(),
      options,
      correct,
      explanation: String(q.explanation).trim(),
      conceptTag: String(q.conceptTag).trim(),
      timestampSeconds: Math.round(Number(q.timestampSeconds)),
    });
    if (errors.length) continue;
    if (isNonAcademicQuestion(q)) {
      errors.push(`${path} is a non-academic logistics question (announcement, schedule, apology, promo or platform name); only questions about taught academic content are allowed.`);
      continue;
    }
    if (chapter && Number.isFinite(chapter.start) && Number.isFinite(chapter.end)) {
      const ts = Math.round(Number(q.timestampSeconds));
      if (ts < chapter.start || ts >= chapter.end) {
        errors.push(`${path}.timestampSeconds ${ts} is outside the chapter range [${chapter.start}, ${chapter.end}).`);
        continue;
      }
      if (chapter.transcript) {
        const evidence = hasEvidence(String(q.explanation || ''), String(chapter.transcript));
        if (!evidence.ok) {
          errors.push(`${path} has no supporting evidence in this chapter transcript (only ${evidence.shared} shared content words); questions must be supported by the selected chapter.`);
          continue;
        }
      }
    }
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { questions } };
}

/* ------------------------------- prompts -------------------------------- */

const JSON_RULES = 'Return one JSON object only. No markdown fences, no commentary. Every field in the schema is required.';

function topicBoundariesPrompt({ title, chunkStart, chunkEnd, cues }) {
  const transcript = cues && cues.length
    ? cues.map((c, i) => `${i}\t${Math.round(c.start)}\t${c.text}`).join('\n')
    : '';
  return {
    system: [
      'You detect topic boundaries inside a transcript chunk of a longer instructional video.',
      'Return the cue line numbers where a new educational topic begins.',
      'A boundary is a point where the speaker starts a clearly different subject, not a minor subtopic shift.',
      'Do not create boundaries more often than every 3 minutes. Do not create more than 8 boundaries per chunk.',
      'Each boundary needs a concise topic title (2-6 words) naming what is taught from that point.',
      'Titles must reflect the actual educational content, not greetings or announcements.',
      'Support Hindi, English and Hinglish titles.',
      JSON_RULES,
      'Schema: {"boundaries":[{"cue":number,"title":string}]}.',
    ].join(' '),
    user: [
      `Video: ${title}`,
      `Chunk time range: ${chunkStart}-${chunkEnd} seconds`,
      '',
      transcript
        ? `Transcript lines are "<cue>\\t<seconds>\\t<text>". Return cue numbers, not seconds.\n${transcript}`
        : 'No transcript available for this chunk.',
    ].join('\n'),
  };
}

function validateTopicBoundaries(obj, cues = []) {
  const errors = [];
  if (!obj || typeof obj !== 'object') return { ok: false, errors: ['Not an object.'] };
  const list = Array.isArray(obj.boundaries) ? obj.boundaries : [];
  const boundaries = [];
  for (const [i, b] of list.entries()) {
    const cue = Number(b?.cue);
    if (!Number.isInteger(cue) || cue < 0 || cue >= cues.length) {
      errors.push(`boundaries[${i}].cue is out of range.`);
      continue;
    }
    const title = String(b?.title || '').trim();
    if (!title) errors.push(`boundaries[${i}].title is required.`);
    boundaries.push({ cue, title, seconds: Math.round(Number(cues[cue].start)) });
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { boundaries } };
}

function architectPrompt({ title, duration, cues, chapters }) {
  // Cue indexes, not clock times: the model can copy a line number exactly and
  // cannot invent a timestamp. Seconds are derived after validation.
  const transcript = cues && cues.length
    ? cues.map((c, i) => `${i}\t${Math.round(c.start)}\t${c.text}`).join('\n')
    : '';
  const hint = chapters && chapters.length
    ? chapters.map((c) => `${c.seconds}\t${c.title}`).join('\n')
    : 'none';
  return {
    system: [
      'You are a curriculum architect. You split one long instructional video into coherent lessons.',
      'A lesson is a time range inside the video, never a separate file. Lessons must cover the entire video.',
      'Target 8-18 minutes per lesson. Stay between 3 and 30 minutes unless the whole video is shorter.',
      'Aim for 10-24 lessons for a multi-hour video; fewer for short videos. Never emit more than 60.',
      'Boundaries must fall on transcript cue line numbers and should not cut a sentence in half.',
      'startCue and endCue are the first column of the numbered transcript, inclusive. Never write clock times.',
      'Titles name what is taught, not the video chapter label verbatim if the chapter is vague.',
      'Each summary is ONE sentence starting with a capability verb (Learn, Understand, Build, Analyze, Configure, etc.), describing a capability the learner gains. Never start with a noun or "This".',
      'Lesson summaries must not use the word "chapter".',
      JSON_RULES,
      'Schema: {"modules":[{"title":string,"lessons":[{"title":string,"summary":string,"startCue":number,"endCue":number}]}]}.',
      'Group lessons into 2-6 modules.',
    ].join(' '),
    user: [
      `Video: ${title}`,
      `Duration: ${duration} seconds`,
      '',
      'Chapters from the description (hints, may be absent or wrong):',
      hint,
      '',
      transcript
        ? `Transcript lines are "<cue>\\t<seconds>\\t<text>". Return cue numbers, not seconds.\n${transcript}`
        : 'No transcript is available. Use the chapters above and cover the full duration with startSeconds/endSeconds.',
    ].join('\n'),
  };
}

function lessonPrompt({ title, summary, start, end, transcript, courseTitle }) {
  return {
    system: [
      'You write short study notes for ONE chapter of a course, using ONLY the supplied transcript slice for that chapter.',
      'Use only facts present in the supplied transcript slice. Never invent APIs, numbers or names. Never use content from another chapter.',
      'notesMd is a self-contained article in markdown: an intro paragraph about what THIS chapter teaches, explanatory sections with `##` headings,',
      'and a short worked example when the transcript has one. No timestamps inside headings.',
      'Do not invent sections the chapter does not support. If a topic is only mentioned or previewed, say so briefly instead of explaining it in detail.',
      'revisionMd is a compact 5-8 bullet recap.',
      'concepts are 3-8 short tags with a timestamp inside the chapter where each is taught. Every concept timestamp must lie inside the chapter range.',
      'takeaways: 2-5 strings. examples: 0-3 strings. formulas: 0-3 strings (LaTeX or plain).',
      'faq: 2-4 {q,a} pairs a learner would actually ask.',
      ...(transcript ? [] : ['NOT TRANSCRIPT-DERIVED — description only. Do not claim the speaker said anything.']),
      JSON_RULES,
      'Schema: {"notesMd":string,"revisionMd":string,"concepts":[{"tag":string,"timestampSeconds":number}],"takeaways":[string],"examples":[string],"formulas":[string],"faq":[{"q":string,"a":string}]}.',
    ].join(' '),
    user: [
      `Course: ${courseTitle}`,
      `Lesson: ${title}`,
      `Objective: ${summary}`,
      `Time range: ${formatClock(start)} to ${formatClock(end)} (${start}-${end} seconds). All timestamps must lie inside this range.`,
      '',
      'Transcript slice:',
      transcript || '(none provided — write only from the objective and state that in the first line)',
    ].join('\n'),
  };
}

function quizPrompt({ title, start, end, transcript, concepts, count = 4, avoid = [] }) {
  const avoidBlock = Array.isArray(avoid) && avoid.length
    ? ['Already asked — do NOT ask these again, not even with different wording:', ...avoid.map((p) => `- ${p}`)].join('\n')
    : '';
  return {
    system: [
      'You write a short quiz for one lesson.',
      `Write exactly ${count} questions that test ${count} different facts stated in the transcript slice.`,
      'Never repeat a fact. No two questions may share a prompt, a concept and a timestamp, or ask the same thing with different words.',
      'Spread the questions across the lesson: use a different transcript moment for each question.',
      'Mix mcq, tf and short; use multi only when two options are genuinely required together. Do not make every question true/false.',
      'explanations say why the answer is right AND cite the timestamp where it is taught.',
      'timestampSeconds must lie inside the lesson range. conceptTag must match one supplied concept.',
      'For mcq/multi, correct is a zero-based option index (or an array of indexes for multi).',
      'For tf, correct is a boolean. For short, correct is an array of acceptable answer strings.',
      'Do not include the answer index inside the prompt.',
      avoidBlock,
      JSON_RULES,
      'Schema: {"questions":[{"type":"mcq"|"tf"|"multi"|"short","prompt":string,"options":string[],"correct":number|number[]|boolean|string[],"explanation":string,"conceptTag":string,"timestampSeconds":number}]}.',
    ].filter(Boolean).join(' '),
    user: [
      `Lesson: ${title}`,
      `Range: ${start}-${end} seconds`,
      `Concepts: ${(concepts || []).join(', ') || 'infer from the transcript'}`,
      '',
      'Transcript slice:',
      transcript || '(none)',
    ].join('\n'),
  };
}

function placementPrompt({ courseTitle, concepts, transcriptSamples }) {
  return {
    system: [
      'You write a placement test that decides which lessons a learner can skip.',
      'Write 8-12 questions spread across the supplied concepts. Same schema as a quiz.',
      'Questions must be answerable without watching, and each explanation must state the fact.',
      JSON_RULES,
      'Schema: {"questions":[{"type":"mcq"|"tf"|"multi"|"short","prompt":string,"options":string[],"correct":number|number[]|boolean|string[],"explanation":string,"conceptTag":string,"timestampSeconds":number}]}.',
    ].join(' '),
    user: [
      `Course: ${courseTitle}`,
      `Concepts: ${(concepts || []).join(', ')}`,
      '',
      'Sample material:',
      (transcriptSamples || []).join('\n---\n').slice(0, 60000),
    ].join('\n'),
  };
}

function validateChapterSummary(obj) {
  const errors = [];
  const text = String(obj?.summaryMd || '').trim();
  if (text.length < 20) errors.push('summaryMd is too short.');
  const concepts = Array.isArray(obj?.concepts) ? obj.concepts.map(String) : [];
  const keyFacts = Array.isArray(obj?.keyFacts) ? obj.keyFacts.map(String) : [];
  const definitions = Array.isArray(obj?.definitions) ? obj.definitions.map((d) => ({ term: String(d?.term || '').trim(), definition: String(d?.definition || '').trim() })) : [];
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { summaryMd: text, concepts, keyFacts, definitions } };
}

function validateChapterFlashcards(obj) {
  const errors = [];
  const list = Array.isArray(obj?.cards) ? obj.cards : [];
  if (!list.length) return { ok: false, errors: ['cards must be a non-empty array.'] };
  const cards = [];
  for (const [i, c] of list.entries()) {
    const path = `cards[${i}]`;
    const q = String(c?.question || '').trim();
    const a = String(c?.answer || '').trim();
    if (q.length < 6) errors.push(`${path}.question is too short.`);
    if (a.length < 2) errors.push(`${path}.answer is required.`);
    let ts = Number(c?.timestampSeconds);
    if (!Number.isFinite(ts)) { errors.push(`${path}.timestampSeconds is required.`); ts = 0; }
    cards.push({
      question: q,
      answer: a,
      conceptTag: String(c?.conceptTag || '').trim(),
      timestampSeconds: Math.round(ts),
    });
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { cards } };
}

function summaryPrompt({ title, start, end, transcript }) {
  return {
    system: [
      'You write a concise academic summary for ONE chapter of a course, using ONLY the supplied transcript slice.',
      'Include major concepts, definitions, chronology, important personalities, causes and effects, examples, and key facts that are actually taught.',
      'Exclude announcements, promotions, unrelated personal conversation, and material merely previewed or promised for later.',
      'Distinguish material actually taught from material briefly mentioned.',
      'Preserve source timestamps where available.',
      JSON_RULES,
      'Schema: {"summaryMd":string,"concepts":[string],"keyFacts":[string],"definitions":[{"term":string,"definition":string}]}.',
    ].join(' '),
    user: [
      `Lesson: ${title}`,
      `Time range: ${start}-${end} seconds. All timestamps must lie inside this range.`,
      '',
      'Transcript slice:',
      transcript || '(none provided)',
    ].join('\n'),
  };
}

function flashcardsPrompt({ title, start, end, transcript }) {
  return {
    system: [
      'You write study flashcards for ONE chapter, using ONLY the supplied transcript slice.',
      'Each card has a question and a concise answer. Prioritise academic concepts, definitions, chronology, comparisons, causes and effects, important facts.',
      'Exclude incidental administrative information and promotional content.',
      'timestampSeconds must lie inside the chapter range.',
      JSON_RULES,
      'Schema: {"cards":[{"question":string,"answer":string,"conceptTag":string,"timestampSeconds":number}]}.',
    ].join(' '),
    user: [
      `Lesson: ${title}`,
      `Time range: ${start}-${end} seconds.`,
      '',
      'Transcript slice:',
      transcript || '(none provided)',
    ].join('\n'),
  };
}

function revisePrompt({ courseTitle, notes, question }) {
  return {
    system: [
      'You answer a learner question using only the supplied course notes.',
      'If the notes do not contain the answer, say so plainly and suggest which lesson to review.',
      'Cite the lesson titles you used.',
      JSON_RULES,
      'Schema: {"answerMd":string,"citedLessonTitles":string[]}.',
    ].join(' '),
    user: [courseTitle, '', notes.slice(0, 80000), '', `Question: ${question}`].join('\n'),
  };
}

module.exports = {
  AIError,
  getConfig,
  publicConfig,
  setConfig,
  normalizeBaseUrl,
  chat,
  completeJson,
  testConnection,
  listModels,
  validateModel,
  clampTimeout,
  extractJson,
  validateArchitect,
  validateLessonNotes,
  validateQuiz,
  validateCourseNaming,
  courseNamingPrompt,
  architectPrompt,
  topicBoundariesPrompt,
  validateTopicBoundaries,
  lessonPrompt,
  quizPrompt,
  placementPrompt,
  revisePrompt,
  summaryPrompt,
  flashcardsPrompt,
  validateChapterSummary,
  validateChapterFlashcards,
};
