'use client';

import { useEffect, useMemo, useState } from 'react';
import { api, isPreview } from '@/lib/api';
import { useRoute } from '@/lib/router';
import { BrandMark, Icon, type IconName } from './icons';
import { ToastProvider } from './Toast';
import { Spinner } from './ui';
import DashboardView from './views/DashboardView';
import NewCourseView from './views/NewCourseView';
import CourseView from './views/CourseView';
import LessonView from './views/LessonView';
import QuizView from './views/QuizView';
import PlacementView from './views/PlacementView';
import PlanView from './views/PlanView';
import NotesView from './views/NotesView';
import SettingsView from './views/SettingsView';
import DataView from './views/DataView';
import AboutView from './views/AboutView';
import type { Course } from '@/shared/contracts';

type Theme = 'light' | 'dark' | 'system';

const NAV: { href: string; label: string; icon: IconName }[] = [
  { href: '/', label: 'Dashboard', icon: 'home' },
  { href: '/notes', label: 'Notes', icon: 'notes' },
  { href: '/settings', label: 'Settings', icon: 'settings' },
  { href: '/data', label: 'Data & privacy', icon: 'data' },
  { href: '/about', label: 'About', icon: 'info' },
];

export default function App() {
  const route = useRoute();
  const [theme, setTheme] = useState<Theme>('system');
  const [ready, setReady] = useState(false);
  const [courses, setCourses] = useState<Course[]>([]);
  const [mobileNav, setMobileNav] = useState(false);

  useEffect(() => {
    let alive = true;
    const stored = (typeof localStorage !== 'undefined' && localStorage.getItem('studyforge.theme')) as Theme | null;
    if (stored) setTheme(stored);
    api.settings
      .get()
      .then((result) => {
        if (!alive) return;
        if (result.ok && ['light', 'dark', 'system'].includes(result.data.theme)) {
          setTheme((current) => (stored ? current : (result.data.theme as Theme)));
        }
      })
      .finally(() => {
        if (alive) setReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && media.matches);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('studyforge.theme', theme);
  }, [theme]);

  useEffect(() => {
    let alive = true;
    api.courses.list().then((result) => {
      if (alive && result.ok) setCourses(result.data);
    });
    return () => {
      alive = false;
    };
  }, [route.path]);

  const changeTheme = (next: Theme) => {
    setTheme(next);
    if (!isPreview) void api.settings.set('ui.theme', next);
  };

  const nav = useMemo(() => NAV, []);

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper">
        <div className="flex flex-col items-center gap-3">
          <BrandMark size={40} />
          <Spinner label="Opening your library" />
        </div>
      </div>
    );
  }

  const parts = route.parts;
  let view: React.ReactNode;
  if (parts.length === 0) view = <DashboardView courses={courses} statsKey={route.path} onRemoved={(id) => setCourses((list) => list.filter((c) => c.id !== id))} />;
  else if (parts[0] === 'new') view = <NewCourseView />;
  else if (parts[0] === 'course' && parts[1]) view = <CourseView courseId={parts[1]} />;
  else if (parts[0] === 'lesson' && parts[1]) view = <LessonView lessonId={parts[1]} initialSeconds={Number(route.query.get('t')) || 0} openQuiz={route.query.get('quiz') === '1'} />;
  else if (parts[0] === 'quiz' && parts[1]) view = <QuizView lessonId={parts[1]} />;
  else if (parts[0] === 'placement' && parts[1]) view = <PlacementView courseId={parts[1]} />;
  else if (parts[0] === 'plan' && parts[1]) view = <PlanView courseId={parts[1]} />;
  else if (parts[0] === 'notes') view = <NotesView />;
  else if (parts[0] === 'settings') view = <SettingsView theme={theme} onTheme={changeTheme} />;
  else if (parts[0] === 'data') view = <DataView />;
  else if (parts[0] === 'about') view = <AboutView />;
  else
    view = (
      <div className="py-24 text-center">
        <h1 className="text-2xl font-semibold">That page does not exist</h1>
        <p className="mt-2 text-sm text-muted">Use the sidebar to get back to your library.</p>
      </div>
    );

  return (
    <ToastProvider>
      <div className="min-h-screen bg-paper text-ink">
        <aside className="fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col border-r border-line bg-paper px-4 py-5 lg:flex">
          <a href="#/" className="mb-8 flex items-center gap-2.5 px-2" aria-label="Studyforge dashboard">
            <BrandMark />
            <div className="leading-tight">
              <div className="font-display text-[1.05rem] font-semibold tracking-tight">Studyforge</div>
              <div className="text-[0.65rem] uppercase tracking-[0.14em] text-muted">Local learning</div>
            </div>
          </a>

          <nav aria-label="Main" className="flex flex-col gap-0.5">
            {nav.map((item) => {
              const active = item.href === '/' ? route.path === '/' : route.path.startsWith(item.href);
              return (
                <a
                  key={item.href}
                  href={`#${item.href}`}
                  aria-current={active ? 'page' : undefined}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors ${
                    active ? 'bg-surface-2 font-medium text-ink' : 'text-muted hover:bg-surface-2 hover:text-ink'
                  }`}
                >
                  <Icon name={item.icon} size={17} className={active ? 'text-moss' : ''} />
                  {item.label}
                </a>
              );
            })}
          </nav>

          <div className="mt-7 flex items-center justify-between px-2">
            <span className="text-[0.68rem] font-semibold uppercase tracking-[0.13em] text-muted">Courses</span>
            <a href="#/new" className="rounded-full p-1 text-muted hover:bg-surface-2 hover:text-ink" aria-label="New course">
              <Icon name="plus" size={15} />
            </a>
          </div>
          <div className="mt-2 flex flex-col gap-0.5">
            {courses.slice(0, 6).map((course) => (
              <a
                key={course.id}
                href={`#/course/${course.id}`}
                className="group flex items-start gap-2.5 rounded-xl px-3 py-2 text-[0.82rem] text-muted hover:bg-surface-2 hover:text-ink"
                title={course.title}
              >
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: course.status === 'ready' ? 'var(--moss)' : 'var(--warn)' }} />
                <span className="line-clamp-2 leading-snug">{course.title}</span>
              </a>
            ))}
            {!courses.length ? <p className="px-3 text-xs text-muted">Your first course starts with a link.</p> : null}
          </div>

          <div className="mt-auto space-y-2 pt-6">
            {isPreview ? (
              <div className="mx-1 mb-2 rounded-xl border border-line bg-surface px-3 py-2 text-[0.7rem] leading-relaxed text-muted">
                Preview mode · sample data
              </div>
            ) : null}
            <button
              type="button"
              onClick={() => changeTheme(theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light')}
              className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-ink"
            >
              <span className="flex items-center gap-2.5">
                <Icon name={theme === 'light' ? 'sun' : theme === 'dark' ? 'moon' : 'monitor'} size={17} />
                {theme === 'light' ? 'Light' : theme === 'dark' ? 'Dark' : 'System'}
              </span>
              <Icon name="refresh" size={13} />
            </button>
            <a href="#/about" className="block px-3 text-[0.68rem] leading-relaxed text-muted">
              Independent build · v1.0
            </a>
          </div>
        </aside>

        <div className="lg:pl-[248px]">
          <header className="sticky top-0 z-30 border-b border-line bg-paper">
            <div className="mx-auto flex h-[60px] max-w-[1220px] items-center gap-3 px-5 lg:px-10">
              <button
                type="button"
                className="rounded-full p-2 text-muted hover:bg-surface-2 lg:hidden"
                aria-label="Open navigation"
                aria-expanded={mobileNav}
                onClick={() => setMobileNav((open) => !open)}
              >
                <Icon name={mobileNav ? 'close' : 'menu'} size={20} />
              </button>
              <div className="flex items-center gap-2 lg:hidden">
                <BrandMark size={26} />
                <span className="font-display text-sm font-semibold">Studyforge</span>
              </div>
              <div className="ml-auto flex items-center gap-2">
                {isPreview ? <span className="chip text-warn border-warn hidden sm:inline-flex">Preview data</span> : null}
                <a href="#/new" className="btn btn-primary">
                  <Icon name="plus" size={15} />
                  <span className="hidden sm:inline">New course</span>
                  <span className="sm:hidden">New</span>
                </a>
              </div>
            </div>
            {mobileNav ? (
              <nav aria-label="Mobile" className="border-t border-line bg-paper px-4 py-3 lg:hidden">
                <div className="grid grid-cols-2 gap-1">
                  {NAV.map((item) => (
                    <a
                      key={item.href}
                      href={`#${item.href}`}
                      onClick={() => setMobileNav(false)}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-ink"
                    >
                      <Icon name={item.icon} size={16} />
                      {item.label}
                    </a>
                  ))}
                </div>
              </nav>
            ) : null}
          </header>

          <main className="mx-auto max-w-[1220px] px-5 py-8 lg:px-10 lg:py-10">{view}</main>
        </div>
      </div>
    </ToastProvider>
  );
}
