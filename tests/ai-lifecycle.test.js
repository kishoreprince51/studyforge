'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Database } = require('../electron/lib/db');
const ai = require('../electron/lib/ai');
const { classifyHttp } = require('../electron/lib/youtube');

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyforge-ai-test-'));
  const db = new Database(path.join(dir, 'studyforge.db'));
  return { db, dir };
}

test('Ollama base URLs are normalized to the native root', () => {
  assert.equal(ai.normalizeBaseUrl('ollama', 'http://127.0.0.1:11434'), 'http://127.0.0.1:11434');
  assert.equal(ai.normalizeBaseUrl('ollama', 'http://127.0.0.1:11434/'), 'http://127.0.0.1:11434');
  assert.equal(ai.normalizeBaseUrl('ollama', 'http://127.0.0.1:11434/v1'), 'http://127.0.0.1:11434');
  assert.equal(ai.normalizeBaseUrl('ollama', '127.0.0.1:11434'), 'http://127.0.0.1:11434');
});

test('OpenAI-compatible URLs keep exactly one /v1 segment', () => {
  assert.equal(ai.normalizeBaseUrl('openai-compatible', 'https://api.openai.com'), 'https://api.openai.com/v1');
  assert.equal(ai.normalizeBaseUrl('openai-compatible', 'https://api.openai.com/v1'), 'https://api.openai.com/v1');
  assert.equal(ai.normalizeBaseUrl('openai-compatible', 'http://127.0.0.1:1234/v1/'), 'http://127.0.0.1:1234/v1');
});

test('timeout is configurable and clamped to a sane range', () => {
  assert.equal(ai.clampTimeout(undefined), 180000);
  assert.equal(ai.clampTimeout(5000), 30000);
  assert.equal(ai.clampTimeout(99999999), 900000);
  assert.equal(ai.clampTimeout('300000'), 300000);
});

test('saving an Ollama URL with /v1 stores the root and flags an exact model tag', () => {
  const { db, dir } = tempDb();
  const saved = ai.setConfig(db, {
    provider: 'ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen3:4b',
    timeoutMs: 300000,
  });
  assert.equal(saved.baseUrl, 'http://127.0.0.1:11434');
  assert.equal(saved.model, 'qwen3:4b');
  assert.equal(saved.timeoutMs, 300000);
  const cfg = ai.getConfig(db);
  assert.equal(cfg.model, 'qwen3:4b');
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a missing model tag fails before any network call', async () => {
  const { db, dir } = tempDb();
  ai.setConfig(db, { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: 'qwen3:4b' });
  await assert.rejects(() => ai.validateModel(db, ''), /Choose a model tag/);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('installed model tags come from the native /api/tags endpoint', async () => {
  const { db, dir } = tempDb();
  ai.setConfig(db, { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen3:4b' });
  const realFetch = global.fetch;
  let requested = '';
  global.fetch = async (url) => {
    requested = String(url);
    return new Response(
      JSON.stringify({ models: [{ name: 'qwen3:4b', size: 1234, modified_at: '2026-01-01T00:00:00Z', details: { family: 'qwen', parameter_size: '4B' } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  try {
    const result = await ai.listModels(db);
    assert.equal(result.baseUrl, 'http://127.0.0.1:11434');
    assert.equal(requested, 'http://127.0.0.1:11434/api/tags');
    assert.equal(result.models[0].name, 'qwen3:4b');
    assert.equal(result.models[0].parameters, '4B');
  } finally {
    global.fetch = realFetch;
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('model discovery works with an unsaved base URL while configuring', async () => {
  const { db, dir } = tempDb();
  const realFetch = global.fetch;
  let requested = '';
  global.fetch = async (url) => {
    requested = String(url);
    return new Response(JSON.stringify({ models: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const result = await ai.listModels(db, { baseUrl: 'http://127.0.0.1:11434/v1' });
    assert.equal(requested, 'http://127.0.0.1:11434/api/tags');
    assert.deepEqual(result.models, []);
  } finally {
    global.fetch = realFetch;
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('connection refused is explained, not shown as a bare error', async () => {
  const { db, dir } = tempDb();
  ai.setConfig(db, { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: 'qwen3:4b' });
  const realFetch = global.fetch;
  global.fetch = async () => {
    const error = new TypeError('fetch failed');
    error.cause = { code: 'ECONNREFUSED' };
    throw error;
  };
  try {
    await assert.rejects(() => ai.listModels(db), (error) => {
      assert.equal(error.code, 'AI_UNREACHABLE');
      assert.match(error.message, /Nothing is listening/);
      assert.match(error.message, /Start the AI service/);
      return true;
    });
  } finally {
    global.fetch = realFetch;
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('YouTube HTTP errors are classified by status', () => {
  assert.match(classifyHttp(404, 'video page').message, /404/);
  assert.match(classifyHttp(404, 'video page').message, /private, removed/);
  assert.match(classifyHttp(403, 'video page').message, /403/);
  assert.match(classifyHttp(429, 'video page').message, /rate limiting/);
  assert.match(classifyHttp(500, 'video page').message, /unavailable/);
  assert.equal(classifyHttp(404, 'video page').code, 'SOURCE_UNAVAILABLE');
});

test('architect validation cleans timestamp markers from a summary', () => {
  const result = ai.validateArchitect(
    {
      modules: [
        {
          title: 'One',
          lessons: [{ title: 'Setup', summary: '[0:00] This is an AI support pipeline [0:02] with a poller.', startCue: 0, endCue: 1 }],
        },
      ],
    },
    [
      { start: 0, end: 10, text: 'a' },
      { start: 10, end: 20, text: 'b' },
    ],
  );
  assert.equal(result.ok, true);
  assert.doesNotMatch(result.value.lessons[0].summary, /\[/);
});

test('the quiz prompt forbids repeats and lists already asked questions', () => {
  const prompt = ai.quizPrompt({
    title: 'Setup',
    start: 0,
    end: 600,
    transcript: 'text',
    concepts: ['setup'],
    count: 3,
    avoid: ['Is setup included?'],
  });
  assert.match(prompt.system, /Never repeat a fact/);
  assert.match(prompt.system, /exactly 3 questions/);
  assert.match(prompt.system, /Is setup included\?/);
});
