'use strict';
/**
 * IPC surface. Every handler returns Result<T> — {ok:true,data} or
 * {ok:false,error:{code,message}} — so the renderer never has to parse an
 * Electron stack trace.
 */

const fs = require('node:fs');
const path = require('node:path');
const repo = require('./lib/repo');
const youtube = require('./lib/youtube');
const ai = require('./lib/ai');
const build = require('./lib/build');
const exportsLib = require('./lib/exports');
const quizDedup = require('./lib/quiz-dedup');
const { parseTranscriptText, synthesiseCues } = require('./lib/transcripts');
const { gradeQuestion, scoreAttempt, packDays, evaluatePlacement, dateForDay, localDateKey } = require('./lib/grading');
const { sliceCues, sliceText } = require('./lib/segment');
const { readTail } = require('./lib/log');

function ok(data) {
  return { ok: true, data };
}

function err(code, message, detail) {
  return { ok: false, error: { code, message: String(message || 'Something went wrong.'), ...(detail ? { detail } : {}) } };
}

function registerIpc({ ipcMain, db, paths, app, dialog, shell, getWindow, emit, getEmbedOrigin }) {
  // One active generation per kind and lesson. Cancellation is an
  // AbortController that reaches fetch inside ai.chat.
  const running = new Map();
  const keyFor = (kind, lessonId) => `${kind}:${lessonId}`;

  const handle = (channel, fn) => {
    ipcMain.handle(channel, async (_event, payload) => {
      try {
        return ok(await fn(payload || {}));
      } catch (error) {
        const code = error && error.code ? error.code : 'DB_ERROR';
        return err(code, error && error.message ? error.message : String(error));
      }
    });
  };

  const win = () => (typeof getWindow === 'function' ? getWindow() : null);

  async function saveDialog(defaultName, filters) {
    const result = await dialog.showSaveDialog(win() || undefined, {
      defaultPath: path.join(paths.exports, defaultName),
      filters,
    });
    if (result.canceled || !result.filePath) return null;
    return result.filePath;
  }

  async function openDialog(filters) {
    const result = await dialog.showOpenDialog(win() || undefined, { properties: ['openFile'], filters });
    if (result.canceled || !result.filePaths.length) return null;
    return result.filePaths[0];
  }

  /* ---------------------------------- app --------------------------------- */

  handle('app:info', () => ({
    name: 'Studyforge',
    version: app.getVersion(),
    dataRoot: paths.root,
    dbPath: paths.db,
    logFile: paths.logFile,
    platform: process.platform,
    isDesktop: true,
    embedOrigin: typeof getEmbedOrigin === 'function' ? getEmbedOrigin() : null,
    firstRun: db.isEmpty(),
  }));

  handle('app:openExternal', ({ url }) => {
    let parsed;
    try {
      parsed = new URL(String(url));
    } catch {
      throw Object.assign(new Error('That link is not valid.'), { code: 'INVALID_URL' });
    }
    const host = parsed.hostname.replace(/^www\./, '');
    if (parsed.protocol !== 'https:' || !['youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)) {
      throw Object.assign(new Error('Only YouTube links can be opened externally.'), { code: 'INVALID_URL' });
    }
    return shell.openExternal(parsed.toString()).then(() => ({ opened: true }));
  });

  handle('app:openDataDir', () => shell.openPath(paths.root).then(() => ({ opened: true })));

  /* -------------------------------- settings ------------------------------ */

  handle('settings:get', () => {
    const theme = db.get("SELECT value FROM settings WHERE key = 'ui.theme'");
    const minutes = db.get("SELECT value FROM settings WHERE key = 'defaults.minutesPerDay'");
    return {
      ai: ai.publicConfig(db),
      theme: theme ? theme.value : 'system',
      defaultMinutesPerDay: minutes ? Number(minutes.value) || 30 : 30,
      dataRoot: paths.root,
      logFile: paths.logFile,
      firstRun: db.isEmpty(),
    };
  });

  handle('settings:setAI', (patch) => ai.setConfig(db, patch));

  handle('settings:set', ({ key, value }) => {
    if (!['ui.theme', 'defaults.minutesPerDay'].includes(key)) {
      throw Object.assign(new Error('That setting cannot be changed here.'), { code: 'INVALID_URL' });
    }
    db.run(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      key,
      String(value),
      repo.now(),
    );
    return { key, value };
  });

  handle('settings:logs', () => readTail(paths.logFile, 400));

  handle('ai:test', () => ai.testConnection(db));
  handle('ai:models', ({ baseUrl }) => ai.listModels(db, { baseUrl }));
  handle('ai:validateModel', ({ model, baseUrl }) => ai.validateModel(db, model, { baseUrl }));

  handle('generation:cancel', ({ kind, lessonId }) => {
    const controller = running.get(keyFor(kind, lessonId));
    if (!controller) return { cancelled: false };
    controller.abort();
    return { cancelled: true };
  });

  /* --------------------------------- source ------------------------------- */

  handle('source:inspect', async ({ url }) => youtube.inspect(url));

  /* -------------------------------- courses ------------------------------- */

  handle('courses:list', () => repo.listCourses(db));

  handle('courses:get', ({ id }) => {
    const course = repo.getCourse(db, id);
    if (!course) throw Object.assign(new Error('Course not found.'), { code: 'DB_ERROR' });
    repo.touchCourse(db, id);
    course.job = build.jobForCourse(db, id);
    course.placement = repo.latestPlacementResult(db, id);
    course.conceptAccuracy = repo.conceptAccuracy(db, id);
    return course;
  });

  handle('courses:createFromSource', async ({ url, minutesPerDay, generateNotes }) => {
    const inspection = await youtube.inspect(url);
    const isPlaylist = inspection.kind === 'playlist';
    const course = repo.createCourse(db, {
      title: isPlaylist ? inspection.playlist.title : inspection.video.title,
      sourceType: 'youtube',
      sourceKind: isPlaylist ? 'playlist' : 'video',
      sourceUrl: url,
      sourceId: isPlaylist ? inspection.playlist.playlistId : inspection.video.videoId,
      sourceTitle: isPlaylist ? inspection.playlist.title : inspection.video.title,
      thumbnailUrl: isPlaylist ? '' : inspection.video.thumbnail,
      minutesPerDay: Number(minutesPerDay) || 30,
      status: 'draft',
      statusDetail: 'Queued for build',
    });
    const job = build.startBuild(db, course.id, (payload) => emit('build:progress', payload), {
      generateNotes: generateNotes !== false,
    });
    return { courseId: course.id, jobId: job.jobId, inspection };
  });

  handle('courses:update', ({ id, patch }) => repo.updateCourse(db, id, patch || {}));
  handle('courses:delete', ({ id }) => {
    const job = build.jobForCourse(db, id);
    if (job && job.status === 'running') build.cancelBuild(job.id);
    return repo.deleteCourse(db, id);
  });

  /* ------------------------------ transcripts ----------------------------- */

  handle('transcripts:get', ({ videoId }) => repo.getTranscript(db, videoId));

  handle('transcripts:fetch', async ({ videoId }) => {
    const result = await youtube.transcriptFor(videoId);
    if (!result.ok) {
      repo.setVideoTranscript(db, videoId, { error: result.message, path1Outcome: result.outcome || 'error' });
      return { saved: false, reason: result.reason, message: result.message };
    }
    const saved = repo.setVideoTranscript(db, videoId, {
      source: 'timedtext',
      cues: result.cues,
      text: result.cues.map((c) => c.text).join(' '),
      path1Outcome: result.outcome || 'ok',
    });
    return { saved: true, transcript: saved };
  });

  handle('transcripts:importFile', async ({ courseId, videoId }) => {
    const file = await openDialog([{ name: 'Transcripts', extensions: ['srt', 'vtt', 'txt'] }]);
    if (!file) return { cancelled: true };
    const raw = fs.readFileSync(file, 'utf8');
    let cues = parseTranscriptText(raw);
    if (!cues.length) throw Object.assign(new Error('No timed cues were found in that file.'), { code: 'TRANSCRIPT_MISSING' });
    const target = resolveTargetVideo(db, courseId, videoId);
    const duration = target.duration_seconds || 0;
    if (duration && cues[cues.length - 1].end < duration * 0.4) {
      // Untimed prose — spread it across the real duration so it stays playable.
      cues = synthesiseCues(cues.map((c) => c.text).join(' '), duration);
    }
    repo.setVideoTranscript(db, target.id, { source: 'imported', cues, text: cues.map((c) => c.text).join(' ') });
    return { saved: true, videoId: target.id, cueCount: cues.length, source: 'imported' };
  });

  handle('transcripts:paste', ({ courseId, videoId, text }) => {
    if (!String(text || '').trim()) throw Object.assign(new Error('Paste the transcript text first.'), { code: 'TRANSCRIPT_MISSING' });
    const target = resolveTargetVideo(db, courseId, videoId);
    const cues = synthesiseCues(text, target.duration_seconds || 0);
    if (!cues.length) throw Object.assign(new Error('That text produced no transcript cues.'), { code: 'TRANSCRIPT_MISSING' });
    repo.setVideoTranscript(db, target.id, { source: 'pasted', cues, text: cues.map((c) => c.text).join(' ') });
    return { saved: true, videoId: target.id, cueCount: cues.length, source: 'pasted' };
  });

  /* --------------------------------- build -------------------------------- */

  handle('build:start', ({ courseId, allowDescriptionOnly, generateNotes }) => {
    const job = build.startBuild(db, courseId, (payload) => emit('build:progress', payload), {
      allowDescriptionOnly: Boolean(allowDescriptionOnly),
      generateNotes: generateNotes !== false,
    });
    return job;
  });
  handle('build:status', ({ courseId }) => build.jobForCourse(db, courseId));
  handle('build:cancel', ({ jobId }) => build.cancelBuild(jobId));

  /* -------------------------------- lessons ------------------------------- */

  handle('lessons:get', ({ id }) => {
    const lesson = repo.getLesson(db, id);
    if (!lesson) throw Object.assign(new Error('Lesson not found.'), { code: 'DB_ERROR' });
    return lesson;
  });
  handle('lessons:setFlag', ({ id, flag, value }) => repo.setLessonFlag(db, id, flag, value));
  handle('lessons:update', ({ id, patch }) => repo.updateLesson(db, id, patch || {}));
  handle('lessons:regenerateTitle', async ({ id }) => {
    const lesson = repo.getLesson(db, id);
    if (!lesson) throw Object.assign(new Error('Lesson not found.'), { code: 'DB_ERROR' });
    const cfg = ai.getConfig(db);
    if (cfg.provider === 'none' || !cfg.model) throw Object.assign(new Error('No AI provider configured.'), { code: 'NOT_CONFIGURED' });
    const cues = lesson.transcript?.cues || [];
    const slice = sliceCues(cues, lesson.startSeconds, lesson.endSeconds);
    const prompt = {
      system: 'You generate a concise professional chapter title (2-6 words) from a transcript slice. Return JSON: {"title":string}. Support Hindi, English, Hinglish.',
      user: `Transcript:\n${slice.slice(0, 3000)}\n\nReturn a title only.`,
    };
    const result = await ai.completeJson(db, { ...prompt, validate: (obj) => ({ ok: Boolean(obj?.title), value: { title: String(obj?.title || '').trim() }, errors: obj?.title ? [] : ['title required'] }), temperature: 0.3, timeoutMs: cfg.timeoutMs });
    if (result.title) {
      repo.updateLesson(db, id, { title: result.title });
    }
    return repo.getLesson(db, id);
  });

  handle('lessons:generateNotes', async ({ id }) => {
    const lesson = repo.getLesson(db, id);
    if (!lesson) throw Object.assign(new Error('Lesson not found.'), { code: 'DB_ERROR' });
    const key = keyFor('notes', id);
    if (running.has(key)) throw Object.assign(new Error('Notes are already being generated for this lesson.'), { code: 'BUSY' });
    const controller = new AbortController();
    running.set(key, controller);
    const startedAt = Date.now();
    const progress = (state, message) =>
      emit('generation:progress', { kind: 'notes', lessonId: id, state, message, elapsedMs: Date.now() - startedAt });
    try {
      repo.setLessonGeneration(db, id, { status: 'running', error: null });
      progress('preparing', 'Preparing the transcript slice');
      const slice = lesson.transcript ? sliceCues(lesson.transcript.cues, lesson.startSeconds, lesson.endSeconds) : '';
      if (!slice.trim() && !lesson.notesMd) {
        throw Object.assign(new Error('This lesson has no transcript text to write notes from.'), { code: 'TRANSCRIPT_MISSING' });
      }
      const cfg = ai.getConfig(db);
      progress('processing', `Sending ${slice.split(/\s+/).filter(Boolean).length} words to ${cfg.model || 'the model'}`);
      const prompt = ai.lessonPrompt({
        title: lesson.title,
        summary: lesson.summary,
        start: lesson.startSeconds,
        end: lesson.endSeconds,
        transcript: slice,
        courseTitle: lesson.course?.title || 'Course',
      });
      progress('generating', 'Generating the article');
      const content = await ai.completeJson(db, {
        ...prompt,
        validate: ai.validateLessonNotes,
        temperature: 0.3,
        timeoutMs: cfg.timeoutMs,
        signal: controller.signal,
      });
      if (controller.signal.aborted) throw Object.assign(new Error('Generation cancelled.'), { code: 'CANCELLED' });
      progress('validating', 'Checking the article');
      // Reject out-of-range concept timestamps instead of clamping them: a
      // clamped timestamp would silently claim the other chapter taught it.
      const inRange = content.concepts.filter((c) => Number(c.timestampSeconds) >= lesson.startSeconds && Number(c.timestampSeconds) < lesson.endSeconds);
      if (!inRange.length) throw Object.assign(new Error('The concepts returned for this chapter have timestamps outside the chapter range.'), { code: 'AI_SCHEMA_VIOLATION' });
      const clamped = inRange;
      progress('saving', 'Saving the lesson');
      repo.updateLessonContent(db, id, { ...content, concepts: clamped });
      progress('complete', 'Study notes ready');
      return repo.getLesson(db, id);
    } catch (error) {
      const cancelled = error.code === 'CANCELLED';
      repo.setLessonGeneration(db, id, { status: cancelled ? 'cancelled' : 'failed', error: error.message });
      progress(cancelled ? 'cancelled' : 'failed', error.message);
      throw error;
    } finally {
      running.delete(key);
    }
  });

  /* ------------------------------- progress ------------------------------- */

  handle('progress:set', ({ courseId, lessonId, positionSeconds, status, playbackRate }) =>
    repo.setProgress(db, courseId, lessonId, { positionSeconds, status, playbackRate }),
  );
  handle('progress:get', ({ courseId }) => repo.getProgress(db, courseId));

  /* --------------------------------- notes -------------------------------- */

  handle('notes:list', ({ courseId, lessonId }) => repo.listNotes(db, { courseId, lessonId }));
  handle('notes:create', (input) => repo.createNote(db, input));
  handle('notes:update', ({ id, body }) => repo.updateNote(db, id, body));
  handle('notes:delete', ({ id }) => {
    repo.deleteNote(db, id);
    return { deleted: true };
  });
  handle('notes:search', ({ query }) => repo.searchNotes(db, query));

  /* ------------------------------- bookmarks ------------------------------ */

  handle('bookmarks:list', ({ courseId, lessonId }) => repo.listBookmarks(db, { courseId, lessonId }));
  handle('bookmarks:create', (input) => repo.createBookmark(db, input));
  handle('bookmarks:update', ({ id, patch }) => repo.updateBookmark(db, id, patch || {}));
  handle('bookmarks:delete', ({ id }) => {
    repo.deleteBookmark(db, id);
    return { deleted: true };
  });

  /* -------------------------------- quizzes ------------------------------- */

  handle('quizzes:forLesson', ({ lessonId }) => repo.getLessonQuiz(db, lessonId));
  handle('quizzes:history', ({ quizId }) => repo.quizHistory(db, quizId));

  handle('quizzes:generate', async ({ lessonId }) => {
    const lesson = repo.getLesson(db, lessonId);
    if (!lesson) throw Object.assign(new Error('Lesson not found.'), { code: 'DB_ERROR' });
    const key = keyFor('quiz', lessonId);
    if (running.has(key)) throw Object.assign(new Error('A quiz is already being generated for this lesson.'), { code: 'BUSY' });
    const controller = new AbortController();
    running.set(key, controller);
    const startedAt = Date.now();
    const progress = (state, message) =>
      emit('generation:progress', { kind: 'quiz', lessonId, state, message, elapsedMs: Date.now() - startedAt });
    try {
      repo.setLessonQuizStatus(db, lessonId, { status: 'running', error: null });
      progress('preparing', 'Preparing the transcript slice');
      const transcriptText = lesson.transcript
        ? sliceCues(lesson.transcript.cues, lesson.startSeconds, lesson.endSeconds)
        : lesson.notesMd;
      if (!String(transcriptText || '').trim()) {
        throw Object.assign(new Error('This lesson has no transcript text to write a quiz from.'), { code: 'TRANSCRIPT_MISSING' });
      }
      const concepts = (lesson.concepts || []).map((c) => (typeof c === 'string' ? c : c.tag)).filter(Boolean);
      const cfg = ai.getConfig(db);
      const requested = 4;
      const extraRounds = 2;

      progress('processing', `Reading ${transcriptText.split(/\s+/).filter(Boolean).length} words`);
      progress('generating', `Asking ${cfg.model || 'the model'} for ${requested} distinct questions`);
      const first = await ai.completeJson(db, {
        ...ai.quizPrompt({ title: lesson.title, start: lesson.startSeconds, end: lesson.endSeconds, transcript: transcriptText, concepts, count: requested }),
        validate: (obj) => ai.validateQuiz(obj, { start: lesson.startSeconds, end: lesson.endSeconds, transcript: transcriptText }),
        temperature: 0.4,
        timeoutMs: cfg.timeoutMs,
        signal: controller.signal,
      });
      let collected = quizDedup.dedupeQuestions(first.questions).questions;

      // Bounded regeneration: at most two extra calls, and only when the
      // model produced fewer than three genuinely different questions.
      for (let round = 0; round < extraRounds && collected.length < 3; round += 1) {
        if (controller.signal.aborted) break;
        const want = 5 - collected.length;
        progress('generating', `Asking for ${want} more distinct question${want === 1 ? '' : 's'}`);
        const extra = await ai.completeJson(db, {
          ...ai.quizPrompt({
            title: lesson.title,
            start: lesson.startSeconds,
            end: lesson.endSeconds,
            transcript: transcriptText,
            concepts,
            count: want,
            avoid: quizDedup.avoidList(collected),
          }),
          validate: (obj) => ai.validateQuiz(obj, { start: lesson.startSeconds, end: lesson.endSeconds, transcript: transcriptText }),
          temperature: 0.6,
          timeoutMs: cfg.timeoutMs,
          signal: controller.signal,
        });
        collected = quizDedup.dedupeQuestions([...collected, ...extra.questions]).questions;
      }
      if (controller.signal.aborted) throw Object.assign(new Error('Generation cancelled.'), { code: 'CANCELLED' });

      const questions = collected.slice(0, 5).filter((q) => q.timestampSeconds >= lesson.startSeconds && q.timestampSeconds < lesson.endSeconds).map((q) => ({
        ...q,
        conceptTag: q.conceptTag || concepts[0] || 'general',
      }));
      if (!questions.length) {
        throw Object.assign(new Error('The model returned no usable questions. Try again or use a larger model.'), { code: 'AI_INVALID_JSON' });
      }
      const note =
        questions.length < 3
          ? `Only ${questions.length} distinct question${questions.length === 1 ? '' : 's'} could be written from this lesson’s transcript. The rest of the material repeats the same fact.`
          : '';
      progress('validating', `Checked ${questions.length} distinct questions`);
      progress('saving', 'Saving the quiz');
      const quizId = repo.createQuiz(db, {
        courseId: lesson.courseId,
        lessonId,
        kind: 'lesson',
        title: `${lesson.title} — quiz`,
        questions,
        note,
      });
      repo.setLessonQuizStatus(db, lessonId, { status: 'complete', error: null });
      progress('complete', 'Quiz ready');
      return repo.getQuiz(db, quizId, false);
    } catch (error) {
      const cancelled = error.code === 'CANCELLED';
      repo.setLessonQuizStatus(db, lessonId, { status: cancelled ? 'cancelled' : 'failed', error: error.message });
      progress(cancelled ? 'cancelled' : 'failed', error.message);
      throw error;
    } finally {
      running.delete(key);
    }
  });

  handle('summaries:list', ({ lessonId }) => repo.listChapterSummaries(db, { lessonId }));
  handle('summaries:delete', ({ id }) => { repo.deleteChapterSummary(db, id); });
  handle('summaries:generate', async ({ lessonId }) => {
    const lesson = repo.getLesson(db, lessonId);
    if (!lesson) throw Object.assign(new Error('Lesson not found.'), { code: 'DB_ERROR' });
    const key = keyFor('summary', lessonId);
    if (running.has(key)) throw Object.assign(new Error('A summary is already being generated for this lesson.'), { code: 'BUSY' });
    const controller = new AbortController();
    running.set(key, controller);
    const startedAt = Date.now();
    const progress = (state, message) =>
      emit('generation:progress', { kind: 'summary', lessonId, state, message, elapsedMs: Date.now() - startedAt });
    try {
      progress('preparing', 'Preparing the transcript slice');
      const transcriptText = lesson.transcript
        ? sliceCues(lesson.transcript.cues, lesson.startSeconds, lesson.endSeconds)
        : lesson.notesMd;
      if (!String(transcriptText || '').trim()) {
        throw Object.assign(new Error('This lesson has no transcript text to summarise.'), { code: 'TRANSCRIPT_MISSING' });
      }
      const cfg = ai.getConfig(db);
      progress('generating', `Asking ${cfg.model || 'the model'} for a chapter summary`);
      const result = await ai.completeJson(db, {
        ...ai.summaryPrompt({ title: lesson.title, start: lesson.startSeconds, end: lesson.endSeconds, transcript: transcriptText }),
        validate: (obj) => ai.validateChapterSummary(obj),
        temperature: 0.3,
        timeoutMs: cfg.timeoutMs,
        signal: controller.signal,
      });
      if (controller.signal.aborted) throw Object.assign(new Error('Generation cancelled.'), { code: 'CANCELLED' });
      progress('saving', 'Saving the summary');
      // Replace any existing summary for this lesson's chapter.
      for (const s of repo.listChapterSummaries(db, { lessonId })) repo.deleteChapterSummary(db, s.id);
      const created = repo.createChapterSummary(db, {
        courseId: lesson.courseId,
        lessonId,
        startSeconds: lesson.startSeconds,
        endSeconds: lesson.endSeconds,
        content: result.value,
        source: 'ai',
      });
      progress('complete', 'Summary ready');
      return created;
    } catch (error) {
      progress(error.code === 'CANCELLED' ? 'cancelled' : 'failed', error.message);
      throw error;
    } finally {
      running.delete(key);
    }
  });

  handle('flashcards:list', ({ lessonId }) => repo.listChapterFlashcards(db, { lessonId }));
  handle('flashcards:delete', ({ id }) => { repo.deleteChapterFlashcard(db, id); });
  handle('flashcards:generate', async ({ lessonId }) => {
    const lesson = repo.getLesson(db, lessonId);
    if (!lesson) throw Object.assign(new Error('Lesson not found.'), { code: 'DB_ERROR' });
    const key = keyFor('flashcard', lessonId);
    if (running.has(key)) throw Object.assign(new Error('Flashcards are already being generated for this lesson.'), { code: 'BUSY' });
    const controller = new AbortController();
    running.set(key, controller);
    const startedAt = Date.now();
    const progress = (state, message) =>
      emit('generation:progress', { kind: 'flashcard', lessonId, state, message, elapsedMs: Date.now() - startedAt });
    try {
      progress('preparing', 'Preparing the transcript slice');
      const transcriptText = lesson.transcript
        ? sliceCues(lesson.transcript.cues, lesson.startSeconds, lesson.endSeconds)
        : lesson.notesMd;
      if (!String(transcriptText || '').trim()) {
        throw Object.assign(new Error('This lesson has no transcript text to write flashcards from.'), { code: 'TRANSCRIPT_MISSING' });
      }
      const cfg = ai.getConfig(db);
      progress('generating', `Asking ${cfg.model || 'the model'} for flashcards`);
      const result = await ai.completeJson(db, {
        ...ai.flashcardsPrompt({ title: lesson.title, start: lesson.startSeconds, end: lesson.endSeconds, transcript: transcriptText }),
        validate: (obj) => ai.validateChapterFlashcards(obj),
        temperature: 0.4,
        timeoutMs: cfg.timeoutMs,
        signal: controller.signal,
      });
      if (controller.signal.aborted) throw Object.assign(new Error('Generation cancelled.'), { code: 'CANCELLED' });
      progress('validating', `Checked ${result.value.cards.length} cards`);
      progress('saving', 'Saving flashcards');
      repo.deleteChapterFlashcardsForLesson(db, lessonId);
      const created = [];
      for (const c of result.value.cards) {
        const ts = Number.isFinite(c.timestampSeconds) ? c.timestampSeconds : lesson.startSeconds;
        if (ts < lesson.startSeconds || ts >= lesson.endSeconds) continue;
        created.push(repo.createChapterFlashcard(db, {
          courseId: lesson.courseId,
          lessonId,
          startSeconds: lesson.startSeconds,
          endSeconds: lesson.endSeconds,
          question: c.question,
          answer: c.answer,
          conceptTag: c.conceptTag,
          timestampSeconds: ts,
          source: 'ai',
        }));
      }
      if (!created.length) {
        throw Object.assign(new Error('The model returned no usable flashcards.'), { code: 'AI_INVALID_JSON' });
      }
      progress('complete', 'Flashcards ready');
      return created;
    } catch (error) {
      progress(error.code === 'CANCELLED' ? 'cancelled' : 'failed', error.message);
      throw error;
    } finally {
      running.delete(key);
    }
  });

  handle('quizzes:submit', ({ quizId, answers }) => {
    const quiz = repo.getQuizWithAnswers(db, quizId);
    if (!quiz) throw Object.assign(new Error('Quiz not found.'), { code: 'DB_ERROR' });
    const result = scoreAttempt(quiz.questions, answers || {});
    const saved = repo.recordAttempt(db, { quiz, answers: answers || {}, score: result.score, max: result.max, perQuestion: result.perQuestion });
    const details = quiz.questions.map((q) => {
      const given = answers ? answers[q.id] : undefined;
      return {
        id: q.id,
        type: q.type,
        prompt: q.prompt,
        options: q.options,
        correct: q.correct,
        given,
        correctFlag: result.perQuestion.find((r) => r.questionId === q.id)?.correct || false,
        explanation: q.explanation,
        timestampSeconds: q.timestampSeconds,
        conceptTag: q.conceptTag,
      };
    });
    return { ...saved, details, questions: quiz.questions };
  });

  /* ------------------------------- placement ------------------------------ */

  handle('placement:get', ({ courseId }) => {
    const test = repo.latestPlacement(db, courseId);
    const result = repo.latestPlacementResult(db, courseId);
    return { test, result };
  });

  handle('placement:create', async ({ courseId }) => {
    const course = repo.getCourse(db, courseId);
    if (!course) throw Object.assign(new Error('Course not found.'), { code: 'DB_ERROR' });
    const existing = repo.allCourseQuestions(db, courseId);
    let questions = [];
    if (existing.length >= 4) {
      const byConcept = new Map();
      for (const q of existing) {
        const key = q.conceptTag || 'general';
        if (!byConcept.has(key)) byConcept.set(key, []);
        byConcept.get(key).push(q);
      }
      for (const list of byConcept.values()) questions.push(list[Math.floor(Math.random() * list.length)]);
      questions = questions.slice(0, 12).map((q) => ({ ...q, id: repo.uid('pq') }));
    } else {
      const cfg = ai.publicConfig(db);
      if (cfg.provider === 'none' || !cfg.model) {
        throw Object.assign(
          new Error('Generate at least one lesson quiz first, or configure an AI provider so a placement test can be written.'),
          { code: 'NOT_CONFIGURED' },
        );
      }
      const concepts = [...new Set(course.lessons.flatMap((l) => (l.concepts || []).map((c) => (typeof c === 'string' ? c : c.tag))).filter(Boolean))];
      const samples = course.lessons.slice(0, 8).map((l) => {
        const video = course.videos.find((v) => v.id === l.videoId);
        const transcript = video ? repo.getTranscript(db, video.id) : null;
        return `Lesson: ${l.title}\n${transcript ? sliceText(transcript.cues, l.startSeconds, l.endSeconds) : l.summary}`;
      });
      const prompt = ai.placementPrompt({ courseTitle: course.title, concepts, transcriptSamples: samples });
      const out = await ai.completeJson(db, { ...prompt, validate: ai.validateQuiz, temperature: 0.4 });
      questions = out.questions.map((q) => ({ ...q, id: repo.uid('pq') }));
    }
    const test = repo.createPlacement(db, courseId, questions);
    return { test: { ...test, questions: test.questions.map((q) => ({ ...q, correct: undefined })) } };
  });

  handle('placement:submit', ({ testId, answers }) => {
    const test = repo.getPlacement(db, testId, true);
    if (!test) throw Object.assign(new Error('Placement test not found.'), { code: 'DB_ERROR' });
    const course = repo.getCourse(db, test.courseId);
    const conceptResults = [];
    let score = 0;
    for (const q of test.questions) {
      const given = answers ? answers[q.id] : undefined;
      const correct = gradeQuestion(q, given);
      if (correct) score += 1;
      conceptResults.push({ conceptTag: q.conceptTag, correct });
    }
    const evaluation = evaluatePlacement(conceptResults, course.lessons);
    repo.savePlacementResult(db, {
      testId,
      courseId: test.courseId,
      score,
      max: test.questions.length,
      concepts: evaluation.concepts,
      skippedLessonIds: evaluation.skippedLessonIds,
      recommendedLessonId: evaluation.recommendedLessonId,
      answers: answers || {},
    });
    // Skipped lessons change the remaining minutes, so the plan is repacked too.
    try {
      repackCoursePlan(db, test.courseId);
    } catch {
      /* the placement result is still valid without a plan */
    }
    const recommended = course.lessons.find((l) => l.id === evaluation.recommendedLessonId);
    return {
      score,
      max: test.questions.length,
      concepts: evaluation.concepts,
      skippedLessonIds: evaluation.skippedLessonIds,
      reducedSeconds: evaluation.reducedSeconds,
      recommendedLessonId: evaluation.recommendedLessonId,
      recommendedLessonTitle: recommended ? recommended.title : '',
      skippedCount: evaluation.skippedLessonIds.length,
    };
  });

  handle('placement:restore', ({ courseId }) => {
    repo.restoreSkipped(db, courseId);
    try {
      repackCoursePlan(db, courseId);
    } catch {
      /* restoring the lessons is the important part */
    }
    return { restored: true };
  });

  /* --------------------------------- plans -------------------------------- */

  handle('plans:get', ({ courseId }) => repo.getActivePlan(db, courseId));

  handle('plans:create', ({ courseId, minutesPerDay, startDate }) =>
    repackCoursePlan(db, courseId, { minutesPerDay, startDate }),
  );

  /* ---------------------------------- data -------------------------------- */

  handle('data:stats', () => repo.stats(db));
  handle('data:integrity', () => db.checkIntegrity());
  handle('data:backups', () =>
    db.all('SELECT * FROM backups ORDER BY created_at DESC LIMIT 20').map((r) => ({ id: r.id, path: r.file_path, kind: r.kind, sizeBytes: r.size_bytes, createdAt: r.created_at })),
  );

  handle('data:backup', () => {
    const result = exportsLib.createBackup(db, paths);
    return { path: result.path, sizeBytes: result.sizeBytes, manifest: result.manifest };
  });

  handle('data:restore', async () => {
    const file = await openDialog([{ name: 'Studyforge backup', extensions: ['zip'] }]);
    if (!file) return { cancelled: true };
    const result = exportsLib.restoreBackup(db, file, paths);
    // The caller relaunches the app because replacing an open SQLite file is unsafe.
    return { staging: result.staging, manifest: result.manifest, requiresRestart: true };
  });

  handle('data:exportCourse', async ({ courseId }) => {
    const payload = repo.exportCourseJson(db, courseId);
    const target = await saveDialog(`${exportsLib.safeName(payload.course.title)}.studyforge.json`, [
      { name: 'Studyforge course', extensions: ['json'] },
    ]);
    if (!target) return { cancelled: true };
    fs.writeFileSync(target, JSON.stringify(payload, null, 2));
    return { path: target };
  });

  handle('data:importCourse', async () => {
    const file = await openDialog([{ name: 'Studyforge course', extensions: ['json'] }]);
    if (!file) return { cancelled: true };
    const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!payload || payload.format !== 'studyforge.course' || !payload.course) {
      throw Object.assign(new Error('That file is not a Studyforge course export.'), { code: 'EXPORT_FAILED' });
    }
    const course = repo.createCourse(db, {
      title: payload.course.title || 'Imported course',
      description: payload.course.description || '',
      sourceType: 'import',
      sourceKind: payload.course.sourceKind || 'video',
      sourceUrl: payload.course.sourceUrl || '',
      minutesPerDay: payload.course.minutesPerDay || 30,
      status: 'ready',
      statusDetail: 'Imported',
    });
    const videoRows = new Map();
    for (const [youtubeId, transcript] of Object.entries(payload.transcripts || {})) {
      const lastCue = (transcript.cues || []).reduce((max, c) => Math.max(max, Number(c.end) || 0), 0);
      const row = repo.upsertVideo(db, { youtubeId, title: youtubeId, durationSeconds: Math.ceil(lastCue), thumbnail: `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg` });
      repo.setVideoTranscript(db, row.id, { source: transcript.source || 'imported', cues: transcript.cues || [], text: transcript.text || '' });
      videoRows.set(youtubeId, row);
    }
    const items = (payload.course.lessons || []).map((l) => {
      const video = videoRows.get(l.videoYoutubeId);
      return {
        title: l.title,
        summary: l.summary,
        videoId: video ? video.id : null,
        startSeconds: l.startSeconds,
        endSeconds: l.endSeconds,
        source: l.source || 'imported',
        moduleTitle: 'Lessons',
      };
    });
    const ids = repo.replaceAllLessons(db, course.id, items);
    (payload.course.lessons || []).forEach((l, i) => {
      if (l.notesMd || l.revisionMd) {
        repo.updateLessonContent(db, ids[i], {
          notesMd: l.notesMd || '',
          revisionMd: l.revisionMd || '',
          concepts: l.concepts || [],
          takeaways: l.takeaways || [],
          examples: l.examples || [],
          faq: l.faq || [],
        });
      }
    });
    for (const note of payload.course.notes || []) {
      repo.createNote(db, { courseId: course.id, body: note.body, timestampSeconds: note.timestampSeconds });
    }
    repo.updateCourse(db, course.id, { totalLessons: ids.length, status: 'ready' });
    return { courseId: course.id };
  });

  handle('data:exportNotes', async ({ courseId, lessonId, format }) => {
    const course = repo.getCourse(db, courseId);
    if (!course) throw Object.assign(new Error('Course not found.'), { code: 'DB_ERROR' });
    const markdown = exportsLib.buildMarkdown(db, courseId, lessonId);
    const base = `${exportsLib.safeName(lessonId ? course.lessons.find((l) => l.id === lessonId)?.title || course.title : course.title)} notes`;
    if (format === 'md') {
      const target = await saveDialog(`${base}.md`, [{ name: 'Markdown', extensions: ['md'] }]);
      if (!target) return { cancelled: true };
      fs.writeFileSync(target, markdown);
      return { path: target };
    }
    if (format === 'docx') {
      const target = await saveDialog(`${base}.docx`, [{ name: 'Word document', extensions: ['docx'] }]);
      if (!target) return { cancelled: true };
      fs.writeFileSync(target, exportsLib.buildDocx(markdown));
      return { path: target };
    }
    if (format === 'pdf') {
      const target = await saveDialog(`${base}.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
      if (!target) return { cancelled: true };
      const { BrowserWindow } = require('electron');
      const buffer = await exportsLib.renderPdf(exportsLib.buildHtml(markdown, base), BrowserWindow);
      fs.writeFileSync(target, buffer);
      return { path: target };
    }
    throw Object.assign(new Error('Unknown export format.'), { code: 'EXPORT_FAILED' });
  });

  ipcMain.handle('data:applyRestore', async (_event, { staging }) => {
    try {
      if (!staging || !fs.existsSync(staging)) return err('BACKUP_CORRUPT', 'The staged restore file is missing.');
      db.close();
      // Replace the live database; WAL/SHM files must not survive the swap.
      for (const suffix of ['', '-wal', '-shm']) {
        const target = `${paths.db}${suffix}`;
        if (fs.existsSync(target)) fs.rmSync(target, { force: true });
      }
      fs.copyFileSync(staging, paths.db);
      fs.rmSync(staging, { force: true });
      setTimeout(() => {
        app.relaunch();
        app.exit(0);
      }, 400);
      return ok({ restored: true });
    } catch (error) {
      return err('BACKUP_CORRUPT', error.message);
    }
  });
}

function repackCoursePlan(db, courseId, options = {}) {
  const course = repo.getCourse(db, courseId);
  if (!course) throw Object.assign(new Error('Course not found.'), { code: 'DB_ERROR' });
  const existing = repo.getActivePlan(db, courseId);
  const minutes = Math.max(5, Number(options.minutesPerDay) || existing?.minutesPerDay || course.minutesPerDay || 30);
  const start = options.startDate || existing?.startDate || localDateKey(new Date());
  const lessons = course.lessons.map((lesson, index) => ({ ...lesson, position: index }));
  const dayList = packDays(lessons, minutes);
  const plan = repo.createPlan(db, {
    courseId,
    minutesPerDay: minutes,
    startDate: start,
    days: dayList.map((day, index) => ({ ...day, date: dateForDay(start, index) })),
  });
  const dayMap = {};
  dayList.forEach((day, index) => day.lessonIds.forEach((id) => (dayMap[id] = index + 1)));
  repo.setLessonDayPlan(db, courseId, dayMap);
  repo.updateCourse(db, courseId, { dayCount: dayList.length, minutesPerDay: minutes });
  return plan;
}

function resolveTargetVideo(db, courseId, videoId) {
  if (videoId) {
    const row = db.get('SELECT * FROM videos WHERE id = ?', videoId);
    if (!row) throw Object.assign(new Error('Video not found.'), { code: 'DB_ERROR' });
    return row;
  }
  if (!courseId) throw Object.assign(new Error('Choose a course first.'), { code: 'DB_ERROR' });
  const row = db.get(
    `SELECT v.* FROM videos v JOIN lessons l ON l.video_id = v.id WHERE l.course_id = ? ORDER BY l.position LIMIT 1`,
    courseId,
  );
  if (!row) throw Object.assign(new Error('This course has no video yet. Run the build once to inspect the source.'), { code: 'DB_ERROR' });
  return row;
}

module.exports = { registerIpc, ok, err };
