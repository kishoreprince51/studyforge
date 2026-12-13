'use client';

import { useEffect, useMemo, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useApiData } from '@/lib/hooks';
import { clock } from '@/lib/format';
import type { GenerationProgress, Lesson, Quiz, QuizResult } from '@/shared/contracts';
import { useToast } from '../Toast';
import { Badge, Button, Card, EmptyState, Progress, Spinner } from '../ui';
import { Icon } from '../icons';

export default function QuizView({ lessonId }: { lessonId: string }) {
  const { push } = useToast();
  const lesson = useApiData<Lesson>(() => api.lessons.get(lessonId), [lessonId]);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [loadingQuiz, setLoadingQuiz] = useState(true);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<GenerationProgress | null>(null);

  const loadQuiz = async () => {
    setLoadingQuiz(true);
    const response = await api.quizzes.forLesson(lessonId);
    if (response.ok) setQuiz(response.data);
    setLoadingQuiz(false);
  };

  useEffect(() => {
    void loadQuiz();
    setAnswers({});
    setResult(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId]);

  useEffect(() => {
    const off = api.generation.onProgress((payload) => {
      if (payload.lessonId !== lessonId) return;
      setProgress(payload);
      if (payload.state === 'complete') {
        setGenerating(false);
        void loadQuiz();
      }
      if (payload.state === 'failed' || payload.state === 'cancelled') setGenerating(false);
    });
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId]);

  const answeredCount = useMemo(() => {
    if (!quiz) return 0;
    return quiz.questions.filter((q) => answers[q.id] !== undefined && answers[q.id] !== '' && (!Array.isArray(answers[q.id]) || (answers[q.id] as unknown[]).length)).length;
  }, [answers, quiz]);

  const generate = async () => {
    setGenerating(true);
    try {
      const response = await api.quizzes.generate(lessonId);
      if (!response.ok) throw new Error(response.error.message);
      setQuiz(response.data);
      setAnswers({});
      setResult(null);
      push('Quiz generated.', 'success');
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setGenerating(false);
    }
  };

  const submit = async () => {
    if (!quiz) return;
    setSubmitting(true);
    try {
      const response = await api.quizzes.submit(quiz.id, answers);
      if (!response.ok) throw new Error(response.error.message);
      setResult(response.data);
    } catch (err) {
      push(errorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (lesson.loading && !lesson.data) return <div className="py-20 text-center"><Spinner label="Loading quiz" /></div>;
  const currentLesson = lesson.data;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-5 flex items-center gap-2 text-sm text-muted">
        <a href="#/" className="hover:text-ink">Dashboard</a>
        <Icon name="chevronRight" size={13} />
        <a href={`#/course/${currentLesson?.courseId || ''}`} className="line-clamp-1 max-w-[16rem] hover:text-ink">{currentLesson?.course?.title || 'Course'}</a>
        <Icon name="chevronRight" size={13} />
        <span className="text-ink">Quiz</span>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-muted">Check yourself</div>
          <h1 className="mt-1 text-2xl font-semibold leading-tight">{currentLesson?.title || 'Lesson quiz'}</h1>
          <p className="mt-1 text-sm text-muted">
            {quiz ? `${quiz.questions.length} questions · every answer carries an explanation and a replay point` : 'Written from this lesson only'}
          </p>
          {quiz?.note ? (
            <p className="mt-2 max-w-xl rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs leading-relaxed" role="status">
              {quiz.note}
            </p>
          ) : null}
          {progress && ['preparing', 'processing', 'generating', 'validating', 'saving'].includes(progress.state) ? (
            <p className="mt-2 text-xs text-muted" role="status" aria-live="polite">
              {progress.message} · {Math.round(progress.elapsedMs / 1000)} s
            </p>
          ) : null}
          {!quiz && lesson.data?.quizError ? (
            <p className="mt-2 max-w-xl rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs leading-relaxed" role="alert">
              The last quiz attempt failed: {lesson.data.quizError}
            </p>
          ) : null}
        </div>
        <Button variant="ghost" icon="arrowLeft" onClick={() => (window.location.hash = `#/lesson/${lessonId}`)}>Back to lesson</Button>
      </div>

      {loadingQuiz ? (
        <div className="py-16 text-center"><Spinner label="Loading quiz" /></div>
      ) : !quiz ? (
        <Card className="mt-6 p-2">
          <EmptyState
            icon="quiz"
            title="No quiz for this lesson yet"
            body="Generate a short quiz from this lesson's transcript slice. Each question must include an explanation and a timestamp you can replay."
            action={<Button icon="sparkles" onClick={generate} loading={generating}>Generate quiz</Button>}
          />
        </Card>
      ) : result ? (
        <ResultView result={result} lessonId={lessonId} onRetake={() => { setResult(null); setAnswers({}); }} />
      ) : (
        <>
          <div className="sticky top-[68px] z-20 mt-6 rounded-2xl border border-line bg-paper px-4 py-3">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>{answeredCount} of {quiz.questions.length} answered</span>
              <span>{Math.round((answeredCount / quiz.questions.length) * 100)}%</span>
            </div>
            <Progress value={(answeredCount / quiz.questions.length) * 100} className="mt-2" />
          </div>

          <div className="mt-5 space-y-4">
            {quiz.questions.map((question, index) => (
              <Card key={question.id} className="p-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex gap-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line font-mono text-[0.65rem] text-muted">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <div>
                      <p className="text-[0.98rem] font-medium leading-relaxed">{question.prompt}</p>
                      <div className="mt-1.5 flex gap-1.5">
                        <Badge>{question.type === 'mcq' ? 'One answer' : question.type === 'multi' ? 'Select all' : question.type === 'tf' ? 'True / false' : 'Short answer'}</Badge>
                        {question.conceptTag ? <Badge>{question.conceptTag}</Badge> : null}
                        {question.timestampSeconds != null ? <Badge>{clock(question.timestampSeconds)}</Badge> : null}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pl-9">
                  {question.type === 'mcq' ? (
                    <div className="space-y-2">
                      {question.options.map((option, optionIndex) => (
                        <label key={optionIndex} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm transition-colors ${answers[question.id] === optionIndex ? 'border-moss bg-surface-2' : 'border-line hover:bg-surface-2'}`}>
                          <input
                            type="radio"
                            name={question.id}
                            className="mt-1 accent-[var(--moss)]"
                            checked={answers[question.id] === optionIndex}
                            onChange={() => setAnswers((current) => ({ ...current, [question.id]: optionIndex }))}
                          />
                          <span className="leading-relaxed">{option}</span>
                        </label>
                      ))}
                    </div>
                  ) : question.type === 'tf' ? (
                    <div className="flex gap-2">
                      {[true, false].map((value) => (
                        <button
                          key={String(value)}
                          type="button"
                          aria-pressed={answers[question.id] === value}
                          onClick={() => setAnswers((current) => ({ ...current, [question.id]: value }))}
                          className={`rounded-xl border px-5 py-2 text-sm transition-colors ${answers[question.id] === value ? 'border-moss bg-surface-2 font-medium' : 'border-line hover:bg-surface-2'}`}
                        >
                          {value ? 'True' : 'False'}
                        </button>
                      ))}
                    </div>
                  ) : question.type === 'multi' ? (
                    <div className="space-y-2">
                      {question.options.map((option, optionIndex) => {
                        const selected = Array.isArray(answers[question.id]) ? (answers[question.id] as number[]) : [];
                        const checked = selected.includes(optionIndex);
                        return (
                          <label key={optionIndex} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm transition-colors ${checked ? 'border-moss bg-surface-2' : 'border-line hover:bg-surface-2'}`}>
                            <input
                              type="checkbox"
                              className="mt-1 accent-[var(--moss)]"
                              checked={checked}
                              onChange={() =>
                                setAnswers((current) => ({
                                  ...current,
                                  [question.id]: checked ? selected.filter((n) => n !== optionIndex) : [...selected, optionIndex],
                                }))
                              }
                            />
                            <span className="leading-relaxed">{option}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <textarea
                      rows={3}
                      className="input text-sm"
                      placeholder="Type your answer…"
                      value={String(answers[question.id] || '')}
                      onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))}
                    />
                  )}
                </div>
              </Card>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 pb-10">
            <Button variant="ghost" icon="refresh" onClick={generate} loading={generating}>Regenerate quiz</Button>
            <Button onClick={submit} loading={submitting} disabled={answeredCount === 0}>
              Submit answers{answeredCount < quiz.questions.length ? ` (${quiz.questions.length - answeredCount} blank)` : ''}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function ResultView({ result, lessonId, onRetake }: { result: QuizResult; lessonId: string; onRetake: () => void }) {
  const percent = Math.round((result.score / Math.max(1, result.max)) * 100);
  return (
    <div className="mt-6 pb-10">
      <Card className="overflow-hidden">
        <div className="grid gap-6 p-7 sm:grid-cols-[160px_1fr] sm:items-center">
          <div>
            <div className="font-display text-5xl font-semibold">{percent}%</div>
            <div className="mt-1 text-sm text-muted">{result.score} of {result.max} correct</div>
          </div>
          <div>
            <h2 className="text-xl font-semibold">{percent >= 80 ? 'Solid understanding.' : percent >= 50 ? 'Close — replay the weak spots.' : 'Worth another pass through the lesson.'}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">
              Each answer below points to the exact moment it was taught. Replay that part before moving on.
            </p>
            <div className="mt-4 flex gap-2">
              <Button variant="secondary" icon="arrowLeft" onClick={() => (window.location.hash = `#/lesson/${lessonId}`)}>Back to lesson</Button>
              <Button variant="ghost" icon="refresh" onClick={onRetake}>Retake</Button>
            </div>
          </div>
        </div>
      </Card>

      <div className="mt-5 space-y-3">
        {result.details.map((detail, index) => (
          <Card key={detail.id} className={`p-5 ${detail.correctFlag ? '' : 'border-[color:var(--danger)]/40'}`}>
            <div className="flex items-start gap-3">
              <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${detail.correctFlag ? 'bg-moss text-paper' : 'bg-danger text-paper'}`}>
                <Icon name={detail.correctFlag ? 'check' : 'close'} size={13} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium leading-relaxed">{index + 1}. {detail.prompt}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Badge tone={detail.correctFlag ? 'moss' : 'danger'}>{detail.correctFlag ? 'Correct' : 'Not quite'}</Badge>
                  {detail.conceptTag ? <Badge>{detail.conceptTag}</Badge> : null}
                </div>
                {!detail.correctFlag ? (
                  <p className="mt-2 text-xs leading-relaxed">
                    <span className="text-muted">Correct answer: </span>
                    <span className="font-medium">{formatAnswer(detail)}</span>
                  </p>
                ) : null}
                <p className="mt-2 text-sm leading-relaxed text-muted">{detail.explanation}</p>
                {detail.timestampSeconds != null ? (
                  <Button
                    className="mt-3"
                    size="sm"
                    variant="secondary"
                    icon="play"
                    onClick={() => (window.location.hash = `#/lesson/${lessonId}?t=${Math.max(0, Math.floor(detail.timestampSeconds || 0))}`)}
                  >
                    Replay {clock(detail.timestampSeconds)}
                  </Button>
                ) : null}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

function formatAnswer(detail: QuizResult['details'][number]): string {
  const correct = detail.correct;
  if (detail.type === 'tf') return correct ? 'True' : 'False';
  if (detail.type === 'mcq' && typeof correct === 'number') return detail.options[correct] || String(correct);
  if (detail.type === 'multi' && Array.isArray(correct)) return correct.map((index) => detail.options[Number(index)]).join(' · ');
  if (Array.isArray(correct)) return correct.join(' / ');
  return String(correct ?? '');
}
