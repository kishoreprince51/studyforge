'use client';

/**
 * Preview bridge.
 *
 * Only used when `window.api` is absent — i.e. when the Next renderer is opened
 * in a plain browser during development. It is clearly labelled in the UI and
 * cannot touch YouTube, files or the database. The packaged desktop app always
 * has the real preload bridge.
 */

import type {
  Api,
  Bookmark,
  Course,
  Inspection,
  Lesson,
  Note,
  Plan,
  Question,
  Quiz,
  QuizResult,
  Result,
  SettingsInfo,
  Stats,
} from '@/shared/contracts';

const ok = <T,>(data: T): Result<T> => ({ ok: true, data });
const fail = <T,>(message: string, code = 'NOT_CONFIGURED'): Result<T> => ({ ok: false, error: { code, message } });

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

const COURSE_AI_ID = 'crs_preview_ai';
const COURSE_SQL_ID = 'crs_preview_sql';

const nowISO = new Date().toISOString();

const notesSeed: Note[] = [
  {
    id: 'nte_1',
    courseId: COURSE_AI_ID,
    lessonId: 'lsn_1',
    body: 'Retrieval wins when the knowledge changes often — the index updates without retraining the model.',
    timestampSeconds: 212,
    createdAt: nowISO,
    updatedAt: nowISO,
  },
  {
    id: 'nte_2',
    courseId: COURSE_AI_ID,
    lessonId: 'lsn_3',
    body: 'Pydantic settings read from the environment; never commit the .env file.',
    timestampSeconds: 1420,
    createdAt: nowISO,
    updatedAt: nowISO,
  },
  {
    id: 'nte_3',
    courseId: COURSE_SQL_ID,
    lessonId: null,
    body: 'Shape the query around the decision the reader has to make, not around the tables.',
    timestampSeconds: null,
    createdAt: nowISO,
    updatedAt: nowISO,
  },
];

let notes: Note[] = clone(notesSeed);
let bookmarks: Bookmark[] = [
  {
    id: 'bkm_1',
    courseId: COURSE_AI_ID,
    lessonId: 'lsn_1',
    label: 'Why the index matters',
    timestampSeconds: 188,
    createdAt: nowISO,
  },
];

function lesson(
  id: string,
  courseId: string,
  position: number,
  title: string,
  summary: string,
  start: number,
  end: number,
  day: number,
  extra: Partial<Lesson> = {},
): Lesson {
  return {
    id,
    courseId,
    moduleId: 'mod_1',
    videoId: courseId === COURSE_AI_ID ? 'vid_ai' : 'vid_sql',
    position,
    title,
    summary,
    notesMd: '',
    revisionMd: '',
    concepts: [],
    takeaways: [],
    examples: [],
    faq: [],
    startSeconds: start,
    endSeconds: end,
    durationSeconds: end - start,
    status: 'ready',
    source: 'ai',
    day,
    skipped: false,
    watched: false,
    watchedSeconds: 0,
    quizDone: false,
    done: false,
    generationError: '',
    generationStatus: 'idle',
    generationUpdatedAt: null,
    quizStatus: 'idle',
    quizError: '',
    progressSeconds: 0,
    progressStatus: 'not_started',
    ...extra,
  };
}

