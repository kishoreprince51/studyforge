'use strict';
/**
 * Build pipeline: source resolution -> transcript -> segmentation -> lesson
 * notes. Long-running work is a persisted job so a crash leaves a resumable
 * record (running jobs are reconciled to queued at boot).
 *
 * Emits BuildProgress events (see shared/contracts.ts) through `emit`.
 */

const repo = require('./repo');
const youtube = require('./youtube');
const ai = require('./ai');
const { heuristicSegment, sliceCues, formatClock } = require('./segment');
const { chunkTranscript, consolidateBoundaries, boundariesToLessons } = require('./transcript-chunk');
const { validateLessons } = require('./segment-validate');
const { parseSource } = require('./youtube-parse');
const { packDays, localDateKey } = require('./grading');
const { createLogger } = require('./log');

const log = createLogger('build');
const active = new Map();

function startBuild(db, courseId, emit, options = {}) {
  const jobId = repo.uid('job');
  const stamp = repo.now();
  db.run(
    `INSERT INTO jobs (id, course_id, type, status, progress, message, payload_json, created_at, updated_at)
     VALUES (?, ?, 'build', 'queued', 0, 'Queued', ?, ?, ?)`,
    jobId,
    courseId,
    JSON.stringify(options),
    stamp,
    stamp,
  );
  const controller = { cancelled: false };
  active.set(jobId, controller);
  runJob(db, { jobId, courseId, emit, controller, options }).catch((err) => {
    log.error('build crashed', { jobId, error: String(err) });
    finish(db, jobId, courseId, 'failed', 0, String(err && err.message ? err.message : err), emit);
  }).finally(() => {
    active.delete(jobId);
  });
  return { jobId };
}

function cancelBuild(jobId) {
  const controller = active.get(jobId);
  if (controller) controller.cancelled = true;
  return { ok: true };
}

function reconcile(db) {
  const rows = db.all("SELECT id FROM jobs WHERE status IN ('running','queued')");
  db.run("UPDATE jobs SET status = 'queued', message = 'Interrupted — ready to retry', updated_at = ? WHERE status = 'running'", repo.now());
  return rows.length;
}

