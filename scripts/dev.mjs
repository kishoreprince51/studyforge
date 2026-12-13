/**
 * `npm run dev`: the preview resolver and Next dev server in one command.
 * The resolver is dev-only; the packaged app uses the Electron main process.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const nextBin = require.resolve('next/dist/bin/next');

const resolver = spawn(process.execPath, ['scripts/preview-resolver.mjs'], { stdio: 'inherit' });
const next = spawn(process.execPath, [nextBin, 'dev', '-H', '127.0.0.1', '-p', '3210'], { stdio: 'inherit' });

// A resolver that cannot bind (port busy) must not stop the app server.
resolver.on('exit', (code) => {
  if (code) console.warn(`preview resolver stopped with code ${code}; the preview will not resolve links.`);
});

next.on('exit', (code) => {
  resolver.kill();
  process.exit(code ?? 0);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    resolver.kill();
    next.kill();
  });
}
