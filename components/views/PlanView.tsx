'use client';

import { useMemo, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useApiData } from '@/lib/hooks';
import { clock, longDate, minutesLabel, pct, todayKey } from '@/lib/format';
import type { Course } from '@/shared/contracts';
import { useToast } from '../Toast';
import { Badge, Button, Card, EmptyState, PageHeader, Progress, Select, Spinner } from '../ui';
import { Icon } from '../icons';

export default function PlanView({ courseId }: { courseId: string }) {
  const { push } = useToast();
  const { data: course, loading, error, reload } = useApiData<Course>(() => api.courses.get(courseId), [courseId]);
  const [minutes, setMinutes] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const plan = course?.plan;
  const lessonsById = useMemo(() => {
    const map = new Map<string, NonNullable<Course['lessons']>[number]>();
    (course?.lessons || []).forEach((lesson) => map.set(lesson.id, lesson));
    return map;
  }, [course]);

  if (loading && !course) return <div className="py-20 text-center"><Spinner label="Loading plan" /></div>;
  if (error || !course) return <div className="py-16 text-center text-sm text-muted">{error || 'Course not found.'}</div>;

  const totalMinutes = Math.round((course.totalSeconds || 0) / 60);
  const progress = pct(course.doneCount, course.lessonCount);
  const budget = minutes ?? course.minutesPerDay;

  const repack = async () => {
    setBusy(true);
    try {
      const response = await api.plans.create({ courseId, minutesPerDay: budget, startDate: todayKey() });
      if (!response.ok) throw new Error(response.error.message);
      push('Plan repacked.', 'success');
      reload();
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Daily plan"
        title={course.title}
        description={`${course.lessonCount} lessons · ${durationText(totalMinutes)} of material, packed into ${budget}-minute days.`}
        action={<Button variant="ghost" icon="arrowLeft" onClick={() => (window.location.hash = `#/course/${courseId}`)}>Course</Button>}
      />

      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-line font-display text-lg font-semibold">
              {progress}%
            </div>
            <div>
              <div className="text-sm font-medium">{course.doneCount} of {course.lessonCount} lessons complete</div>
              <div className="mt-1 text-xs text-muted">{plan ? `${plan.days.length} study days` : 'No plan yet'} · {course.skippedCount} skipped by placement</div>
            </div>
          </div>
          <div className="flex items-end gap-2">
            <label className="text-xs text-muted">
              <span className="label">Minutes per day</span>
              <Select value={budget} onChange={(event) => setMinutes(Number(event.target.value))}>
                {[10, 15, 20, 25, 30, 45, 60, 90, 120].map((value) => (
                  <option key={value} value={value}>{value} min</option>
                ))}
              </Select>
            </label>
            <Button variant="secondary" icon="refresh" onClick={repack} loading={busy}>Repack</Button>
          </div>
        </div>
        <Progress className="mt-5" value={progress} />
      </Card>

      {!plan ? (
        <div className="mt-5">
          <EmptyState icon="calendar" title="No plan yet" body="Build the course first, or repack it with the minutes you have per day." action={<Button onClick={repack} loading={busy} icon="calendar">Create plan</Button>} />
        </div>
      ) : (
        <div className="mt-5 space-y-3 pb-10">
          {plan.days.map((day) => {
            const isToday = day.date === todayKey();
            const dayLessons = day.lessonIds.map((id) => lessonsById.get(id)).filter(Boolean);
            const done = dayLessons.filter((lesson) => lesson?.done).length;
            return (
              <Card key={day.id} className={`p-5 ${isToday ? 'border-moss' : ''}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold ${isToday ? 'bg-moss text-paper' : 'border border-line text-muted'}`}>
                      {day.index + 1}
                    </span>
                    <div>
                      <div className="text-sm font-medium">
                        {longDate(day.date)}
                        {isToday ? <Badge tone="moss" className="ml-2">Today</Badge> : null}
                      </div>
                      <div className="text-[0.7rem] text-muted">{day.minutes} min planned · {done}/{dayLessons.length} done</div>
                    </div>
                  </div>
                  {done === dayLessons.length && dayLessons.length ? <Badge tone="moss"><Icon name="check" size={11} /> complete</Badge> : null}
                </div>
                <div className="mt-3 space-y-1">
                  {dayLessons.map((lesson) =>
                    lesson ? (
                      <a key={lesson.id} href={`#/lesson/${lesson.id}`} className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2 ${lesson.skipped ? 'opacity-50' : ''}`}>
                        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[0.6rem] ${lesson.done ? 'border-moss bg-moss text-paper' : 'border-line text-muted'}`}>
                          {lesson.done ? <Icon name="check" size={10} /> : ''}
                        </span>
                        <span className="line-clamp-1 flex-1">{lesson.title}</span>
                        <span className="font-mono text-[0.65rem] text-muted">{Math.round(lesson.durationSeconds / 60)}m</span>
                      </a>
                    ) : null,
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <p className="mt-6 flex items-start gap-2 text-xs leading-relaxed text-muted">
        <Icon name="info" size={15} className="mt-0.5 shrink-0" />
        Packing is deterministic: lessons keep their course order, a day never exceeds the budget unless a single lesson is longer, and skipped lessons are left out. Repacking keeps completed lessons completed.
      </p>
    </div>
  );

  function durationText(total: number): string {
    const h = Math.floor(total / 60);
    const m = total % 60;
    return h ? `${h}h ${m}m` : `${m}m`;
  }
}
