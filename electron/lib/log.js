'use strict';
/**
 * Minimal structured logger. Writes JSON lines to <dataRoot>/logs/app.log and
 * mirrors to the console. Log files rotate at 2 MB by renaming to app.1.log.
 * Never logs API keys (redact()).
 */
const fs = require('node:fs');
const path = require('node:path');

const MAX_BYTES = 2 * 1024 * 1024;
let logFile = null;

function configure(file) {
  logFile = file;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  } catch {
    /* logging must never crash the app */
  }
}

function redact(value) {
  if (value == null) return value;
  if (typeof value === 'string') {
    return value.replace(/(sk-[A-Za-z0-9_-]{6,})/g, 'sk-***').replace(/(Bearer\s+)[\w.-]+/gi, '$1***');
  }
  if (Array.isArray(value)) return value.map(redact);
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/api[_-]?key|authorization|secret|token/i.test(k)) out[k] = '***';
      else out[k] = redact(v);
    }
    return out;
  }
  return value;
}

function write(level, scope, message, meta) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    scope,
    message,
    ...(meta ? { meta: redact(meta) } : {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else console.log(line);
  if (!logFile) return entry;
  try {
    const stat = fs.existsSync(logFile) ? fs.statSync(logFile) : null;
    if (stat && stat.size > MAX_BYTES) fs.renameSync(logFile, logFile.replace(/app\.log$/, 'app.1.log'));
    fs.appendFileSync(logFile, line + '\n');
  } catch {
    /* ignore logging failures */
  }
  return entry;
}

function createLogger(scope) {
  return {
    info: (message, meta) => write('info', scope, message, meta),
    warn: (message, meta) => write('warn', scope, message, meta),
    error: (message, meta) => write('error', scope, message, meta),
    debug: (message, meta) => {
      if (process.env.STUDYFORGE_DEBUG) write('debug', scope, message, meta);
    },
  };
}

function readTail(file, maxLines = 300) {
  try {
    if (!fs.existsSync(file)) return [];
    const text = fs.readFileSync(file, 'utf8').trim();
    if (!text) return [];
    return text.split('\n').slice(-maxLines).map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return { ts: null, level: 'info', message: l };
      }
    });
  } catch {
    return [];
  }
}

module.exports = { configure, createLogger, readTail, redact };
