// DEV-PROD (#27, 18 Dec): checks a built app for the /dev sample pages. A production build must have none of them,
// neither their routes nor their code, because /dev/store showed a pretend store with made-up prices on the live site.
// A preview, staging or local build must still have them, /dev/share-cards and /dev/weekly-story above all (Muheez's
// phone tests). It reads the built JavaScript for the routes, and the source maps for the pages' code.
//
//   node scripts/build/dev-pages.mjs <dist> absent    # the production build
//   node scripts/build/dev-pages.mjs <dist> present   # any other build
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROUTE = /["'`]\/dev\/[a-z]/;
const MUST_HAVE = ['/dev/share-cards', '/dev/weekly-story'];
const DEV_CODE = /(^|\/)src\/(routes\/dev\/|app\/devRoutes\.)/;

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
}

/** What the build holds: the files that name a /dev route, the /dev source files, and the must-have pages it has. */
export function scan(dist) {
  const all = files(dist);
  const scripts = all.filter((f) => f.endsWith('.js'));
  const text = scripts.map((f) => [relative(dist, f), readFileSync(f, 'utf8')]);
  const routeFiles = text.filter(([, body]) => ROUTE.test(body)).map(([f]) => f);
  const devSources = new Set();
  for (const map of all.filter((f) => f.endsWith('.js.map'))) {
    for (const source of JSON.parse(readFileSync(map, 'utf8')).sources ?? []) if (DEV_CODE.test(source)) devSources.add(source.replace(/^(\.\.\/)+/, ''));
  }
  const pages = MUST_HAVE.filter((page) => text.some(([, body]) => body.includes(`"${page}"`) || body.includes(`'${page}'`) || body.includes(`\`${page}\``)));
  return { scripts: scripts.length, routeFiles, devSources: [...devSources].sort(), pages };
}

/** The problems with a build for what it should be, or none. */
export function problems(found, expect) {
  if (expect === 'absent') {
    return [
      ...found.routeFiles.map((f) => `${f} names a /dev route`),
      ...found.devSources.map((s) => `${s} is in the build`),
    ];
  }
  return [
    ...MUST_HAVE.filter((page) => !found.pages.includes(page)).map((page) => `${page} is missing`),
    ...(found.devSources.length ? [] : ['no /dev page code is in the build']),
  ];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [dist, expect] = process.argv.slice(2);
  if (!dist || !['absent', 'present'].includes(expect)) {
    console.error('Usage: node scripts/build/dev-pages.mjs <dist> absent|present');
    process.exit(2);
  }
  const found = scan(dist);
  if (!found.scripts) { console.error(`No JavaScript in ${dist}: build first.`); process.exit(2); }
  const wrong = problems(found, expect);
  if (wrong.length) {
    console.error(`::error::The /dev pages should be ${expect} in ${dist}:\n- ${wrong.join('\n- ')}`);
    process.exit(1);
  }
  console.log(expect === 'absent'
    ? `No /dev pages in ${dist}: no route and no code, in ${found.scripts} scripts.`
    : `The /dev pages are in ${dist}: ${found.pages.join(', ')} and ${found.devSources.length} source files.`);
}
