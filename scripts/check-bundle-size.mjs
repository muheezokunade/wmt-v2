// Fails if the JavaScript loaded by index.html is over 200 KB gzip (01 Engineering Design 12).
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const LIMIT = 200 * 1024;
const dist = 'dist';
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script[^>]+src="\/?([^"]+\.js)"/g)].map((m) => m[1]);
const preloads = [...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/?([^"]+\.js)"/g)].map((m) => m[1]);
const files = [...new Set([...scripts, ...preloads])];

let total = 0;
for (const file of files) {
  const size = gzipSync(readFileSync(join(dist, file))).length;
  total += size;
  console.log(`${file}: ${(size / 1024).toFixed(1)} KB gzip`);
}
console.log(`First route JavaScript: ${(total / 1024).toFixed(1)} KB gzip (limit 200 KB)`);
if (total > LIMIT) {
  console.error('Over budget.');
  process.exit(1);
}