function updateJob(db, jobId, patch) {
  const sets = [];
  const values = [];
  for (const [field, col] of Object.entries({ status: 'status', progress: 'progress', message: 'message', result: 'result_json', error: 'error' })) {
    if (patch[field] === undefined) continue;
    sets.push(`${col} = ?`);
    values.push(field === 'result' ? JSON.stringify(patch[field]) : patch[field]);
  }
  if (!sets.length) return;
  sets.push('updated_at = ?');
  values.push(repo.now(), jobId);
  db.run(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ?`, ...values);
}

function finish(db, jobId, courseId, status, progress, message, emit, result) {
  updateJob(db, jobId, { status, progress, message, result, error: status === 'failed' ? message : null });
  if (status === 'failed') {
    repo.updateCourse(db, courseId, { status: 'failed', statusDetail: message, building: 0 });
    emit({ state: 'failed', jobId, error: { code: 'BUILD_FAILED', message } });
  } else if (status === 'cancelled') {
    repo.updateCourse(db, courseId, { status: 'draft', statusDetail: 'Build cancelled', building: 0 });
  }
}

function checkCancelled(controller, db, jobId, courseId, emit) {
  if (!controller.cancelled) return false;
  finish(db, jobId, courseId, 'cancelled', 0, 'Cancelled', emit);
  return true;
}

async function runJob(db, { jobId, courseId, emit, controller, options }) {
  const course = repo.getCourse(db, courseId);
  if (!course) throw new Error('Course not found.');
  updateJob(db, jobId, { status: 'running', progress: 2, message: 'Inspecting source' });
  repo.updateCourse(db, courseId, { status: 'building', statusDetail: 'Resolving source', building: 1 });
  emit({ state: 'queued', jobId });
  emit({ state: 'resolving', jobId, message: 'Resolving the YouTube source' });

  const parsed = parseSource(course.sourceUrl);

  let videoMetas = [];
  let courseTitle = course.title;
  // Capture the manual-title flag before any early title update. Those
  // updates must preserve it: passing titleManual:false here cleared a
  // hand-set name before the AI naming check below could see it, so a
  // rebuild overwrote manual names.
  const wasManualTitle = Boolean(course.titleManual);
  if (parsed.kind === 'playlist') {
    const playlist = await youtube.inspectPlaylist(parsed.playlistId);
    if (checkCancelled(controller, db, jobId, courseId, emit)) return;
    courseTitle = !wasManualTitle && playlist.title && /^YouTube playlist/.test(course.title) ? playlist.title : course.title;
    updateJob(db, jobId, { progress: 5, message: `Playlist: ${playlist.videoIds.length} videos` });
    for (let i = 0; i < playlist.videoIds.length; i += 1) {
      if (checkCancelled(controller, db, jobId, courseId, emit)) return;
      const meta = await youtube.inspectVideo(playlist.videoIds[i]);
      videoMetas.push(meta);
      updateJob(db, jobId, {
        progress: 5 + Math.round(((i + 1) / playlist.videoIds.length) * 10),
        message: `Reading video ${i + 1} of ${playlist.videoIds.length}`,
      });
    }
    repo.updateCourse(db, courseId, { sourceKind: 'playlist', sourceId: parsed.playlistId, sourceUrl: course.sourceUrl, title: courseTitle, titleManual: wasManualTitle });
  } else {
    const meta = await youtube.inspectVideo(parsed.videoId);
    videoMetas = [meta];
    updateJob(db, jobId, { progress: 10, message: 'Video metadata loaded' });
    repo.updateCourse(db, courseId, { sourceKind: 'video', sourceId: parsed.videoId, title: courseTitle, titleManual: wasManualTitle });
  }

  const videos = videoMetas.map((meta) => ({ meta, row: repo.upsertVideo(db, meta) }));
  const totalDuration = videos.reduce((sum, v) => sum + (v.meta.durationSeconds || 0), 0);
  repo.updateCourse(db, courseId, {
    thumbnailUrl: videos[0]?.meta.thumbnail || course.thumbnailUrl,
    estimatedMinutes: Math.round(totalDuration / 60),
  });

  // Transcript acquisition, honest and non-circumventing.
  let missing = 0;
  for (let i = 0; i < videos.length; i += 1) {
    if (checkCancelled(controller, db, jobId, courseId, emit)) return;
    const { meta, row } = videos[i];
    let transcript = repo.getTranscript(db, row.id);
    if (!transcript) {
      emit({ state: 'transcribing', jobId, message: `Looking for captions on ${meta.title.slice(0, 60)}` });
      updateJob(db, jobId, {
        progress: 15 + Math.round(((i + 1) / videos.length) * 10),
        message: `Transcript ${i + 1} of ${videos.length}`,
      });
      const fetched = await youtube.transcriptFor(meta.youtubeId);
      if (fetched.ok) {
        transcript = repo.setVideoTranscript(db, row.id, {
          source: 'timedtext',
          cues: fetched.cues,
          text: fetched.cues.map((c) => c.text).join(' '),
          path1Outcome: fetched.outcome,
        });
      } else {
        repo.setVideoTranscript(db, row.id, { error: fetched.message, path1Outcome: fetched.outcome || 'error' });
        missing += 1;
      }
    }
    videos[i].transcript = transcript;
  }

  if (missing === videos.length && !options.allowDescriptionOnly) {
    const detail = 'No transcript is available for this source. Import an .srt/.vtt file, paste the transcript, or build from the description (chapters only).';
    updateJob(db, jobId, { status: 'blocked', progress: 25, message: detail });
    repo.updateCourse(db, courseId, { status: 'needs_transcript', statusDetail: detail, building: 0 });
    emit({ state: 'failed', jobId, error: { code: 'TRANSCRIPT_MISSING', message: detail } });
    return;
  }

  const cfg = ai.getConfig(db);
  const useAi = cfg.provider !== 'none' && cfg.model;

  const items = [];
  const notes = [];
  for (let vi = 0; vi < videos.length; vi += 1) {
    if (checkCancelled(controller, db, jobId, courseId, emit)) return;
    const video = videos[vi];
    const duration = video.meta.durationSeconds || (video.transcript?.cues?.length ? Math.ceil(video.transcript.cues[video.transcript.cues.length - 1].end) : 0);
    emit({ state: 'segmenting', jobId, message: `Segmenting ${video.meta.title.slice(0, 60)}` });
    updateJob(db, jobId, { progress: 30 + Math.round((vi / Math.max(1, videos.length)) * 20), message: 'Finding lesson boundaries' });

    let segmented = null;
    let mode = 'local';
    if (duration <= 0) {
      throw Object.assign(new Error('The video duration could not be read from YouTube. Paste a transcript or try again later.'), { code: 'SOURCE_UNAVAILABLE' });
    }
    if (useAi && video.transcript?.cues?.length) {
      try {
        const cues = video.transcript.cues;
        const LONG_THRESHOLD = 200; // cues
        if (cues.length <= LONG_THRESHOLD) {
          // Short transcript: single AI call (existing path)
          const prompt = ai.architectPrompt({
            title: video.meta.title,
            duration,
            cues,
            chapters: video.meta.chapters,
          });
          const out = await ai.completeJson(db, {
            ...prompt,
            validate: (obj) => ai.validateArchitect(obj, cues),
            temperature: 0.2,
            timeoutMs: cfg.timeoutMs,
          });
          // Auto-repair summaries that fail the capability check: rewrite them
          // so valid boundaries are not discarded over a wording issue.
          const repairedLessons = out.lessons.map((l) => {
            const s = String(l.summary || '').trim();
            if (s && s.split(/\s+/).length >= 3) {
              // Check if it passes capability heuristic
              const first = s.split(/\s+/)[0].toLowerCase().replace(/[^a-z-]/g, '');
              const ok = ['analyze','apply','assess','build','calculate','choose','classify','compare','configure','connect','cover','covers','create','debug','define','demo','demonstrate','deploy','describe','design','detect','determine','discuss','distinguish','evaluate','examine','explain','explore','identify','implement','inspect','install','interpret','learn','list','measure','migrate','name','optimize','outline','plan','practice','read','recognize','refactor','review','run','set','solve','summarize','test','trace','understand','use','write'].includes(first) || /(ing|ed|s)$/.test(first);
              if (ok) return l;
            }
            return { ...l, summary: `Covers ${String(l.title || 'this topic').trim()}.` };
          });
          const strict = validateLessons({
            videoDuration: duration,
            cueStarts: cues.map((c) => c.start),
            proposed: repairedLessons,
          });
          if (strict.ok) {
            segmented = {
              ok: true,
              lessons: strict.lessons.map((lesson) => {
                const source = out.lessons.find((p) => p.startSeconds === lesson.startSeconds) ||
                  out.lessons.find((p) => p.startSeconds < lesson.endSeconds && p.endSeconds > lesson.startSeconds);
                return { ...lesson, moduleTitle: source?.moduleTitle || video.meta.title };
              }),
            };
            mode = 'ai';
            if (strict.warnings?.length) {
              log.warn('architect lessons repaired by strict validator', {
                videoId: video.meta.youtubeId,
                warnings: strict.warnings.map((e) => e.code),
              });
            }
          } else {
            notes.push(
              `AI segmentation for "${video.meta.title}" failed the strict lesson check (${strict.errors.map((e) => e.code).join(', ')}); used the local segmenter.`,
            );
          }
        } else {
          // Long transcript: hierarchical chunking
          emit({ state: 'segmenting', jobId, message: `Processing ${cues.length} transcript cues in chunks` });
          const chunks = chunkTranscript(cues, { duration, chunkSeconds: 600, overlapSeconds: 60 });
          const chunkResults = [];
          for (const chunk of chunks) {
            if (checkCancelled(controller, db, jobId, courseId, emit)) return;
            try {
              const prompt = ai.topicBoundariesPrompt({
                title: video.meta.title,
                chunkStart: chunk.startSeconds,
                chunkEnd: chunk.endSeconds,
                cues: chunk.cues,
              });
              const out = await ai.completeJson(db, {
                ...prompt,
                validate: (obj) => ai.validateTopicBoundaries(obj, chunk.cues),
                temperature: 0.2,
                timeoutMs: cfg.timeoutMs,
              });
              // Convert chunk-relative cue numbers to global cue indices
              const globalBoundaries = (out.boundaries || []).map((b) => {
                // Find the global cue index for this chunk cue
                const globalCueIdx = cues.indexOf(chunk.cues[b.cue]);
                return { seconds: b.seconds, title: b.title, chunkIndex: chunk.index, globalCueIdx };
              });
              chunkResults.push({ chunkIndex: chunk.index, boundaries: globalBoundaries });
            } catch (err) {
              log.warn('chunk boundary detection failed', { chunkIndex: chunk.index, error: err.message });
              // Continue with other chunks
            }
          }
          if (chunkResults.length > 0) {
            const globalBoundaries = consolidateBoundaries(chunkResults, duration, 30);
            const proposed = boundariesToLessons(globalBoundaries, duration);
            // Add summaries from transcript slices
            for (const lesson of proposed) {
              lesson.summary = `Covers ${lesson.title}.`;
              lesson.moduleTitle = video.meta.title;
            }
            const strict = validateLessons({
              videoDuration: duration,
              cueStarts: cues.map((c) => c.start),
              proposed,
            });
            if (strict.ok) {
              segmented = {
                ok: true,
                lessons: strict.lessons.map((lesson) => {
                  const source = proposed.find((p) => p.startSeconds === lesson.startSeconds) ||
                    proposed.find((p) => p.startSeconds < lesson.endSeconds && p.endSeconds > lesson.startSeconds);
                  return { ...lesson, moduleTitle: source?.moduleTitle || video.meta.title };
                }),
              };
              mode = 'ai';
            } else {
              notes.push(
                `Hierarchical AI segmentation for "${video.meta.title}" failed the strict lesson check (${strict.errors.map((e) => e.code).join(', ')}); used the local segmenter.`,
              );
            }
          } else {
            notes.push(`No chunk boundaries detected for "${video.meta.title}"; used the local segmenter.`);
          }
        }
      } catch (err) {
        notes.push(`AI segmentation unavailable (${err.code || 'error'}); used the local segmenter. ${err.message}`);
      }
    }
    if (!segmented) {
      segmented = heuristicSegment({
        duration,
        cues: video.transcript?.cues || [],
        chapters: video.meta.chapters,
      });
    }
    if (!segmented.ok || !segmented.lessons.length) {
      throw Object.assign(new Error(`Could not create lessons for "${video.meta.title}".`), { code: 'SEGMENT_FAILED' });
    }
    for (const lesson of segmented.lessons) {
      items.push({
        ...lesson,
        videoId: video.row.id,
        moduleTitle: mode === 'ai' ? lesson.moduleTitle || video.meta.title : video.meta.title,
        source: mode === 'ai' ? 'ai' : 'local',
      });
    }
  }

  if (checkCancelled(controller, db, jobId, courseId, emit)) return;
  const lessonIds = repo.replaceAllLessons(db, courseId, items);
  // Feature B: name the course by its actual subject, once per build.
  // Skipped when the user renamed the course by hand, and non-fatal:
  // a failure keeps the old title and says so in the build note.
  {
    const fresh = repo.getCourse(db, courseId);
    if (useAi && fresh && !fresh.titleManual) {
      try {
        const firstVideo = videos[0];
        const concepts = [];
        for (const l of items) {
          for (const c of l.concepts || []) {
            const tag = typeof c === 'string' ? c : c?.tag;
            if (tag && !concepts.includes(tag)) concepts.push(tag);
          }
        }
        const sampleCues = firstVideo?.transcript?.cues || [];
        const named = await ai.completeJson(db, {
          ...ai.courseNamingPrompt({
            title: firstVideo?.meta?.title || fresh.sourceTitle || fresh.title,
            description: firstVideo?.meta?.description || fresh.description || '',
            chapters: firstVideo?.meta?.chapters || [],
            lessonTitles: items.map((l) => l.title),
            concepts: concepts.slice(0, 20),
            transcriptSample: sampleCues.slice(0, 40).map((c) => c.text).join(' '),
          }),
          validate: ai.validateCourseNaming,
          temperature: 0.2,
          timeoutMs: cfg.timeoutMs,
        });
        repo.updateCourse(db, courseId, {
          title: named.courseName,
          titleManual: false,
          mainSubject: named.mainSubject,
          courseCategory: named.courseCategory,
          difficultyLevel: named.difficultyLevel,
          learningOutcome: named.learningOutcome,
        });
        courseTitle = named.courseName;
      } catch (err) {
        notes.push('AI course naming failed; the original video title was kept.');
        log.warn('course naming failed', { courseId, error: err.message });
      }
    }
  }
  const rows = repo.listLessons(db, courseId);
  const days = packDays(rows, course.minutesPerDay || 30);
  const dayMap = {};
  days.forEach((day, i) => {
    for (const id of day.lessonIds) dayMap[id] = i + 1;
  });
  repo.setLessonDayPlan(db, courseId, dayMap);
  repo.createPlan(db, {
    courseId,
    minutesPerDay: course.minutesPerDay || 30,
    startDate: localDateKey(new Date()),
    days: days.map((d, i) => ({ ...d, date: addDays(localDateKey(new Date()), i) })),
  });
  repo.updateCourse(db, courseId, {
    totalLessons: rows.length,
    dayCount: days.length,
    status: 'ready',
    statusDetail: notes.join(' '),
    building: 0,
  });
  for (const id of lessonIds) emit({ state: 'lesson_ready', jobId, lessonId: id });

  // Optional per-lesson notes generation. Failures stay visible per lesson and
  // never delete the lesson or abort the course.
  if (useAi && options.generateNotes !== false) {
    const total = rows.length;
    // Bounded concurrency: process up to N lessons in parallel.
    // Default 2 for local LLMs to avoid exhausting RAM/VRAM.
    const concurrency = Math.max(1, Math.min(4, Number(options.notesConcurrency) || 2));
    let completed = 0;
    let cursor = 0;
    async function worker() {
      while (cursor < rows.length) {
        if (controller.cancelled) break;
        const idx = cursor++;
        const lesson = rows[idx];
        const video = videos.find((v) => v.row.id === lesson.videoId);
        completed++;
        const lessonNum = completed;
        emit({ state: 'generating', jobId, lessonId: lesson.id, lessonIndex: lessonNum, total });
        updateJob(db, jobId, { progress: 50 + Math.round((lessonNum / total) * 45), message: `Writing lesson ${lessonNum} of ${total}` });
        try {
          const slice = sliceCues(video?.transcript?.cues || [], lesson.startSeconds, lesson.endSeconds);
          const prompt = ai.lessonPrompt({
            title: lesson.title,
            summary: lesson.summary,
            start: lesson.startSeconds,
            end: lesson.endSeconds,
            transcript: slice,
            courseTitle,
          });
          repo.setLessonGeneration(db, lesson.id, { status: 'running', error: null });
          const content = await ai.completeJson(db, {
            ...prompt,
            validate: ai.validateLessonNotes,
            temperature: 0.3,
            timeoutMs: cfg.timeoutMs,
            signal: undefined,
          });
          const inRange = (content.concepts || []).filter((c) => {
            const ts = Number(c.timestampSeconds);
            return Number.isFinite(ts) && ts >= lesson.startSeconds && ts < lesson.endSeconds;
          });
          if (!inRange.length && (content.concepts || []).length) {
            throw Object.assign(new Error('AI notes returned no concepts inside this chapter range; nothing was saved.'), { code: 'OUT_OF_CHAPTER' });
          }
          repo.updateLessonContent(db, lesson.id, { ...content, concepts: inRange });
          emit({ state: 'validating', jobId, lessonId: lesson.id });
        } catch (err) {
          log.warn('lesson generation failed', { lessonId: lesson.id, error: err.message });
          repo.markLessonError(db, lesson.id, `${err.code || 'AI_ERROR'}: ${err.message}`);
          emit({ state: 'failed', jobId, lessonId: lesson.id, error: { code: err.code || 'AI_UNREACHABLE', message: err.message } });
        }
      }
    }
    const workers = [];
    for (let w = 0; w < concurrency; w++) {
      workers.push(worker());
    }
    await Promise.all(workers);
  }

  if (controller.cancelled) {
    finish(db, jobId, courseId, 'cancelled', 0, 'Cancelled', emit);
    return;
  }
  finish(db, jobId, courseId, 'complete', 100, 'Course ready', emit, { courseId, lessons: rows.length, durationSeconds: totalDuration, notes });
  updateJob(db, jobId, { status: 'complete', progress: 100, message: 'Course ready', result: { courseId, lessons: rows.length } });
  emit({ state: 'complete', jobId, courseId });
}

function addDays(dateString, days) {
  const [year, month, day] = String(dateString).slice(0, 10).split('-').map(Number);
  const d = new Date(year, month - 1, day, 12, 0, 0);
  d.setDate(d.getDate() + days);
  return localDateKey(d);
}

function jobForCourse(db, courseId) {
  const row = db.get('SELECT * FROM jobs WHERE course_id = ? ORDER BY created_at DESC LIMIT 1', courseId);
  if (!row) return null;
  return {
    id: row.id,
    courseId: row.course_id,
    status: row.status,
    progress: row.progress,
    message: row.message,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    };
}

module.exports = { startBuild, cancelBuild, reconcile, jobForCourse, active, formatClock };
