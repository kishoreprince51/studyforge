#!/usr/bin/env node
/**
 * Measurement harness for the production-quality bars.
 *
 * This machine can measure installer size, renderer bundle size, and database
 * read latency. IPC latency, renderer paint, idle RSS and a 30-minute
 * unhandled-rejection count need a running, scripted Electron session; the
 * harness reports them as null with a reason instead of inventing numbers.
 *
 * Usage: node scripts/measure.mjs [--runs N]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';

const require = createRequire(import.meta.url);
const { Database } = require('../electron/lib/db');
const repo = require('../electron/lib/repo');

const root = process.cwd();
const runsArg = process.argv.indexOf('--runs');
const RUNS = runsArg !== -1 ? Math.max(100, Number(process.argv[runsArg + 1]) || 1000) : 1000;

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[index].toFixed(3));
}

function gzipBytes(file) {
  return zlib.gzipSync(fs.readFileSync(file), { level: 9 }).length;
}

function installerMetric() {
  const dir = path.join(root, 'release');
  if (!fs.existsSync(dir)) return { bytes: null, reason: 'release/ does not exist' };
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.exe'));
  if (!files.length) return { bytes: null, reason: 'no .exe in release/' };
  const file = path.join(dir, files.sort((a, b) => fs.statSync(path.join(dir, b)).size - fs.statSync(path.join(dir, a)).size)[0]);
  return { file: path.basename(file), bytes: fs.statSync(file).size, mib: Number((fs.statSync(file).size / 1024 / 1024).toFixed(1)) };
}

function rendererMetric() {
  const chunks = path.join(root, 'out', '_next', 'static', 'chunks');
  if (!fs.existsSync(chunks)) return { files: 0, gzipBytes: null, reason: 'out/ is not built' };
  const files = fs.readdirSync(chunks).filter((f) => f.endsWith('.js'));
  const raw = files.reduce((sum, f) => sum + fs.statSync(path.join(chunks, f)).size, 0);
  const gzip = files.reduce((sum, f) => sum + gzipBytes(path.join(chunks, f)), 0);
  return {
    files: files.length,
    rawBytes: raw,
    gzipBytes: gzip,
    gzipKib: Number((gzip / 1024).toFixed(1)),
    largest: files
      .map((f) => ({ file: f, gzipBytes: gzipBytes(path.join(chunks, f)) }))
      .sort((a, b) => b.gzipBytes - a.gzipBytes)
      .slice(0, 3),
  };
}

function databaseMetric() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyforge-measure-'));
  const db = new Database(path.join(dir, 'measure.db'));
  const seeded = [];
  for (let i = 0; i < 500; i += 1) {
    const course = repo.createCourse(db, {
      title: `Measurement course ${i + 1}`,
      description: 'Seeded for the render/query measurement.',
      minutesPerDay: 30,
    });
    seeded.push(course.id);
  }
  for (let i = 0; i < 50; i += 1) repo.getCourse(db, seeded[i % seeded.length]);
  const samples = [];
  for (let i = 0; i < RUNS; i += 1) {
    const id = seeded[i % seeded.length];
    const t0 = performance.now();
    repo.getCourse(db, id);
    samples.push(performance.now() - t0);
  }
  const result = {
    coursesSeeded: 500,
    calls: RUNS,
    p50Ms: percentile(samples, 50),
    p95Ms: percentile(samples, 95),
    p99Ms: percentile(samples, 99),
    maxMs: Number(Math.max(...samples).toFixed(3)),
  };
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
  return result;
}

const metrics = {
  generatedAt: new Date().toISOString(),
  machine: { platform: process.platform, release: os.release(), arch: process.arch, cpus: os.cpus().length, totalMemGiB: Number((os.totalmem() / 1024 ** 3).toFixed(1)) },
  versions: {
    node: process.version,
    electron: (() => {
      try {
        return fs.readFileSync(path.join(root, 'node_modules', 'electron', 'package.json'), 'utf8').match(/"version":\s*"([^"]+)"/)?.[1] || null;
      } catch {
        return null;
      }
    })(),
  },
  installer: installerMetric(),
  rendererJs: rendererMetric(),
  databaseRead: databaseMetric(),
  notMeasured: [
    { metric: 'cold start to interactive', reason: 'needs an instrumented Electron launch; smoke has no renderer-ready timestamp' },
    { metric: 'course list render with 500 rows', reason: 'needs a scripted renderer paint measurement (Playwright/Electron)' },
    { metric: 'IPC round-trip p95', reason: 'database read is measured; IPC transport needs a running Electron session' },
    { metric: 'build progress latency', reason: 'needs renderer subscription and an emitted event clock' },
    { metric: 'idle RSS after 10 minutes', reason: 'needs a 10-minute packaged session' },
    { metric: 'unhandled rejections in 30 minutes', reason: 'needs a 30-minute scripted session' },
  ],
};

const out = path.join(root, 'metrics.json');
fs.writeFileSync(out, `${JSON.stringify(metrics, null, 2)}\n`);
console.log(JSON.stringify(metrics, null, 2));
console.log(`\nwrote ${out}`);
