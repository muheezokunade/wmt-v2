#!/usr/bin/env node
// RELEASE-SAFETY (21 Dec): should this production run release now, or hold for tonight's 23:10 release?
// A push to main between 06:00 and 22:59 Lagos holds, unless its title (the PR title, squash-merged) says
// URGENT. The nightly schedule and a person's (or migrations.yml's) workflow_dispatch always release.
// ONE-RELEASE (engineering audit, Reviewer #830 25 Dec 23:15): a push or a scheduled run whose commits, since the one
// production serves, change nothing the app or the Workers are built from releases nothing ("nothing"), at any hour:
// a script-only merge at night used to send every phone the whole app again. A person's workflow_dispatch still releases.
// Usage: CHANGED_FILES=<file listing the changed paths, one a line> node scripts/ci/release-window.mjs <event> <Lagos hour 00-23> <title>
//   → prints "release", "hold" or "nothing". With no CHANGED_FILES (production's commit unknown), as before.
import { readFileSync } from 'node:fs';

/** What the app (Pages) and the Workers are built and released from. Anything else (docs, tests, CI scripts) isn't. */
export const BUILT_FROM = [
  /^src\//, /^public\//, /^index\.html$/, /^vite\.config\.ts$/, /^package(-lock)?\.json$/, /^\.nvmrc$/, /^tsconfig[^/]*\.json$/,
  /^workers\//, /^supabase\/migrations\//, /^scripts\/build\//, /^scripts\/security\/csp/, /^\.github\/workflows\/deploy\.yml$/,
];
export function buildsSomething(files) {
  return files.some((file) => BUILT_FROM.some((pattern) => pattern.test(file)));
}

export function decide(event, hour, title = '', changed = null) {
  if (event === 'workflow_dispatch') return 'release';
  if (Array.isArray(changed) && changed.length > 0 && !buildsSomething(changed)) return 'nothing';
  if (event !== 'push') return 'release';
  if (/\bURGENT\b/.test(title)) return 'release';
  const h = Number(hour);
  return Number.isInteger(h) && h >= 6 && h <= 22 ? 'hold' : 'release';
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const [event, hour, ...title] = process.argv.slice(2);
  let changed = null;
  try {
    if (process.env.CHANGED_FILES) changed = readFileSync(process.env.CHANGED_FILES, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
  } catch { changed = null; }
  console.log(decide(event, hour, title.join(' '), changed));
}
