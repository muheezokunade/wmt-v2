#!/usr/bin/env node
// AP-05 (#279): the nightly checks. Each one prints what it found and exits 1 on a problem, so the run
// goes red and AP-06 (#280) opens or updates one issue for it. Nothing here writes anywhere.
//
//   node scripts/ops/scheduled-checks.mjs drift <applied-versions-file> [grace-hours]
//       Staging's applied migrations (one version a line) against supabase/migrations on this checkout.
//       A migration committed less than grace-hours ago (default 3) may not be applied yet.
//   node scripts/ops/scheduled-checks.mjs backup-age <newest-backup-key> [max-hours]
//       The newest backup key (staging/2027-02-21T0230Z.tar.gz.age) must be under max-hours old (36).
//   node scripts/ops/scheduled-checks.mjs freshness
//       Each scheduled workflow below must have succeeded recently. GitHub delays scheduled runs by
//       hours and drops some (#27, 13 Dec), so a dropped run shows here as a stale one.
//       Needs GITHUB_TOKEN (actions: read) and GITHUB_REPOSITORY.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const HOUR = 3600 * 1000;

// Workflow file -> hours since its last success before it counts as stale: a day plus GitHub's usual
// delay for these daily jobs.
export const FRESHNESS = {
  'backups.yml': 36,
  'retention.yml': 36,
  'accounts.yml': 36,
};

export function migrationDrift(applied, files, committedAt = {}, now = Date.now(), graceHours = 3) {
  const inRepo = files.filter((f) => /^\d{14}_.+\.sql$/.test(f)).map((f) => f.slice(0, 14));
  const appliedSet = new Set(applied.map((v) => v.trim()).filter(Boolean));
  const repoSet = new Set(inRepo);
  const notApplied = inRepo.filter((v) => !appliedSet.has(v))
    .filter((v) => !(committedAt[v] && now - committedAt[v] < graceHours * HOUR));
  const notInRepo = [...appliedSet].filter((v) => !repoSet.has(v)).sort();
  const problems = [
    ...notApplied.map((v) => `migration ${v} is on main but not applied to staging`),
    ...notInRepo.map((v) => `migration ${v} is applied to staging but not in the repository`),
  ];
  return { ok: problems.length === 0 && appliedSet.size > 0, problems: appliedSet.size ? problems : ['no applied migrations read from staging'] };
}

export function backupAge(key, now = Date.now(), maxHours = 36) {
  const m = /(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})Z/.exec(key ?? '');
  if (!m) return { ok: false, problems: [`no staging backup found (newest key: ${key ? 'unreadable' : 'none'})`] };
  const at = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const hours = (now - at) / HOUR;
  return hours <= maxHours
    ? { ok: true, problems: [], hours: Math.round(hours) }
    : { ok: false, problems: [`newest staging backup is ${Math.round(hours)} hours old (limit ${maxHours})`], hours: Math.round(hours) };
}

// runs: { 'backups.yml': ISO time of the last success, or null }
export function freshness(lastSuccess, now = Date.now(), limits = FRESHNESS) {
  const problems = [];
  for (const [file, maxHours] of Object.entries(limits)) {
    const at = lastSuccess[file];
    if (!at) { problems.push(`${file}: no successful run found`); continue; }
    const hours = (now - Date.parse(at)) / HOUR;
    if (hours > maxHours) problems.push(`${file}: last success ${Math.round(hours)} hours ago (limit ${maxHours})`);
  }
  return { ok: problems.length === 0, problems };
}

function report(name, verdict) {
  if (verdict.ok) console.log(`${name}: ok`);
  for (const p of verdict.problems) console.log(`::error::${name}: ${p}`);
  return verdict.ok ? 0 : 1;
}

function committedAt() {
  const out = {};
  try {
    const log = execFileSync('git', ['log', '--format=@%ct', '--name-only', '--diff-filter=A', '--', 'supabase/migrations'],
      { cwd: root, encoding: 'utf8' });
    let t = 0;
    for (const line of log.split('\n')) {
      if (line.startsWith('@')) t = Number(line.slice(1)) * 1000;
      else if (/^supabase\/migrations\/\d{14}_/.test(line)) out[line.slice(20, 34)] ??= t;
    }
  } catch { /* no history: no grace */ }
  return out;
}

async function lastSuccesses(repo, token) {
  const out = {};
  for (const file of Object.keys(FRESHNESS)) {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${file}/runs?status=success&branch=main&per_page=1`,
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error(`${file}: GitHub answered ${res.status}`);
    out[file] = (await res.json()).workflow_runs?.[0]?.created_at ?? null;
  }
  return out;
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const [cmd, a, b] = argv;
  if (cmd === 'drift') {
    const applied = readFileSync(a, 'utf8').split('\n');
    const files = readdirSync(resolve(root, 'supabase/migrations'));
    return report('migration drift', migrationDrift(applied, files, committedAt(), Date.now(), b ? Number(b) : 3));
  }
  if (cmd === 'backup-age') return report('backup age', backupAge(a, Date.now(), b ? Number(b) : 36));
  if (cmd === 'freshness') {
    if (!env.GITHUB_TOKEN || !env.GITHUB_REPOSITORY) { console.log('::error::GITHUB_TOKEN and GITHUB_REPOSITORY are needed'); return 1; }
    return report('schedule freshness', freshness(await lastSuccesses(env.GITHUB_REPOSITORY, env.GITHUB_TOKEN)));
  }
  console.error('usage: scheduled-checks.mjs drift <applied-file> [grace-hours] | backup-age <key> [max-hours] | freshness');
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code), (err) => { console.log(`::error::${err.message}`); process.exit(1); });
}