let lessons: Lesson[] = [
  lesson(
    'lsn_1',
    COURSE_AI_ID,
    0,
    'Why retrieval beats fine-tuning for changing knowledge',
    'Decide when a retrieval pipeline is a better fit than fine-tuning a model.',
    0,
    417,
    1,
    {
      notesMd:
        '## The decision\n\nFine-tuning changes **how a model behaves**; retrieval changes **what it can see**. When the facts change weekly, re-indexing documents is cheaper and safer than another training run.\n\n- Fine-tuning teaches style, format and task behaviour.\n- Retrieval supplies current facts at inference time.\n- Most production assistants need both: a tuned behaviour layer over a retrievable knowledge layer.\n\n## When retrieval wins\n\n1. The corpus changes more often than the model is retrained.\n2. You need citations back to a source.\n3. Access must be per-user, so the same model sees different documents.\n\n> The index is the part of the system that stays fresh.\n',
      revisionMd:
        '- Fine-tuning = behaviour; retrieval = knowledge\n- Re-index instead of retraining when facts change\n- Citations require retrieval\n- Per-user access is enforced at retrieval time',
      concepts: [
        { tag: 'retrieval', timestampSeconds: 48 },
        { tag: 'fine-tuning', timestampSeconds: 131 },
        { tag: 'citations', timestampSeconds: 305 },
      ],
      takeaways: ['Choose the cheapest layer that can absorb the change.', 'Retrieval gives you citations for free.'],
      faq: [{ q: 'Can I combine both?', a: 'Yes — tune the response style, retrieve the facts.' }],
      watched: true,
      watchedSeconds: 390,
      done: true,
      progressSeconds: 390,
      progressStatus: 'completed',
    },
  ),
  lesson(
    'lsn_2',
    COURSE_AI_ID,
    1,
    'Project setup with UV and a pinned Python toolchain',
    'Initialise a reproducible Python project and install its dependencies with UV.',
    417,
    1237,
    1,
    { watched: true, watchedSeconds: 500, progressSeconds: 500, progressStatus: 'in_progress' },
  ),
  lesson('lsn_3', COURSE_AI_ID, 2, 'Typed settings and a minimal FastAPI service', 'Configure Pydantic settings and expose a health endpoint with FastAPI.', 1237, 2183, 2, {
    notesMd: '## Configuration\n\nKeep every secret in the environment, validate it once at startup, and inject the typed settings object.\n\n```python\nclass Settings(BaseSettings):\n    openai_api_key: str\n    index_name: str = "docs"\n```\n',
    revisionMd: '- One typed settings object\n- Validate at startup\n- Never commit .env',
    concepts: [{ tag: 'pydantic', timestampSeconds: 1300 }],
    takeaways: ['Fail fast on missing configuration.'],
    faq: [],
    quizDone: true,
  }),
  lesson('lsn_4', COURSE_AI_ID, 3, 'The ingestion pipeline: load, split, embed, upsert', 'Build an idempotent ingestion pipeline from raw documents to vector records.', 2183, 3228, 2),
  lesson('lsn_5', COURSE_AI_ID, 4, 'Chunking strategy and what it costs you', 'Choose chunk sizes that preserve meaning and measure the effect on retrieval.', 3228, 4236, 3),
  lesson('lsn_6', COURSE_AI_ID, 5, 'Evaluating retrieval quality before you ship', 'Build a small evaluation set and compute recall and answer faithfulness.', 4236, 4837, 3),
  lesson('lsn_s1', COURSE_SQL_ID, 0, 'Start with the decision, not the query', 'Turn a business question into a precise analytical question.', 0, 640, 1, {
    notesMd: '## Frame the decision\n\nA query is only useful if it changes a decision. Write the decision in one sentence before writing SQL.',
    concepts: [{ tag: 'question framing', timestampSeconds: 120 }],
  }),
  lesson('lsn_s2', COURSE_SQL_ID, 1, 'Joins that do not silently duplicate rows', 'Diagnose fan-out and verify row counts after every join.', 640, 1480, 1),
  lesson('lsn_s3', COURSE_SQL_ID, 2, 'Window functions for running comparisons', 'Use window functions to compare each row with its cohort.', 1480, 2450, 2),
  lesson('lsn_s4', COURSE_SQL_ID, 3, 'Presenting a result a human can act on', 'Turn a result set into a headline, a caveat and a next step.', 2450, 3120, 2),
];

const courseBase = {
  description:
    'A short course assembled from a public YouTube lecture, split into lessons with notes, a quiz and a daily plan. Preview data only.',
  sourceType: 'youtube',
  sourceUrl: 'https://www.youtube.com/watch?v=XzjSx7u9mGw',
  estimatedMinutes: 81,
  minutesPerDay: 25,
  createdAt: nowISO,
  updatedAt: nowISO,
  lastOpenedAt: nowISO,
  watchedSeconds: 900,
};

