'use strict';
/**
 * Data access. Every statement is parameterised. Rows are mapped to the
 * camelCase shapes the renderer consumes.
 */

const crypto = require('node:crypto');
const { localDateKey } = require('./grading');

const now = () => new Date().toISOString();
const uid = (p) => `${p}_${crypto.randomUUID()}`;

function parseJson(value, fallback) {
  try {
    const out = JSON.parse(value);
    return out ?? fallback;
  } catch {
    return fallback;
  }
}

function slugify(title) {
  const base = String(title || 'course')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'course';
}

/* -------------------------------- courses -------------------------------- */

function mapCourse(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    sourceTitle: row.source_title || '',
    mainSubject: row.main_subject || '',
    courseCategory: row.course_category || '',
    difficultyLevel: row.difficulty_level || '',
    learningOutcome: row.learning_outcome || '',
    titleManual: Boolean(row.title_manual),
    slug: row.slug,
    description: row.description || '',
    status: row.status,
    statusDetail: row.status_detail || '',
    sourceType: row.source_type,
    sourceKind: row.source_kind || 'video',
    sourceUrl: row.source_url || '',
    sourceId: row.source_id || '',
    thumbnailUrl: row.thumbnail_url || '',
    estimatedMinutes: row.estimated_minutes || 0,
    totalLessons: row.total_lessons || 0,
    minutesPerDay: row.minutes_per_day || 30,
    dayCount: row.day_count || 0,
    isArchived: Boolean(row.is_archived),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastOpenedAt: row.last_opened_at || null,
    lessonCount: row.lesson_count ?? row.total_lessons ?? 0,
    doneCount: row.done_count ?? 0,
    watchedCount: row.watched_count ?? 0,
    quizCount: row.quiz_done_count ?? 0,
    skippedCount: row.skipped_count ?? 0,
    totalSeconds: row.total_seconds ?? 0,
    watchedSeconds: row.watched_seconds ?? 0,
  };
}

