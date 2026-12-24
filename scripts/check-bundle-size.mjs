// Fails if opening the app takes too much JavaScript (01 Engineering Design 12: 200 KB gzip for the first screen).
//
//   npx vite build --manifest && node scripts/check-bundle-size.mjs dist
//
// Build with a Supabase address (any address): without one the sign-in code is left out and the sizes are 60 KB short.
//
// BUNDLE-GRAPH: index.html names one file, and everything else is imported from it. This follows Vite's own list of
// what imports what (.vite/manifest.json) from that file to every other, and adds up what each opening downloads.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const KB = 1024;
export const BUDGET = 200 * KB;

/** The ways in, and the screens each one loads on top of the page's own file. */
export const OPENINGS = [
  { name: 'Website, first visit', screens: ['src/routes/website/Landing.tsx'], limit: BUDGET },
  { name: 'Sign in', screens: ['src/App.tsx', 'src/routes/auth/SignIn.tsx'], limit: BUDGET },
  // Over the budget when this was first measured (243 KB; 208 KB on 22 Dec 2026). The limit only stops it growing: lower it as Today gets
  // lighter, until it is BUDGET.
  { name: 'Today, signed in', screens: ['src/App.tsx', 'src/app/AppGate.tsx', 'src/routes/tabs/Today.tsx'], limit: 212 * KB },
];

/** Every file reached from these: what they import, and with `lazy` also what they may load later. */
export function reach(manifest, from, lazy = false) {
  const seen = new Set();
  const queue = [...from];
  while (queue.length > 0) {
    const key = queue.pop();
    if (seen.has(key)) continue;
    const chunk = manifest[key];
    if (!chunk) throw new Error(`${key} is not in the build's manifest.`);
    seen.add(key);
    queue.push(...(chunk.imports ?? []), ...(lazy ? (chunk.dynamicImports ?? []) : []));
  }
  return new Set([...seen].map((key) => manifest[key].file).filter((file) => file.endsWith('.js')));
}

/** `keyOf` finds a screen's place in the manifest; `sizeOf` gives a file's gzip size. */
export function measure(manifest, sizeOf, openings = OPENINGS, keyOf = (screen) => screen) {
  const entries = Object.keys(manifest).filter((key) => manifest[key].isEntry);
  if (entries.length === 0) throw new Error('The manifest names no entry file.');
  const add = (files) => ({ files, bytes: [...files].reduce((sum, file) => sum + sizeOf(file), 0) });
  const graph = add(reach(manifest, entries, true));
  const rows = openings.map(({ name, screens, limit }) => {
    const found = add(reach(manifest, [...entries, ...screens.map(keyOf)]));
    for (const file of found.files) if (!graph.files.has(file)) throw new Error(`${file} can't be reached from the entry.`);
    return { name, limit, ...found, over: found.bytes > limit };
  });
  return { graph, rows };
}

function main(dist) {
  const path = join(dist, '.vite', 'manifest.json');
  if (!existsSync(path)) throw new Error(`${path} is missing: build with "npx vite build --manifest".`);
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  const sizes = new Map();
  const sizeOf = (file) => {
    if (!sizes.has(file)) sizes.set(file, gzipSync(readFileSync(join(dist, file))).length);
    return sizes.get(file);
  };
  const { graph, rows } = measure(manifest, sizeOf, OPENINGS, keyIn(manifest));
  if (![...graph.files].some((file) => readFileSync(join(dist, file), 'utf8').includes('GoTrueClient'))) {
    throw new Error('This build has no sign-in code, so it is smaller than the real one: build with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY set.');
  }
  const kb = (bytes) => `${(bytes / KB).toFixed(1)} KB`;
  for (const row of rows) {
    const note = row.over ? 'OVER ITS LIMIT' : row.bytes > BUDGET ? 'over the 200 KB budget, held at its limit' : 'ok';
    console.log(`${row.name}: ${kb(row.bytes)} gzip in ${row.files.size} files (limit ${kb(row.limit)}): ${note}`);
  }
  console.log(`Whole app, every file reachable from the first: ${kb(graph.bytes)} gzip in ${graph.files.size} files (no limit)`);
  const loose = readdirSync(join(dist, 'assets')).filter((name) => name.endsWith('.js') && !graph.files.has(`assets/${name}`));
  for (const name of loose) console.log(`Not imported by any file (a worker): assets/${name}, ${kb(sizeOf(`assets/${name}`))} gzip`);
  const over = rows.filter((row) => row.over);
  if (over.length === 0) return;
  for (const row of over) {
    console.error(`${row.name} is over by ${kb(row.bytes - row.limit)}. Its largest files:`);
    for (const file of [...row.files].sort((a, b) => sizeOf(b) - sizeOf(a)).slice(0, 6)) console.error(`  ${file}: ${kb(sizeOf(file))}`);
  }
  process.exitCode = 1;
}

/** A chunk that other chunks also import is listed as "_Name-hash.js", not by its source file. */
export const keyIn = (manifest) => (screen) => {
  if (manifest[screen]) return screen;
  const name = screen.split('/').pop().replace(/\.tsx?$/, '');
  const shared = Object.keys(manifest).filter((key) => key.startsWith('_') && manifest[key].name === name);
  if (shared.length !== 1) throw new Error(`${screen} is not in the build's manifest.`);
  return shared[0];
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv[2] ?? 'dist');
