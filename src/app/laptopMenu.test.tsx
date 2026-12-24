import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TEST_SPACE, renderApp } from '../test/renderApp';

// LEFT-MENU (M-02; Muheez, 22 Dec): from 1024px the five tabs are a menu on the left.
const watching = new Set<() => void>();
const change = () => watching.forEach((fn) => fn());
let wide = false;
function screenIs(laptop: boolean) {
  wide = laptop;
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() { return query.includes('1024') ? wide : false; }, media: query,
    addEventListener: (_: string, fn: () => void) => { if (query.includes('1024')) watching.add(fn); }, removeEventListener: (_: string, fn: () => void) => { watching.delete(fn); }, addListener: () => undefined, removeListener: () => undefined,
  }));
}
afterEach(() => { vi.unstubAllGlobals(); watching.clear(); });
/** Resizes once the page is listening: it starts to just after it's drawn, so a busy machine can show the menu first. */
async function resizeTo(laptop: boolean) {
  await waitFor(() => expect(watching.size).toBeGreaterThan(0));
  wide = laptop;
  act(change);
}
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
  await resizeTo(true);
  expect(before(screen.getByRole('navigation', { name: 'Main' }), main)).toBe(true);
  expect(screen.getByRole('main')).toBe(main);
});

it('an admin page on a laptop has the admin menu only', async () => {
  screenIs(true);
  renderApp('/admin/members', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
  await screen.findByRole('navigation', { name: 'Admin' });
  expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
});

it.each(['/today/close', '/goals/new', '/goals/g1/edit'])('%s keeps the menu on a laptop, and has no bar on a phone', async (path) => {
  screenIs(true);
  renderApp(path);
  expect(await screen.findByRole('navigation', { name: 'Main' })).toBeTruthy();
  await resizeTo(false);
  expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
});

it('the Mushaf has the whole screen', async () => {
  screenIs(true);
  renderApp('/grow/quran/read');
  await screen.findByRole('main');
  expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
});

it('a row that sticks above the tab bar measures that bar, and never the menu', async () => {
  const watched: Element[] = [];
  vi.stubGlobal('ResizeObserver', class { constructor(private readonly run: () => void) {} observe(el: Element) { watched.push(el); this.run(); } unobserve() {} disconnect() {} });
  screenIs(false);
  renderApp('/community/new');
  const bar = (await screen.findByRole('button', { name: 'Publish' })).closest<HTMLElement>('[style]')!;
  expect(watched).toContain(document.querySelector('[data-tab-bar]'));
  expect(bar.style.getPropertyValue('--tab-bar')).toBe('0px'); // jsdom has no layout: every height is 0
  watched.length = 0;
  await resizeTo(true);
  expect(watched).not.toContain(screen.getByRole('navigation', { name: 'Main' }));
  expect(bar.style.getPropertyValue('--tab-bar')).toBe('');
});
