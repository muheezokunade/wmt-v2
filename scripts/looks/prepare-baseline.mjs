/** Copies this branch's made-up previews (/dev/looks/... and /dev/looks-states/...) into a local main checkout, so both
 *  sides of the Plain comparison draw the same sample data with their own components. Never commit them there.
 *  A preview that uses something main doesn't have yet would crash every screen on main's side (#488, 17 Dec), so main
 *  then keeps its own.
 *  node scripts/looks/prepare-baseline.mjs ../wmt-main */
import { spawnSync } from 'node:child_process';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const target = process.argv[2];
if (!target) throw new Error('Give the path of the local main checkout.');
const previews = ['src/routes/dev/LooksPreview.tsx', 'src/routes/dev/LooksStatesPreview.tsx'];
const own = new Map();
for (const preview of previews) {
  own.set(preview, await readFile(path.join(target, preview), 'utf8').catch(() => null));
  await copyFile(preview, path.join(target, preview));
}
// The /dev routes are in devRoutes.tsx since DEV-PROD (#540), and were in routes.tsx before it.
const files = ['src/app/devRoutes.tsx', 'src/app/routes.tsx'].map((f) => path.join(target, f));
const sources = await Promise.all(files.map((f) => readFile(f, 'utf8').catch(() => '')));
const line = "  { path: '/dev/looks/*', lazy: () => import('../routes/dev/LooksPreview') },\n";
const anchor = "  { path: '/dev/admin-payments', lazy";
if (!sources.some((source) => source.includes(line))) {
  const at = sources.findIndex((source) => source.includes(anchor));
  if (at < 0) throw new Error('Could not find the /dev routes in ' + files.join(' or '));
  await writeFile(files[at], sources[at].replace(anchor, line + anchor));
}
const types = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '-b'], { cwd: target, encoding: 'utf8' });
if (types.error) throw types.error;
for (const preview of previews) {
  const wrong = types.stdout.split('\n').find((text) => text.startsWith(preview));
  if (!wrong) continue;
  if (own.get(preview) === null) throw new Error('This branch\'s preview doesn\'t fit main, and main has none of its own: ' + wrong);
  await writeFile(path.join(target, preview), own.get(preview));
  console.log('Main keeps its own ' + path.basename(preview) + ', because this branch\'s doesn\'t fit it: ' + wrong);
}
console.log('Baseline ready: ' + target);
