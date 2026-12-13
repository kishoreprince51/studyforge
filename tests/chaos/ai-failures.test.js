'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Database } = require('../../electron/lib/db');
const ai = require('../../electron/lib/ai');

function configuredDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyforge-ai-chaos-'));
  const db = new Database(path.join(dir, 'studyforge.db'));
  ai.setConfig(db, { provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:9', model: 'test-model', apiKey: 'test-key-not-real-12345' });
  return { dir, db };
}

test('chaos 8: a 401 surfaces the provider status without logging the key', async () => {
  const { dir, db } = configuredDb();
  const original = global.fetch;
  let body = '';
  global.fetch = async (url, options) => {
    body = String(options.body);
    return new Response('Unauthorized', { status: 401 });
  };
  await assert.rejects(ai.testConnection(db), (err) => {
    assert.equal(err.code, 'AI_UNREACHABLE');
    assert.match(err.message, /HTTP 401/);
    assert.doesNotMatch(err.message, /test-key-not-real/);
    return true;
  });
  assert.match(body, /test-model/);
  global.fetch = original;
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('chaos 6: invalid JSON gets exactly one repair call, then AI_SCHEMA_VIOLATION', async () => {
  const { dir, db } = configuredDb();
  const original = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'this is not json at all' } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  await assert.rejects(
    ai.completeJson(db, { system: 'Return JSON.', user: 'Return JSON.', validate: ai.validateArchitect }),
    (err) => err.code === 'AI_SCHEMA_VIOLATION',
  );
  assert.equal(calls, 2, 'one initial call plus exactly one repair');
  global.fetch = original;
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
