'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useApiData } from '@/lib/hooks';
import { clock } from '@/lib/format';
import type { GenerationProgress, Lesson, Note } from '@/shared/contracts';
import chapter from '../../electron/lib/chapter';
import { Markdown } from '../Markdown';
import { useToast } from '../Toast';
import { Badge, Button, Card, EmptyState, ErrorNote, Spinner, Tabs, TextArea } from '../ui';
import { Icon } from '../icons';

export default function LessonView({ lessonId, initialSeconds = 0, openQuiz = false }: { lessonId: string; initialSeconds?: number; openQuiz?: boolean }) {
  const { push } = useToast();
  const { data: lesson, loading, error, reload, setData } = useApiData<Lesson>(() => api.lessons.get(lessonId), [lessonId]);
  const [tab, setTab] = useState<'video' | 'article'>('video');
  const [currentTime, setCurrentTime] = useState(initialSeconds);
  const [playing, setPlaying] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [busy, setBusy] = useState('');
  const [bookmarkLabel, setBookmarkLabel] = useState('');
  const [bookmarkNote, setBookmarkNote] = useState('');
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [editBookmarkLabel, setEditBookmarkLabel] = useState('');
  const [editBookmarkNote, setEditBookmarkNote] = useState('');
  const [editingChapter, setEditingChapter] = useState(false);
  const [chapterTitle, setChapterTitle] = useState('');
  const [chapterStart, setChapterStart] = useState('');
  const [chapterEnd, setChapterEnd] = useState('');
  const [playerError, setPlayerError] = useState<number | null>(null);
  const [embedOrigin, setEmbedOrigin] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [progress, setProgress] = useState<GenerationProgress | null>(null);
  const [progressSince, setProgressSince] = useState(0);
  const [summaries, setSummaries] = useState<any[]>([]);
  const [flashcards, setFlashcards] = useState<any[]>([]);
  const [nowTick, setNowTick] = useState(0);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  // Commands must be addressed to the frame the browser actually delivers to:
  // the loopback wrapper in the desktop app, YouTube directly in the preview.
  // Posting a YouTube target origin to the wrapper frame is silently dropped.
  const embedOriginRef = useRef<string | null>(null);
  const postToPlayer = (payload: string) => {
    const win = frameRef.current?.contentWindow;
    if (!win) return;
    if (embedOriginRef.current) win.postMessage(payload, embedOriginRef.current);
    else {
      win.postMessage(payload, 'https://www.youtube-nocookie.com');
      win.postMessage(payload, 'https://www.youtube.com');
    }
  };
  const timeRef = useRef(initialSeconds);
  const autoWatched = useRef(false);
  const lessonRef = useRef<any>(null);
  const pausedAtEndRef = useRef<string>('');

  useEffect(() => {
    timeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    setTab(openQuiz ? 'video' : 'video');
    autoWatched.current = false;
    setPlayerError(null);
    setSummaries([]);
    setFlashcards([]);
    void api.summaries.list(lessonId).then((r) => { if (r.ok) setSummaries(r.data as any[]); });
    void api.flashcards.list(lessonId).then((r) => { if (r.ok) setFlashcards(r.data as any[]); });
  }, [lessonId, openQuiz]);

  useEffect(() => {
    if (!progress || progress.state === 'complete' || progress.state === 'failed' || progress.state === 'cancelled') return;
    const timer = window.setInterval(() => setNowTick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [progress]);

  useEffect(() => {
    let cancelled = false;
    void api.app
      .info()
      .then((result) => {
        if (!cancelled && result.ok) {
          setEmbedOrigin(result.data.embedOrigin ?? null);
          embedOriginRef.current = result.data.embedOrigin ?? null;
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    lessonRef.current = lesson ? { id: lesson.id, startSeconds: lesson.startSeconds, endSeconds: lesson.endSeconds, durationSeconds: lesson.durationSeconds } : null;
    if (lesson && pausedAtEndRef.current && pausedAtEndRef.current !== lesson.id) pausedAtEndRef.current = '';
  }, [lesson?.id, lesson?.startSeconds, lesson?.endSeconds]);

  useEffect(() => {
    const off = api.generation.onProgress((payload) => {
      if (payload.lessonId !== lessonId) return;
      setProgress(payload);
      if (['preparing', 'processing', 'generating', 'validating', 'saving'].includes(payload.state)) {
        setProgressSince((current) => current || Date.now());
      } else {
        setProgressSince(0);
      }
      if (['complete', 'failed', 'cancelled'].includes(payload.state)) {
        setBusy('');
        void reload();
      }
    });
    return off;
  }, [lessonId, reload]);

  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // Direct embeds report with a YouTube origin. The desktop wrapper
      // relays player events up, so they arrive with the wrapper's
      // loopback origin instead; accept exactly that origin too.
      const wrapperOrigin = embedOriginRef.current;
      const fromWrapper = wrapperOrigin != null && event.origin === wrapperOrigin;
      if (!fromWrapper && !/^https:\/\/(www\.)?youtube(-nocookie)?\.com$/.test(event.origin)) return;
      let data: any = event.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      // The player reports unplayable video through the JS API message channel.
      if (data && data.event === 'onError') {
        const code = Number(data.info ?? data.data);
        setPlayerError(Number.isFinite(code) ? code : 0);
        return;
      }
      if (!data || data.event !== 'infoDelivery' || !data.info) return;
      // Chapter bounds (Feature A): pause at the chapter end and never let
      // playback run before the chapter start. Samples from a previous
      // lesson (rapid switching) are ignored.
      const bounds = lessonRef.current;
      if (bounds && bounds.id) {
        const verdict = chapter.evaluateTimeSample(
          data.info.currentTime,
          bounds,
          data.info.playerState === 1,
          { lessonId: bounds.id, expectedLessonId: bounds.id },
        );
        if (verdict.shouldPause) {
          postToPlayer(JSON.stringify(chapter.pauseCommand()));
          setPlaying(false);
          pausedAtEndRef.current = bounds.id;
          return;
        }
        if (verdict.shouldSeekTo != null) {
          postToPlayer(JSON.stringify(chapter.seekCommand(verdict.shouldSeekTo)));
          return;
        }
      }
      if (typeof data.info.currentTime === 'number') {
        setCurrentTime(data.info.currentTime);
        timeRef.current = data.info.currentTime;
      }
      if (typeof data.info.playerState === 'number') setPlaying(data.info.playerState === 1);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const playerSrc = useMemo(() => {
    if (!lesson?.video?.youtubeId) return '';
    const resume = Number(lesson.progressSeconds) || 0;
    // Only resume when there is a meaningful stretch left; a finished lesson
    // should start at its beginning instead of ten seconds before the end.
    const canResume = !lesson.done && resume > lesson.startSeconds + 10 && resume < lesson.endSeconds - 30;
    const start = initialSeconds > 0 ? initialSeconds : canResume ? resume : lesson.startSeconds;
    const boundedStart = chapter.startOffset(lesson, start);
    const params = new URLSearchParams({
      start: String(Math.max(0, Math.floor(boundedStart))),
      end: String(Math.max(0, Math.floor(lesson.endSeconds))),
      rel: '0',
      modestbranding: '1',
      playsinline: '1',
      enablejsapi: '1',
    });
    if (typeof window !== 'undefined' && /^https?:/.test(window.location.origin)) params.set('origin', window.location.origin);
    if (embedOrigin) {
      // Desktop: the app:// renderer has no http origin YouTube accepts, so
      // the player is hosted by the loopback wrapper (electron/lib/embed-host.js)
      // which passes its own origin. This avoids error 153.
      const wrapper = new URLSearchParams({ start: params.get('start') || '0', end: params.get('end') || '0', rel: '0', modestbranding: '1' });
      return `${embedOrigin}/youtube/${lesson.video.youtubeId}?${wrapper.toString()}`;
    }
    return `https://www.youtube.com/embed/${lesson.video.youtubeId}?${params.toString()}`;
    // Only rebuild the player when the lesson changes, never on a note reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson?.id, lesson?.video?.youtubeId, embedOrigin]);

  useEffect(() => {
    if (!lesson) return;
    const save = () => {
      const position = Math.round(timeRef.current || 0);
      if (position <= 0) return;
      void api.progress.set({
        courseId: lesson.courseId,
        lessonId: lesson.id,
        positionSeconds: position,
        status: lesson.done ? 'completed' : 'in_progress',
      });
    };
    const timer = window.setInterval(save, 10000);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') save();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      save();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson?.id, lesson?.done]);

  useEffect(() => {
    if (!lesson || autoWatched.current || lesson.watched) return;
    const watchedEnough = currentTime >= lesson.startSeconds + (lesson.durationSeconds * 0.9);
    if (!watchedEnough) return;
    autoWatched.current = true;
    void api.lessons.setFlag(lesson.id, 'watched', true);
  }, [currentTime, lesson]);

  const seek = (seconds: number) => {
    const current = lessonRef.current || lesson;
    if (!current) return;
    const target = chapter.clampSeekTarget(seconds, current);
    setCurrentTime(target);
    timeRef.current = target;
    if (pausedAtEndRef.current === current.id && target < current.endSeconds) pausedAtEndRef.current = '';
    const command = JSON.stringify(chapter.seekCommand(target, current));
    postToPlayer(command);
  };

  if (loading && !lesson) return <div className="py-20 text-center"><Spinner label="Opening lesson" /></div>;
  if (error || !lesson) {
    return <div className="mx-auto max-w-lg py-16"><ErrorNote message={error || 'Lesson not found.'} action={<Button variant="secondary" onClick={() => (window.location.hash = '#/')}>Back</Button>} /></div>;
  }

  const course = lesson.course;
  const siblings = course?.lessons || [];
  const index = siblings.findIndex((l) => l.id === lesson.id);
  const prev = index > 0 ? siblings[index - 1] : null;
  const next = index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : null;
  const notes = lesson.notes || [];
  const bookmarks = lesson.bookmarks || [];
  const courseVideos = course?.videos || [];
  const descriptionOnly = courseVideos.length > 0 && courseVideos.every((v) => v.transcriptStatus === 'unavailable');
  const resumeAt = Math.max(0, Math.floor(initialSeconds || lesson.progressSeconds || 0));
  const watchUrl = lesson.video?.youtubeId
    ? `https://www.youtube.com/watch?v=${lesson.video.youtubeId}&t=${Math.max(0, Math.floor(currentTime || lesson.startSeconds))}s`
    : '';
  const chapterBounds = chapter.normalizeLesson(lesson);
  const chapterElapsed = chapter.elapsedInChapter(currentTime, lesson);
  const chapterPct = Math.round(chapter.chapterProgress(currentTime, lesson) * 100);
  const atChapterEnd = pausedAtEndRef.current === lesson.id || (chapterBounds.valid && currentTime >= lesson.endSeconds - 1 && !playing);
  const playerErrorText =
    playerError == null
      ? ''
      : playerError === 153
        ? 'The player could not confirm where this app was opened from, so YouTube stopped the video. Check your connection and try again. The article and notes for this lesson still work.'
        : playerError === 101 || playerError === 150
        ? 'The owner of this video does not allow it to play in other players (error 101).'
        : playerError === 100
          ? 'This video is private or was removed (error 100).'
          : playerError === 2
            ? 'The player rejected the video address (error 2).'
            : `YouTube's player could not play this video (error ${playerError}).`;

  const setFlag = async (flag: 'watched' | 'done' | 'skipped', value: boolean) => {
    setBusy(flag);
    const result = await api.lessons.setFlag(lesson.id, flag, value);
    setBusy('');
    if (!result.ok) {
      push(result.error.message, 'error');
      return;
    }
    setData({ ...lesson, [flag]: value } as Lesson);
    push(flag === 'done' ? (value ? 'Lesson marked complete.' : 'Lesson reopened.') : flag === 'skipped' ? (value ? 'Lesson skipped.' : 'Skip removed.') : 'Progress saved.', 'success');
    if (flag === 'skipped' && value && next) {
      window.location.hash = `#/lesson/${next.id}`;
    }
  };

  const addNote = async () => {
    if (!noteDraft.trim()) return;
    setBusy('note');
    try {
      const timestamp = Math.round(currentTime) || lesson.startSeconds;
      const result = await api.notes.create({ courseId: lesson.courseId, lessonId: lesson.id, body: noteDraft.trim(), timestampSeconds: timestamp });
      if (!result.ok) throw new Error(result.error.message);
      setData({ ...lesson, notes: [result.data, ...notes] });
      setNoteDraft('');
      push(`Note saved at ${clock(timestamp)}.`, 'success');
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const deleteNote = async (note: Note) => {
    const result = await api.notes.remove(note.id);
    if (result.ok) setData({ ...lesson, notes: notes.filter((n) => n.id !== note.id) });
  };

  const addBookmark = async () => {
    setBusy('bookmark');
    try {
      const timestamp = Math.round(currentTime) || lesson.startSeconds;
      const result = await api.bookmarks.create({
        courseId: lesson.courseId,
        lessonId: lesson.id,
        label: bookmarkLabel.trim() || `Mark at ${clock(timestamp)}`,
        note: bookmarkNote.trim(),
        timestampSeconds: timestamp,
      });
      if (!result.ok) throw new Error(result.error.message);
      setData({ ...lesson, bookmarks: [...bookmarks, result.data] });
      setBookmarkLabel('');
      setBookmarkNote('');
      push('Bookmark added.', 'success');
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const removeBookmark = async (id: string) => {
    const result = await api.bookmarks.remove(id);
    if (result.ok) setData({ ...lesson, bookmarks: bookmarks.filter((b) => b.id !== id) });
  };

  const beginEditBookmark = (bookmark: NonNullable<Lesson['bookmarks']>[number]) => {
    setEditingBookmarkId(bookmark.id);
    setEditBookmarkLabel(bookmark.label);
    setEditBookmarkNote(bookmark.note || '');
  };

  const saveBookmarkEdit = async (id: string) => {
    setBusy('bookmark-edit');
    try {
      const result = await api.bookmarks.update(id, { label: editBookmarkLabel.trim() || 'Bookmark', note: editBookmarkNote.trim() });
      if (!result.ok) throw new Error(result.error.message);
      setData({ ...lesson, bookmarks: bookmarks.map((b) => (b.id === id ? result.data : b)) });
      setEditingBookmarkId(null);
      push('Bookmark updated.', 'success');
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const beginEditChapter = () => {
    setChapterTitle(lesson.title);
    setChapterStart(String(lesson.startSeconds));
    setChapterEnd(String(lesson.endSeconds));
    setEditingChapter(true);
  };

  const saveChapterEdit = async () => {
    const startSeconds = Number(chapterStart);
    const endSeconds = Number(chapterEnd);
    if (!chapterTitle.trim() || !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || startSeconds < 0 || endSeconds <= startSeconds) {
      push('Chapter end must be after the start, and the start cannot be negative.', 'error');
      return;
    }
    setBusy('chapter-edit');
    try {
      const result = await api.lessons.update(lesson.id, { title: chapterTitle.trim(), startSeconds, endSeconds });
      if (!result.ok) throw new Error(result.error.message);
      setData(result.data);
      setEditingChapter(false);
      push('Chapter saved. Existing notes for this chapter are now marked for regeneration.', 'success');
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const generateNotes = async () => {
    setBusy('notes');
    setNowTick(0);
    try {
      const result = await api.lessons.generateNotes(lesson.id);
      if (!result.ok) throw new Error(result.error.message);
      setData(result.data);
      setTab('article');
      push('Study notes generated.', 'success');
    } catch (err) {
      push(errorMessage(err), 'error');
      void reload();
    } finally {
      setBusy('');
    }
  };

  const generateQuiz = async () => {
    setBusy('quiz');
    setNowTick(0);
    try {
      const result = await api.quizzes.generate(lesson.id);
      if (!result.ok) throw new Error(result.error.message);
      window.location.hash = `#/quiz/${lesson.id}`;
    } catch (err) {
      push(errorMessage(err), 'error');
      void reload();
    } finally {
      setBusy('');
    }
  };

  const generateSummary = async () => {
    setBusy('summary');
    try {
      const result = await api.summaries.generate(lesson.id);
      if (!result.ok) throw new Error(result.error.message);
      const r = await api.summaries.list(lesson.id);
      if (r.ok) setSummaries(r.data as any[]);
      push('Chapter summary generated.', 'success');
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const generateFlashcards = async () => {
    setBusy('flashcards');
    try {
      const result = await api.flashcards.generate(lesson.id);
      if (!result.ok) throw new Error(result.error.message);
      const r = await api.flashcards.list(lesson.id);
      if (r.ok) setFlashcards(r.data as any[]);
      push('Chapter flashcards generated.', 'success');
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const cancelGeneration = async (kind: 'notes' | 'quiz') => {
    const result = await api.generation.cancel(kind, lesson.id);
    if (!result.ok || !result.data.cancelled) push('Nothing is running right now.', 'info');
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-2 text-sm text-muted">
        <a href="#/" className="hover:text-ink">Dashboard</a>
        <Icon name="chevronRight" size={13} />
        <a href={`#/course/${lesson.courseId}`} className="line-clamp-1 max-w-[16rem] hover:text-ink">{course?.title || 'Course'}</a>
        <Icon name="chevronRight" size={13} />
        <span className="text-ink">Lesson {index + 1}</span>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="moss">Day {lesson.day}</Badge>
            <Badge>{clock(lesson.startSeconds)} – {clock(lesson.endSeconds)}</Badge>
            <Badge>{Math.round(lesson.durationSeconds / 60)} min</Badge>
            {lesson.done ? <Badge tone="moss"><Icon name="check" size={11} /> done</Badge> : null}
            {lesson.skipped ? <Badge tone="warn">skipped</Badge> : null}
          </div>
          <h1 className="mt-2.5 max-w-3xl text-[1.7rem] font-semibold leading-tight">{lesson.title}</h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">{lesson.summary}</p>
          {descriptionOnly ? (
            <div className="mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-ink">
              Description only — not transcript-derived. The article and quiz describe the topic, not the exact words in the video.
            </div>
          ) : null}

          {lesson.notesStale ? (
            <div className="mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-ink">
              Chapter boundaries changed since these notes were generated. Regenerate notes for this chapter before relying on them.
            </div>
          ) : null}
          {offline ? (
            <div className="mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-ink">
              You are offline. The video player and captions need a connection. Notes, articles and quizzes still work.
            </div>
          ) : null}
          <div className="mt-5 overflow-hidden rounded-card border border-line bg-[#0b0f0d]">
            <div className="relative aspect-video">
              {playerError != null ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-[#9aa79b]">
                  <Icon name="alert" size={26} />
                  <p className="max-w-md text-sm leading-relaxed">{playerErrorText}</p>
                  {watchUrl ? (
                    <Button size="sm" variant="secondary" icon="external" onClick={() => void api.app.openExternal(watchUrl)}>
                      Open on YouTube
                    </Button>
                  ) : null}
                  <p className="text-xs">The article and notes for this lesson still work.</p>
                </div>
              ) : playerSrc ? (
                <iframe
                  ref={frameRef}
                  key={playerSrc}
                  src={playerSrc}
                  title={lesson.title}
                  className="absolute inset-0 h-full w-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-[#9aa79b]">
                  <Icon name="alert" size={26} />
                  <p className="text-sm">This lesson has no video attached. The article and notes still work.</p>
                </div>
              )}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="mr-1 flex items-center gap-1.5 font-mono text-xs text-muted">
              <Icon name={playing ? 'play' : 'clock'} size={13} />
              {chapterBounds.valid ? `${clock(chapterElapsed)} / ${clock(lesson.durationSeconds)} in this lesson` : `${clock(currentTime)} / ${clock(lesson.endSeconds)}`}
            </span>
            {resumeAt > 0 && resumeAt > lesson.startSeconds + 5 ? (
              <button type="button" className="text-xs font-medium text-moss hover:underline" onClick={() => seek(resumeAt)}>
                Resume at {clock(resumeAt)}
              </button>
            ) : null}
            <span className="ml-auto" />
            <Button size="sm" variant={lesson.watched ? 'secondary' : 'ghost'} icon="eye" onClick={() => setFlag('watched', !lesson.watched)} loading={busy === 'watched'}>
              {lesson.watched ? 'Watched' : 'Mark watched'}
            </Button>
            <Button size="sm" variant={lesson.done ? 'secondary' : 'primary'} icon="check" onClick={() => setFlag('done', !lesson.done)} loading={busy === 'done'}>
              {lesson.done ? 'Completed' : 'Mark complete'}
            </Button>
            <Button size="sm" variant="ghost" icon="skip" onClick={() => setFlag('skipped', !lesson.skipped)} loading={busy === 'skipped'}>
              {lesson.skipped ? 'Unskip' : 'Skip'}
            </Button>
          </div>

          {chapterBounds.valid ? (
            <div className="mt-3 rounded-xl border border-line bg-surface-2 px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[0.7rem] text-muted">
                <span className="font-medium text-ink">This lesson: <span className="font-mono">{clock(lesson.startSeconds)} – {clock(lesson.endSeconds)}</span></span>
                <span>{clock(chapterElapsed)} watched · {clock(lesson.durationSeconds)} total · {chapterPct}%</span>
              </div>
              <input
                type="range"
                aria-label="Seek within this lesson"
                min={lesson.startSeconds}
                max={lesson.endSeconds}
                step={1}
                value={Math.round(Math.min(lesson.endSeconds, Math.max(lesson.startSeconds, currentTime || lesson.startSeconds)))}
                onChange={(event) => seek(Number(event.target.value))}
                className="mt-2 w-full accent-[#3f6b4f]"
              />
              <p className="mt-1 text-[0.68rem] leading-relaxed text-muted">
                {atChapterEnd
                  ? 'This lesson has ended. Playback stopped here — it does not continue into the next part.'
                  : 'Seeking is limited to this lesson. YouTube\'s own timeline bar still shows the whole video, so use this bar to stay inside the lesson.'}
              </p>
              {atChapterEnd && next ? (
                <Button size="sm" className="mt-2" icon="arrowRight" onClick={() => (window.location.hash = `#/lesson/${next.id}`)}>Next lesson</Button>
              ) : null}
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" icon="edit" onClick={beginEditChapter}>Edit chapter</Button>
            <span className="text-[0.68rem] text-muted">Notes and questions are generated for {clock(lesson.startSeconds)}–{clock(lesson.endSeconds)} only.</span>
          </div>
          {editingChapter ? (
            <Card className="mt-3 p-4">
              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_10rem_10rem_auto] md:items-end">
                <label className="block text-xs font-medium">Chapter title<input className="input mt-1 text-sm" value={chapterTitle} onChange={(e) => setChapterTitle(e.target.value)} /></label>
                <label className="block text-xs font-medium">Start (seconds)<input className="input mt-1 text-sm" type="number" min="0" value={chapterStart} onChange={(e) => setChapterStart(e.target.value)} /></label>
                <label className="block text-xs font-medium">End (seconds)<input className="input mt-1 text-sm" type="number" min="0" value={chapterEnd} onChange={(e) => setChapterEnd(e.target.value)} /></label>
                <div className="flex gap-2">
                  <Button size="sm" onClick={saveChapterEdit} loading={busy === 'chapter-edit'}>Save chapter</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditingChapter(false)}>Cancel</Button>
                </div>
              </div>
            </Card>
          ) : null}

          <div className="mt-6 flex items-center justify-between gap-3">
            <Tabs
              tabs={[
                { id: 'video', label: 'Video' },
                { id: 'article', label: 'Article' },
              ]}
              value={tab}
              onChange={(value) => setTab(value as 'video' | 'article')}
            />
            <div className="flex items-center gap-1">
              <Button size="sm" variant="ghost" icon="arrowLeft" disabled={!prev} onClick={() => prev && (window.location.hash = `#/lesson/${prev.id}`)}>Previous</Button>
              <Button size="sm" variant="secondary" icon="arrowRight" disabled={!next} onClick={() => next && (window.location.hash = `#/lesson/${next.id}`)}>Next</Button>
            </div>
          </div>

          <Card className="mt-4 p-6 md:p-8">
            {tab === 'article' ? (
              lesson.notesMd ? (
                <div>
                  <Markdown source={lesson.notesMd} />
                  {lesson.revisionMd ? (
                    <div className="mt-8 rounded-2xl border border-line bg-surface-2 p-5">
                      <h3 className="text-sm font-semibold">Revision</h3>
                      <Markdown source={lesson.revisionMd} className="mt-2 text-[0.95rem]" />
                    </div>
                  ) : null}
                  {lesson.takeaways?.length ? (
                    <div className="mt-6">
                      <h3 className="text-sm font-semibold">Takeaways</h3>
                      <ul className="mt-2 space-y-1.5">
                        {lesson.takeaways.map((item, i) => (
                          <li key={i} className="flex gap-2 text-sm leading-relaxed">
                            <Icon name="check" size={15} className="mt-0.5 shrink-0 text-moss" />
                            {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {lesson.faq?.length ? (
                    <div className="mt-7">
                      <h3 className="text-sm font-semibold">Questions</h3>
                      <dl className="mt-2 space-y-3">
                        {lesson.faq.map((item, i) => (
                          <div key={i} className="rounded-xl border border-line px-4 py-3">
                            <dt className="text-sm font-medium">{item.q}</dt>
                            <dd className="mt-1 text-sm leading-relaxed text-muted">{item.a}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ) : null}
                  {lesson.source === 'local' ? (
                    <p className="mt-8 text-xs leading-relaxed text-muted">
                      This lesson was segmented locally from transcript cues and chapter hints. Generate notes with an AI provider for a written article.
                    </p>
                  ) : null}
                </div>
              ) : (
                <EmptyState
                  icon="file"
                  title="No article yet"
                  body={
                    lesson.source === 'local'
                      ? 'Local segmentation produced the lesson boundaries but no written notes. Add an AI provider in Settings, then generate the article from this lesson’s transcript slice.'
                      : 'The article was not generated for this lesson. You can try again — the transcript slice for this lesson is used as the only source.'
                  }
                  action={
                    <Button icon="sparkles" onClick={generateNotes} loading={busy === 'notes'}>
                      Generate study notes
                    </Button>
                  }
                />
              )
            ) : (
              <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">Lesson notes</h2>
                  <span className="text-[0.7rem] text-muted">Generated from {clock(lesson.startSeconds)}–{clock(lesson.endSeconds)} only</span>
                </div>
                <p className="mb-3 text-xs text-muted" aria-live="polite">{busy === 'notes' ? `Generating notes for: ${lesson.title} (${clock(lesson.startSeconds)}–${clock(lesson.endSeconds)})` : `Notes and questions use only ${clock(lesson.startSeconds)}–${clock(lesson.endSeconds)}.`}</p>
                {lesson.notesMd ? (
                  <Markdown source={lesson.notesMd} />
                ) : (
                  <div className="rounded-2xl border border-dashed border-line px-5 py-8 text-center">
                    <p className="text-sm text-muted">Nothing written for this lesson yet.</p>
                    <Button className="mt-2" size="sm" variant="secondary" icon="sparkles" onClick={generateNotes} loading={busy === 'notes'}>Generate notes</Button>
                  </div>
                )}
              </div>
            )}
            <GenerationNotice
              kind="notes"
              progress={progress?.kind === 'notes' ? progress : null}
              status={lesson.generationStatus}
              error={lesson.generationError}
              elapsedSeconds={progressSince ? Math.round((Date.now() - progressSince) / 1000) : 0}
              tick={nowTick}
              onCancel={() => void cancelGeneration('notes')}
              onRetry={generateNotes}
            />
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Chapter summary</h2>
              <span className="text-[0.7rem] text-muted">{clock(lesson.startSeconds)}–{clock(lesson.endSeconds)} only</span>
            </div>
            {summaries.length ? (
              <div className="space-y-2">
                {summaries.map((s) => (
                  <div key={s.id} className="rounded-xl border border-line p-3">
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{s.content?.summaryMd}</p>
                    {Array.isArray(s.content?.keyFacts) && s.content.keyFacts.length ? (
                      <ul className="mt-2 list-disc pl-5 text-xs text-muted">
                        {s.content.keyFacts.map((f: string, i: number) => <li key={i}>{f}</li>)}
                      </ul>
                    ) : null}
                    <Button className="mt-2" size="sm" variant="ghost" icon="trash" onClick={async () => { await api.summaries.remove(s.id); const r = await api.summaries.list(lesson.id); if (r.ok) setSummaries(r.data as any[]); }}>Delete</Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted">No summary yet for this chapter.</p>
            )}
            <Button className="mt-3" size="sm" variant="secondary" icon="sparkles" onClick={generateSummary} loading={busy === 'summary'}>Generate summary</Button>
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Chapter flashcards</h2>
              <span className="text-[0.7rem] text-muted">{flashcards.length} cards</span>
            </div>
            {flashcards.length ? (
              <ul className="space-y-2">
                {flashcards.map((c) => (
                  <li key={c.id} className="rounded-xl border border-line p-3">
                    <p className="text-sm font-medium">{c.question}</p>
                    <p className="mt-1 text-xs text-muted">{c.answer}</p>
                    <div className="mt-2 flex items-center justify-between">
                      <span className="font-mono text-[0.65rem] text-muted">{clock(c.timestampSeconds)}</span>
                      <Button size="sm" variant="ghost" icon="trash" onClick={async () => { await api.flashcards.remove(c.id); const r = await api.flashcards.list(lesson.id); if (r.ok) setFlashcards(r.data as any[]); }}>Delete</Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted">No flashcards yet for this chapter.</p>
            )}
            <Button className="mt-3" size="sm" variant="secondary" icon="sparkles" onClick={generateFlashcards} loading={busy === 'flashcards'}>Generate flashcards</Button>
          </Card>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-[76px] xl:self-start">
          {lesson.concepts?.length ? (
            <Card className="p-5">
              <h2 className="text-sm font-semibold">In this lesson</h2>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {lesson.concepts.map((concept, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => seek(concept.timestampSeconds)}
                    className="chip hover:border-moss hover:text-moss"
                    title={`Jump to ${clock(concept.timestampSeconds)}`}
                  >
                    {concept.tag}
                    <span className="font-mono text-[0.62rem] opacity-70">{clock(concept.timestampSeconds)}</span>
                  </button>
                ))}
              </div>
            </Card>
          ) : null}

          <Card className="p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">My notes</h2>
              <span className="text-[0.7rem] text-muted">{notes.length}</span>
            </div>
            <div className="mt-3">
              <TextArea
                rows={3}
                value={noteDraft}
                onChange={(event) => setNoteDraft(event.target.value)}
                placeholder="A thought, a definition, something to revisit…"
                className="text-sm"
              />
              <div className="mt-2 flex items-center justify-between">
                <span className="font-mono text-[0.68rem] text-muted">at {clock(currentTime || lesson.startSeconds)}</span>
                <Button size="sm" onClick={addNote} loading={busy === 'note'} disabled={!noteDraft.trim()} icon="plus">Add note</Button>
              </div>
            </div>
            {notes.length ? (
              <ul className="mt-4 space-y-2.5">
                {notes.map((note) => (
                  <li key={note.id} className="group rounded-xl border border-line px-3 py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      {note.timestampSeconds != null ? (
                        <button type="button" className="font-mono text-[0.65rem] text-moss hover:underline" onClick={() => seek(note.timestampSeconds || 0)}>
                          {clock(note.timestampSeconds)}
                        </button>
                      ) : (
                        <span className="text-[0.65rem] text-muted">general</span>
                      )}
                      <button type="button" aria-label="Delete note" className="text-muted opacity-0 transition-opacity hover:text-danger group-hover:opacity-100" onClick={() => deleteNote(note)}>
                        <Icon name="trash" size={13} />
                      </button>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-[0.82rem] leading-relaxed">{note.body}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-xs leading-relaxed text-muted">No notes on this lesson yet. Notes are pinned to the player time.</p>
            )}
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Bookmarks</h2>
              <span className="text-[0.7rem] text-muted">{bookmarks.length}</span>
            </div>
            <div className="mt-3 space-y-2">
              <div className="flex gap-2">
                <input
                  className="input text-sm"
                  placeholder={`Mark at ${clock(currentTime || lesson.startSeconds)}`}
                  value={bookmarkLabel}
                  onChange={(event) => setBookmarkLabel(event.target.value)}
                />
                <Button size="sm" variant="secondary" icon="bookmark" onClick={addBookmark} loading={busy === 'bookmark'}>Add</Button>
              </div>
              <input
                className="input text-sm"
                placeholder="Optional bookmark note"
                value={bookmarkNote}
                onChange={(event) => setBookmarkNote(event.target.value)}
              />
            </div>
            {bookmarks.length ? (
              <ul className="mt-3 space-y-2">
                {bookmarks.map((bookmark) => (
                  <li key={bookmark.id} className="group rounded-xl border border-line px-3 py-2.5 text-xs">
                    {editingBookmarkId === bookmark.id ? (
                      <div className="space-y-2">
                        <input className="input text-sm" value={editBookmarkLabel} onChange={(e) => setEditBookmarkLabel(e.target.value)} aria-label="Bookmark title" />
                        <input className="input text-sm" value={editBookmarkNote} onChange={(e) => setEditBookmarkNote(e.target.value)} placeholder="Optional note" aria-label="Bookmark note" />
                        <span className="font-mono text-[0.65rem] text-muted">{clock(bookmark.timestampSeconds)}</span>
                        <div className="flex gap-2">
                          <Button size="sm" onClick={() => saveBookmarkEdit(bookmark.id)} loading={busy === 'bookmark-edit'}>Save</Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditingBookmarkId(null)}>Cancel</Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-2">
                        <button type="button" className="min-w-0 flex-1 text-left hover:text-moss" onClick={() => seek(bookmark.timestampSeconds)}>
                          <span className="font-mono text-[0.65rem] text-muted">{clock(bookmark.timestampSeconds)}</span>
                          <span className="ml-2 font-medium">{bookmark.label}</span>
                          {bookmark.note ? <span className="mt-1 block whitespace-pre-wrap text-muted">{bookmark.note}</span> : null}
                          <span className="mt-1 block text-[0.65rem] text-muted">Chapter: {lesson.title} · {clock(lesson.startSeconds)}–{clock(lesson.endSeconds)}</span>
                        </button>
                        <div className="flex gap-1">
                          <button type="button" aria-label="Edit bookmark" className="text-muted hover:text-ink" onClick={() => beginEditBookmark(bookmark)}><Icon name="edit" size={13} /></button>
                          <button type="button" aria-label="Remove bookmark" className="text-muted hover:text-danger" onClick={() => removeBookmark(bookmark.id)}><Icon name="trash" size={13} /></button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-2">
              <Icon name="quiz" size={17} className="text-moss" />
              <h2 className="text-sm font-semibold">Check yourself</h2>
            </div>
            {lesson.quiz ? (
              <>
                <p className="mt-2 text-xs leading-relaxed text-muted">{lesson.quiz.questions.length} questions with explanations and replay timestamps.</p>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" onClick={() => (window.location.hash = `#/quiz/${lesson.id}`)}>Take quiz</Button>
                  <Button size="sm" variant="ghost" onClick={generateQuiz} loading={busy === 'quiz'} icon="refresh">Regenerate</Button>
                </div>
              </>
            ) : (
              <>
                <p className="mt-2 text-xs leading-relaxed text-muted">A quiz is written from this lesson's transcript slice. Every wrong answer can replay the moment it explains.</p>
                <Button className="mt-3" size="sm" variant="secondary" icon="sparkles" onClick={generateQuiz} loading={busy === 'quiz'}>Generate quiz</Button>
              </>
            )}
            <GenerationNotice
              kind="quiz"
              progress={progress?.kind === 'quiz' ? progress : null}
              status={lesson.quizStatus}
              error={lesson.quizError}
              elapsedSeconds={progressSince ? Math.round((Date.now() - progressSince) / 1000) : 0}
              tick={nowTick}
              onCancel={() => void cancelGeneration('quiz')}
              onRetry={generateQuiz}
            />
            {lesson.quiz?.note ? <p className="mt-3 text-xs leading-relaxed text-muted">{lesson.quiz.note}</p> : null}
          </Card>

          {lesson.video ? (
            <p className="px-1 text-[0.68rem] leading-relaxed text-muted">
              Playback is handled by YouTube's own player. Studyforge stores text and timestamps only.
            </p>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

/**
 * Honest generation state: stage text, elapsed seconds and a Cancel button
 * while running; a persistent error with Retry after failure or cancellation.
 */
function GenerationNotice({
  kind,
  progress,
  status,
  error,
  elapsedSeconds,
  tick,
  onCancel,
  onRetry,
}: {
  kind: 'notes' | 'quiz';
  progress: GenerationProgress | null;
  status: string;
  error: string;
  elapsedSeconds: number;
  tick: number;
  onCancel: () => void;
  onRetry: () => void;
}) {
  const active = progress && ['preparing', 'processing', 'generating', 'validating', 'saving'].includes(progress.state);
  if (active) {
    return (
      <div className="mt-4 rounded-xl border border-line bg-surface-2 px-3.5 py-3 text-xs" role="status" aria-live="polite">
        <div className="flex items-center gap-2">
          <Spinner label="" />
          <span className="font-medium">{progress.message}</span>
        </div>
        <p className="mt-2 text-muted">
          Working for {elapsedSeconds} s. The model runs on this computer, so a long lesson can take a few minutes. There is no fake percentage.
        </p>
        <Button className="mt-2" size="sm" variant="ghost" onClick={onCancel}>
          Cancel generation
        </Button>
        <span className="sr-only">{tick}</span>
      </div>
    );
  }
  if (status === 'failed' || status === 'cancelled' || error) {
    const cancelled = status === 'cancelled';
    return (
      <div className="mt-4 rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-3 text-xs" role="alert">
        <p className="font-medium">{cancelled ? 'Generation cancelled.' : `Could not generate the ${kind === 'notes' ? 'article' : 'quiz'}.`}</p>
        {error ? <p className="mt-1 leading-relaxed">{error}</p> : null}
        <p className="mt-1 text-muted">This message stays here after you change pages or restart the app.</p>
        <Button className="mt-2" size="sm" variant="secondary" icon="refresh" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  }
  return null;
}
