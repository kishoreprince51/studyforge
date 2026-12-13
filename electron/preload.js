'use strict';
/**
 * The only bridge between the sandboxed renderer and the main process.
 * No Node APIs are exposed; every call is an invoke returning Result<T>.
 */
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, payload) => ipcRenderer.invoke(channel, payload);

contextBridge.exposeInMainWorld('api', {
  app: {
    info: () => invoke('app:info'),
    openExternal: (url) => invoke('app:openExternal', { url }),
    openDataDir: () => invoke('app:openDataDir'),
  },
  settings: {
    get: () => invoke('settings:get'),
    setAI: (patch) => invoke('settings:setAI', patch),
    set: (key, value) => invoke('settings:set', { key, value }),
    testAI: () => invoke('ai:test'),
    logs: () => invoke('settings:logs'),
  },
  ai: {
    models: (baseUrl) => invoke('ai:models', { baseUrl }),
    validateModel: (model, baseUrl) => invoke('ai:validateModel', { model, baseUrl }),
  },
  generation: {
    cancel: (kind, lessonId) => invoke('generation:cancel', { kind, lessonId }),
    onProgress: (callback) => {
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on('generation:progress', listener);
      return () => ipcRenderer.removeListener('generation:progress', listener);
    },
  },
  source: {
    inspect: (url) => invoke('source:inspect', { url }),
  },
  courses: {
    list: () => invoke('courses:list'),
    get: (id) => invoke('courses:get', { id }),
    createFromSource: (input) => invoke('courses:createFromSource', input),
    update: (id, patch) => invoke('courses:update', { id, patch }),
    remove: (id) => invoke('courses:delete', { id }),
  },
  transcripts: {
    get: (videoId) => invoke('transcripts:get', { videoId }),
    fetch: (videoId) => invoke('transcripts:fetch', { videoId }),
    importFile: (input) => invoke('transcripts:importFile', input),
    paste: (input) => invoke('transcripts:paste', input),
  },
  build: {
    start: (input) => invoke('build:start', input),
    status: (courseId) => invoke('build:status', { courseId }),
    cancel: (jobId) => invoke('build:cancel', { jobId }),
    onProgress: (callback) => {
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on('build:progress', listener);
      return () => ipcRenderer.removeListener('build:progress', listener);
    },
  },
  lessons: {
    get: (id) => invoke('lessons:get', { id }),
    setFlag: (id, flag, value) => invoke('lessons:setFlag', { id, flag, value }),
    update: (id, patch) => invoke('lessons:update', { id, patch }),
    regenerateTitle: (id) => invoke('lessons:regenerateTitle', { id }),
    generateNotes: (id) => invoke('lessons:generateNotes', { id }),
  },
  progress: {
    set: (input) => invoke('progress:set', input),
    get: (courseId) => invoke('progress:get', { courseId }),
  },
  notes: {
    list: (input) => invoke('notes:list', input),
    create: (input) => invoke('notes:create', input),
    update: (id, body) => invoke('notes:update', { id, body }),
    remove: (id) => invoke('notes:delete', { id }),
    search: (query) => invoke('notes:search', { query }),
  },
  bookmarks: {
    list: (input) => invoke('bookmarks:list', input),
    create: (input) => invoke('bookmarks:create', input),
    update: (id, patch) => invoke('bookmarks:update', { id, patch }),
    remove: (id) => invoke('bookmarks:delete', { id }),
  },
  summaries: {
    list: (lessonId) => invoke('summaries:list', { lessonId }),
    generate: (lessonId) => invoke('summaries:generate', { lessonId }),
    remove: (id) => invoke('summaries:delete', { id }),
  },
  flashcards: {
    list: (lessonId) => invoke('flashcards:list', { lessonId }),
    generate: (lessonId) => invoke('flashcards:generate', { lessonId }),
    remove: (id) => invoke('flashcards:delete', { id }),
  },
  quizzes: {
    forLesson: (lessonId) => invoke('quizzes:forLesson', { lessonId }),
    generate: (lessonId) => invoke('quizzes:generate', { lessonId }),
    submit: (quizId, answers) => invoke('quizzes:submit', { quizId, answers }),
    history: (quizId) => invoke('quizzes:history', { quizId }),
  },
  placement: {
    get: (courseId) => invoke('placement:get', { courseId }),
    create: (courseId) => invoke('placement:create', { courseId }),
    submit: (testId, answers) => invoke('placement:submit', { testId, answers }),
    restore: (courseId) => invoke('placement:restore', { courseId }),
  },
  plans: {
    get: (courseId) => invoke('plans:get', { courseId }),
    create: (input) => invoke('plans:create', input),
  },
  data: {
    stats: () => invoke('data:stats'),
    integrity: () => invoke('data:integrity'),
    backups: () => invoke('data:backups'),
    backup: () => invoke('data:backup'),
    restore: () => invoke('data:restore'),
    applyRestore: (staging) => invoke('data:applyRestore', { staging }),
    exportCourse: (courseId) => invoke('data:exportCourse', { courseId }),
    importCourse: () => invoke('data:importCourse'),
    exportNotes: (input) => invoke('data:exportNotes', input),
  },
});
