'use client';

import { useEffect, useMemo, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useApiData } from '@/lib/hooks';
import { minutesLabel } from '@/lib/format';
import type { Course, PlacementResult, PlacementTest } from '@/shared/contracts';
import { useToast } from '../Toast';
import { Badge, Button, Card, EmptyState, PageHeader, Progress, Spinner } from '../ui';
import { Icon } from '../icons';

export default function PlacementView({ courseId }: { courseId: string }) {
  const { push } = useToast();
  const course = useApiData<Course>(() => api.courses.get(courseId), [courseId]);
  const placement = useApiData(() => api.placement.get(courseId), [courseId]);
  const [test, setTest] = useState<PlacementTest | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [result, setResult] = useState<PlacementResult | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const data = placement.data;
    if (!data) return;
    if (data.result) {
      setResult(data.result);
      setTest(null);
    } else if (data.test) {
      setTest(data.test);
    }
  }, [placement.data]);

  const lessonTitle = useMemo(() => {
    const map = new Map<string, string>();
    (course.data?.lessons || []).forEach((lesson) => map.set(lesson.id, lesson.title));
    return (id: string) => map.get(id) || 'Lesson';
  }, [course.data]);

  const create = async () => {
    setBusy('create');
    setError('');
    try {
      const response = await api.placement.create(courseId);
      if (!response.ok) throw new Error(response.error.message);
      setTest(response.data.test);
      setResult(null);
      setAnswers({});
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy('');
    }
  };

  const submit = async () => {
    if (!test) return;
    setBusy('submit');
    try {
      const response = await api.placement.submit(test.id, answers);
      if (!response.ok) throw new Error(response.error.message);
      setResult(response.data);
      setTest(null);
      course.reload();
      push('Placement saved. Skipped lessons were marked.', 'success');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy('');
    }
  };

  const restore = async () => {
    setBusy('restore');
    const response = await api.placement.restore(courseId);
    setBusy('');
    if (response.ok) {
      push('Skipped lessons restored.', 'success');
      setResult(null);
      placement.reload();
      course.reload();
    } else push(response.error.message, 'error');
  };

  if (course.loading && !course.data) return <div className="py-20 text-center"><Spinner label="Loading placement" /></div>;
  if (!course.data) return <div className="py-16 text-center text-sm text-muted">{course.error || 'Course not found.'}</div>;

  const answered = test ? test.questions.filter((q) => answers[q.id] !== undefined && answers[q.id] !== '' && (!Array.isArray(answers[q.id]) || (answers[q.id] as unknown[]).length)).length : 0;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Placement test"
        title="Skip what you already know"
        description={`${course.data.title} · a short test samples concepts across the course, then marks the lessons you can skip and shortens your plan.`}
        action={<Button variant="ghost" icon="arrowLeft" onClick={() => (window.location.hash = `#/course/${courseId}`)}>Course</Button>}
      />

      {error ? (
        <div className="mb-4 rounded-2xl border border-danger/50 bg-surface px-4 py-3 text-sm text-danger">{error}</div>
      ) : null}

      {result ? (
        <ResultCard result={result} lessonTitle={lessonTitle} onRestore={restore} onRetake={create} busy={busy} />
      ) : test ? (
        <>
          <Card className="p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Placement questions</h2>
              <span className="text-xs text-muted">{answered} of {test.questions.length} answered</span>
            </div>
            <Progress className="mt-3" value={(answered / Math.max(1, test.questions.length)) * 100} />
            <p className="mt-3 text-xs leading-relaxed text-muted">
              Answer what you can. A concept counts as known at 70% or better; lessons taught entirely by known concepts are marked skipped, and you can restore them at any time.
            </p>
          </Card>

          <div className="mt-4 space-y-3">
            {test.questions.map((question, index) => (
              <Card key={question.id} className="p-5">
                <div className="flex gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line font-mono text-[0.65rem] text-muted">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium leading-relaxed">{question.prompt}</p>
                    {question.conceptTag ? <Badge className="mt-1.5">{question.conceptTag}</Badge> : null}
                    <div className="mt-3">
                      {question.type === 'mcq' ? (
                        <div className="space-y-2">
                          {question.options.map((option, optionIndex) => (
                            <label key={optionIndex} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm ${answers[question.id] === optionIndex ? 'border-moss bg-surface-2' : 'border-line hover:bg-surface-2'}`}>
                              <input type="radio" name={question.id} className="mt-1 accent-[var(--moss)]" checked={answers[question.id] === optionIndex} onChange={() => setAnswers((current) => ({ ...current, [question.id]: optionIndex }))} />
                              <span>{option}</span>
                            </label>
                          ))}
                        </div>
                      ) : question.type === 'tf' ? (
                        <div className="flex gap-2">
                          {[true, false].map((value) => (
                            <button key={String(value)} type="button" onClick={() => setAnswers((current) => ({ ...current, [question.id]: value }))} className={`rounded-lg border px-4 py-1.5 text-sm ${answers[question.id] === value ? 'border-moss bg-surface-2' : 'border-line'}`}>
                              {value ? 'True' : 'False'}
                            </button>
                          ))}
                        </div>
                      ) : question.type === 'multi' ? (
                        <div className="space-y-2">
                          {question.options.map((option, optionIndex) => {
                            const selected = Array.isArray(answers[question.id]) ? (answers[question.id] as number[]) : [];
                            return (
                              <label key={optionIndex} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm ${selected.includes(optionIndex) ? 'border-moss bg-surface-2' : 'border-line'}`}>
                                <input
                                  type="checkbox"
                                  className="mt-1 accent-[var(--moss)]"
                                  checked={selected.includes(optionIndex)}
                                  onChange={() => setAnswers((current) => ({ ...current, [question.id]: selected.includes(optionIndex) ? selected.filter((n) => n !== optionIndex) : [...selected, optionIndex] }))}
                                />
                                <span>{option}</span>
                              </label>
                            );
                          })}
                        </div>
                      ) : (
                        <input className="input text-sm" placeholder="Your answer" value={String(answers[question.id] || '')} onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))} />
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            ))}
          </div>

          <div className="mt-5 flex justify-between pb-10">
            <Button variant="ghost" onClick={() => setTest(null)}>Cancel</Button>
            <Button onClick={submit} loading={busy === 'submit'} disabled={!answered}>Submit placement</Button>
          </div>
        </>
      ) : (
        <Card className="p-2">
          <EmptyState
            icon="target"
            title="No placement test yet"
            body="The test is assembled from existing lesson quiz questions — one per concept — or written by your AI provider when there are not enough. Answer it once to skip lessons you already understand."
            action={<Button icon="target" onClick={create} loading={busy === 'create'}>Build placement test</Button>}
          />
        </Card>
      )}
    </div>
  );
}

