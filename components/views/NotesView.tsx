'use client';

import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { useApiData, useDebounced } from '@/lib/hooks';
import { clock, shortDate } from '@/lib/format';
import type { Course, Note } from '@/shared/contracts';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../ui';
import { Icon } from '../icons';

export default function NotesView() {
  const [query, setQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const debounced = useDebounced(query, 220);
  const notes = useApiData<Note[]>(() => (debounced.trim() ? api.notes.search(debounced.trim()) : api.notes.list({})), [debounced]);
  const courses = useApiData<Course[]>(() => api.courses.list(), []);
  const [deleting, setDeleting] = useState('');

  const courseTitle = useMemo(() => {
    const map = new Map<string, string>();
    (courses.data || []).forEach((course) => map.set(course.id, course.title));
    return (id: string) => map.get(id) || 'Course';
  }, [courses.data]);

  const filtered = (notes.data || []).filter((note) => !courseFilter || note.courseId === courseFilter);

  const remove = async (note: Note) => {
    setDeleting(note.id);
    const response = await api.notes.remove(note.id);
    setDeleting('');
    if (response.ok) notes.reload();
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow="Notes"
        title="Everything you wrote"
        description="Notes are pinned to the player time where they were written. Click a timestamp to reopen that lesson at the moment."
      />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Icon name="search" size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input className="input pl-10" placeholder="Search your notes…" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <select className="input sm:w-64" value={courseFilter} onChange={(event) => setCourseFilter(event.target.value)}>
          <option value="">All courses</option>
          {(courses.data || []).map((course) => (
            <option key={course.id} value={course.id}>{course.title}</option>
          ))}
        </select>
      </div>

      {notes.loading ? (
        <div className="py-16 text-center"><Spinner label="Reading notes" /></div>
      ) : filtered.length ? (
        <div className="space-y-3">
          {filtered.map((note) => (
            <Card key={note.id} className="group p-5">
              <div className="flex flex-wrap items-center gap-2">
                {note.timestampSeconds != null && note.lessonId ? (
                  <a href={`#/lesson/${note.lessonId}?t=${note.timestampSeconds}`} className="chip font-mono text-[0.65rem] hover:border-moss hover:text-moss">
                    <Icon name="play" size={10} /> {clock(note.timestampSeconds)}
                  </a>
                ) : (
                  <Badge>General</Badge>
                )}
                <a href={`#/course/${note.courseId}`} className="text-xs text-muted hover:text-ink">{courseTitle(note.courseId)}</a>
                <span className="ml-auto text-[0.7rem] text-muted">{shortDate(note.createdAt)}</span>
                <button type="button" aria-label="Delete note" className="text-muted opacity-0 transition-opacity hover:text-danger group-hover:opacity-100" onClick={() => remove(note)} disabled={deleting === note.id}>
                  <Icon name="trash" size={14} />
                </button>
              </div>
              <p className="mt-2.5 whitespace-pre-wrap text-[0.95rem] leading-relaxed">{note.body}</p>
              {note.lessonId ? (
                <a href={`#/lesson/${note.lessonId}`} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-moss hover:underline">
                  Open lesson <Icon name="arrowRight" size={12} />
                </a>
              ) : null}
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState
          icon="notes"
          title={debounced ? 'No notes match that search' : 'No notes yet'}
          body={debounced ? 'Try a different word, or clear the search to see everything.' : 'Open a lesson, type in the notes panel, and it will be pinned to the moment you were watching.'}
          action={<Button variant="secondary" icon="library" onClick={() => (window.location.hash = '#/')}>Go to your courses</Button>}
        />
      )}
    </div>
  );
}
