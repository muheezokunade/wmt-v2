#!/usr/bin/env node
// RELEASE-SAFETY (21 Dec): should this production run release now, or hold for tonight's 23:10 release?
// A push to main between 06:00 and 22:59 Lagos holds, unless its title (the PR title, squash-merged) says
// URGENT. The nightly schedule and a person's (or migrations.yml's) workflow_dispatch always release.
// Usage: node scripts/ci/release-window.mjs <event> <Lagos hour 00-23> <title>   → prints "release" or "hold"
export function decide(event, hour, title = '') {
  if (event !== 'push') return 'release';
  if (/\bURGENT\b/.test(title)) return 'release';
  const h = Number(hour);
  return Number.isInteger(h) && h >= 6 && h <= 22 ? 'hold' : 'release';
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const [event, hour, ...title] = process.argv.slice(2);
  console.log(decide(event, hour, title.join(' ')));
}
