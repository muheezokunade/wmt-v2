import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RouteObject } from 'react-router-dom';

// DEV-PROD (#27, 18 Dec): /dev/store showed a pretend store with made-up prices to anyone on the live site.
const paths = (routes: RouteObject[]): string[] => routes.flatMap((r) => [r.path ?? '', ...paths(r.children ?? [])]).filter(Boolean);
async function routesFor(build: string | undefined) {
  if (build) vi.stubEnv('VITE_WMT_BUILD', build);
  vi.resetModules();
  return paths((await import('./routes')).routes);
}

describe('DEV-PROD: the /dev pages', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('DEV-PROD: the production build has no /dev routes', async () => {
    const all = await routesFor('production');
    expect(all.filter((p) => p.startsWith('/dev'))).toEqual([]);
    // The real pages are all still there.
    expect(all).toEqual(expect.arrayContaining(['/', '/store', '/signin', '/today', '*']));
  });

  it.each([['a preview (staging)', 'staging'], ['a local', undefined]])('DEV-PROD: %s build keeps them, the share-card pages too', async (_, build) => {
    const all = await routesFor(build);
    expect(all).toEqual(expect.arrayContaining(['/dev/share-cards', '/dev/weekly-story', '/dev/store', '/dev/quran/:screen?']));
  });
});
