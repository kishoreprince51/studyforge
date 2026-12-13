'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useApiData } from '@/lib/hooks';
import { clock, durationLabel, minutesLabel, pct, todayKey } from '@/lib/format';
import type { BuildProgress, Course, Lesson } from '@/shared/contracts';
import { useToast } from '../Toast';
import { Badge, Button, Card, ErrorNote, Modal, Progress, Spinner, TextArea, TextInput } from '../ui';
import { Icon } from '../icons';

export default function CourseView({ courseId }: { courseId: string }) {
  const { push } = useToast();
  const { data: course, loading, error, reload } = useApiData<Course>(() => api.courses.get(courseId), [courseId]);
  const [live, setLive] = useState<BuildProgress | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pasteOpen, setPasteOpen] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [busy, setBusy] = useState('');
  const [group, setGroup] = useState<'day' | 'module'>('day');
  const [renaming, setRenaming] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  useEffect(() => {
    const unsubscribe = api.build.onProgress((payload) => {
      setLive(payload);
      if (payload.state === 'complete' || (payload.state === 'failed' && payload.error.code === 'TRANSCRIPT_MISSING')) {
        reloadRef.current();
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!course || !['building', 'needs_transcript'].includes(course.status)) return;
    const timer = window.setInterval(() => reloadRef.current(), 3000);
    return () => window.clearInterval(timer);
  }, [course]);

  const target = useMemo(() => {
    if (!course?.lessons?.length) return null;
    return course.lessons.find((l) => !l.done && !l.skipped) || course.lessons[course.lessons.length - 1];
  }, [course]);

  const groups = useMemo(() => {
    if (!course?.lessons) return [];
    if (group === 'module') {
      const map = new Map<string, { title: string; lessons: Lesson[] }>();
      for (const lesson of course.lessons) {
        const title = course.modules?.find((m) => m.id === lesson.moduleId)?.title || 'Lessons';
        if (!map.has(lesson.moduleId)) map.set(lesson.moduleId, { title, lessons: [] });
        map.get(lesson.moduleId)!.lessons.push(lesson);
      }
      return [...map.values()];
    }
    const map = new Map<number, Lesson[]>();
    for (const lesson of course.lessons) {
      if (!map.has(lesson.day)) map.set(lesson.day, []);
      map.get(lesson.day)!.push(lesson);
    }
    return [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([day, lessons]) => ({ title: `Day ${day}`, day, lessons }));
  }, [course, group]);

  const todayPlan = useMemo(() => {
    const plan = course?.plan;
    if (!plan?.days?.length) return null;
    return plan.days.find((d) => d.date === todayKey()) || plan.days.find((d) => !d.done) || null;
  }, [course]);

  if (loading && !course) {
    return <div className="py-20 text-center"><Spinner label="Opening course" /></div>;
  }
  if (error || !course) {
    return (
      <div className="mx-auto max-w-lg py-16">
        <ErrorNote message={error || 'Course not found.'} action={<Button variant="secondary" onClick={() => (window.location.hash = '#/')}>Back to dashboard</Button>} />
      </div>
    );
  }

  const doneProgress = pct(course.doneCount, course.lessonCount);
  const needsWork = ['building', 'needs_transcript', 'failed', 'draft'].includes(course.status) || course.job?.status === 'running';
  const manualTitle = Boolean((course as Course & { titleManual?: boolean }).titleManual);

  const startBuild = async (allowDescriptionOnly = false) => {
    setBusy('build');
    try {
      const result = await api.build.start({ courseId, allowDescriptionOnly, generateNotes: true });
      if (!result.ok) throw new Error(result.error.message);
      push(allowDescriptionOnly ? 'Building from the description only.' : 'Rebuilding the course.', 'info');
      reload();
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const cancelBuild = async () => {
    if (!course.job) return;
    setBusy('cancel');
    await api.build.cancel(course.job.id);
    setBusy('');
    reload();
  };

  const importTranscript = async (videoId?: string) => {
    setBusy('import');
    try {
      const result = await api.transcripts.importFile({ courseId, videoId });
      if (!result.ok) throw new Error(result.error.message);
      if (result.data.cancelled) return;
      push(`Transcript saved (${result.data.cueCount} cues). Rebuild to segment it.`, 'success');
      reload();
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const savePaste = async () => {
    if (!pasteOpen) return;
    setBusy('paste');
    try {
      const result = await api.transcripts.paste({ courseId, videoId: pasteOpen, text: pasteText });
      if (!result.ok) throw new Error(result.error.message);
      push(`Transcript saved from pasted text (${result.data.cueCount} cues).`, 'success');
      setPasteOpen(null);
      setPasteText('');
      reload();
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  };

  const transcriptSummary = () => {
    const statuses = (course.videos || []).map((v) => v.transcriptStatus);
    if (!statuses.length) return null;
    if (statuses.includes('imported')) return 'Transcript: imported file';
    if (statuses.includes('pasted')) return 'Transcript: pasted text';
    if (statuses.includes('timedtext')) return 'Transcript: YouTube captions';
    if (statuses.every((s) => s === 'unavailable')) return 'Description only — not transcript-derived';
    return null;
  };

  return (
    <div>
      <div className="mb-5 flex items-center gap-2 text-sm text-muted">
        <a href="#/" className="hover:text-ink">Dashboard</a>
        <Icon name="chevronRight" size={13} />
        <span className="cut line-clamp-1 text-ink">{course.title}</span>
      </div>

      <Card className="overflow-hidden">
        <div className="grid md:grid-cols-[260px_1fr]">
          <div className="relative aspect-video bg-surface-2 md:aspect-auto md:min-h-[230px]">
            {course.thumbnailUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={course.thumbnailUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full items-center justify-center text-muted"><Icon name="library" size={34} /></div>
            )}
          </div>
          <div className="p-6 md:p-7">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={course.status === 'ready' ? 'moss' : 'warn'}>
                {course.status === 'ready' ? 'Ready' : course.status === 'building' ? 'Building' : course.status === 'needs_transcript' ? 'Needs transcript' : course.status === 'failed' ? 'Build failed' : 'Draft'}
              </Badge>
              <Badge>{course.sourceKind === 'playlist' ? 'Playlist' : 'Single video'}</Badge>
              <Badge>{course.lessonCount} lessons</Badge>
              <Badge>{durationLabel(course.totalSeconds)}</Badge>
              {transcriptSummary() ? <Badge>{transcriptSummary()}</Badge> : null}
            </div>
            <h1 className="mt-3 max-w-2xl text-[1.7rem] font-semibold leading-tight">{course.title}</h1>
            {course.mainSubject || course.courseCategory || course.difficultyLevel ? (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                {course.mainSubject ? <span>Subject: <span className="font-medium text-ink">{course.mainSubject}</span></span> : null}
                {course.courseCategory ? <Badge>{course.courseCategory}</Badge> : null}
                {course.difficultyLevel ? <Badge>{course.difficultyLevel}</Badge> : null}
              </div>
            ) : null}
            {course.learningOutcome ? <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-muted">You will learn: {course.learningOutcome}</p> : null}
            {course.sourceTitle && course.sourceTitle !== course.title ? (
              <p className="mt-1.5 max-w-2xl text-xs text-muted">Original YouTube title: {course.sourceTitle}</p>
            ) : null}
            {renaming ? (
              <form
                className="mt-3 flex max-w-xl flex-wrap items-center gap-2"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const title = newTitle.trim();
                  if (!title) return;
                  setBusy('rename');
                  const result = await api.courses.update(courseId, { title });
                  setBusy('');
                  if (!result.ok) { push(result.error.message, 'error'); return; }
                  setRenaming(false);
                  push('Course name saved. AI naming will not overwrite it.', 'success');
                  reload();
                }}
              >
                <TextInput value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="Course name" aria-label="Course name" className="min-w-[220px] flex-1" />
                <Button type="submit" size="sm" loading={busy === 'rename'}>Save</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(false)}>Cancel</Button>
              </form>
            ) : (
              <>
                {manualTitle ? <span className="ml-1.5 text-xs text-muted">(name set by you — rebuilds keep it)</span> : null}
                <button type="button" className="mt-1.5 text-xs font-medium text-moss hover:underline" onClick={() => { setNewTitle(course.title); setRenaming(true); }}>Rename course</button>
              </>
            )}
            <p className="mt-2 max-w-2xl whitespace-pre-line text-sm leading-relaxed text-muted">
              {course.description || `${course.lessonCount} timed lessons from ${course.sourceKind === 'playlist' ? 'a YouTube playlist' : 'a YouTube video'}.`}
            </p>

            <div className="mt-5 max-w-md">
              <Progress value={doneProgress} />
              <div className="mt-1.5 flex justify-between text-[0.72rem] text-muted">
                <span>{course.doneCount} of {course.lessonCount} lessons done</span>
                <span>{doneProgress}%</span>
              </div>
            </div>

            <div className="mt-5 relative flex flex-wrap items-center gap-2">
              {target ? (
                <Button icon="play" onClick={() => (window.location.hash = `#/lesson/${target.id}`)}>
                  {course.watchedCount > 0 ? 'Continue' : 'Start learning'}
                </Button>
              ) : null}
              <Button variant="secondary" icon="target" onClick={() => (window.location.hash = `#/placement/${courseId}`)}>Placement</Button>
              <Button variant="secondary" icon="calendar" onClick={() => (window.location.hash = `#/plan/${courseId}`)}>Plan</Button>
              <Button variant="ghost" icon="refresh" loading={busy === 'build'} onClick={() => startBuild(false)}>Rebuild course</Button>
              <Button variant="ghost" icon="download" onClick={() => setExportOpen(true)}>Export</Button>
              <Button variant="ghost" icon="external" onClick={() => { if (course.sourceUrl) void api.app.openExternal(course.sourceUrl); }}>Source</Button>
              <Button variant="danger" className="ml-auto" onClick={() => setManageOpen((v) => !v)} aria-haspopup="menu" aria-expanded={manageOpen}>Course management</Button>
              {manageOpen ? (
                <div role="menu" aria-label="Course management" className="absolute right-0 top-full z-20 mt-2 w-64 rounded-xl border border-line bg-surface p-2 shadow-lift">
                  <button type="button" role="menuitem" className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2" onClick={() => { setManageOpen(false); window.location.hash = `#/course/${courseId}`; }}>Open course</button>
                  <button type="button" role="menuitem" className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2" onClick={() => { setManageOpen(false); setNewTitle(course.title); setRenaming(true); }}>Rename course</button>
                  <button type="button" role="menuitem" className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2" onClick={() => { setManageOpen(false); document.getElementById('course-lessons')?.scrollIntoView({ behavior: 'smooth' }); }}>Manage lessons and chapters</button>
                  <button type="button" role="menuitem" className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2" disabled={busy === 'build'} onClick={() => { setManageOpen(false); void startBuild(false); }}>Regenerate AI chapter structure</button>
                  <button type="button" role="menuitem" className="block w-full rounded-lg px-3 py-2 text-left text-sm text-danger hover:bg-danger/10" onClick={() => { setManageOpen(false); setDeleteOpen(true); }}>Delete course</button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </Card>

      {needsWork ? (
        <BuildPanel
          course={course}
          live={live}
          busy={busy}
          onBuild={() => startBuild(false)}
          onCancel={cancelBuild}
          onImport={importTranscript}
          onPaste={(videoId) => setPasteOpen(videoId)}
          onDescription={() => startBuild(true)}
        />
      ) : null}

      {course.statusDetail ? (
        <div className="mt-4 rounded-2xl border border-line bg-surface-2 px-4 py-3 text-xs leading-relaxed text-muted">
          <span className="font-medium text-ink">Build note: </span>{course.statusDetail}
        </div>
      ) : null}

      {course.placement && course.placement.skippedLessonIds.length ? (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-sm">
          <Icon name="target" size={17} className="text-moss" />
          <span>
            Placement skipped <strong>{course.placement.skippedLessonIds.length}</strong> lessons
            {course.placement.reducedSeconds ? ` · ${minutesLabel(course.placement.reducedSeconds)} removed from your plan` : ''}.
          </span>
          <a href={`#/placement/${courseId}`} className="ml-auto text-xs font-medium text-moss hover:underline">Review</a>
        </div>
      ) : null}

      {todayPlan ? (
        <div className="mt-7">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-lg font-semibold">
              {todayPlan.date === todayKey() ? 'Today' : 'Next up'}
              <span className="ml-2 text-sm font-normal text-muted">{todayPlan.lessonIds.length} {todayPlan.lessonIds.length === 1 ? 'lesson' : 'lessons'} · {todayPlan.minutes} min</span>
            </h2>
            <a href={`#/plan/${courseId}`} className="text-xs font-medium text-moss hover:underline">Full plan</a>
          </div>
          <div className="card divide-y divide-line overflow-hidden">
            {todayPlan.lessonIds.map((id) => {
              const lesson = course.lessons?.find((l) => l.id === id);
              return lesson ? <LessonRow key={id} lesson={lesson} /> : null;
            })}
          </div>
        </div>
      ) : null}

      <div id="course-lessons" className="mb-3 mt-9 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">All lessons</h2>
          <p className="mt-0.5 text-sm text-muted">Every lesson is a timestamp range in the original video.</p>
        </div>
        <div className="flex items-center gap-1 rounded-full border border-line bg-surface p-1">
          {(['day', 'module'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setGroup(mode)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ${group === mode ? 'bg-ink text-paper' : 'text-muted hover:text-ink'}`}
            >
              {mode === 'day' ? 'By day' : 'By module'}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-6">
        {groups.map((section) => {
          const totalSeconds = section.lessons.reduce((sum, l) => sum + l.durationSeconds, 0);
          const done = section.lessons.filter((l) => l.done).length;
          return (
            <section key={section.title}>
              <div className="mb-2 flex items-center justify-between px-1">
                <h3 className="text-sm font-semibold">{section.title}</h3>
                <span className="text-[0.7rem] text-muted">{done}/{section.lessons.length} done · {minutesLabel(totalSeconds)}</span>
              </div>
              <div className="card divide-y divide-line overflow-hidden">
                {section.lessons.map((lesson) => (
                  <LessonRow key={lesson.id} lesson={lesson} />
                ))}
              </div>
            </section>
          );
        })}
        {!groups.length ? (
          <div className="rounded-card border border-dashed border-line p-10 text-center text-sm text-muted">
            No lessons yet. Finish the build to see the split.
          </div>
        ) : null}
      </div>

      <Modal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Export your notes"
        description="Markdown, Word and PDF are generated locally from this course's lessons and your notes."
      >
        <div className="grid gap-2 sm:grid-cols-3">
          {(['md', 'docx', 'pdf'] as const).map((format) => (
            <button
              key={format}
              type="button"
              className="rounded-2xl border border-line p-4 text-left hover:border-moss"
              onClick={async () => {
                setBusy('export');
                try {
                  const result = await api.data.exportNotes({ courseId, format });
                  if (!result.ok) throw new Error(result.error.message);
                  if (!result.data.cancelled) {
                    push(`Exported to ${result.data.path}`, 'success');
                    setExportOpen(false);
                  }
                } catch (err) {
                  push(errorMessage(err), 'error');
                } finally {
                  setBusy('');
                }
              }}
            >
              <Icon name="file" size={18} className="text-moss" />
              <div className="mt-2 text-sm font-medium uppercase">{format}</div>
              <div className="mt-1 text-[0.7rem] leading-relaxed text-muted">
                {format === 'md' ? 'Plain markdown, everything included.' : format === 'docx' ? 'Opens in Word or LibreOffice.' : 'Selectable text, A4 layout.'}
              </div>
            </button>
          ))}
        </div>
        {busy === 'export' ? <div className="mt-3"><Spinner label="Writing file" /></div> : null}
      </Modal>

      <Modal
        open={Boolean(pasteOpen)}
        onClose={() => {
          setPasteOpen(null);
          setPasteText('');
        }}
        title="Paste a transcript"
        description="Plain text is fine. Timings are distributed evenly across the video so every lesson stays playable. Only use text you have the right to use."
        footer={
          <>
            <Button variant="ghost" onClick={() => { setPasteOpen(null); setPasteText(''); }}>Cancel</Button>
            <Button onClick={savePaste} loading={busy === 'paste'} disabled={!pasteText.trim()}>Save transcript</Button>
          </>
        }
      >
        <TextArea rows={10} value={pasteText} onChange={(event) => setPasteText(event.target.value)} placeholder="Paste the transcript text here…" />
        <p className="mt-2 text-xs text-muted">{pasteText.trim().split(/\s+/).filter(Boolean).length} words</p>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete this course?"
        description={`\"${course.title}\" and its ${course.lessonCount} lessons/chapters, notes, quizzes, bookmarks, plans and progress will be removed. This cannot be undone.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              loading={busy === 'delete'}
              onClick={async () => {
                setBusy('delete');
                const result = await api.courses.remove(courseId);
                setBusy('');
                if (result.ok) {
                  push('Course deleted.', 'info');
                  window.location.hash = '#/';
                } else push(result.error.message, 'error');
              }}
            >
              Delete course
            </Button>
          </>
        }
      />
    </div>
  );
}

function BuildPanel({
  course,
  live,
  busy,
  onBuild,
  onCancel,
  onImport,
  onPaste,
  onDescription,
}: {
  course: Course;
  live: BuildProgress | null;
  busy: string;
  onBuild: () => void;
  onCancel: () => void;
  onImport: (videoId?: string) => void;
  onPaste: (videoId: string) => void;
  onDescription: () => void;
}) {
  const building = course.status === 'building' || course.job?.status === 'running';
  const job = course.job;
  const progress = live && 'state' in live && live.state !== 'queued' ? (live.state === 'complete' ? 100 : job?.progress || 8) : job?.progress || (building ? 6 : 0);
  const [confirmDescription, setConfirmDescription] = useState(false);
  const message =
    live && 'message' in live && live.message
      ? live.message
      : live?.state === 'generating'
        ? `Writing lesson ${live.lessonIndex} of ${live.total}`
        : live?.state === 'validating'
          ? 'Validating lesson'
          : job?.message || course.statusDetail || (building ? 'Working…' : 'The build needs a transcript before it can segment lessons.');

  return (
    <Card className="mt-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            {building ? 'Building your course' : course.status === 'failed' ? 'Build failed' : course.status === 'needs_transcript' ? 'This video needs a transcript' : 'Course not built yet'}
          </h2>
          <p className="mt-1 text-sm text-muted">{message}</p>
        </div>
        {building ? <Badge tone="warn">Working</Badge> : course.status === 'failed' ? <Badge tone="danger">Failed</Badge> : <Badge tone="warn">Waiting</Badge>}
      </div>

      <div className="mt-4">
        <Progress value={progress} />
        <div className="mt-2 flex justify-between text-[0.7rem] text-muted">
          <span>{progress}%</span>
          <span>Captions → boundaries → lessons{live?.state === 'generating' ? ' → notes' : ''}</span>
        </div>
      </div>

      <div className="mt-5 grid gap-2 sm:grid-cols-2">
        {(course.videos || []).map((video) => (
          <div key={video.id} className="rounded-xl border border-line bg-surface-2 px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="line-clamp-1 text-xs font-medium">{video.title || video.youtubeId}</span>
              <Badge tone={video.transcriptStatus === 'unavailable' ? 'warn' : video.transcriptStatus === 'unknown' ? 'neutral' : 'moss'}>
                {video.transcriptStatus === 'timedtext' ? 'Captions' : video.transcriptStatus === 'imported' ? 'Imported' : video.transcriptStatus === 'pasted' ? 'Pasted' : video.transcriptStatus === 'unavailable' ? 'Unavailable' : 'Not checked'}
              </Badge>
            </div>
            {video.transcriptError ? <p className="mt-1.5 text-[0.68rem] leading-relaxed text-muted">{video.transcriptError}</p> : null}
            <div className="mt-2 flex gap-2">
              <button type="button" className="text-[0.7rem] font-medium text-moss hover:underline" onClick={() => onImport(video.id)}>
                Import .srt/.vtt
              </button>
              <button type="button" className="text-[0.7rem] font-medium text-moss hover:underline" onClick={() => onPaste(video.id)}>
                Paste text
              </button>
            </div>
          </div>
        ))}
        {!course.videos?.length ? (
          <div className="rounded-xl border border-dashed border-line px-3.5 py-3 text-xs text-muted sm:col-span-2">
            The source has not been inspected yet. Start the build once to load its videos.
          </div>
        ) : null}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        {building ? (
          <Button variant="secondary" onClick={onCancel} loading={busy === 'cancel'} icon="close">Cancel build</Button>
        ) : (
          <Button onClick={onBuild} loading={busy === 'build'} icon="refresh">
            {course.videos?.length ? 'Rebuild course' : 'Start build'}
          </Button>
        )}
        {course.status === 'needs_transcript' || course.status === 'failed' ? (
          <Button variant="ghost" onClick={() => setConfirmDescription(true)}>Build from description only</Button>
        ) : null}
        <span className="text-xs text-muted">Finished lessons are written as they complete; cancelling keeps them.</span>
      </div>

      <Modal
        open={confirmDescription}
        onClose={() => setConfirmDescription(false)}
        title="Build without a transcript?"
        description="Lesson boundaries will come from the description's chapter list, or evenly spaced when there are no chapters. The course is permanently labelled 'Description only — not transcript-derived' and notes cannot quote what was said."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDescription(false)}>Cancel</Button>
            <Button onClick={() => { setConfirmDescription(false); onDescription(); }} icon="alert">Build from description</Button>
          </>
        }
      />
    </Card>
  );
}

function LessonRow({ lesson }: { lesson: Lesson }) {
  const state = lesson.done ? 'done' : lesson.skipped ? 'skipped' : lesson.watched ? 'watched' : 'todo';
  return (
    <a
      href={`#/lesson/${lesson.id}`}
      className={`group flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-surface-2 ${lesson.skipped ? 'opacity-60' : ''}`}
    >
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[0.68rem] font-medium ${
          state === 'done' ? 'border-moss bg-moss text-paper' : state === 'skipped' ? 'border-line text-muted' : 'border-line text-muted'
        }`}
        aria-label={state}
      >
        {state === 'done' ? <Icon name="check" size={13} /> : state === 'skipped' ? <Icon name="skip" size={12} /> : lesson.position + 1}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="line-clamp-1 text-sm font-medium">{lesson.title}</span>
          {lesson.watched && !lesson.done ? <span className="chip">watched</span> : null}
          {lesson.quizDone ? <span className="chip">quiz</span> : null}
          {lesson.skipped ? <span className="chip">skipped</span> : null}
          {lesson.source === 'local' ? <span className="chip">local split</span> : null}
        </div>
        <div className="mt-0.5 line-clamp-1 text-xs text-muted">{lesson.summary}</div>
      </div>
      <span className="shrink-0 font-mono text-[0.68rem] text-muted">{clock(lesson.startSeconds)} · {Math.round(lesson.durationSeconds / 60)}m</span>
      <Icon name="chevronRight" size={14} className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
    </a>
  );
}