function createCourse(db, input) {
  const id = uid('crs');
  const stamp = now();
  let slug = `${slugify(input.title)}-${crypto.randomBytes(2).toString('hex')}`;
  for (let i = 0; i < 5; i += 1) {
    const exists = db.get('SELECT id FROM courses WHERE slug = ?', slug);
    if (!exists) break;
    slug = `${slugify(input.title)}-${crypto.randomBytes(2).toString('hex')}`;
  }
  db.run(
    `INSERT INTO courses (id, title, description, difficulty, source_type, source_kind, source_url, source_id,
      thumbnail_url, status, status_detail, minutes_per_day, slug, created_at, updated_at, last_opened_at, source_title)
     VALUES (?, ?, ?, 'beginner', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.title,
    input.description || '',
    input.sourceType || 'youtube',
    input.sourceKind || 'video',
    input.sourceUrl || null,
    input.sourceId || null,
    input.thumbnailUrl || null,
    input.status || 'draft',
    input.statusDetail || '',
    input.minutesPerDay || 30,
    slug,
    stamp,
    stamp,
    stamp,
    input.sourceTitle || '',
  );
  return getCourse(db, id);
}

function updateCourse(db, id, patch) {
  const cols = {
    title: 'title',
    description: 'description',
    status: 'status',
    statusDetail: 'status_detail',
    thumbnailUrl: 'thumbnail_url',
    estimatedMinutes: 'estimated_minutes',
    totalLessons: 'total_lessons',
    minutesPerDay: 'minutes_per_day',
    dayCount: 'day_count',
    building: 'building',
    lastOpenedAt: 'last_opened_at',
    sourceTitle: 'source_title',
    mainSubject: 'main_subject',
    courseCategory: 'course_category',
    difficultyLevel: 'difficulty_level',
    learningOutcome: 'learning_outcome',
  };
  const sets = [];
  const values = [];
  for (const [field, col] of Object.entries(cols)) {
    if (patch[field] === undefined) continue;
    sets.push(`${col} = ?`);
    values.push(patch[field]);
  }
  // A title set through the course-name UI is manual. AI naming never
  // overwrites it. Internal title updates (build pipeline) pass
  // `titleManual: false` explicitly.
  if (patch.title !== undefined && patch.titleManual !== false) {
    sets.push('title_manual = 1');
  } else if (patch.titleManual === false) {
    sets.push('title_manual = 0');
  }
  if (!sets.length) return getCourse(db, id);
  sets.push('updated_at = ?');
  values.push(now(), id);
  db.run(`UPDATE courses SET ${sets.join(', ')} WHERE id = ?`, ...values);
  return getCourse(db, id);
}

function touchCourse(db, id) {
  db.run('UPDATE courses SET last_opened_at = ?, updated_at = ? WHERE id = ?', now(), now(), id);
}

function listCourses(db) {
  const rows = db.all(
    `SELECT c.*,
      (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lesson_count,
      (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.done = 1) AS done_count,
      (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.watched = 1) AS watched_count,
      (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.quiz_done = 1) AS quiz_done_count,
      (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.skipped = 1) AS skipped_count,
      (SELECT COALESCE(SUM(l.end_seconds - l.start_seconds), 0) FROM lessons l WHERE l.course_id = c.id AND l.skipped = 0) AS total_seconds,
      (SELECT COALESCE(SUM(p.position_seconds), 0) FROM progress p WHERE p.course_id = c.id) AS watched_seconds
    FROM courses c
    WHERE c.is_archived = 0
    ORDER BY COALESCE(c.last_opened_at, c.updated_at) DESC`,
  );
  return rows.map(mapCourse);
}

function getCourse(db, id) {
  const row = db.get(
    `SELECT c.*,
      (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lesson_count,
      (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.done = 1) AS done_count,
      (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.watched = 1) AS watched_count,
      (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.quiz_done = 1) AS quiz_done_count,
      (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.skipped = 1) AS skipped_count,
      (SELECT COALESCE(SUM(l.end_seconds - l.start_seconds), 0) FROM lessons l WHERE l.course_id = c.id AND l.skipped = 0) AS total_seconds,
      (SELECT COALESCE(SUM(p.position_seconds), 0) FROM progress p WHERE p.course_id = c.id) AS watched_seconds
    FROM courses c WHERE c.id = ?`,
    id,
  );
  if (!row) return null;
  const course = mapCourse(row);
  course.lessons = listLessons(db, id);
  course.videos = db
    .all(
      `SELECT DISTINCT v.* FROM videos v JOIN lessons l ON l.video_id = v.id WHERE l.course_id = ?`,
      id,
    )
    .map(mapVideo);
  course.modules = db.all('SELECT * FROM modules WHERE course_id = ? ORDER BY position', id);
  course.plan = getActivePlan(db, id);
  return course;
}

function deleteCourse(db, id) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new Error('A course id is required to delete a course.');
  }
  return db.transaction(() => {
    const course = db.get('SELECT id FROM courses WHERE id = ?', id);
    if (!course) throw new Error('Course not found.');
    const videoIds = videoIdsForCourse(db, id);
    db.run('DELETE FROM courses WHERE id = ?', id);
    for (const videoId of videoIds) {
      const stillUsed = db.get('SELECT COUNT(*) AS n FROM lessons WHERE video_id = ?', videoId);
      if (!stillUsed || !stillUsed.n) {
        db.run('DELETE FROM videos WHERE id = ?', videoId);
      }
    }
    return { deleted: true };
  });
}

/* -------------------------------- videos --------------------------------- */

function mapVideo(row) {
  if (!row) return null;
  return {
    id: row.id,
    youtubeId: row.youtube_id,
    title: row.title || '',
    channel: row.channel || '',
    durationSeconds: row.duration_seconds || 0,
    thumbnailUrl: row.thumbnail_url || '',
    transcriptStatus: row.transcript_status || 'unknown',
    transcriptError: row.transcript_error || '',
    path1Outcome: row.path1_outcome || null,
  };
}

function upsertVideo(db, meta) {
  const existing = db.get('SELECT * FROM videos WHERE youtube_id = ?', meta.youtubeId);
  const stamp = now();
  if (existing) {
    db.run(
      `UPDATE videos SET title = ?, channel = ?, duration_seconds = ?, thumbnail_url = ?, updated_at = ? WHERE id = ?`,
      meta.title || existing.title,
      meta.channel || existing.channel,
      meta.durationSeconds || existing.durationSeconds,
      meta.thumbnail || existing.thumbnail_url,
      stamp,
      existing.id,
    );
    return mapVideo(db.get('SELECT * FROM videos WHERE id = ?', existing.id));
  }
  const id = uid('vid');
  db.run(
    `INSERT INTO videos (id, youtube_id, title, channel, duration_seconds, thumbnail_url, transcript_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'unknown', ?, ?)`,
    id,
    meta.youtubeId,
    meta.title || null,
    meta.channel || null,
    meta.durationSeconds || 0,
    meta.thumbnail || null,
    stamp,
    stamp,
  );
  return mapVideo(db.get('SELECT * FROM videos WHERE id = ?', id));
}

function getVideo(db, id) {
  return mapVideo(db.get('SELECT * FROM videos WHERE id = ?', id));
}

function setVideoTranscript(db, videoId, { source, cues, text, error, path1Outcome }) {
  const stamp = now();
  if (source) {
    db.transaction(() => {
      db.run('DELETE FROM transcripts WHERE video_id = ?', videoId);
      db.run(
        `INSERT INTO transcripts (id, video_id, source, language, content_text, segments_json, word_count, created_at, path1_outcome)
         VALUES (?, ?, ?, 'en', ?, ?, ?, ?, ?)`,
        uid('trs'),
        videoId,
        source,
        text || '',
        JSON.stringify(cues || []),
        String(text || '').split(/\s+/).filter(Boolean).length,
        stamp,
        path1Outcome || null,
      );
      db.run('UPDATE videos SET transcript_status = ?, transcript_error = NULL, updated_at = ? WHERE id = ?', source, stamp, videoId);
    });
  } else {
    db.run(
      'UPDATE videos SET transcript_status = ?, transcript_error = ?, path1_outcome = COALESCE(?, path1_outcome), updated_at = ? WHERE id = ?',
      'unavailable',
      error || '',
      path1Outcome || null,
      stamp,
      videoId,
    );
  }
  return getTranscript(db, videoId);
}

function getTranscript(db, videoId) {
  const row = db.get('SELECT * FROM transcripts WHERE video_id = ? ORDER BY created_at DESC LIMIT 1', videoId);
  if (!row) return null;
  return {
    id: row.id,
    videoId: row.video_id,
    source: row.source,
    language: row.language,
    text: row.content_text,
    cues: parseJson(row.segments_json, []),
    wordCount: row.word_count,
    path1Outcome: row.path1_outcome || null,
    createdAt: row.created_at,
  };
}

function videoIdsForCourse(db, courseId) {
  return db
    .all('SELECT DISTINCT video_id FROM lessons WHERE course_id = ? AND video_id IS NOT NULL', courseId)
    .map((r) => r.video_id);
}

/* -------------------------------- lessons -------------------------------- */

function mapLesson(row) {
  if (!row) return null;
  return {
    id: row.id,
    courseId: row.course_id,
    moduleId: row.module_id,
    videoId: row.video_id,
    position: row.position,
    title: row.title,
    summary: row.summary || '',
    notesMd: row.notes_md || '',
    revisionMd: row.revision_md || '',
    concepts: parseJson(row.concepts_json, []),
    takeaways: parseJson(row.takeaways_json, []),
    examples: parseJson(row.examples_json, []),
    faq: parseJson(row.faq_json, []),
    startSeconds: row.start_seconds,
    endSeconds: row.end_seconds,
    durationSeconds: row.duration_seconds || row.end_seconds - row.start_seconds,
    status: row.status,
    source: row.source || 'ai',
    day: row.day || 1,
    skipped: Boolean(row.skipped),
    watched: Boolean(row.watched),
    watchedSeconds: row.watched_seconds || 0,
    quizDone: Boolean(row.quiz_done),
    done: Boolean(row.done),
    generationError: row.generation_error || '',
    generationStatus: row.generation_status || 'idle',
    notesStale: Boolean(row.notes_md) && row.generation_status === 'stale',
    generationUpdatedAt: row.generation_updated_at || null,
    quizStatus: row.quiz_status || 'idle',
    quizError: row.quiz_error || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function listLessons(db, courseId) {
  const rows = db.all(
    `SELECT l.*, p.position_seconds AS progress_seconds, p.status AS progress_status
     FROM lessons l LEFT JOIN progress p ON p.lesson_id = l.id
     WHERE l.course_id = ? ORDER BY l.position`,
    courseId,
  );
  return rows.map((row) => ({ ...mapLesson(row), progressSeconds: row.progress_seconds || 0, progressStatus: row.progress_status || 'not_started' }));
}

function getLesson(db, id) {
  const row = db.get(
    `SELECT l.*, p.position_seconds AS progress_seconds, p.status AS progress_status
     FROM lessons l LEFT JOIN progress p ON p.lesson_id = l.id WHERE l.id = ?`,
    id,
  );
  if (!row) return null;
  const lesson = { ...mapLesson(row), progressSeconds: row.progress_seconds || 0, progressStatus: row.progress_status || 'not_started' };
  lesson.course = getCourse(db, row.course_id);
  lesson.video = row.video_id ? getVideo(db, row.video_id) : null;
  lesson.transcript = row.video_id ? getTranscript(db, row.video_id) : null;
  lesson.quiz = getLessonQuiz(db, id);
  lesson.notes = listNotes(db, { lessonId: id });
  lesson.bookmarks = listBookmarks(db, { lessonId: id });
  return lesson;
}

function createModulesAndLessons(db, courseId, videoId, lessons, moduleTitle) {
  const stamp = now();
  return db.transaction(() => {
    db.run('DELETE FROM lessons WHERE course_id = ?', courseId);
    db.run('DELETE FROM modules WHERE course_id = ?', courseId);
    const moduleIds = new Map();
    const ids = [];
    let position = 0;
    for (const lesson of lessons) {
      const modTitle = lesson.moduleTitle || moduleTitle || 'Lessons';
      let moduleId = moduleIds.get(modTitle);
      if (!moduleId) {
        moduleId = uid('mod');
        moduleIds.set(modTitle, moduleId);
        db.run('INSERT INTO modules (id, course_id, position, title, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)', moduleId, courseId, moduleIds.size, modTitle, '', stamp);
      }
      const id = uid('lsn');
      ids.push(id);
      db.run(
        `INSERT INTO lessons (id, course_id, module_id, position, title, summary, video_id, start_seconds, end_seconds,
          duration_seconds, status, source, day, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, 1, ?, ?)`,
        id,
        courseId,
        moduleId,
        position,
        lesson.title,
        lesson.summary || '',
        videoId,
        lesson.startSeconds,
        lesson.endSeconds,
        lesson.endSeconds - lesson.startSeconds,
        lesson.source || 'ai',
        stamp,
        stamp,
      );
      position += 1;
    }
    return ids;
  });
}

function replaceAllLessons(db, courseId, items) {
  const stamp = now();
  return db.transaction(() => {
    db.run('DELETE FROM lessons WHERE course_id = ?', courseId);
    db.run('DELETE FROM modules WHERE course_id = ?', courseId);
    const moduleIds = new Map();
    const ids = [];
    items.forEach((lesson, position) => {
      const modTitle = lesson.moduleTitle || 'Lessons';
      let moduleId = moduleIds.get(modTitle);
      if (!moduleId) {
        moduleId = uid('mod');
        moduleIds.set(modTitle, moduleId);
        db.run('INSERT INTO modules (id, course_id, position, title, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)', moduleId, courseId, moduleIds.size, modTitle, '', stamp);
      }
      const id = uid('lsn');
      ids.push(id);
      db.run(
        `INSERT INTO lessons (id, course_id, module_id, position, title, summary, video_id, start_seconds, end_seconds,
          duration_seconds, status, source, day, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, 1, ?, ?)`,
        id,
        courseId,
        moduleId,
        position,
        lesson.title,
        lesson.summary || '',
        lesson.videoId || null,
        lesson.startSeconds,
        lesson.endSeconds,
        lesson.endSeconds - lesson.startSeconds,
        lesson.source || 'ai',
        stamp,
        stamp,
      );
    });
    return ids;
  });
}

function updateLessonContent(db, lessonId, content) {
  db.run(
    `UPDATE lessons SET notes_md = ?, revision_md = ?, concepts_json = ?, takeaways_json = ?,
       examples_json = ?, faq_json = ?, status = 'ready', generation_error = NULL,
       generation_status = 'complete', generation_updated_at = ?, source = 'ai', updated_at = ?
     WHERE id = ?`,
    content.notesMd || '',
    content.revisionMd || '',
    JSON.stringify(content.concepts || []),
    JSON.stringify(content.takeaways || []),
    JSON.stringify(content.examples || []),
    JSON.stringify(content.faq || []),
    now(),
    now(),
    lessonId,
  );
  return getLesson(db, lessonId);
}

function markLessonError(db, lessonId, message) {
  db.run(
    `UPDATE lessons SET generation_error = ?, generation_status = 'failed', generation_updated_at = ?, updated_at = ? WHERE id = ?`,
    String(message).slice(0, 500),
    now(),
    now(),
    lessonId,
  );
}

/** Persists the note-generation lifecycle so the UI can show it after reload. */
function setLessonGeneration(db, lessonId, { status, error }) {
  db.run(
    `UPDATE lessons SET generation_status = ?, generation_error = ?, generation_updated_at = ?, updated_at = ? WHERE id = ?`,
    String(status || 'idle'),
    error == null ? null : String(error).slice(0, 500),
    now(),
    now(),
    lessonId,
  );
  return getLesson(db, lessonId);
}

/** Persists the quiz-generation lifecycle separately from notes. */
function setLessonQuizStatus(db, lessonId, { status, error }) {
  db.run(
    `UPDATE lessons SET quiz_status = ?, quiz_error = ?, updated_at = ? WHERE id = ?`,
    String(status || 'idle'),
    error == null ? null : String(error).slice(0, 500),
    now(),
    lessonId,
  );
  return getLesson(db, lessonId);
}

const LESSON_FLAGS = new Set(['watched', 'quiz_done', 'done', 'skipped']);
function updateLesson(db, lessonId, patch) {
  const row = db.get('SELECT * FROM lessons WHERE id = ?', lessonId);
  if (!row) throw new Error('Lesson not found.');
  const start = patch.startSeconds !== undefined ? Math.round(Number(patch.startSeconds)) : row.start_seconds;
  const end = patch.endSeconds !== undefined ? Math.round(Number(patch.endSeconds)) : row.end_seconds;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
    throw new Error('Chapter range is invalid: end must be after start and start cannot be negative.');
  }
  const sibling = db.get(
    `SELECT id FROM lessons WHERE course_id = ? AND video_id IS ? AND id != ? AND start_seconds < ? AND end_seconds > ? LIMIT 1`,
    row.course_id,
    row.video_id,
    lessonId,
    end,
    start,
  );
  if (sibling) throw new Error('Chapter range overlaps another chapter in this course.');
  const video = row.video_id ? db.get('SELECT duration_seconds FROM videos WHERE id = ?', row.video_id) : null;
  if (video && video.duration_seconds && end > video.duration_seconds) {
    throw new Error('Chapter end is beyond the video duration.');
  }
  const allowed = {
    title: 'title',
    summary: 'summary',
    startSeconds: 'start_seconds',
    endSeconds: 'end_seconds',
    source: 'source',
  };
  const sets = [];
  const values = [];
  for (const [field, col] of Object.entries(allowed)) {
    if (patch[field] === undefined) continue;
    sets.push(`${col} = ?`);
    values.push(field === 'startSeconds' || field === 'endSeconds' ? (field === 'startSeconds' ? start : end) : patch[field]);
  }
  if (patch.startSeconds !== undefined || patch.endSeconds !== undefined) {
    sets.push('duration_seconds = ?');
    values.push(end - start);
    // Boundaries changed: generated notes/quiz for this chapter are now stale
    // until regenerated. Neighbour chapters are untouched.
    if (row.notes_md || row.generation_status === 'complete') {
      sets.push("generation_status = 'stale'");
    }
  }
  if (!sets.length) return getLesson(db, lessonId);
  sets.push('updated_at = ?');
  values.push(now(), lessonId);
  db.run(`UPDATE lessons SET ${sets.join(', ')} WHERE id = ?`, ...values);
  return getLesson(db, lessonId);
}

function setLessonFlag(db, lessonId, flag, value) {
  if (!LESSON_FLAGS.has(flag)) throw new Error(`Unknown lesson flag ${flag}`);
  db.run(`UPDATE lessons SET ${flag} = ?, updated_at = ? WHERE id = ?`, value ? 1 : 0, now(), lessonId);
  if (flag === 'done' || flag === 'watched') {
    const lesson = db.get('SELECT course_id FROM lessons WHERE id = ?', lessonId);
    if (lesson) db.run('UPDATE courses SET updated_at = ? WHERE id = ?', now(), lesson.course_id);
  }
  return getLesson(db, lessonId);
}

function setLessonDayPlan(db, courseId, dayMap) {
  db.transaction(() => {
    for (const [lessonId, day] of Object.entries(dayMap)) {
      db.run('UPDATE lessons SET day = ? WHERE id = ? AND course_id = ?', day, lessonId, courseId);
    }
  });
}

/* ------------------------------- progress -------------------------------- */

function setProgress(db, courseId, lessonId, patch) {
  const stamp = now();
  db.run(
    `INSERT INTO progress (id, course_id, lesson_id, status, position_seconds, playback_rate, completed_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(course_id, lesson_id) DO UPDATE SET
       status = excluded.status,
       position_seconds = excluded.position_seconds,
       playback_rate = excluded.playback_rate,
       completed_at = COALESCE(excluded.completed_at, progress.completed_at),
       updated_at = excluded.updated_at`,
    uid('prg'),
    courseId,
    lessonId,
    patch.status || 'in_progress',
    Math.max(0, Math.round(Number(patch.positionSeconds) || 0)),
    Number(patch.playbackRate) || 1,
    patch.status === 'completed' ? stamp : null,
    stamp,
  );
  db.run('UPDATE lessons SET watched_seconds = ? WHERE id = ?', Math.max(0, Math.round(Number(patch.positionSeconds) || 0)), lessonId);
  return { ok: true };
}

function getProgress(db, courseId) {
  const rows = db.all('SELECT * FROM progress WHERE course_id = ?', courseId);
  return rows.map((r) => ({
    lessonId: r.lesson_id,
    status: r.status,
    positionSeconds: r.position_seconds,
    playbackRate: r.playback_rate,
    completedAt: r.completed_at,
    updatedAt: r.updated_at,
  }));
}

/* -------------------------------- notes ---------------------------------- */

function mapNote(row) {
  return {
    id: row.id,
    courseId: row.course_id,
    lessonId: row.lesson_id,
    body: row.body,
    timestampSeconds: row.timestamp_seconds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function listNotes(db, { courseId, lessonId } = {}) {
  if (lessonId) return db.all('SELECT * FROM user_notes WHERE lesson_id = ? ORDER BY created_at DESC', lessonId).map(mapNote);
  if (courseId) return db.all('SELECT * FROM user_notes WHERE course_id = ? ORDER BY created_at DESC', courseId).map(mapNote);
  return db.all('SELECT * FROM user_notes ORDER BY created_at DESC LIMIT 500').map(mapNote);
}

function createNote(db, input) {
  const id = uid('nte');
  const stamp = now();
  db.run(
    `INSERT INTO user_notes (id, course_id, lesson_id, body, timestamp_seconds, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.courseId,
    input.lessonId || null,
    String(input.body || ''),
    input.timestampSeconds == null ? null : Math.round(Number(input.timestampSeconds)),
    stamp,
    stamp,
  );
  return mapNote(db.get('SELECT * FROM user_notes WHERE id = ?', id));
}

function updateNote(db, id, body) {
  db.run('UPDATE user_notes SET body = ?, updated_at = ? WHERE id = ?', String(body || ''), now(), id);
  const row = db.get('SELECT * FROM user_notes WHERE id = ?', id);
  return row ? mapNote(row) : null;
}

function deleteNote(db, id) {
  db.run('DELETE FROM user_notes WHERE id = ?', id);
}

function searchNotes(db, query) {
  const q = String(query || '').trim();
  if (!q) return listNotes(db, {});
  const safe = q.replace(/["*^:()]/g, ' ').trim().split(/\s+/).map((w) => `${w}*`).join(' ');
  if (!safe) return [];
  return db
    .all(
      `SELECT n.* FROM user_notes_fts f JOIN user_notes n ON n.id = f.note_id
       WHERE user_notes_fts MATCH ? ORDER BY rank LIMIT 100`,
      safe,
    )
    .map(mapNote);
}

/* ------------------------------- bookmarks ------------------------------- */

function mapBookmark(row) {
  if (!row) return null;
  return {
    id: row.id,
    courseId: row.course_id,
    lessonId: row.lesson_id,
    label: row.label,
    note: row.note || '',
    timestampSeconds: row.timestamp_seconds,
    createdAt: row.created_at,
  };
}

function resolveBookmarkLesson(db, input) {
  const course = db.get('SELECT id FROM courses WHERE id = ?', input.courseId || '');
  if (!course) throw new Error('Course not found.');
  if (!input.lessonId) throw new Error('A lesson (chapter) is required for a chapter bookmark. Bookmarks belong to a chapter.');
  const lesson = db.get('SELECT id, course_id, start_seconds, end_seconds FROM lessons WHERE id = ?', input.lessonId);
  if (!lesson) throw new Error('Lesson not found.');
  if (lesson.course_id !== input.courseId) throw new Error('This lesson does not belong to that course.');
  return lesson;
}

function assertBookmarkInChapter(lesson, timestampSeconds) {
  const ts = Math.round(Number(timestampSeconds));
  if (!Number.isFinite(ts) || ts < lesson.start_seconds || ts >= lesson.end_seconds) {
    throw new Error(`Bookmark timestamp ${ts} is outside the chapter range [${lesson.start_seconds}, ${lesson.end_seconds}).`);
  }
  return ts;
}

function listBookmarks(db, { courseId, lessonId } = {}) {
  if (lessonId) return db.all('SELECT * FROM bookmarks WHERE lesson_id = ? ORDER BY timestamp_seconds', lessonId).map(mapBookmark);
  return db.all('SELECT * FROM bookmarks WHERE course_id = ? ORDER BY created_at DESC', courseId).map(mapBookmark);
}

function createBookmark(db, input) {
  const lesson = resolveBookmarkLesson(db, input);
  const ts = assertBookmarkInChapter(lesson, input.timestampSeconds);
  const dupe = db.get(
    'SELECT id FROM bookmarks WHERE lesson_id = ? AND timestamp_seconds = ? LIMIT 1',
    lesson.id,
    ts,
  );
  if (dupe) throw new Error('A bookmark already exists at this timestamp in this chapter.');
  const id = uid('bkm');
  db.run(
    'INSERT INTO bookmarks (id, course_id, lesson_id, label, note, timestamp_seconds, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id,
    input.courseId,
    lesson.id,
    String(input.label || 'Bookmark'),
    String(input.note || ''),
    ts,
    now(),
  );
  return mapBookmark(db.get('SELECT * FROM bookmarks WHERE id = ?', id));
}

function updateBookmark(db, id, patch) {
  const existing = db.get('SELECT * FROM bookmarks WHERE id = ?', id);
  if (!existing) throw new Error('Bookmark not found.');
  const lesson = db.get('SELECT id, course_id, start_seconds, end_seconds FROM lessons WHERE id = ?', existing.lesson_id);
  if (!lesson) throw new Error('Bookmark chapter not found.');
  const ts = patch.timestampSeconds !== undefined
    ? assertBookmarkInChapter(lesson, patch.timestampSeconds)
    : existing.timestamp_seconds;
  if (ts !== existing.timestamp_seconds) {
    const dupe = db.get('SELECT id FROM bookmarks WHERE lesson_id = ? AND timestamp_seconds = ? AND id != ? LIMIT 1', lesson.id, ts, id);
    if (dupe) throw new Error('A bookmark already exists at this timestamp in this chapter.');
  }
  db.run(
    'UPDATE bookmarks SET label = ?, note = ?, timestamp_seconds = ? WHERE id = ?',
    patch.label !== undefined ? String(patch.label) : existing.label,
    patch.note !== undefined ? String(patch.note) : (existing.note || ''),
    ts,
    id,
  );
  return mapBookmark(db.get('SELECT * FROM bookmarks WHERE id = ?', id));
}

function deleteBookmark(db, id) {
  db.run('DELETE FROM bookmarks WHERE id = ?', id);
}

/* --------------------------- chapter summaries --------------------------- */

function mapChapterSummary(row) {
  if (!row) return null;
  let content = {};
  try { content = JSON.parse(row.content_json || '{}'); } catch { content = {}; }
  return {
    id: row.id,
    courseId: row.course_id,
    lessonId: row.lesson_id,
    startSeconds: row.start_seconds,
    endSeconds: row.end_seconds,
    content,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function listChapterSummaries(db, { courseId, lessonId } = {}) {
  const clauses = [];
  const params = [];
  if (courseId) { clauses.push('course_id = ?'); params.push(courseId); }
  if (lessonId) { clauses.push('lesson_id = ?'); params.push(lessonId); }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  return db.all(`SELECT * FROM chapter_summaries ${where} ORDER BY created_at DESC`, ...params).map(mapChapterSummary);
}

function getChapterSummary(db, id) {
  return mapChapterSummary(db.get('SELECT * FROM chapter_summaries WHERE id = ?', id));
}

function assertChapterOwner(db, courseId, lessonId, startSeconds, endSeconds) {
  const lesson = db.get('SELECT * FROM lessons WHERE id = ?', lessonId);
  if (!lesson) throw new Error('Lesson not found.');
  if (lesson.course_id !== courseId) throw new Error('Lesson does not belong to this course.');
  if (Number(startSeconds) < lesson.start_seconds || Number(endSeconds) > lesson.end_seconds) {
    throw new Error('Chapter range exceeds the lesson bounds.');
  }
  if (Number(startSeconds) >= Number(endSeconds)) throw new Error('Invalid chapter range.');
  return lesson;
}

function createChapterSummary(db, input) {
  assertChapterOwner(db, input.courseId, input.lessonId, input.startSeconds ?? 0, input.endSeconds ?? 0);
  const id = uid('csm');
  const nowTs = now();
  db.run(
    `INSERT INTO chapter_summaries (id, course_id, lesson_id, start_seconds, end_seconds, content_json, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.courseId,
    input.lessonId,
    input.startSeconds ?? 0,
    input.endSeconds ?? 0,
    JSON.stringify(input.content || {}),
    input.source || 'ai',
    nowTs,
    nowTs,
  );
  return getChapterSummary(db, id);
}

function updateChapterSummary(db, id, patch) {
  const existing = getChapterSummary(db, id);
  if (!existing) return null;
  const content = patch.content !== undefined ? patch.content : existing.content;
  const nowTs = now();
  db.run(
    `UPDATE chapter_summaries SET content_json = ?, start_seconds = ?, end_seconds = ?, updated_at = ? WHERE id = ?`,
    JSON.stringify(content || {}),
    patch.startSeconds !== undefined ? patch.startSeconds : existing.startSeconds,
    patch.endSeconds !== undefined ? patch.endSeconds : existing.endSeconds,
    nowTs,
    id,
  );
  return getChapterSummary(db, id);
}

function deleteChapterSummary(db, id) {
  db.run('DELETE FROM chapter_summaries WHERE id = ?', id);
}

function deleteChapterSummariesForLesson(db, lessonId) {
  db.run('DELETE FROM chapter_summaries WHERE lesson_id = ?', lessonId);
}

/* --------------------------- chapter flashcards --------------------------- */

function mapChapterFlashcard(row) {
  if (!row) return null;
  return {
    id: row.id,
    courseId: row.course_id,
    lessonId: row.lesson_id,
    startSeconds: row.start_seconds,
    endSeconds: row.end_seconds,
    question: row.question,
    answer: row.answer,
    conceptTag: row.concept_tag,
    timestampSeconds: row.timestamp_seconds,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function listChapterFlashcards(db, { courseId, lessonId } = {}) {
  const clauses = [];
  const params = [];
  if (courseId) { clauses.push('course_id = ?'); params.push(courseId); }
  if (lessonId) { clauses.push('lesson_id = ?'); params.push(lessonId); }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  return db.all(`SELECT * FROM chapter_flashcards ${where} ORDER BY created_at ASC`, ...params).map(mapChapterFlashcard);
}

function createChapterFlashcard(db, input) {
  assertChapterOwner(db, input.courseId, input.lessonId, input.startSeconds ?? 0, input.endSeconds ?? 0);
  const id = uid('cfc');
  const nowTs = now();
  db.run(
    `INSERT INTO chapter_flashcards (id, course_id, lesson_id, start_seconds, end_seconds, question, answer, concept_tag, timestamp_seconds, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.courseId,
    input.lessonId,
    input.startSeconds ?? 0,
    input.endSeconds ?? 0,
    String(input.question || '').trim(),
    String(input.answer || '').trim(),
    String(input.conceptTag || '').trim(),
    input.timestampSeconds ?? 0,
    input.source || 'ai',
    nowTs,
    nowTs,
  );
  return mapChapterFlashcard(db.get('SELECT * FROM chapter_flashcards WHERE id = ?', id));
}

function deleteChapterFlashcard(db, id) {
  db.run('DELETE FROM chapter_flashcards WHERE id = ?', id);
}

function deleteChapterFlashcardsForLesson(db, lessonId) {
  db.run('DELETE FROM chapter_flashcards WHERE lesson_id = ?', lessonId);
}

/* -------------------------------- quizzes -------------------------------- */

function mapQuestion(row, includeCorrect = true) {
  return {
    id: row.id,
    quizId: row.quiz_id,
    position: row.position,
    type: row.type,
    prompt: row.prompt,
    options: parseJson(row.options_json, []),
    correct: includeCorrect ? parseJson(row.correct_json, []) : undefined,
    explanation: row.explanation,
    conceptTag: row.concept_tag,
    timestampSeconds: row.timestamp_seconds,
  };
}

function createQuiz(db, { courseId, lessonId, kind, title, questions, note }) {
  const stamp = now();
  // Last line of defence: never persist two questions with the same meaning,
  // even if a caller skipped generation-time de-duplication.
  const unique = require('./quiz-dedup').dedupeQuestions(questions).questions;
  if (!unique.length) throw new Error('No distinct quiz questions were produced.');
  questions = unique;
  return db.transaction(() => {
    if (lessonId) {
      const previous = db.get('SELECT id FROM quizzes WHERE lesson_id = ? ORDER BY created_at DESC LIMIT 1', lessonId);
      if (previous) {
        const attempts = db.get('SELECT COUNT(*) AS n FROM quiz_attempts WHERE quiz_id = ?', previous.id).n;
        // Keep a quiz that has history once a new one replaces it; attempts cascade-delete otherwise.
        if (!attempts) db.run('DELETE FROM quizzes WHERE id = ?', previous.id);
      }
    }
    const quizId = uid('qiz');
    db.run(
      'INSERT INTO quizzes (id, course_id, lesson_id, kind, title, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      quizId,
      courseId,
      lessonId || null,
      kind || 'lesson',
      title || 'Quiz',
      note || null,
      stamp,
    );
    (questions || []).forEach((q, i) => {
      db.run(
        `INSERT INTO questions (id, quiz_id, position, type, prompt, options_json, correct_json, explanation, concept_tag, timestamp_seconds, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        uid('qst'),
        quizId,
        i,
        q.type,
        q.prompt,
        JSON.stringify(q.options || []),
        JSON.stringify(q.correct ?? null),
        q.explanation || '',
        q.conceptTag || null,
        q.timestampSeconds == null ? null : Math.round(Number(q.timestampSeconds)),
        stamp,
      );
    });
    return quizId;
  });
}

function getQuiz(db, quizId, includeCorrect = true) {
  const row = db.get('SELECT * FROM quizzes WHERE id = ?', quizId);
  if (!row) return null;
  const questions = db.all('SELECT * FROM questions WHERE quiz_id = ? ORDER BY position', quizId).map((r) => mapQuestion(r, includeCorrect));
  return {
    id: row.id,
    courseId: row.course_id,
    lessonId: row.lesson_id,
    kind: row.kind,
    title: row.title,
    note: row.note || '',
    createdAt: row.created_at,
    questions,
  };
}

function getLessonQuiz(db, lessonId) {
  const row = db.get('SELECT * FROM quizzes WHERE lesson_id = ? ORDER BY created_at DESC LIMIT 1', lessonId);
  return row ? getQuiz(db, row.id, false) : null;
}

function getLessonQuizWithAnswers(db, lessonId) {
  const row = db.get('SELECT id FROM quizzes WHERE lesson_id = ? ORDER BY created_at DESC LIMIT 1', lessonId);
  return row ? getQuiz(db, row.id, true) : null;
}

function getQuizWithAnswers(db, quizId) {
  return getQuiz(db, quizId, true);
}

function recordAttempt(db, { quiz, answers, score, max, perQuestion }) {
  const stamp = now();
  return db.transaction(() => {
    const attemptId = uid('att');
    db.run(
      `INSERT INTO quiz_attempts (id, quiz_id, course_id, lesson_id, started_at, completed_at, score, max_score, answers_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      attemptId,
      quiz.id,
      quiz.courseId,
      quiz.lessonId || null,
      stamp,
      stamp,
      score,
      max,
      JSON.stringify(answers || {}),
    );
    const questions = db.all('SELECT id, concept_tag FROM questions WHERE quiz_id = ?', quiz.id);
    for (const row of perQuestion) {
      const q = questions.find((x) => x.id === row.questionId);
      db.run(
        `INSERT INTO question_history (id, question_id, attempt_id, course_id, concept_tag, given_json, is_correct, answered_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        uid('qhs'),
        row.questionId,
        attemptId,
        quiz.courseId,
        q?.concept_tag || null,
        JSON.stringify(answers?.[row.questionId] ?? null),
        row.correct ? 1 : 0,
        stamp,
      );
    }
    if (quiz.lessonId) {
      db.run('UPDATE lessons SET quiz_done = 1, updated_at = ? WHERE id = ?', stamp, quiz.lessonId);
    }
    return { attemptId, score, max, perQuestion };
  });
}

function quizHistory(db, quizId) {
  return db.all('SELECT * FROM quiz_attempts WHERE quiz_id = ? ORDER BY started_at DESC', quizId).map((r) => ({
    id: r.id,
    score: r.score,
    max: r.max_score,
    startedAt: r.started_at,
    completedAt: r.completed_at,
  }));
}

function conceptAccuracy(db, courseId) {
  const rows = db.all(
    `SELECT q.concept_tag AS tag, SUM(h.is_correct) AS correct, COUNT(*) AS total
     FROM question_history h JOIN questions q ON q.id = h.question_id
     WHERE h.course_id = ? AND q.concept_tag IS NOT NULL
     GROUP BY q.concept_tag ORDER BY total DESC`,
    courseId,
  );
  return rows.map((r) => ({ tag: r.tag, correct: r.correct || 0, total: r.total, accuracy: r.total ? (r.correct || 0) / r.total : 0 }));
}

function allCourseQuestions(db, courseId) {
  return db
    .all(
      `SELECT q.*, z.lesson_id AS lesson_id FROM questions q JOIN quizzes z ON z.id = q.quiz_id WHERE z.course_id = ?`,
      courseId,
    )
    .map((r) => ({ ...mapQuestion(r, true), lessonId: r.lesson_id }));
}

/* ------------------------------- placement ------------------------------- */

function createPlacement(db, courseId, questions) {
  const id = uid('plc');
  db.run(
    'INSERT INTO placement_tests (id, course_id, status, questions_json, created_at) VALUES (?, ?, ?, ?, ?)',
    id,
    courseId,
    'ready',
    JSON.stringify(questions || []),
    now(),
  );
  return { id, questions: (questions || []).map((q) => ({ ...q, correct: undefined })) };
}

function getPlacement(db, id, includeAnswers = false) {
  const row = db.get('SELECT * FROM placement_tests WHERE id = ?', id);
  if (!row) return null;
  const questions = parseJson(row.questions_json, []);
  return {
    id: row.id,
    courseId: row.course_id,
    status: row.status,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    questions: includeAnswers ? questions : questions.map((q) => ({ ...q, correct: undefined })),
  };
}

function latestPlacement(db, courseId) {
  const row = db.get('SELECT id FROM placement_tests WHERE course_id = ? ORDER BY created_at DESC LIMIT 1', courseId);
  return row ? getPlacement(db, row.id, false) : null;
}

function savePlacementResult(db, { testId, courseId, score, max, concepts, skippedLessonIds, recommendedLessonId, answers }) {
  const id = uid('plr');
  const stamp = now();
  return db.transaction(() => {
    const known = concepts.filter((c) => c.known).map((c) => c.tag);
    const weak = concepts.filter((c) => !c.known).map((c) => c.tag);
    db.run(
      `INSERT INTO placement_results (id, test_id, course_id, score, max_score, strong_concepts_json, weak_concepts_json,
        skipped_lesson_ids_json, recommended_lesson_id, answers_json, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      testId,
      courseId,
      score,
      max,
      JSON.stringify(known),
      JSON.stringify(weak),
      JSON.stringify(skippedLessonIds || []),
      recommendedLessonId || null,
      JSON.stringify(answers || {}),
      stamp,
    );
    db.run('UPDATE placement_tests SET status = ?, completed_at = ? WHERE id = ?', 'complete', stamp, testId);
    for (const lessonId of skippedLessonIds || []) {
      db.run('UPDATE lessons SET skipped = 1, updated_at = ? WHERE id = ? AND course_id = ?', stamp, lessonId, courseId);
    }
    return { id, concepts, skippedLessonIds };
  });
}

function latestPlacementResult(db, courseId) {
  const row = db.get('SELECT * FROM placement_results WHERE course_id = ? ORDER BY completed_at DESC LIMIT 1', courseId);
  if (!row) return null;
  return {
    id: row.id,
    score: row.score,
    max: row.max_score,
    knownConcepts: parseJson(row.strong_concepts_json, []),
    weakConcepts: parseJson(row.weak_concepts_json, []),
    skippedLessonIds: parseJson(row.skipped_lesson_ids_json, []),
    recommendedLessonId: row.recommended_lesson_id,
    completedAt: row.completed_at,
  };
}

function restoreSkipped(db, courseId) {
  db.run('UPDATE lessons SET skipped = 0, updated_at = ? WHERE course_id = ? AND skipped = 1', now(), courseId);
}

/* --------------------------------- plans --------------------------------- */

function createPlan(db, { courseId, minutesPerDay, startDate, days }) {
  const id = uid('pln');
  const stamp = now();
  return db.transaction(() => {
    db.run('UPDATE learning_plans SET is_active = 0 WHERE course_id = ?', courseId);
    db.run(
      'INSERT INTO learning_plans (id, course_id, minutes_per_day, start_date, days_per_week, is_active, created_at) VALUES (?, ?, ?, ?, 7, 1, ?)',
      id,
      courseId,
      minutesPerDay,
      startDate,
      stamp,
    );
    days.forEach((d, i) => {
      db.run(
        'INSERT INTO plan_days (id, plan_id, day_index, date, lesson_ids_json, planned_minutes) VALUES (?, ?, ?, ?, ?, ?)',
        uid('pdy'),
        id,
        i,
        d.date,
        JSON.stringify(d.lessonIds),
        Math.round(d.seconds / 60),
      );
    });
    return getActivePlan(db, courseId);
  });
}

function getActivePlan(db, courseId) {
  const plan = db.get('SELECT * FROM learning_plans WHERE course_id = ? AND is_active = 1 ORDER BY created_at DESC LIMIT 1', courseId);
  if (!plan) return null;
  const days = db.all('SELECT * FROM plan_days WHERE plan_id = ? ORDER BY day_index', plan.id).map((d) => ({
    id: d.id,
    index: d.day_index,
    date: d.date,
    lessonIds: parseJson(d.lesson_ids_json, []),
    minutes: d.planned_minutes,
    done: Boolean(d.completed),
  }));
  return {
    id: plan.id,
    courseId: plan.course_id,
    minutesPerDay: plan.minutes_per_day,
    startDate: plan.start_date,
    daysPerWeek: plan.days_per_week,
    createdAt: plan.created_at,
    days,
  };
}

/* --------------------------------- stats --------------------------------- */

function stats(db) {
  const one = (sql) => Object.values(db.get(sql) || {})[0] || 0;
  // Timestamps are stored in UTC; study dates are grouped by the local calendar.
  const sessions = db.all(`SELECT started_at FROM study_sessions WHERE kind = 'study'`).map((r) => r.started_at);
  const completed = db.all(`SELECT updated_at FROM progress WHERE status = 'completed'`).map((r) => r.updated_at);
  return {
    courses: one('SELECT COUNT(*) FROM courses'),
    lessons: one('SELECT COUNT(*) FROM lessons'),
    doneLessons: one('SELECT COUNT(*) FROM lessons WHERE done = 1'),
    notes: one('SELECT COUNT(*) FROM user_notes'),
    quizzes: one('SELECT COUNT(*) FROM quizzes'),
    attempts: one('SELECT COUNT(*) FROM quiz_attempts'),
    studyDates: [...new Set([...sessions, ...completed].filter(Boolean).map((ts) => localDateKey(new Date(ts))))].sort(),
  };
}

function countIn(db, table) {
  const row = db.get(`SELECT COUNT(*) AS n FROM ${table}`);
  return row ? row.n : 0;
}

/* ------------------------------ course export ---------------------------- */

function exportCourseJson(db, courseId) {
  const course = getCourse(db, courseId);
  if (!course) throw Object.assign(new Error('Course not found.'), { code: 'DB_ERROR' });
  const transcripts = {};
  for (const video of course.videos) {
    const t = getTranscript(db, video.id);
    if (t) transcripts[video.youtubeId] = { source: t.source, cues: t.cues, text: t.text };
  }
  return {
    format: 'studyforge.course',
    version: 1,
    exportedAt: now(),
    course: {
      title: course.title,
      description: course.description,
      sourceUrl: course.sourceUrl,
      sourceKind: course.sourceKind,
      minutesPerDay: course.minutesPerDay,
      lessons: course.lessons.map((l) => ({
        title: l.title,
        summary: l.summary,
        notesMd: l.notesMd,
        revisionMd: l.revisionMd,
        concepts: l.concepts,
        takeaways: l.takeaways,
        examples: l.examples,
        faq: l.faq,
        videoYoutubeId: course.videos.find((v) => v.id === l.videoId)?.youtubeId || '',
        startSeconds: l.startSeconds,
        endSeconds: l.endSeconds,
        day: l.day,
        source: l.source,
      })),
      notes: listNotes(db, { courseId }).map((n) => ({ body: n.body, timestampSeconds: n.timestampSeconds })),
    },
    transcripts,
  };
}

module.exports = {
  now,
  uid,
  slugify,
  createCourse,
  updateCourse,
  touchCourse,
  listCourses,
  getCourse,
  deleteCourse,
  upsertVideo,
  getVideo,
  setVideoTranscript,
  getTranscript,
  videoIdsForCourse,
  listLessons,
  getLesson,
  createModulesAndLessons,
  replaceAllLessons,
  updateLessonContent,
  markLessonError,
  setLessonGeneration,
  setLessonQuizStatus,
  setLessonFlag,
  updateLesson,
  setLessonDayPlan,
  setProgress,
  getProgress,
  listNotes,
  createNote,
  updateNote,
  deleteNote,
  searchNotes,
  listBookmarks,
  createBookmark,
  updateBookmark,
  deleteBookmark,
  listChapterSummaries,
  getChapterSummary,
  createChapterSummary,
  updateChapterSummary,
  deleteChapterSummary,
  deleteChapterSummariesForLesson,
  listChapterFlashcards,
  createChapterFlashcard,
  deleteChapterFlashcard,
  deleteChapterFlashcardsForLesson,
  createQuiz,
  getQuiz,
  getLessonQuiz,
  getLessonQuizWithAnswers,
  getQuizWithAnswers,
  recordAttempt,
  quizHistory,
  conceptAccuracy,
  allCourseQuestions,
  createPlacement,
  getPlacement,
  latestPlacement,
  savePlacementResult,
  latestPlacementResult,
  restoreSkipped,
  createPlan,
  getActivePlan,
  stats,
  countIn,
  exportCourseJson,
  mapCourse,
  mapLesson,
  mapVideo,
};
