#!/usr/bin/env node
// ONE-RELEASE (Reviewer, #830 25 Dec 23:15): the same source built from two commits must give the same file names, so a
// release that changes nothing the app is built from sends phones nothing new. Builds twice with two made-up commit ids
// (VITE_RELEASE, as deploy.yml sets it) and compares the names of every file under assets/. Exit 1 if any differ.
// Usage: node scripts/build/same-assets.mjs   (local build settings; takes about two builds' time)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ids = ['1111111111111111111111111111111111111111', '2222222222222222222222222222222222222222'];
const env = { ...process.env, VITE_LOOKS: 'true', VITE_SUPABASE_URL: 'http://127.0.0.1:54399', VITE_SUPABASE_ANON_KEY: 'local-test' };
const outs = ids.map((id) => {
  const out = mkdtempSync(join(tmpdir(), 'same-assets-'));
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--emptyOutDir', '--outDir', out, '--logLevel', 'error'],
    { env: { ...env, VITE_RELEASE: id }, stdio: 'inherit' });
  return out;
});
const names = outs.map((out) => readdirSync(join(out, 'assets')).sort());
const onlyA = names[0].filter((n) => !names[1].includes(n));
const onlyB = names[1].filter((n) => !names[0].includes(n));
const meta = outs.map((out, i) => readFileSync(join(out, 'index.html'), 'utf8').includes(`<meta name="wmt-release" content="${ids[i]}"`));
for (const out of outs) rmSync(out, { recursive: true, force: true });
console.log(`${names[0].length} files in assets/; differing: ${onlyA.length + onlyB.length}; the commit in index.html: ${meta.join(', ')}`);
if (onlyA.length || onlyB.length) {
  console.log('Only with the first id:', onlyA.slice(0, 20).join(' '));
  console.log('Only with the second id:', onlyB.slice(0, 20).join(' '));
  process.exitCode = 1;
}
if (!meta.every(Boolean)) { console.log('index.html is missing the wmt-release meta'); process.exitCode = 1; }
