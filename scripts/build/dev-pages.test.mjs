import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { problems, scan } from './dev-pages.mjs';

// DEV-PROD (#27, 18 Dec): the check that deploy and CI run on a built app.
function dist(files) {
  const dir = mkdtempSync(join(tmpdir(), 'dev-pages-'));
  mkdirSync(join(dir, 'assets'));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, 'assets', name), typeof body === 'string' ? body : JSON.stringify(body));
  return dir;
}
const preview = () => dist({
  'App-1.js': 'const r=[{path:"/today"},{path:"/dev/share-cards"},{path:"/dev/weekly-story"},{path:"/dev/store"}];',
  'App-1.js.map': { sources: ['../../src/app/routes.tsx', '../../src/app/devRoutes.tsx'] },
  'StorePreview-2.js': 'export const x=1;',
  'StorePreview-2.js.map': { sources: ['../../src/routes/dev/StorePreview.tsx'] },
});
const production = () => dist({
  'App-1.js': 'const r=[{path:"/today"},{path:"/store"}]; fetch("/devices");',
  'App-1.js.map': { sources: ['../../src/app/routes.tsx', '../../src/routes/store/Store.tsx'] },
});

describe('DEV-PROD: scripts/build/dev-pages.mjs', () => {
  it('DEV-PROD: passes a production build with no /dev routes or code', () => {
    expect(problems(scan(production()), 'absent')).toEqual([]);
  });
  it('DEV-PROD: fails a production build that has a /dev route or a /dev page', () => {
    expect(problems(scan(preview()), 'absent')).toEqual([
      'assets/App-1.js names a /dev route',
      'src/app/devRoutes.tsx is in the build',
      'src/routes/dev/StorePreview.tsx is in the build',
    ]);
  });
  it('DEV-PROD: passes a preview build with the share-card pages', () => {
    expect(problems(scan(preview()), 'present')).toEqual([]);
  });
  it('DEV-PROD: fails a preview build without them', () => {
    expect(problems(scan(production()), 'present')).toEqual([
      '/dev/share-cards is missing', '/dev/weekly-story is missing', 'no /dev page code is in the build',
    ]);
  });
});
