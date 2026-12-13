'use client';

import { useEffect, useState } from 'react';

export interface Route {
  path: string;
  parts: string[];
  query: URLSearchParams;
}

function parse(): Route {
  if (typeof window === 'undefined') return { path: '/', parts: [], query: new URLSearchParams() };
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [path, search = ''] = raw.split('?');
  const clean = path.startsWith('/') ? path : `/${path}`;
  return {
    path: clean,
    parts: clean.split('/').filter(Boolean),
    query: new URLSearchParams(search),
  };
}

export function navigate(to: string, { replace = false }: { replace?: boolean } = {}): void {
  if (typeof window === 'undefined') return;
  const target = `#${to.startsWith('/') ? to : `/${to}`}`;
  if (replace) {
    window.history.replaceState(null, '', target);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = target;
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parse());
  useEffect(() => {
    const onChange = () => setRoute(parse());
    window.addEventListener('hashchange', onChange);
    if (!window.location.hash) window.history.replaceState(null, '', '#/');
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [route.path]);
  return route;
}