function buildCourses(): Course[] {
  return [
    {
      ...courseBase,
      id: COURSE_AI_ID,
      title: 'Applied AI Foundations',
      status: 'ready',
      statusDetail: '',
      sourceKind: 'video',
      sourceId: 'XzjSx7u9mGw',
      thumbnailUrl: 'https://i.ytimg.com/vi/XzjSx7u9mGw/hqdefault.jpg',
      lessonCount: 6,
      totalLessons: 6,
      doneCount: 1,
      watchedCount: 2,
      quizCount: 1,
      skippedCount: 0,
      totalSeconds: 6800,
      dayCount: 3,
      slug: 'applied-ai-foundations',
    },
    {
      ...courseBase,
      id: COURSE_SQL_ID,
      title: 'Data Storytelling with SQL',
      description: 'Preview data: four lessons on framing, joining, window functions and communication.',
      status: 'ready',
      statusDetail: '',
      sourceKind: 'video',
      sourceId: 'PSNXoAs2FtQ',
      thumbnailUrl: 'https://i.ytimg.com/vi/PSNXoAs2FtQ/hqdefault.jpg',
      lessonCount: 4,
      totalLessons: 4,
      doneCount: 0,
      watchedCount: 0,
      quizCount: 0,
      skippedCount: 0,
      totalSeconds: 3120,
      dayCount: 2,
      minutesPerDay: 45,
      slug: 'data-storytelling-with-sql',
    },
  ];
}

const localDateKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const planDaysFor = (courseId: string, minuteBudget: number): Plan => {
  const own = lessons.filter((l) => l.courseId === courseId);
  const days: Plan['days'] = [];
  let current: Lesson[] = [];
  let used = 0;
  for (const item of own) {
    if (current.length && used + item.durationSeconds > minuteBudget * 60) {
      days.push({ id: `pdy_${days.length}`, index: days.length, date: '', lessonIds: current.map((l) => l.id), minutes: Math.round(used / 60), done: current.every((l) => l.done) });
      current = [];
      used = 0;
    }
    current.push(item);
    used += item.durationSeconds;
  }
  if (current.length) days.push({ id: `pdy_${days.length}`, index: days.length, date: '', lessonIds: current.map((l) => l.id), minutes: Math.round(used / 60), done: current.every((l) => l.done) });
  const today = new Date();
  days.forEach((d, i) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i, 12, 0, 0);
    d.date = localDateKey(date);
  });
  return {
    id: `pln_${courseId}`,
    courseId,
    minutesPerDay: minuteBudget,
    startDate: days[0]?.date || localDateKey(today),
    daysPerWeek: 7,
    createdAt: nowISO,
    days,
  };
};

const videos = {
  vid_ai: {
    id: 'vid_ai',
    youtubeId: 'XzjSx7u9mGw',
    title: 'Applied AI Foundations (preview source)',
    channel: 'Preview',
    durationSeconds: 11407,
    thumbnailUrl: 'https://i.ytimg.com/vi/XzjSx7u9mGw/hqdefault.jpg',
    transcriptStatus: 'timedtext',
    transcriptError: '',
  },
  vid_sql: {
    id: 'vid_sql',
    youtubeId: 'PSNXoAs2FtQ',
    title: 'Data Storytelling with SQL (preview source)',
    channel: 'Preview',
    durationSeconds: 69826,
    thumbnailUrl: 'https://i.ytimg.com/vi/PSNXoAs2FtQ/hqdefault.jpg',
    transcriptStatus: 'unavailable',
    transcriptError: 'Preview data has no transcript.',
  },
};

const demoQuestions: Question[] = [
  {
    id: 'q1',
    type: 'mcq',
    prompt: 'When is retrieval usually the better choice than fine-tuning?',
    options: ['When the facts change often', 'When the model needs a new tone', 'When there is no data', 'When latency does not matter'],
    explanation: 'Retrieval supplies current facts at inference time, so re-indexing replaces retraining. Taught at 0:48.',
    conceptTag: 'retrieval',
    timestampSeconds: 48,
  },
  {
    id: 'q2',
    type: 'tf',
    prompt: 'Retrieval is what lets an assistant cite its sources.',
    options: ['True', 'False'],
    explanation: 'Every retrieved chunk keeps its source metadata, which is what the citation points at. Taught at 5:05.',
    conceptTag: 'citations',
    timestampSeconds: 305,
  },
  {
    id: 'q3',
    type: 'short',
    prompt: 'In one or two words, what does fine-tuning change about a model?',
    options: [],
    explanation: 'Fine-tuning changes behaviour (style, format, task), not the stored facts. Taught at 2:11.',
    conceptTag: 'fine-tuning',
    timestampSeconds: 131,
  },
];

