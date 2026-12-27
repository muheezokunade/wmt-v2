#!/usr/bin/env node
// OFFLINE-SIZE (Reviewer, #830 26 Dec 02:56): checks a build's service worker. It must store every file a member needs
// (the first load, every member page and what it opens, sign-in) and none of the admin or public website pages'
// own files. Because every file a member needs is in the list, a phone that installs this version loses nothing but
// those admin and website files: Workbox removes only what the new list no longer names, and unchanged files keep
// their names across versions (ONE-RELEASE).
// Usage: node scripts/build/offline-groups-check.mjs <dist built with --manifest>
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { awayGroup, filesLeftOut } from './offlineGroups.ts';

const dist = process.argv[2];
if (!dist) throw new Error('Give the build folder');
const manifest = JSON.parse(readFileSync(join(dist, '.vite', 'manifest.json'), 'utf8'));
const fileOf = (key) => manifest[key]?.file;
const chunks = Object.entries(manifest).filter(([, v]) => v.file.endsWith('.js')).map(([key, v]) => ({
  fileName: v.file, isEntry: Boolean(v.isEntry), isDynamicEntry: Boolean(v.isDynamicEntry), facadeModuleId: v.src ?? (key.startsWith('_') ? null : key),
  imports: (v.imports ?? []).map(fileOf).filter(Boolean), dynamicImports: (v.dynamicImports ?? []).map(fileOf).filter(Boolean),
  css: v.css ?? [], assets: v.assets ?? [],
}));
const leftOut = filesLeftOut(chunks);
const stored = new Set([...readFileSync(join(dist, 'sw.js'), 'utf8').matchAll(/url:"([^"]+)"/g)].map((m) => m[1]));
const problems = [];
// Every asset the service worker would store (vite.config.ts's globPatterns and globIgnores), unless it's left out.
const STORED = /\.(js|css|html|svg|png|ico|woff2|webmanifest)$/;
for (const name of readdirSync(join(dist, 'assets'))) {
  const file = `assets/${name}`;
  if (!STORED.test(name) || name === '404.html' || name.startsWith('encoderWorker')) continue;
  if (leftOut.has(file) && stored.has(file)) problems.push(`stored, but only admin or website pages use it: ${file}`);
  if (!leftOut.has(file) && !stored.has(file)) problems.push(`a member may need it, but it isn't stored: ${file}`);
}
// What's left out is only admin and website pages, never a member's.
const pages = chunks.filter((chunk) => chunk.isDynamicEntry && chunk.facadeModuleId && leftOut.has(chunk.fileName));
for (const page of pages) if (!awayGroup(page.facadeModuleId)) problems.push(`a member page is left out: ${page.facadeModuleId}`);
const kb = (files) => [...files].reduce((sum, file) => sum + readFileSync(join(dist, file)).length, 0) / 1024;
console.log(`Stored for offline: ${[...stored].filter((f) => f.startsWith('assets/')).length} files in assets/. Left out (admin and website pages): ${leftOut.size} files, ${kb(leftOut).toFixed(0)} KB before compression.`);
if (problems.length) {
  for (const problem of problems.slice(0, 20)) console.error(`::error::${problem}`);
  process.exit(1);
}
