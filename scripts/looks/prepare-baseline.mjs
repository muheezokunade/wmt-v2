/** Copies this branch's made-up preview (/dev/looks/...) into a local main checkout, so both sides of the
 *  Plain comparison draw the same sample data with their own components. Never commit it there.
 *  node scripts/looks/prepare-baseline.mjs ../wmt-main */
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const target = process.argv[2];
if (!target) throw new Error('Give the path of the local main checkout.');
await copyFile('src/routes/dev/LooksPreview.tsx', path.join(target, 'src/routes/dev/LooksPreview.tsx'));
const file = path.join(target, 'src/app/routes.tsx');
const source = await readFile(file, 'utf8');
const line = "  { path: '/dev/looks/*', lazy: () => import('../routes/dev/LooksPreview') },\n";
const anchor = "  { path: '/dev/admin-payments', lazy";
if (!source.includes(line)) {
  if (!source.includes(anchor)) throw new Error('Could not find the /dev routes in ' + file);
  await writeFile(file, source.replace(anchor, line + anchor));
}
console.log('Baseline ready: ' + target);
