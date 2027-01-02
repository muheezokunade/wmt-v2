#!/usr/bin/env node
// AP-05 (#279): judges what scripts/ops/slow-queries.sql read from staging, prints it as a table for the run's summary,
// and exits 1 when something the app asks for is slow, or when nothing could be read. It writes nowhere.
//
//   node scripts/ops/slow-queries.mjs <file> [limit-ms]
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** On average, over at least MIN_CALLS calls: long enough to be felt on a phone. Jobs run at night, so they get longer. */
export const APP_LIMIT_MS = 500;
export const JOB_LIMIT_MS = 30_000;
export const MIN_CALLS = 20;

const number = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
// Our own function's or table's name and nothing else ever reaches the public log.
const label = (r) => `${/^[a-z_][a-z0-9_]{0,62}$/.test(r.name) ? r.name : 'other'} (${['function', 'table'].includes(r.kind) ? r.kind : 'other'})`;

export function judge(read, limitMs = APP_LIMIT_MS) {
  const rows = Array.isArray(read?.rows) ? read.rows : [];
  if (!rows.length || !rows.every((r) => number(r.calls) && number(r.mean_ms) && number(r.max_ms) && number(r.total_ms))) {
    return { ok: false, rows: [], problems: ['no query times could be read from staging'] };
  }
  const problems = rows
    .filter((r) => r.calls >= MIN_CALLS && r.mean_ms >= (r.app ? limitMs : JOB_LIMIT_MS))
    .map((r) => `${label(r)} takes ${Math.round(r.mean_ms)} ms on average (limit ${r.app ? limitMs : JOB_LIMIT_MS})`);
  return { ok: problems.length === 0, problems: [...new Set(problems)], rows };
}

export function table(read) {
  const all = read.total_ms || 1;
  return [
    `### Slowest queries on staging since ${String(read.since ?? 'unknown').slice(0, 10)}`, '',
    '| What | For | Calls | Average ms | Longest ms | Share of all time |', '|---|---|--:|--:|--:|--:|',
    ...read.rows.map((r) => `| ${label(r)} | ${r.app ? 'app' : 'job'} | ${r.calls} | ${r.mean_ms} | ${r.max_ms} | ${Math.round((r.total_ms * 100) / all)}% |`),
  ].join('\n');
}

export function main(argv = process.argv.slice(2)) {
  let read;
  try { read = JSON.parse(readFileSync(argv[0], 'utf8')); } catch { read = null; }
  const verdict = judge(read, argv[1] ? Number(argv[1]) : APP_LIMIT_MS);
  if (verdict.rows.length) console.log(table(read));
  console.log(verdict.ok ? '\nSlow queries: ok' : '');
  for (const p of verdict.problems) console.log(`::error::slow queries: ${p}`);
  return verdict.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
