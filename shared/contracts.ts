/**
 * Shared contracts between the Electron main process and the renderer.
 * Types only — the main process is plain CommonJS JavaScript.
 *
 * The `Api` interface below implements API_AND_INTEGRATION_REPORT.md §3, group
 * by group. Every method returns `Result<T>` so the renderer can render a
 * specific error instead of catching a stack trace.
 */

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode | string; message: string; detail?: unknown } };

export type ErrorCode =
  | 'INVALID_URL'
  | 'SOURCE_UNAVAILABLE'
  | 'TRANSCRIPT_MISSING'
  | 'AI_UNREACHABLE'
  | 'AI_TIMEOUT'
  | 'AI_INVALID_JSON'
  | 'AI_SCHEMA_VIOLATION'
  | 'MODEL_MISSING'
  | 'BUSY'
  | 'DB_ERROR'
  | 'EXPORT_FAILED'
  | 'BACKUP_CORRUPT'
  | 'NOT_CONFIGURED'
  | 'CANCELLED'
  | 'RATE_LIMITED'
  | 'SLUG_COLLISION'
  | 'MIGRATION_REQUIRED'
  | 'PLAYER_NOT_READY'
  | 'PLACEMENT_INCOMPLETE'
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_FORMAT'
  | 'DATA_INTEGRITY'
  | 'EMPTY_PLAYLIST';

export interface Course {
  id: string;
  title: string;
  sourceTitle?: string;
  mainSubject?: string;
  courseCategory?: string;
  difficultyLevel?: string;
  learningOutcome?: string;
  titleManual?: boolean;
  slug?: string;
  description: string;
  status: 'draft' | 'building' | 'ready' | 'needs_transcript' | 'failed' | string;
  statusDetail: string;
  sourceType: string;
  sourceKind: 'video' | 'playlist' | 'import' | string;
  sourceUrl: string;
  sourceId: string;
  thumbnailUrl: string;
  estimatedMinutes: number;
  totalLessons: number;
  minutesPerDay: number;
  dayCount: number;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string | null;
  lessonCount: number;
  doneCount: number;
  watchedCount: number;
  quizCount: number;
  skippedCount: number;
  totalSeconds: number;
  watchedSeconds: number;
  lessons?: Lesson[];
  videos?: Video[];
  modules?: { id: string; title: string; position: number }[];
  plan?: Plan | null;
  job?: Job | null;
  placement?: PlacementResult | null;
  conceptAccuracy?: { tag: string; correct: number; total: number; accuracy: number }[];
}

export interface Lesson {
  id: string;
  courseId: string;
  moduleId: string;
  videoId: string | null;
  position: number;
  title: string;
  summary: string;
  notesMd: string;
  revisionMd: string;
  concepts: { tag: string; timestampSeconds: number }[];
  takeaways: string[];
  examples: string[];
  faq: { q: string; a: string }[];
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  status: string;
  source: 'ai' | 'local' | 'imported' | string;
  day: number;
  skipped: boolean;
  watched: boolean;
  watchedSeconds: number;
  quizDone: boolean;
  done: boolean;
  generationError: string;
  generationStatus: 'idle' | 'running' | 'complete' | 'failed' | 'cancelled' | 'stale' | string;
  notesStale?: boolean;
  generationUpdatedAt: string | null;
  quizStatus: 'idle' | 'running' | 'complete' | 'failed' | 'cancelled' | string;
  quizError: string;
  progressSeconds?: number;
  progressStatus?: string;
  course?: Course | null;
  video?: Video | null;
  transcript?: Transcript | null;
  quiz?: Quiz | null;
  notes?: Note[];
  bookmarks?: Bookmark[];
}

export interface Video {
  id: string;
  youtubeId: string;
  title: string;
  channel: string;
  durationSeconds: number;
  thumbnailUrl: string;
  transcriptStatus: string;
  transcriptError: string;
  path1Outcome?: string | null;
}

