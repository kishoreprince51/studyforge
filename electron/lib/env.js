'use strict';
/**
 * Filesystem locations for the local application data.
 *
 * Everything lives under a single data root so that backup/restore and the
 * "local data management" screen can operate on one directory:
 *
 *   <dataRoot>/studyforge.db        SQLite database (+ -wal / -shm)
 *   <dataRoot>/media/               downloaded thumbnails and permitted assets
 *   <dataRoot>/transcripts/         imported transcript files
 *   <dataRoot>/exports/             exported notes / backups
 *   <dataRoot>/logs/app.log         rotating application log
 *
 * STUDYFORGE_DATA_DIR overrides the root (used by the test suite).
 */
const fs = require('node:fs');
const path = require('node:path');

let cachedRoot = null;

function dataRoot(explicit) {
  if (explicit) return path.resolve(explicit);
  if (cachedRoot) return cachedRoot;
  if (process.env.STUDYFORGE_DATA_DIR) {
    cachedRoot = path.resolve(process.env.STUDYFORGE_DATA_DIR);
    return cachedRoot;
  }
  // Resolved lazily so that plain-Node tests never require electron.
  let base;
  try {
    // eslint-disable-next-line global-require
    const { app } = require('electron');
    base = app.getPath('userData');
  } catch {
    base = path.join(process.env.APPDATA || process.cwd(), 'Studyforge');
  }
  cachedRoot = path.join(base, 'data');
  return cachedRoot;
}

function setDataRoot(dir) {
  cachedRoot = path.resolve(dir);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function paths(rootOverride) {
  const root = dataRoot(rootOverride);
  return {
    root,
    db: path.join(root, 'studyforge.db'),
    media: path.join(root, 'media'),
    transcripts: path.join(root, 'transcripts'),
    exports: path.join(root, 'exports'),
    backups: path.join(root, 'backups'),
    logs: path.join(root, 'logs'),
    logFile: path.join(root, 'logs', 'app.log'),
  };
}

function ensureLayout(p) {
  [p.root, p.media, p.transcripts, p.exports, p.backups, p.logs].forEach(ensureDir);
  return p;
}

module.exports = { dataRoot, setDataRoot, paths, ensureDir, ensureLayout };
