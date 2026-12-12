#!/usr/bin/env node
// Queue item 5 (#27, 12 Dec): how long a Mushaf page takes from the staging reader Worker, cold
// (first request for that page on this edge) and warm (the same page again, from the Worker's cache).
//
//   READER_URL=https://wmt-quran-staging.<sub>.workers.dev ORIGIN=https://<preview>.wmt-v2.pages.dev \
//     node scripts/reader-timing.mjs
//
// Uses the staging test member's session from e2e/.auth/session.json (written by e2e/setup-member.mjs).
// Prints status codes, milliseconds and the Worker's Server-Timing only; never the token or any content.
import { appendFileSync, readFileSync } from 'node:fs';

const reader = process.env.READER_URL;
const origin = process.env.ORIGIN;
if (!reader || !origin) {
  console.log('READER_URL and ORIGIN are needed; skipping the reader timing.');
  process.exit(0);
}
const session = JSON.parse(readFileSync('e2e/.auth/session.json', 'utf8'));
const headers = { Origin: origin, Authorization: 'Bearer ' + session.access_token };

async function time(path) {
  const started = performance.now();
  const response = await fetch(reader + path, { headers });
  await response.arrayBuffer();
  return {
    status: response.status,
    ms: Math.round(performance.now() - started),
    server: response.headers.get('Server-Timing') ?? '(no Server-Timing: Worker not yet updated)',
  };
}

// Pages the Quran Foundation pre-live API carries (most others are 404 there, and a 404 isn't cached).
// "First" may already be a cache hit if another run asked for the page today; "Again" always should be.
const pages = [1, 2, 3, 602, 603, 604];
const rows = [];
await time('/v1/reciters'); // opens the connection, so the page numbers below don't include TLS set-up
for (const page of pages) {
  const path = `/v1/mushaf/${page}?lang=en`;
  const cold = await time(path);
  const warm = await time(path);
  rows.push({ page, cold, warm });
}

const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const lines = [
  '| Page | First | Again | Server-Timing (first) | Server-Timing (again) |',
  '|---|---|---|---|---|',
  ...rows.map(({ page, cold, warm }) => `| ${page} | ${cold.status} · ${cold.ms} ms | ${warm.status} · ${warm.ms} ms | ${cold.server} | ${warm.server} |`),
  '',
  `Median: first ${median(rows.map((r) => r.cold.ms))} ms, again ${median(rows.map((r) => r.warm.ms))} ms (from a GitHub runner, not a phone on 4G).`,
];
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### Reader timing (staging)\n\n' + lines.join('\n') + '\n');
