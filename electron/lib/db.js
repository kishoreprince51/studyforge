'use strict';
/**
 * SQLite persistence layer.
 *
 * Uses the built-in `node:sqlite` driver (no native modules, works inside
 * Electron's bundled Node). Schema changes are applied through the ordered
 * MIGRATIONS list and recorded in schema_migrations, so upgrading an existing
 * database is safe and repeatable.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createLogger } = require('./log');

const log = createLogger('db');

function uid(prefix) {
  const id = crypto.randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

function now() {
  return new Date().toISOString();
}

const MIGRATIONS = [
  {
    version: 1,
    name: 'initial-schema',
    sql: `
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE courses (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  difficulty TEXT NOT NULL DEFAULT 'beginner',
  prerequisites_json TEXT NOT NULL DEFAULT '[]',
  objectives_json TEXT NOT NULL DEFAULT '[]',
  source_type TEXT NOT NULL DEFAULT 'manual',
  source_url TEXT,
  source_id TEXT,
  thumbnail_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  status_detail TEXT,
  ai_provider TEXT,
  estimated_minutes INTEGER NOT NULL DEFAULT 0,
  total_lessons INTEGER NOT NULL DEFAULT 0,
  skipped_lessons INTEGER NOT NULL DEFAULT 0,
  start_lesson_id TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_opened_at TEXT
);
CREATE INDEX idx_courses_status ON courses(status);
CREATE INDEX idx_courses_updated ON courses(updated_at DESC);

CREATE TABLE modules (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_modules_course ON modules(course_id, position);

CREATE TABLE videos (
  id TEXT PRIMARY KEY,
  youtube_id TEXT NOT NULL UNIQUE,
  title TEXT,
  channel TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  thumbnail_url TEXT,
  published_at TEXT,
  transcript_status TEXT NOT NULL DEFAULT 'unknown',
  transcript_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE transcripts (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  content_text TEXT NOT NULL,
  segments_json TEXT NOT NULL DEFAULT '[]',
  word_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_transcripts_video ON transcripts(video_id);

CREATE TABLE lessons (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  module_id TEXT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  notes_md TEXT NOT NULL DEFAULT '',
  revision_md TEXT NOT NULL DEFAULT '',
  concepts_json TEXT NOT NULL DEFAULT '[]',
  takeaways_json TEXT NOT NULL DEFAULT '[]',
  examples_json TEXT NOT NULL DEFAULT '[]',
  faq_json TEXT NOT NULL DEFAULT '[]',
  video_id TEXT REFERENCES videos(id) ON DELETE SET NULL,
  transcript_id TEXT REFERENCES transcripts(id) ON DELETE SET NULL,
  start_seconds INTEGER NOT NULL DEFAULT 0,
  end_seconds INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  generation_error TEXT,
  source TEXT NOT NULL DEFAULT 'ai',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_lessons_course ON lessons(course_id, position);
CREATE INDEX idx_lessons_module ON lessons(module_id, position);

CREATE TABLE user_notes (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lesson_id TEXT REFERENCES lessons(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '',
  timestamp_seconds INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_notes_lesson ON user_notes(lesson_id);

CREATE TABLE quizzes (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lesson_id TEXT REFERENCES lessons(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'lesson',
  title TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_quizzes_course ON quizzes(course_id, kind);
CREATE INDEX idx_quizzes_lesson ON quizzes(lesson_id);

CREATE TABLE questions (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  type TEXT NOT NULL,
  prompt TEXT NOT NULL,
  options_json TEXT NOT NULL DEFAULT '[]',
  correct_json TEXT NOT NULL DEFAULT '[]',
  explanation TEXT NOT NULL DEFAULT '',
  concept_tag TEXT,
  timestamp_seconds INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_questions_quiz ON questions(quiz_id, position);

CREATE TABLE quiz_attempts (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lesson_id TEXT REFERENCES lessons(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  score REAL NOT NULL DEFAULT 0,
  max_score REAL NOT NULL DEFAULT 0,
  answers_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX idx_attempts_quiz ON quiz_attempts(quiz_id, started_at DESC);

CREATE TABLE question_history (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  attempt_id TEXT NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  concept_tag TEXT,
  given_json TEXT NOT NULL DEFAULT '[]',
  is_correct INTEGER NOT NULL DEFAULT 0,
  answered_at TEXT NOT NULL
);
CREATE INDEX idx_history_concept ON question_history(course_id, concept_tag);

CREATE TABLE placement_tests (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'ready',
  questions_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX idx_placement_course ON placement_tests(course_id, created_at DESC);

CREATE TABLE placement_results (
  id TEXT PRIMARY KEY,
  test_id TEXT NOT NULL REFERENCES placement_tests(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  score REAL NOT NULL DEFAULT 0,
  max_score REAL NOT NULL DEFAULT 0,
  strong_concepts_json TEXT NOT NULL DEFAULT '[]',
  weak_concepts_json TEXT NOT NULL DEFAULT '[]',
  skipped_lesson_ids_json TEXT NOT NULL DEFAULT '[]',
  recommended_lesson_id TEXT,
  answers_json TEXT NOT NULL DEFAULT '[]',
  completed_at TEXT NOT NULL
);

CREATE TABLE learning_plans (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  minutes_per_day INTEGER NOT NULL DEFAULT 30,
  start_date TEXT NOT NULL,
  days_per_week INTEGER NOT NULL DEFAULT 7,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_plans_course ON learning_plans(course_id, is_active);

CREATE TABLE plan_days (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES learning_plans(id) ON DELETE CASCADE,
  day_index INTEGER NOT NULL,
  date TEXT NOT NULL,
  lesson_ids_json TEXT NOT NULL DEFAULT '[]',
  planned_minutes INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_plan_days_plan ON plan_days(plan_id, day_index);

CREATE TABLE study_sessions (
  id TEXT PRIMARY KEY,
  course_id TEXT REFERENCES courses(id) ON DELETE CASCADE,
  lesson_id TEXT REFERENCES lessons(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'study',
  started_at TEXT NOT NULL,
  ended_at TEXT,
  seconds INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_sessions_started ON study_sessions(started_at);

CREATE TABLE progress (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'not_started',
  position_seconds INTEGER NOT NULL DEFAULT 0,
  playback_rate REAL NOT NULL DEFAULT 1,
  completed_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (course_id, lesson_id)
);
CREATE INDEX idx_progress_course ON progress(course_id);

CREATE TABLE bookmarks (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lesson_id TEXT REFERENCES lessons(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  timestamp_seconds INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_bookmarks_course ON bookmarks(course_id);

CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  course_id TEXT REFERENCES courses(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  progress REAL NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}',
  result_json TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_jobs_status ON jobs(status, created_at);

CREATE TABLE backups (
  id TEXT PRIMARY KEY,
  file_path TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'manual',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
`,
  },
  {
    version: 2,
    name: 'lesson-video-scoping',
    // Courses built from a playlist can reuse the same YouTube video id across
    // courses; lessons therefore keep their own copy of the segment bounds and
    // the video row is shared by youtube_id only.
    sql: `
CREATE INDEX idx_lessons_video ON lessons(video_id);
CREATE INDEX idx_videos_ytid ON videos(youtube_id);
`,
  },
  {
    version: 3,
    name: 'course-plan-and-lesson-state',
    sql: `
ALTER TABLE courses ADD COLUMN slug TEXT;
ALTER TABLE courses ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'video';
ALTER TABLE courses ADD COLUMN building INTEGER NOT NULL DEFAULT 0;
ALTER TABLE courses ADD COLUMN minutes_per_day INTEGER NOT NULL DEFAULT 30;
ALTER TABLE courses ADD COLUMN day_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE courses ADD COLUMN modules_visible INTEGER NOT NULL DEFAULT 1;

ALTER TABLE lessons ADD COLUMN day INTEGER NOT NULL DEFAULT 1;
ALTER TABLE lessons ADD COLUMN skipped INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lessons ADD COLUMN watched INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lessons ADD COLUMN watched_seconds INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lessons ADD COLUMN quiz_done INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lessons ADD COLUMN done INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX idx_courses_slug ON courses(slug);
CREATE INDEX idx_lessons_day ON lessons(course_id, day, position);

CREATE VIRTUAL TABLE user_notes_fts USING fts5(body, note_id UNINDEXED, tokenize='unicode61');
CREATE TRIGGER user_notes_ai AFTER INSERT ON user_notes BEGIN
  INSERT INTO user_notes_fts(body, note_id) VALUES (new.body, new.id);
END;
CREATE TRIGGER user_notes_ad AFTER DELETE ON user_notes BEGIN
  DELETE FROM user_notes_fts WHERE note_id = old.id;
END;
CREATE TRIGGER user_notes_au AFTER UPDATE OF body ON user_notes BEGIN
  UPDATE user_notes_fts SET body = new.body WHERE note_id = new.id;
END;
`,
  },
  {
    version: 4,
    name: 'spec-completion-roadmaps-versions-caption-outcome',
    // Supplementary work package, adapted to this repository:
    //  - 3 tables required by the 24-table contract (roadmaps, roadmap_stages,
    //    lesson_versions); quiz_kind is not duplicated because quizzes.kind is
    //    the existing column that holds it.
    //  - path1_outcome records why the timed-text path failed.
    //  - lessons FTS5 mirrors the existing user_notes FTS5 contract.
    sql: `
ALTER TABLE transcripts ADD COLUMN path1_outcome TEXT;
ALTER TABLE videos ADD COLUMN path1_outcome TEXT;

CREATE TABLE roadmaps (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  slug TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_roadmaps_slug ON roadmaps(slug);

CREATE TABLE roadmap_stages (
  id TEXT PRIMARY KEY,
  roadmap_id TEXT NOT NULL REFERENCES roadmaps(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(roadmap_id, position)
);
CREATE INDEX idx_roadmap_stages_roadmap ON roadmap_stages(roadmap_id, position);
CREATE INDEX idx_roadmap_stages_course ON roadmap_stages(course_id);

CREATE TABLE lesson_versions (
  id TEXT PRIMARY KEY,
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  content_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_lesson_versions_lesson ON lesson_versions(lesson_id, kind);
CREATE INDEX idx_courses_source ON courses(source_id);
CREATE INDEX idx_notes_course_lesson ON user_notes(course_id, lesson_id);
CREATE INDEX idx_bookmarks_course_lesson ON bookmarks(course_id, lesson_id);

CREATE VIRTUAL TABLE lessons_fts USING fts5(
  title, summary, notes_md, revision_md, concepts_json, takeaways_json, faq_json,
  lesson_id UNINDEXED, tokenize='unicode61'
);
INSERT INTO lessons_fts (title, summary, notes_md, revision_md, concepts_json, takeaways_json, faq_json, lesson_id)
  SELECT title, summary, notes_md, revision_md, concepts_json, takeaways_json, faq_json, id FROM lessons;
CREATE TRIGGER lessons_ai AFTER INSERT ON lessons BEGIN
  INSERT INTO lessons_fts (title, summary, notes_md, revision_md, concepts_json, takeaways_json, faq_json, lesson_id)
  VALUES (new.title, new.summary, new.notes_md, new.revision_md, new.concepts_json, new.takeaways_json, new.faq_json, new.id);
END;
CREATE TRIGGER lessons_ad AFTER DELETE ON lessons BEGIN
  DELETE FROM lessons_fts WHERE lesson_id = old.id;
END;
CREATE TRIGGER lessons_au AFTER UPDATE OF title, summary, notes_md, revision_md, concepts_json, takeaways_json, faq_json ON lessons BEGIN
  DELETE FROM lessons_fts WHERE lesson_id = old.id;
  INSERT INTO lessons_fts (title, summary, notes_md, revision_md, concepts_json, takeaways_json, faq_json, lesson_id)
  VALUES (new.title, new.summary, new.notes_md, new.revision_md, new.concepts_json, new.takeaways_json, new.faq_json, new.id);
END;
`,
  },
  {
    version: 5,
    name: 'generation-lifecycle-and-quiz-note',
    // The generation lifecycle (status + persistent error) is stored with the
    // lesson so it survives navigation and reload. A quiz keeps an optional
    // note when the model could not supply the requested number of distinct
    // questions. Additive only: existing rows keep their data.
    sql: `
ALTER TABLE lessons ADD COLUMN generation_status TEXT NOT NULL DEFAULT 'idle';
ALTER TABLE lessons ADD COLUMN generation_updated_at TEXT;
ALTER TABLE lessons ADD COLUMN quiz_status TEXT NOT NULL DEFAULT 'idle';
ALTER TABLE lessons ADD COLUMN quiz_error TEXT;
ALTER TABLE quizzes ADD COLUMN note TEXT;
`,
  },
  {
    version: 6,
    name: 'ai-course-naming',
    // AI course naming: the original YouTube title is kept separately from
    // the display title, plus the analysed subject fields. `title_manual`
    // protects a name the user typed from later AI overwrites.
    sql: `
ALTER TABLE courses ADD COLUMN source_title TEXT NOT NULL DEFAULT '';
ALTER TABLE courses ADD COLUMN main_subject TEXT NOT NULL DEFAULT '';
ALTER TABLE courses ADD COLUMN course_category TEXT NOT NULL DEFAULT '';
ALTER TABLE courses ADD COLUMN difficulty_level TEXT NOT NULL DEFAULT '';
ALTER TABLE courses ADD COLUMN learning_outcome TEXT NOT NULL DEFAULT '';
ALTER TABLE courses ADD COLUMN title_manual INTEGER NOT NULL DEFAULT 0;
`,
  },
  {
    version: 7,
    name: 'chapter-bookmark-notes-and-stale',
    // Chapter bookmarks gain an optional note. The chapter range/stale rules
    // themselves are enforced in repo.js (they need lesson rows), so this is
    // an additive column only.
    sql: `
ALTER TABLE bookmarks ADD COLUMN note TEXT NOT NULL DEFAULT '';
`,
  },
  {
    version: 8,
    name: 'chapter-summaries-and-flashcards',
    // Chapter-scoped artifacts: a concise academic summary and a set of
    // question/answer flashcards, both owned by a single lesson's chapter
    // interval. Cascade on lesson/course deletion.
    sql: `
CREATE TABLE chapter_summaries (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  start_seconds INTEGER NOT NULL DEFAULT 0,
  end_seconds INTEGER NOT NULL DEFAULT 0,
  content_json TEXT NOT NULL DEFAULT '{}',
  source TEXT NOT NULL DEFAULT 'ai',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_chapter_summaries_lesson ON chapter_summaries(lesson_id);
CREATE INDEX idx_chapter_summaries_course ON chapter_summaries(course_id);

CREATE TABLE chapter_flashcards (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  start_seconds INTEGER NOT NULL DEFAULT 0,
  end_seconds INTEGER NOT NULL DEFAULT 0,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  concept_tag TEXT NOT NULL DEFAULT '',
  timestamp_seconds INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'ai',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_chapter_flashcards_lesson ON chapter_flashcards(lesson_id);
CREATE INDEX idx_chapter_flashcards_course ON chapter_flashcards(course_id);
`,
  },
];

class Database {
  constructor(file) {
    // eslint-disable-next-line global-require
    const { DatabaseSync } = require('node:sqlite');
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.migrate();
    this.integrityCheckedAt = null;
  }

  get raw() {
    return this.db;
  }

  migrate() {
    this.db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );`);
    const applied = new Set(
      this.db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version),
    );
    for (const m of MIGRATIONS) {
      if (applied.has(m.version)) continue;
      this.db.exec('BEGIN');
      try {
        this.db.exec(m.sql);
        this.db
          .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
          .run(m.version, m.name, now());
        this.db.exec('COMMIT');
        log.info('migration applied', { version: m.version, name: m.name });
      } catch (err) {
        this.db.exec('ROLLBACK');
        log.error('migration failed', { version: m.version, error: String(err) });
        throw err;
      }
    }
  }

  all(sql, ...params) {
    return this.db.prepare(sql).all(...params);
  }

  get(sql, ...params) {
    return this.db.prepare(sql).get(...params);
  }

  run(sql, ...params) {
    return this.db.prepare(sql).run(...params);
  }

  transaction(fn) {
    this.db.exec('BEGIN');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* rollback best effort */
      }
      throw err;
    }
  }

  /** Runs SQLite's own consistency checks and reports problems. */
  checkIntegrity() {
    const rows = this.all('PRAGMA integrity_check');
    const result = rows.map((r) => Object.values(r)[0]);
    const fk = this.all('PRAGMA foreign_key_check');
    this.integrityCheckedAt = now();
    return { ok: result.length === 1 && result[0] === 'ok' && fk.length === 0, result, foreignKeys: fk };
  }

  /** VACUUM INTO creates a consistent snapshot even while the DB is in use. */
  snapshotTo(target) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp-${Date.now()}`;
    if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true });
    this.db.prepare('VACUUM INTO ?').run(tmp);
    fs.renameSync(tmp, target);
    return fs.statSync(target).size;
  }

  sizeBytes() {
    const files = [this.file, `${this.file}-wal`, `${this.file}-shm`];
    return files.reduce((sum, f) => (fs.existsSync(f) ? sum + fs.statSync(f).size : sum), 0);
  }

  close() {
    try {
      this.db.close();
    } catch {
      /* already closed */
    }
  }

  /** True when the database has no user content yet (drives the welcome screen). */
  isEmpty() {
    const row = this.get('SELECT COUNT(*) AS n FROM courses');
    return !row || !row.n;
  }
}

let singleton = null;

function openDatabase(file) {
  if (singleton && singleton.file === file) return singleton;
  if (singleton) singleton.close();
  singleton = new Database(file);
  return singleton;
}

function getDatabase() {
  if (!singleton) throw new Error('Database has not been opened yet');
  return singleton;
}

function closeDatabase() {
  if (singleton) {
    singleton.close();
    singleton = null;
  }
}

module.exports = { Database, openDatabase, getDatabase, closeDatabase, uid, now, MIGRATIONS };