export interface Transcript {
  id: string;
  videoId: string;
  source: 'timedtext' | 'imported' | 'pasted' | 'description' | string;
  language: string;
  text: string;
  cues: { start: number; end: number; text: string }[];
  wordCount: number;
  /** Why the public timed-text attempt failed, if it did: ok | empty_body | rate_limited | error. */
  path1Outcome?: string | null;
  createdAt: string;
}

export interface Note {
  id: string;
  courseId: string;
  lessonId: string | null;
  body: string;
  timestampSeconds: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface Bookmark {
  id: string;
  courseId: string;
  lessonId: string | null;
  label: string;
  note?: string;
  timestampSeconds: number;
  createdAt: string;
}

export type QuestionType = 'mcq' | 'tf' | 'multi' | 'short';

export interface Question {
  id: string;
  quizId?: string;
  position?: number;
  type: QuestionType;
  prompt: string;
  options: string[];
  correct?: unknown;
  explanation: string;
  conceptTag: string | null;
  timestampSeconds: number | null;
}

export interface Quiz {
  id: string;
  courseId: string;
  lessonId: string | null;
  kind: string;
  title: string;
  /** Honest limitation, e.g. fewer distinct questions than requested. */
  note?: string;
  createdAt?: string;
  questions: Question[];
}

export interface ChapterSummary {
  id: string;
  courseId: string;
  lessonId: string;
  startSeconds: number;
  endSeconds: number;
  content: {
    summaryMd?: string;
    concepts?: string[];
    keyFacts?: string[];
    definitions?: { term: string; definition: string }[];
  };
  source: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChapterFlashcard {
  id: string;
  courseId: string;
  lessonId: string;
  startSeconds: number;
  endSeconds: number;
  question: string;
  answer: string;
  conceptTag: string;
  timestampSeconds: number;
  source: string;
  createdAt: string;
  updatedAt: string;
}

/** Live generation progress from the main process (no invented percentages). */
export type GenerationProgress = {
  kind: 'notes' | 'quiz' | 'summary' | 'flashcard';
  lessonId: string;
  state: 'preparing' | 'processing' | 'generating' | 'validating' | 'saving' | 'complete' | 'failed' | 'cancelled';
  message: string;
  elapsedMs: number;
};

export interface OllamaModel {
  name: string;
  size: number;
  modifiedAt: string;
  family: string;
  parameters: string;
}

export interface QuizResult {
  attemptId: string;
  score: number;
  max: number;
  perQuestion: { questionId: string; correct: boolean; conceptTag: string | null }[];
  details: {
    id: string;
    type: QuestionType;
    prompt: string;
    options: string[];
    correct: unknown;
    given: unknown;
    correctFlag: boolean;
    explanation: string;
    timestampSeconds: number | null;
    conceptTag: string | null;
  }[];
}

export interface PlacementTest {
  id: string;
  courseId: string;
  status: string;
  createdAt: string;
  questions: Question[];
}

export interface PlacementResult {
  id?: string;
  score: number;
  max: number;
  knownConcepts?: string[];
  weakConcepts?: string[];
  concepts?: { tag: string; score: number; known: boolean }[];
  skippedLessonIds: string[];
  reducedSeconds?: number;
  recommendedLessonId: string | null;
  recommendedLessonTitle?: string;
  completedAt?: string;
}

export interface PlanDay {
  id: string;
  index: number;
  date: string;
  lessonIds: string[];
  minutes: number;
  done: boolean;
}

export interface Plan {
  id: string;
  courseId: string;
  minutesPerDay: number;
  startDate: string;
  daysPerWeek: number;
  createdAt: string;
  days: PlanDay[];
}

export interface Job {
  id: string;
  courseId: string;
  status: string;
  progress: number;
  message: string;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export type BuildProgress =
  | { state: 'queued'; jobId: string }
  | { state: 'resolving'; jobId: string; message: string }
  | { state: 'transcribing'; jobId: string; message: string }
  | { state: 'segmenting'; jobId: string; message: string }
  | { state: 'generating'; jobId: string; lessonId: string; lessonIndex: number; total: number }
  | { state: 'validating'; jobId: string; lessonId: string }
  | { state: 'lesson_ready'; jobId: string; lessonId: string }
  | { state: 'failed'; jobId?: string; lessonId?: string; error: { code: string; message: string } }
  | { state: 'complete'; jobId: string; courseId: string };

export interface AppInfo {
  name: string;
  version: string;
  dataRoot: string;
  dbPath: string;
  logFile: string;
  platform: string;
  isDesktop: boolean;
  /** Loopback origin of the YouTube embed wrapper (desktop only). */
  embedOrigin?: string | null;
  firstRun: boolean;
}

export interface SettingsInfo {
  ai: { provider: 'none' | 'ollama' | 'openai-compatible' | string; baseUrl: string; model: string; hasKey: boolean; timeoutMs: number };
  theme: 'light' | 'dark' | 'system' | string;
  defaultMinutesPerDay: number;
  dataRoot: string;
  logFile: string;
  firstRun: boolean;
}

export interface Inspection {
  kind: 'video' | 'playlist';
  videoId?: string;
  playlistId?: string;
  video?: {
    youtubeId: string;
    title: string;
    channel: string;
    durationSeconds: number;
    description: string;
    chapters: { seconds: number; title: string }[];
    thumbnail: string;
  };
  playlist?: { playlistId: string; title: string; videoIds: string[] };
}

export interface Stats {
  courses: number;
  lessons: number;
  doneLessons: number;
  notes: number;
  quizzes: number;
  attempts: number;
  studyDates: string[];
}

export interface BackupInfo {
  id: string;
  path: string;
  kind: string;
  sizeBytes: number;
  createdAt: string;
}

export interface Api {
  app: {
    info(): Promise<Result<AppInfo>>;
    openExternal(url: string): Promise<Result<{ opened: boolean }>>;
    openDataDir(): Promise<Result<{ opened: boolean }>>;
  };
  settings: {
    get(): Promise<Result<SettingsInfo>>;
    setAI(patch: { provider?: string; baseUrl?: string; model?: string; apiKey?: string; timeoutMs?: number }): Promise<Result<SettingsInfo['ai']>>;
    set(key: string, value: string): Promise<Result<unknown>>;
    testAI(): Promise<Result<{ ok: boolean }>>;
    logs(): Promise<Result<Record<string, unknown>[]>>;
  };
  ai: {
    models(baseUrl?: string): Promise<Result<{ baseUrl: string; models: OllamaModel[] }>>;
    validateModel(model: string, baseUrl?: string): Promise<Result<{ ok: boolean; model: string; baseUrl: string }>>;
  };
  generation: {
    cancel(kind: 'notes' | 'quiz', lessonId: string): Promise<Result<{ cancelled: boolean }>>;
    onProgress(callback: (payload: GenerationProgress) => void): () => void;
  };
  source: {
    inspect(url: string): Promise<Result<Inspection>>;
  };
  courses: {
    list(): Promise<Result<Course[]>>;
    get(id: string): Promise<Result<Course>>;
    createFromSource(input: { url: string; minutesPerDay?: number; generateNotes?: boolean }): Promise<Result<{ courseId: string; jobId: string; inspection: Inspection }>>;
    update(id: string, patch: Partial<Course>): Promise<Result<Course>>;
    remove(id: string): Promise<Result<{ deleted: boolean }>>;
  };
  transcripts: {
    get(videoId: string): Promise<Result<Transcript | null>>;
    fetch(videoId: string): Promise<Result<{ saved: boolean; reason?: string; message?: string; transcript?: Transcript }>>;
    importFile(input: { courseId?: string; videoId?: string }): Promise<Result<{ saved?: boolean; cancelled?: boolean; videoId?: string; cueCount?: number; source?: string }>>;
    paste(input: { courseId?: string; videoId?: string; text: string }): Promise<Result<{ saved: boolean; videoId: string; cueCount: number; source: string }>>;
  };
  build: {
    start(input: { courseId: string; allowDescriptionOnly?: boolean; generateNotes?: boolean }): Promise<Result<{ jobId: string }>>;
    status(courseId: string): Promise<Result<Job | null>>;
    cancel(jobId: string): Promise<Result<{ ok: boolean }>>;
    onProgress(callback: (payload: BuildProgress) => void): () => void;
  };
  lessons: {
    get(id: string): Promise<Result<Lesson>>;
    setFlag(id: string, flag: 'watched' | 'quiz_done' | 'done' | 'skipped', value: boolean): Promise<Result<Lesson>>;
    generateNotes(id: string): Promise<Result<Lesson>>;
    update(id: string, patch: { title?: string; summary?: string; startSeconds?: number; endSeconds?: number }): Promise<Result<Lesson>>;
    regenerateTitle(id: string): Promise<Result<Lesson>>;
  };
  progress: {
    set(input: { courseId: string; lessonId: string; positionSeconds: number; status?: string; playbackRate?: number }): Promise<Result<unknown>>;
    get(courseId: string): Promise<Result<unknown[]>>;
  };
  notes: {
    list(input: { courseId?: string; lessonId?: string }): Promise<Result<Note[]>>;
    create(input: { courseId: string; lessonId?: string; body: string; timestampSeconds?: number }): Promise<Result<Note>>;
    update(id: string, body: string): Promise<Result<Note>>;
    remove(id: string): Promise<Result<{ deleted: boolean }>>;
    search(query: string): Promise<Result<Note[]>>;
  };
  bookmarks: {
    list(input: { courseId?: string; lessonId?: string }): Promise<Result<Bookmark[]>>;
    create(input: { courseId: string; lessonId?: string; label: string; note?: string; timestampSeconds: number }): Promise<Result<Bookmark>>;
    update(id: string, patch: { label?: string; note?: string; timestampSeconds?: number }): Promise<Result<Bookmark>>;
    remove(id: string): Promise<Result<{ deleted: boolean }>>;
  };
  quizzes: {
    forLesson(lessonId: string): Promise<Result<Quiz | null>>;
    generate(lessonId: string): Promise<Result<Quiz>>;
    submit(quizId: string, answers: Record<string, unknown>): Promise<Result<QuizResult>>;
    history(quizId: string): Promise<Result<{ id: string; score: number; max: number; startedAt: string; completedAt: string }[]>>;
  };
  summaries: {
    list(lessonId: string): Promise<Result<ChapterSummary[]>>;
    generate(lessonId: string): Promise<Result<ChapterSummary>>;
    remove(id: string): Promise<Result<true>>;
  };
  flashcards: {
    list(lessonId: string): Promise<Result<ChapterFlashcard[]>>;
    generate(lessonId: string): Promise<Result<ChapterFlashcard[]>>;
    remove(id: string): Promise<Result<true>>;
  };
  placement: {
    get(courseId: string): Promise<Result<{ test: PlacementTest | null; result: PlacementResult | null }>>;
    create(courseId: string): Promise<Result<{ test: PlacementTest }>>;
    submit(testId: string, answers: Record<string, unknown>): Promise<Result<PlacementResult>>;
    restore(courseId: string): Promise<Result<{ restored: boolean }>>;
  };
  plans: {
    get(courseId: string): Promise<Result<Plan | null>>;
    create(input: { courseId: string; minutesPerDay: number; startDate?: string }): Promise<Result<Plan>>;
  };
  data: {
    stats(): Promise<Result<Stats>>;
    integrity(): Promise<Result<{ ok: boolean; result: string[]; foreignKeys: unknown[] }>>;
    backups(): Promise<Result<BackupInfo[]>>;
    backup(): Promise<Result<{ path: string; sizeBytes: number }>>;
    restore(): Promise<Result<{ cancelled?: boolean; staging?: string; requiresRestart?: boolean }>>;
    applyRestore(staging: string): Promise<Result<{ restored: boolean }>>;
    exportCourse(courseId: string): Promise<Result<{ path?: string; cancelled?: boolean }>>;
    importCourse(): Promise<Result<{ courseId?: string; cancelled?: boolean }>>;
    exportNotes(input: { courseId: string; lessonId?: string; format: 'md' | 'docx' | 'pdf' }): Promise<Result<{ path?: string; cancelled?: boolean }>>;
  };
}

declare global {
  interface Window {
    api?: Api;
  }
}
