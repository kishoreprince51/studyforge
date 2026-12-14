'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const releaseDir = path.join(process.cwd(), 'release');
const files = fs.readdirSync(releaseDir)
  .filter((f) => /\.(exe|zip|blockmap)$/i.test(f) && !/SHA256SUMS/i.test(f))
  .sort();

const lines = files.map((f) => {
  const buf = fs.readFileSync(path.join(releaseDir, f));
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  return `${hash}  ${f}`;
});

const out = path.join(releaseDir, 'SHA256SUMS.txt');
fs.writeFileSync(out, lines.join('\n') + '\n');
console.log('Wrote', out);
console.log(lines.join('\n'));
