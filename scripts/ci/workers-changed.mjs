#!/usr/bin/env node
// WORKERS-WINDOW (22 Dec): which production Workers run older code than this release?
//
// A merge that touched workers/ used to put the files Worker on production at once, at any hour, while the app waited
// for 23:10; and nothing said when the others (deployed by hand with go-live.yml) had fallen behind. Now every production
// deploy carries its commit ("commit <sha>", wrangler --message). After a release, this compares each Worker's folders at
// that commit with the released one. The files Worker is then released (workers.yml, that same commit); the others are
// named, for a person to deploy: with Go live, or the coach with Workers. It reads Cloudflare and changes nothing there itself.
//
// Usage: node scripts/ci/workers-changed.mjs <released sha>   (a full clone; CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID)
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

/** Each Worker on production, and the code it's built from. */
export const WORKERS = [
  { name: 'files', paths: ['workers/files', 'workers/shared', 'src/lib/opus'] },
  { name: 'notify', paths: ['workers/notify', 'workers/shared', 'src/lib/clock.ts'] },
  { name: 'quran', paths: ['workers/quran', 'workers/shared', 'src/lib/quranIndex.ts'] },
  { name: 'registration', paths: ['workers/registration', 'workers/shared'] },
  { name: 'payments', paths: ['workers/payments', 'workers/shared'] },
  { name: 'watchdog', paths: ['workers/watchdog', 'workers/shared'] },
  // The coach reads its rules and words from the app's own files. A test finds any that are missing here.
  { name: 'coach', paths: ['workers/coach', 'workers/shared', 'src/lib/coachShape.ts', 'src/lib/coachReport.ts', 'src/lib/coachText.ts', 'src/lib/coachWords.ts'], how: 'Actions, Workers, from main, target production, only: coach' },
];

/** The commit a deployment was made from, or null when it carries none. */
export function commitOf(...from) {
  for (const x of from) {
    const found = /^commit ([0-9a-f]{40})$/.exec(x?.annotations?.['workers/message'] ?? '');
    if (found) return found[1];
  }
  return null;
}

/** 'same', 'changed', or 'unknown' when it can't be told. `tree(sha, path)` is that folder's content id, or null. */
export function stateOf(worker, deployed, released, tree) {
  if (!deployed || !tree(deployed, `workers/${worker.name}`)) return 'unknown';
  return worker.paths.every((p) => tree(deployed, p) === tree(released, p)) ? 'same' : 'changed';
}

export function report(rows) {
  const files = rows.find((r) => r.name === 'files');
  return {
    releaseFiles: files?.state === 'changed' || files?.state === 'unknown',
    warn: rows.filter((r) => r.name !== 'files' && (r.state === 'changed' || r.state === 'unknown'))
      .map((r) => `The ${r.name} Worker ${r.state === 'changed' ? 'on production runs older code than this release' : "doesn't say which code it runs"}. To bring it up to date: ${WORKERS.find((w) => w.name === r.name)?.how ?? `Actions, Go live (production), step ${r.name}`}.`),
  };
}

const WORDS = { same: 'Up to date', changed: 'Older code', unknown: "Can't tell (deployed before the stamp)", absent: 'Not on production' };

async function main(released) {
  const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, GITHUB_STEP_SUMMARY, GITHUB_OUTPUT } = process.env;
  if (!/^[0-9a-f]{40}$/.test(released ?? '') || !token || !account) throw new Error('Needs the released commit, CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.');
  const cloudflare = async (path) => {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Cloudflare answered ${res.status} for workers/scripts${path}`);
    return (await res.json()).result;
  };
  const tree = (sha, path) => {
    try { return execFileSync('git', ['rev-parse', '--verify', '--quiet', `${sha}:${path}`], { encoding: 'utf8' }).trim(); } catch { return null; }
  };
  const live = new Set((await cloudflare('')).map((s) => s.id));
  const rows = [];
  for (const worker of WORKERS) {
    const script = `wmt-${worker.name}-production`;
    if (!live.has(script)) { rows.push({ name: worker.name, state: 'absent' }); continue; }
    const now = (await cloudflare(`/${script}/deployments`)).deployments?.[0];
    const id = now?.versions?.[0]?.version_id;
    const commit = commitOf(now) ?? (id ? commitOf(await cloudflare(`/${script}/versions/${id}`)) : null);
    rows.push({ name: worker.name, state: stateOf(worker, commit, released, tree), commit, since: now?.created_on });
  }
  const { releaseFiles, warn } = report(rows);
  for (const r of rows) console.log(`${r.name}: ${WORDS[r.state]}${r.commit ? ` (${r.commit.slice(0, 8)})` : ''}${r.since ? `, deployed ${r.since}` : ''}`);
  for (const w of warn) console.log(`::warning::${w}`);
  if (GITHUB_STEP_SUMMARY) {
    appendFileSync(GITHUB_STEP_SUMMARY, ['### Production Workers after this release', '', '| Worker | |', '|---|---|',
      ...rows.map((r) => `| ${r.name} | ${WORDS[r.state]}${r.name === 'files' && releaseFiles ? '; being released now' : ''} |`), '', ...warn.map((w) => `- ${w}`), ''].join('\n'));
  }
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `release_files=${releaseFiles}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv[2]).catch((e) => { console.error(`::error::${e.message}`); process.exit(1); });
}
