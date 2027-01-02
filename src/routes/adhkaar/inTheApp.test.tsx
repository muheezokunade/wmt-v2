import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// ADHKAAR in the whole app, with its switch on: the tab, no tab bar while saying one, and everything with no connection.
vi.hoisted(() => { vi.stubEnv('VITE_ADHKAAR', 'true'); });
vi.mock('../../lib/quranReader', async (original) => ({ ...(await original<object>()), readerContent: () => Promise.reject(new Error('offline')) }));
const { renderApp, TEST_USER } = await import('../../test/renderApp');

beforeEach(() => {
  window.scrollTo = vi.fn();
  window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user: { id: TEST_USER.id } }));
});
afterEach(() => { window.localStorage.clear(); window.sessionStorage.clear(); });
const reconnecting = { auth: { status: 'reconnecting', user: null } } as const;
const bar = () => screen.queryAllByRole('link', { name: 'Community' }).length > 0;

it('is a tab between Qur’an and Learn', async () => {
  const view = renderApp('/grow/adhkaar');
  expect(await screen.findByRole('button', { name: /After Salah/ })).toBeTruthy();
  const tabs = ["Qur'an", 'Adhkaar', 'Learn', 'Money'].map((name) => view.container.textContent!.lastIndexOf(name));
  expect(tabs.every((place) => place >= 0)).toBe(true);
  expect(bar()).toBe(true);
});

it('has no tab bar while saying one, and has it on the list of everyday du’as', async () => {
  const view = renderApp('/grow/adhkaar/salah');
  expect(await screen.findByRole('button', { name: /Said 0 of/ })).toBeTruthy();
  expect(bar()).toBe(false);
  await act(async () => { await view.router.navigate('/grow/adhkaar/everyday'); });
  await waitFor(() => expect(bar()).toBe(true));
});

it('opens one everyday du’a without naming it in the address, and the list when the address stands alone', async () => {
  const view = renderApp('/grow/adhkaar/everyday');
  fireEvent.click(await screen.findByRole('button', { name: 'Supplication When in Debt' }));
  expect(await screen.findByRole('heading', { level: 2, name: 'Supplication When in Debt' })).toBeTruthy();
  expect(view.router.state.location.pathname).toBe('/grow/adhkaar/everyday/one');
  await act(async () => { await view.router.navigate('/grow/adhkaar/everyday/one'); });
  expect(await screen.findByRole('button', { name: 'Supplication When in Debt' })).toBeTruthy();
});

it('a set that doesn’t exist goes to the tab', async () => {
  const view = renderApp('/grow/adhkaar/nothing');
  await waitFor(() => expect(view.router.state.location.pathname).toBe('/grow/adhkaar'));
});

it('opens while WMT can’t, keeps the place, and is offered on the screen that says so', async () => {
  const view = renderApp('/today', reconnecting);
  fireEvent.click(await screen.findByRole('button', { name: 'Say your adhkaar' }));
  fireEvent.click(await screen.findByRole('button', { name: /After Salah/ }));
  const count = await screen.findByRole('button', { name: /Said 0 of 3/ });
  fireEvent.click(count);
  expect(await screen.findByRole('button', { name: /Said 1 of 3/ })).toBeTruthy();
  expect(view.router.state.location.pathname).toBe('/grow/adhkaar/salah');
  expect(JSON.parse(window.localStorage.getItem(`wmt.adhkaar.${TEST_USER.id}`)!).salah.counts).toEqual({ 'salah-1': 1 });
});

it('nobody signed in: nothing opens without WMT, and it isn’t offered', async () => {
  window.localStorage.clear();
  renderApp('/grow/adhkaar', reconnecting);
  expect(await screen.findByRole('heading', { name: 'Reconnecting…' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Say your adhkaar' })).toBeNull();
});
