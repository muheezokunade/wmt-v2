#!/usr/bin/env node
// RELEASE-SAFETY (Reviewer, 21 Dec): keep the previous versions' files on each production deploy.
//
// Cloudflare Pages replaces every file at each deploy. A member who still has the older version open
// then asks for a screen's code or styles that no longer exist, and the host answers with the app page
// ("Unable to preload CSS", "Failed to fetch dynamically imported module"). On 21 Dec that broke Today
// for members three times in an afternoon.
//
// This runs after the build, before the production deploy:
//   1. lists the new build's /assets files,
//   2. reads the live site's /asset-manifest.json (the list the previous deploy wrote),
//   3. downloads every file the live version still uses (and anything carried for under KEEP_DAYS)
//      that this build doesn't have, into dist/assets,
//   4. writes dist/asset-manifest.json for the next deploy.
// Old files are only served to old pages; the new version never asks for them. A file the host answers
// with HTML (it is already gone) is skipped. Anything going wrong leaves the deploy as it was before:
// it never stops a release.
//
// Usage: node scripts/build/carry-assets.mjs <dist> <live base URL>

import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const KEEP_DAYS = 7;
/**
 * The host takes 20,000 files a deploy and refuses more, and on a busy day each release leaves some 600 behind it. So the new
 * version and the live one always go, and the older ones, newest first, up to this many in all.
 */
export const MAX_FILES = 15_000;
/** How many are fetched at once. One at a time, 8,600 files took ten minutes of a release (27 Dec). */
const AT_ONCE = 32;
const DAY = 86_400_000;

/** Every file under dist/assets, as "assets/…" paths. */
export function listAssets(dist) {
  const out = [];
  const walk = (dir, rel) => {
    let names = [];
    try { names = readdirSync(dir); } catch { return; }
    for (const name of names) {
      const full = join(dir, name);
      const path = `${rel}/${name}`;
      if (statSync(full).isDirectory()) walk(full, path);
      else out.push(path);
    }
  };
  walk(join(dist, 'assets'), 'assets');
  return out.sort();
}

/** A plain path under assets/, with no way out of it. */
const safe = (path) => typeof path === 'string' && /^assets\/[A-Za-z0-9._\/-]+$/.test(path) && !path.split('/').includes('..');

/**
 * Which files to carry, given the new build's files and the live manifest.
 * Returns { carry: string[] to download, carried: {path: firstCarriedISO} for the new manifest }.
 */
export function plan(current, previous, now = Date.now(), max = MAX_FILES) {
  const have = new Set(current);
  const carried = {};
  const prevCurrent = Array.isArray(previous?.current) ? previous.current : [];
  const prevCarried = previous && typeof previous.carried === 'object' && previous.carried ? previous.carried : {};
  for (const path of prevCurrent) {
    if (safe(path) && !have.has(path)) carried[path] = new Date(now).toISOString();
  }
  let room = max - have.size - Object.keys(carried).length;
  const older = Object.entries(prevCarried)
    .filter(([path, since]) => safe(path) && !have.has(path) && !carried[path] && now - Date.parse(since) < KEEP_DAYS * DAY)
    .sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]));
  for (const [path, since] of older) {
    if (room <= 0) break;
    carried[path] = since;
    room -= 1;
  }
  return { carry: Object.keys(carried).sort(), carried };
}

/** Runs `work` for every item, a few at once. */
export async function each(items, atOnce, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
}

/** One older file's bytes, or null when the host no longer has it. A line that drops is tried three times. */
export async function download(url, get = fetch) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await get(url, { signal: AbortSignal.timeout(20_000) });
      if (res.status >= 500 || res.status === 429) throw new Error(`status ${res.status}`);
      if (!res.ok || (res.headers.get('content-type') ?? '').includes('text/html')) return null;
      return Buffer.from(await res.arrayBuffer());
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((done) => setTimeout(done, attempt * 500));
    }
  }
}

async function main() {
  const [dist, base] = process.argv.slice(2);
  if (!dist || !base) {
    console.error('usage: carry-assets.mjs <dist> <live base URL>');
    process.exit(2);
  }
  const root = base.replace(/\/+$/, '');
  const current = listAssets(dist);
  let previous = null;
  try {
    const res = await fetch(`${root}/asset-manifest.json`, { headers: { 'cache-control': 'no-cache' } });
    const type = res.headers.get('content-type') ?? '';
    if (res.ok && type.includes('json')) previous = await res.json();
    else console.log(`No asset manifest on ${root} yet (${res.status} ${type}); nothing to carry this time.`);
  } catch (error) {
    console.log(`::warning::Couldn't read ${root}/asset-manifest.json (${error.message}); nothing carried.`);
  }
  const { carry, carried } = plan(current, previous);
  let kept = 0;
  await each(carry, AT_ONCE, async (path) => {
    try {
      const bytes = await download(`${root}/${path}`);
      if (!bytes) {
        delete carried[path];
        return;
      }
      const file = join(dist, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, bytes);
      kept += 1;
    } catch {
      delete carried[path];
    }
  });
  writeFileSync(join(dist, 'asset-manifest.json'), JSON.stringify({ current, carried }, null, 0));
  console.log(`Asset carry-over: ${current.length} new files, ${kept} of ${carry.length} older files kept for pages still open.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.log(`::warning::Asset carry-over failed (${error.message}); deploying without it.`);
  });
}
