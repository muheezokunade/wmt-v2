import { readFileSync } from 'node:fs';
import { screen, waitFor } from '@testing-library/react';
import type { RouteObject } from 'react-router-dom';
import { expect, it } from 'vitest';
import { renderApp } from '../test/renderApp';
import { routes } from './routes';

// #27, 23 Dec: Cloudflare sends an address ending in "/index" to its folder, so reloading "Find a page" opened the Qur'an's home.
const pages = (list: RouteObject[]): string[] => list.flatMap((r) => [...(r.path && !r.loader ? [r.path] : []), ...pages(r.children ?? [])]);

it('no page has an address ending in /index', () => {
  expect(pages(routes).filter((path) => path.endsWith('/index'))).toEqual([]);
});

it("the old address of Find a page still opens it, on the server and in the app, and keeps where she came from", async () => {
  expect(readFileSync('public/_redirects', 'utf8').split('\n')[0]).toMatch(/^\/grow\/quran\/index\s+\/grow\/quran\/find\s+301$/);
  const { router } = renderApp('/grow/quran/index?from=today');
  await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe('/grow/quran/find?from=today'));
  expect(await screen.findByRole('heading', { name: 'Qur’an index' })).toBeTruthy();
});
