import { act, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TEST_SPACE, renderApp } from '../test/renderApp';

// LEFT-MENU (M-02; Muheez, 22 Dec): from 1024px the five tabs are a menu on the left.
let change: (() => void) | undefined;
let wide = false;
function screenIs(laptop: boolean) {
  wide = laptop;
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() { return query.includes('1024') ? wide : false; }, media: query,
    addEventListener: (_: string, fn: () => void) => { if (query.includes('1024')) change = fn; }, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined,
  }));
}
afterEach(() => { vi.unstubAllGlobals(); change = undefined; });
const names = (nav: HTMLElement) => within(nav).getAllByRole('link').map((a) => a.getAttribute('aria-label') ?? a.textContent);
const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

it('on a laptop the five tabs come before the page, under the logo, with the current one marked', async () => {
  screenIs(true);
  renderApp('/you');
  const nav = await screen.findByRole('navigation', { name: 'Main' });
  expect(names(nav)).toEqual(['Today', 'Goals', 'Community', 'Grow', 'You']);
  expect(within(nav).getByRole('link', { name: 'You' }).getAttribute('aria-current')).toBe('page');
  expect(before(nav, screen.getByRole('main'))).toBe(true);
  // Only the bar at the bottom says so: what sits above it (Community's boxes) measures it, and must not measure the menu.
  expect(document.querySelector('[data-tab-bar]')).toBeNull();
  expect(screen.getByRole('link', { name: 'We Move Tomorrow, Today' }).getAttribute('href')).toBe('/today');
  expect(screen.getAllByRole('navigation', { name: 'Main' })).toHaveLength(1);
});

it('on a phone or tablet they stay under the page, with no logo', async () => {
  screenIs(false);
  renderApp('/you');
  const nav = await screen.findByRole('navigation', { name: 'Main' });
  expect(before(screen.getByRole('main'), nav)).toBe(true);
  expect(document.querySelector('[data-tab-bar]')).toBe(nav);
  expect(screen.queryByRole('link', { name: 'We Move Tomorrow, Today' })).toBeNull();
});

it('a window made wider gets the menu, and the page she is on is not started again', async () => {
  screenIs(false);
  renderApp('/you');
  await screen.findByRole('navigation', { name: 'Main' });
  const main = screen.getByRole('main');
  wide = true;
  act(() => change?.());
  expect(before(screen.getByRole('navigation', { name: 'Main' }), main)).toBe(true);
  expect(screen.getByRole('main')).toBe(main);
});

it('an admin page on a laptop has the admin menu only', async () => {
  screenIs(true);
  renderApp('/admin/members', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
  await screen.findByRole('navigation', { name: 'Admin' });
  expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
});

it('Close your day keeps its own way out and has no menu', async () => {
  screenIs(true);
  renderApp('/today/close');
  await screen.findByRole('main');
  expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
});
