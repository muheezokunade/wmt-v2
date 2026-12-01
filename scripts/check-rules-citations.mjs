// Checks every `file:line` cited in docs/engineering/rules.md against a checkout of the
// current (frozen) app. A bare `:N` after a citation means "same file, line N".
//
// Usage: node scripts/check-rules-citations.mjs <path to a checkout of muheezokunade/wmt at ead3324>
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = process.argv[2];
if (!repo || !existsSync(join(repo, 'src'))) {
  console.error('Pass the path to a checkout of the old app.');
  process.exit(2);
}

const doc = readFileSync('docs/engineering/rules.md', 'utf8');
const failures = [];
let checked = 0;

for (const line of doc.split('\n')) {
  let lastFile = null;
  for (const m of line.matchAll(/`([^`]+)`/g)) {
    const ref = m[1];
    const full = ref.match(/^((?:src|supabase)\/[^:]+):(\d+)$/);
    const short = ref.match(/^:(\d+)$/);
    let file;
    let n;
    if (full) {
      file = full[1];
      n = Number(full[2]);
      lastFile = file;
    } else if (short && lastFile) {
      file = lastFile;
      n = Number(short[1]);
    } else {
      continue;
    }
    checked += 1;
    const path = join(repo, file);
    if (!existsSync(path)) {
      failures.push(`${file}:${n} (file not found)`);
      continue;
    }
    const lines = readFileSync(path, 'utf8').split('\n');
    if (n < 1 || n > lines.length) failures.push(`${file}:${n} (file has ${lines.length} lines)`);
    else if (process.env.SHOW) console.log(`${file}:${n}  ${lines[n - 1].trim().slice(0, 140)}`);
  }
}

console.log(`${checked} citations checked, ${failures.length} failed.`);
for (const f of failures) console.log(`  ${f}`);
process.exit(failures.length ? 1 : 0);
