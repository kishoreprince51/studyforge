'use client';

import { useMemo, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useApiData } from '@/lib/hooks';
import { durationLabel, greeting, longDate, pct } from '@/lib/format';
import type { Course, Stats } from '@/shared/contracts';
import { Badge, Button, Card, EmptyState, Modal, PageHeader, Progress, Stat } from '../ui';
import { useToast } from '../Toast';
import { Icon } from '../icons';

export default function DashboardView({ courses, statsKey, onRemoved }: { courses: Course[]; statsKey: string; onRemoved?: (id: string) => void }) {
  const { push } = useToast();
  const [deleting, setDeleting] = useState<Course | null>(null);
  const [busy, setBusy] = useState(false);
  const stats = useApiData<Stats>(() => api.data.stats(), [statsKey]);
  const today = new Date();

  const active = useMemo(() => {
    const ready = courses.filter((c) => c.status === 'ready');
    return (
      ready.find((c) => c.doneCount < c.lessonCount && c.watchedCount > 0) ||
      ready.find((c) => c.doneCount < c.lessonCount) ||
      ready[0] ||
      null
    );
  }, [courses]);

  const streak = useMemo(() => {
    const key = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const dates = new Set(stats.data?.studyDates || []);
    let count = 0;
    const cursor = new Date();
    if (!dates.has(key(cursor))) cursor.setDate(cursor.getDate() - 1);
    for (;;) {
      if (!dates.has(key(cursor))) break;
      count += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return count;
  }, [stats.data]);

  return (
    <div>
      <PageHeader
        eyebrow={longDate(today)}
        title={`${greeting()}.`}
        description="A quiet place to work through one video at a time. Everything stays on this computer."
        action={<Button variant="secondary" icon="plus" onClick={() => (window.location.hash = '#/new')}>Add a course</Button>}
      />

      {courses.length === 0 ? (
        <Card className="overflow-hidden">
          <div className="grid gap-8 p-8 md:grid-cols-[1.1fr_0.9fr] md:p-10">
            <div>
              <Badge tone="moss">Start here</Badge>
              <h2 className="mt-4 max-w-md text-3xl font-semibold leading-tight">Paste a YouTube link. Get a course with a plan.</h2>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-muted">
                Studyforge reads the public transcript, splits the video into lessons that keep their place in the original,
                and writes study notes where you have an AI provider configured. No account, no upload, no media download.
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                <Button icon="plus" onClick={() => (window.location.hash = '#/new')}>Add your first course</Button>
                <Button variant="ghost" onClick={() => (window.location.hash = '#/about')}>How it works</Button>
              </div>
            </div>
            <ol className="space-y-4 self-center">
              {[
                ['01', 'Resolve the source', 'A watch link or a playlist. Metadata comes from YouTube directly.'],
                ['02', 'Read the transcript', 'Public captions when available; otherwise import or paste your own.'],
                ['03', 'Segment and write', 'Chapters and speech boundaries become lessons, then notes and quizzes.'],
                ['04', 'Study on a plan', 'A day-by-day plan sized to the minutes you actually have.'],
              ].map(([n, title, body]) => (
                <li key={n} className="flex gap-3.5">
                  <span className="font-mono text-xs text-moss">{n}</span>
                  <div>
                    <div className="text-sm font-medium">{title}</div>
                    <div className="mt-0.5 text-xs leading-relaxed text-muted">{body}</div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </Card>
      ) : (
        <>
          {active ? <ContinueCard course={active} /> : null}

          <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Courses" value={courses.length} />
            <Stat label="Lessons done" value={stats.data?.doneLessons ?? '—'} note={stats.data ? `${stats.data.lessons} total` : ''} />
            <Stat label="Day streak" value={streak} note={streak === 1 ? 'Keep it going' : 'Consecutive study days'} />
            <Stat
              label="Notes"
              value={stats.data?.notes ?? '—'}
              note={stats.data ? `${stats.data.attempts} quiz attempt${stats.data.attempts === 1 ? '' : 's'}` : ''}
            />
          </div>

          <div className="mb-4 mt-10 flex items-end justify-between">
            <div>
              <h2 className="text-xl font-semibold">Your courses</h2>
              <p className="mt-1 text-sm text-muted">Ordered by the last time you opened them.</p>
            </div>
            <Button variant="ghost" size="sm" icon="plus" onClick={() => (window.location.hash = '#/new')}>
              New
            </Button>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {courses.map((course) => (
              <CourseTile key={course.id} course={course} onDelete={() => setDeleting(course)} />
            ))}
          </div>

          <Modal
            open={Boolean(deleting)}
            onClose={() => !busy && setDeleting(null)}
            title="Delete this course?"
            description={deleting ? `“${deleting.title}” and its ${deleting.lessonCount} lessons, notes, quizzes and progress will be removed. This cannot be undone.` : ''}
            footer={
              <>
                <Button variant="ghost" disabled={busy} onClick={() => setDeleting(null)}>Cancel</Button>
                <Button
                  variant="danger"
                  loading={busy}
                  disabled={busy}
                  onClick={async () => {
                    if (!deleting || busy) return;
                    setBusy(true);
                    const result = await api.courses.remove(deleting.id);
                    setBusy(false);
                    if (!result.ok) {
                      push(errorMessage(result.error.message), 'error');
                      return;
                    }
                    onRemoved?.(deleting.id);
                    setDeleting(null);
                    push('Course deleted.', 'info');
                  }}
                >
                  Delete Course
                </Button>
              </>
            }
          />
        </>
      )}

      {courses.length > 0 ? (
        <div className="mt-10">
          <EmptyState
            icon="shield"
            title="Nothing leaves this computer"
            body="No analytics, no crash reporting, no account. The only network calls are YouTube (metadata and the player) and the AI endpoint you configure yourself."
            action={<Button variant="secondary" onClick={() => (window.location.hash = '#/data')}>Review data & privacy</Button>}
          />
        </div>
      ) : null}
    </div>
  );
}

function ContinueCard({ course }: { course: Course }) {
  const progress = pct(course.doneCount, course.lessonCount);
  return (
    <Card className="overflow-hidden">
      <div className="grid md:grid-cols-[1.15fr_0.85fr]">
        <div className="p-7 md:p-8">
          <div className="flex items-center gap-2">
            <Badge tone="moss">Continue</Badge>
            <span className="text-[0.7rem] uppercase tracking-[0.12em] text-muted">Day {Math.max(1, Math.ceil(course.doneCount / Math.max(1, Math.ceil(course.lessonCount / Math.max(1, course.dayCount))))) }</span>
          </div>
          <h2 className="mt-3 max-w-lg text-2xl font-semibold leading-tight md:text-[1.75rem]">{course.title}</h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">
            {course.doneCount} of {course.lessonCount} lessons complete · {durationLabel(course.totalSeconds)} of material
          </p>
          <div className="mt-5 max-w-sm">
            <Progress value={progress} />
            <div className="mt-2 flex justify-between text-xs text-muted">
              <span>{progress}% complete</span>
              <span>{course.minutesPerDay} min/day plan</span>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button icon="play" onClick={() => (window.location.hash = `#/course/${course.id}`)}>
              {course.watchedCount > 0 ? 'Resume course' : 'Start course'}
            </Button>
            <Button variant="secondary" onClick={() => (window.location.hash = `#/plan/${course.id}`)}>Daily plan</Button>
          </div>
        </div>
        <a href={`#/course/${course.id}`} className="group relative min-h-[200px] overflow-hidden bg-surface-2">
          {course.thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={course.thumbnailUrl} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
          ) : (
            <div className="flex h-full items-center justify-center text-muted"><Icon name="library" size={40} /></div>
          )}
          <span className="absolute bottom-4 left-4 flex h-11 w-11 items-center justify-center rounded-full bg-ink text-paper shadow-lift">
            <Icon name="play" size={18} />
          </span>
        </a>
      </div>
    </Card>
  );
}

function CourseTile({ course, onDelete }: { course: Course; onDelete: () => void }) {
  const progress = pct(course.doneCount, course.lessonCount);
  const statusBadge =
    course.status === 'building' ? (
      <Badge tone="warn">Building</Badge>
    ) : course.status === 'needs_transcript' ? (
      <Badge tone="warn">Needs transcript</Badge>
    ) : course.status === 'failed' ? (
      <Badge tone="danger">Build failed</Badge>
    ) : null;

  return (
    <a href={`#/course/${course.id}`} className="card group block overflow-hidden transition-transform hover:-translate-y-0.5">
      <div className="relative aspect-[16/8] overflow-hidden bg-surface-2">
        {course.thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={course.thumbnailUrl} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
        ) : (
          <div className="flex h-full items-center justify-center text-muted"><Icon name="library" size={30} /></div>
        )}
        <div className="absolute left-3 top-3 flex gap-1.5">
          <span className="chip bg-surface">{course.sourceKind === 'playlist' ? 'Playlist' : 'Video'}</span>
          {statusBadge}
        </div>
        <button
          type="button"
          aria-label={`Delete ${course.title}`}
          title="Delete course"
          className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-surface/90 text-muted shadow-sm hover:text-danger"
          onClick={(event) => { event.preventDefault(); onDelete(); }}
        >
          <Icon name="trash" size={14} />
        </button>
        <span className="absolute bottom-3 right-3 chip bg-surface">{durationLabel(course.totalSeconds)}</span>
      </div>
      <div className="p-5">
        <h3 className="line-clamp-2 text-[1.02rem] font-semibold leading-snug">{course.title}</h3>
        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted">
          {course.description || `${course.lessonCount} lessons from ${course.sourceKind === 'playlist' ? 'a playlist' : 'one video'}.`}
        </p>
        <div className="mt-4">
          <Progress value={progress} />
          <div className="mt-2 flex items-center justify-between text-[0.7rem] text-muted">
            <span>{course.doneCount}/{course.lessonCount} lessons</span>
            <span>{progress}%</span>
          </div>
        </div>
      </div>
    </a>
  );
}
