'use strict';
/**
 * Manual end-to-end check of the real build pipeline (no Electron window).
 * Usage: node tools/e2e-build.cjs <youtube-video-id>
 *
 * It contacts YouTube for public metadata and captions only. When captions are
 * unavailable (YouTube now commonly returns 0 bytes without a PO token), it
 * supplies evenly spaced synthetic cues *in this throwaway database only* so
 * the segmentation, validation and plan stages still get exercised, and says so
 * in the output. It never writes to the app's real data folder.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Database } = require('../electron/lib/db');
const repo = require('../electron/lib/repo');
const youtube = require('../electron/lib/youtube');
const build = require('../electron/lib/build');
const { synthesiseCues } = require('../electron/lib/transcripts');

const videoId = process.argv[2] || 'XzjSx7u9mGw';

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyforge-e2e-'));
  const db = new Database(path.join(dir, 'studyforge.db'));
  try {
    console.log(`E2E source: https://www.youtube.com/watch?v=${videoId}`);
    const meta = await youtube.inspectVideo(videoId);
    console.log('META', JSON.stringify({ title: meta.title, durationSeconds: meta.durationSeconds, chapters: meta.chapters.length, channel: meta.channel }));

    const transcript = await youtube.transcriptFor(videoId);
    console.log('TRANSCRIPT', transcript.ok ? `timedtext cues=${transcript.cues.length}` : `unavailable (${transcript.reason})`);

    const course = repo.createCourse(db, {
      title: meta.title,
      sourceType: 'youtube',
      sourceKind: 'video',
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
      thumbnailUrl: meta.thumbnail,
      status: 'draft',
      minutesPerDay: 30,
    });
    const video = repo.upsertVideo(db, meta);

    if (transcript.ok) {
      repo.setVideoTranscript(db, video.id, {
        source: 'timedtext',
        cues: transcript.cues,
        text: transcript.cues.map((cue) => cue.text).join(' '),
      });
    } else if (meta.durationSeconds > 0) {
      const words = [
        'This synthetic cue stands in for a caption track that YouTube did not return.',
        'The segmentation and validation stages are being exercised with evenly spaced timestamps.',
        'No content in this throwaway database is presented as transcript-derived in the application.',
      ];
      const cues = [];
      for (let t = 0, i = 0; t < meta.durationSeconds; t += 25, i += 1) {
        cues.push({ start: t, end: Math.min(meta.durationSeconds, t + 25), text: words[i % words.length] });
      }
      repo.setVideoTranscript(db, video.id, { source: 'pasted', cues, text: cues.map((c) => c.text).join(' ') });
      console.log('TRANSCRIPT synthetic cues written for the test only:', cues.length);
    }

    const states = [];
    const { jobId } = build.startBuild(
      db,
      course.id,
      (payload) => {
        states.push(payload.state);
        if (!['lesson_ready', 'validating'].includes(payload.state)) {
          console.log('PROGRESS', payload.state, payload.message || payload.error?.message || '');
        }
      },
      { generateNotes: false },
    );

    let job = null;
    for (let i = 0; i < 90; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      job = db.get('SELECT * FROM jobs WHERE id = ?', jobId);
      if (['complete', 'failed', 'cancelled', 'blocked'].includes(job.status)) break;
    }
    console.log('JOB', job ? JSON.stringify({ status: job.status, message: job.message, progress: job.progress }) : 'missing');

    const result = repo.getCourse(db, course.id);
    console.log('COURSE', JSON.stringify({ status: result.status, lessons: result.lessons.length, days: result.plan?.days.length || 0, estimatedMinutes: result.estimatedMinutes }));

    if (result.lessons.length) {
      const first = result.lessons[0];
      const last = result.lessons[result.lessons.length - 1];
      let monotonic = true;
      let overlapping = false;
      for (let i = 1; i < result.lessons.length; i += 1) {
        if (result.lessons[i].startSeconds < result.lessons[i - 1].endSeconds) overlapping = true;
        if (result.lessons[i].endSeconds <= result.lessons[i].startSeconds) monotonic = false;
      }
      console.log('BOUNDARIES', JSON.stringify(result.lessons.map((lesson) => [lesson.startSeconds, lesson.endSeconds])));
      console.log('CHECKS', JSON.stringify({
        startsAtZero: first.startSeconds === 0,
        endsAtDuration: last.endSeconds === meta.durationSeconds,
        monotonic,
        overlapping,
        allTitled: result.lessons.every((lesson) => lesson.title.length > 0),
        allSummarised: result.lessons.every((lesson) => lesson.summary.length > 0),
        durationsWithin: result.lessons.every((lesson) => lesson.endSeconds - lesson.startSeconds >= 0),
      }));
      console.log('FIRST_LESSONS', JSON.stringify(result.lessons.slice(0, 4).map((lesson) => ({ title: lesson.title, start: lesson.startSeconds, end: lesson.endSeconds, source: lesson.source }))));
      const d = result.plan?.days?.[0];
      if (d) console.log('FIRST_PLAN_DAY', JSON.stringify(d));
    }

    console.log('EVENT_STATES', JSON.stringify([...new Set(states)]));
    console.log('E2E_DONE');
  } catch (error) {
    console.error('E2E_FAILED', error && error.code ? error.code : '', error && error.message ? error.message : error);
    process.exitCode = 1;
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();