function ResultCard({
  result,
  lessonTitle,
  onRestore,
  onRetake,
  busy,
}: {
  result: PlacementResult;
  lessonTitle: (id: string) => string;
  onRestore: () => void;
  onRetake: () => void;
  busy: string;
}) {
  const percent = Math.round((result.score / Math.max(1, result.max)) * 100);
  const concepts = result.concepts || [];
  return (
    <div className="space-y-4 pb-10">
      <Card className="p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="font-display text-5xl font-semibold">{percent}%</div>
            <p className="mt-1 text-sm text-muted">{result.score} of {result.max} correct</p>
          </div>
          <div className="text-right">
            <div className="font-display text-3xl font-semibold">{result.skippedLessonIds.length}</div>
            <p className="text-sm text-muted">lessons skipped</p>
          </div>
          <div className="text-right">
            <div className="font-display text-3xl font-semibold">{minutesLabel(result.reducedSeconds || 0)}</div>
            <p className="text-sm text-muted">removed from the plan</p>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          {result.recommendedLessonId ? (
            <Button icon="play" onClick={() => (window.location.hash = `#/lesson/${result.recommendedLessonId}`)}>
              Start at {lessonTitle(result.recommendedLessonId)}
            </Button>
          ) : null}
          <Button variant="secondary" icon="refresh" onClick={onRetake} loading={busy === 'create'}>Retake test</Button>
          {result.skippedLessonIds.length ? (
            <Button variant="ghost" icon="skip" onClick={onRestore} loading={busy === 'restore'}>Restore skipped lessons</Button>
          ) : null}
        </div>
      </Card>

      <Card className="p-6">
        <h2 className="text-sm font-semibold">Concept results</h2>
        <p className="mt-1 text-xs text-muted">A concept is known at 70% accuracy or better.</p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {concepts.map((concept) => (
            <div key={concept.tag} className="flex items-center justify-between rounded-xl border border-line px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <span className={`h-1.5 w-1.5 rounded-full ${concept.known ? 'bg-moss' : 'bg-warn'}`} />
                <span className="text-sm">{concept.tag}</span>
              </div>
              <Badge tone={concept.known ? 'moss' : 'warn'}>{concept.known ? 'Known' : 'To learn'} · {Math.round(concept.score * 100)}%</Badge>
            </div>
          ))}
          {!concepts.length ? <p className="text-sm text-muted">No concept-level data was available for this test.</p> : null}
        </div>
      </Card>

      {result.skippedLessonIds.length ? (
        <Card className="p-6">
          <h2 className="text-sm font-semibold">Skipped lessons</h2>
          <ul className="mt-3 space-y-1.5">
            {result.skippedLessonIds.map((id) => (
              <li key={id} className="flex items-center gap-2 text-sm text-muted">
                <Icon name="skip" size={13} />
                <a href={`#/lesson/${id}`} className="hover:text-ink">{lessonTitle(id)}</a>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