const demoCorrect: Record<string, unknown> = { q1: 0, q2: true, q3: ['behaviour', 'behavior', 'how it behaves'] };

const demoQuiz: Quiz = {
  id: 'qiz_preview',
  courseId: COURSE_AI_ID,
  lessonId: 'lsn_1',
  kind: 'lesson',
  title: 'Why retrieval beats fine-tuning — quiz',
  questions: demoQuestions.map((q) => ({ ...q, correct: undefined })),
};

let attempts: { id: string; score: number; max: number; startedAt: string; completedAt: string }[] = [];

function grade(q: Question, given: unknown): boolean {
  if (q.id === 'q3') {
    const value = String(given || '').toLowerCase();
    return ['behav', 'style', 'format', 'tone'].some((token) => value.includes(token));
  }
  if (q.type === 'tf') return Boolean(given) === Boolean(demoCorrect[q.id]);
  return Number(given) === Number(demoCorrect[q.id]);
}

export const demoApi: Api = {
  app: {
    info: async () =>
      ok({
        name: 'Studyforge',
        version: '1.0.0-preview',
        dataRoot: 'Preview mode — no files are written',
        dbPath: 'Preview mode',
        logFile: 'Preview mode',
        platform: 'browser',
        isDesktop: false,
        firstRun: false,
      }),
    openExternal: async (url) => {
      window.open(url, '_blank', 'noopener');
      return ok({ opened: true });
    },
    openDataDir: async () => fail('The data folder exists only in the desktop app.'),
  },
  settings: {
    get: async () =>
      ok<SettingsInfo>({
        ai: { provider: 'none', baseUrl: '', model: '', hasKey: false, timeoutMs: 180000 },
        theme: 'system',
        defaultMinutesPerDay: 30,
        dataRoot: 'Preview mode',
        logFile: 'Preview mode',
        firstRun: false,
      }),
    setAI: async () => fail('AI settings can only be saved in the desktop app.'),
    set: async () => fail('Settings can only be saved in the desktop app.'),
    testAI: async () => fail('AI calls are only available in the desktop app.'),
    logs: async () => ok([]),
  },
  ai: {
    models: async () => fail('Ollama model discovery is only available in the desktop app.'),
    validateModel: async () => fail('Ollama model checks are only available in the desktop app.'),
  },
  generation: {
    cancel: async () => ok({ cancelled: false }),
    onProgress: () => () => undefined,
  },
  source: {
    // A browser cannot read youtube.com directly. The dev server started by
    // `npm run dev` also starts a loopback resolver for this one call.
    inspect: async (url) => {
      try {
        const res = await fetch(`http://127.0.0.1:3211/inspect?url=${encodeURIComponent(url)}`, {
          signal: AbortSignal.timeout(25000),
        });
        return (await res.json()) as Result<Inspection>;
      } catch {
        return fail('Preview mode cannot contact YouTube. Run the desktop app to resolve a link.');
      }
    },
  },
  courses: {
    list: async () => ok(clone(buildCourses())),
    get: async (id) => {
      const course = buildCourses().find((c) => c.id === id);
      if (!course) return fail('Course not found.', 'DB_ERROR');
      const own = clone(lessons.filter((l) => l.courseId === id));
      const plan = planDaysFor(id, course.minutesPerDay);
      return ok<Course>({
        ...course,
        lessons: own,
        videos: [videos[course.sourceId === 'XzjSx7u9mGw' ? 'vid_ai' : 'vid_sql']],
        modules: [{ id: 'mod_1', title: 'Lessons', position: 0 }],
        plan,
        job: null,
        placement: null,
        conceptAccuracy: [],
      });
    },
    createFromSource: async () => fail('Preview mode cannot build a course from a link. Install and run the desktop app for the real pipeline.'),
    update: async (id, patch) => {
      const course = buildCourses().find((c) => c.id === id);
      return ok({ ...(course as Course), ...patch });
    },
    remove: async () => fail('Preview mode does not delete its sample data.'),
  },
  transcripts: {
    get: async () => ok(null),
    fetch: async () => ok({ saved: false, message: 'Preview mode cannot contact YouTube.' }),
    importFile: async () => fail('Transcript import opens a native file dialog, available in the desktop app.'),
    paste: async () => fail('Transcripts can only be saved in the desktop app.'),
  },
  build: {
    start: async () => fail('Builds run in the desktop app.'),
    status: async () => ok(null),
    cancel: async () => ok({ ok: false }),
    onProgress: () => () => undefined,
  },
  lessons: {
    get: async (id) => {
      const found = lessons.find((l) => l.id === id);
      if (!found) return fail('Lesson not found.', 'DB_ERROR');
      const course = buildCourses().find((c) => c.id === found.courseId) as Course;
      return ok<Lesson>({
        ...clone(found),
        course: { ...course, lessons: clone(lessons.filter((l) => l.courseId === found.courseId)) },
        video: clone(videos[found.videoId === 'vid_sql' ? 'vid_sql' : 'vid_ai']),
        transcript: null,
        quiz: found.id === 'lsn_1' ? clone(demoQuiz) : null,
        notes: clone(notes.filter((n) => n.lessonId === found.id)),
        bookmarks: clone(bookmarks.filter((b) => b.lessonId === found.id)),
      });
    },
    setFlag: async (id, flag, value) => {
      const found = lessons.find((l) => l.id === id);
      if (!found) return fail('Lesson not found.', 'DB_ERROR');
      (found as unknown as Record<string, unknown>)[flag] = value;
      return ok(clone(found));
    },
    generateNotes: async () => fail('Note generation needs an AI provider, which preview mode does not have.'),
    update: async (id, patch) => {
      const found = lessons.find((l) => l.id === id);
      if (!found) return fail('Lesson not found.', 'DB_ERROR');
      Object.assign(found, patch, { durationSeconds: (patch.endSeconds ?? found.endSeconds) - (patch.startSeconds ?? found.startSeconds) });
      return ok(clone(found));
    },
    regenerateTitle: async () => fail('AI title generation needs the desktop app.'),
  },
  progress: {
    set: async ({ lessonId, positionSeconds, status }) => {
      const found = lessons.find((l) => l.id === lessonId);
      if (found) {
        found.progressSeconds = positionSeconds;
        found.progressStatus = status || 'in_progress';
      }
      return ok({ saved: true });
    },
    get: async () => ok([]),
  },
  notes: {
    list: async ({ courseId, lessonId }) =>
      ok(clone(notes.filter((n) => (lessonId ? n.lessonId === lessonId : courseId ? n.courseId === courseId : true)))),
    create: async (input) => {
      const note: Note = {
        id: `nte_${Date.now()}`,
        courseId: input.courseId,
        lessonId: input.lessonId || null,
        body: input.body,
        timestampSeconds: input.timestampSeconds ?? null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      notes = [note, ...notes];
      return ok(note);
    },
    update: async (id, body) => {
      const note = notes.find((n) => n.id === id);
      if (!note) return fail('Note not found.', 'DB_ERROR');
      note.body = body;
      note.updatedAt = new Date().toISOString();
      return ok(clone(note));
    },
    remove: async (id) => {
      notes = notes.filter((n) => n.id !== id);
      return ok({ deleted: true });
    },
    search: async (query) => {
      const q = query.toLowerCase();
      return ok(clone(notes.filter((n) => n.body.toLowerCase().includes(q))));
    },
  },
  bookmarks: {
    list: async ({ lessonId, courseId }) =>
      ok(clone(bookmarks.filter((b) => (lessonId ? b.lessonId === lessonId : courseId ? b.courseId === courseId : true)))),
    create: async (input) => {
      const bookmark: Bookmark = {
        id: `bkm_${Date.now()}`,
        courseId: input.courseId,
        lessonId: input.lessonId || null,
        label: input.label,
        note: input.note || '',
        timestampSeconds: input.timestampSeconds,
        createdAt: new Date().toISOString(),
      };
      bookmarks = [...bookmarks, bookmark];
      return ok(bookmark);
    },
    update: async (id, patch) => {
      const bookmark = bookmarks.find((b) => b.id === id);
      if (!bookmark) return fail('Bookmark not found.', 'DB_ERROR');
      if (patch.label !== undefined) bookmark.label = patch.label;
      if (patch.note !== undefined) bookmark.note = patch.note;
      return ok(clone(bookmark));
    },
    remove: async (id) => {
      bookmarks = bookmarks.filter((b) => b.id !== id);
      return ok({ deleted: true });
    },
  },
  quizzes: {
    forLesson: async (lessonId) => ok(lessonId === 'lsn_1' ? clone(demoQuiz) : null),
    generate: async () => fail('Quiz generation needs an AI provider, which preview mode does not have.'),
    submit: async (_quizId, answers) => {
      const details = demoQuestions.map((q) => {
        const given = answers[q.id];
        const correctFlag = grade(q, given);
        return {
          id: q.id,
          type: q.type,
          prompt: q.prompt,
          options: q.options,
          correct: demoCorrect[q.id],
          given,
          correctFlag,
          explanation: q.explanation,
          timestampSeconds: q.timestampSeconds,
          conceptTag: q.conceptTag,
        };
      });
      const score = details.filter((d) => d.correctFlag).length;
      const attempt = { id: `att_${Date.now()}`, score, max: details.length, startedAt: new Date().toISOString(), completedAt: new Date().toISOString() };
      attempts = [attempt, ...attempts];
      return ok<QuizResult>({
        attemptId: attempt.id,
        score,
        max: details.length,
        perQuestion: details.map((d) => ({ questionId: d.id, correct: d.correctFlag, conceptTag: d.conceptTag })),
        details,
      });
    },
    history: async () => ok(clone(attempts)),
  },
  summaries: {
    list: async () => ok([]),
    generate: async () => fail('Summary generation needs an AI provider, which preview mode does not have.'),
    remove: async () => ok(true),
  },
  flashcards: {
    list: async () => ok([]),
    generate: async () => fail('Flashcard generation needs an AI provider, which preview mode does not have.'),
    remove: async () => ok(true),
  },
  placement: {
    get: async () => ok({ test: null, result: null }),
    create: async () => fail('Placement tests are generated in the desktop app.'),
    submit: async () => fail('Preview mode has no placement test to submit.'),
    restore: async () => ok({ restored: true }),
  },
  plans: {
    get: async (courseId) => {
      const course = buildCourses().find((c) => c.id === courseId);
      return ok(course ? planDaysFor(courseId, course.minutesPerDay) : null);
    },
    create: async ({ courseId, minutesPerDay }) => ok(planDaysFor(courseId, minutesPerDay || 30)),
  },
  data: {
    stats: async () => {
      const stats: Stats = {
        courses: 2,
        lessons: lessons.length,
        doneLessons: lessons.filter((l) => l.done).length,
        notes: notes.length,
        quizzes: 1,
        attempts: attempts.length,
        studyDates: [],
      };
      return ok(stats);
    },
    integrity: async () => ok({ ok: true, result: ['ok (preview data)'], foreignKeys: [] }),
    backups: async () => ok([]),
    backup: async () => fail('Backups are written by the desktop app.'),
    restore: async () => fail('Restore is available in the desktop app.'),
    applyRestore: async () => fail('Restore is available in the desktop app.'),
    exportCourse: async () => fail('File exports open a native save dialog, available in the desktop app.'),
    importCourse: async () => fail('File imports open a native dialog, available in the desktop app.'),
    exportNotes: async () => fail('File exports open a native save dialog, available in the desktop app.'),
  },
};
