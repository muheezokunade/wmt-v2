import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// ADHKAAR-OWNER (Muheez, 2 Jan 2027): on in the live app for WMT's owner alone. For everybody else the app is as it was.
vi.hoisted(() => { vi.stubEnv('VITE_ADHKAAR', 'true'); vi.stubEnv('VITE_ADHKAAR_OWNER_ONLY', 'true'); vi.stubEnv('VITE_WMT_BUILD', 'production'); });
vi.mock('../../lib/quranReader', async (original) => ({ ...(await original<object>()), readerContent: () => Promise.reject(new Error('offline')) }));
const ask = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (original) => ({ ...(await original<object>()), supabase: () => ({ rpc: (name: string, args: unknown) => name === 'my_adhkaar' ? ask(args) : Promise.resolve({ data: null, error: null }) }) }));
const { renderApp, TEST_SPACE, TEST_USER } = await import('../../test/renderApp');

beforeEach(() => {
  window.scrollTo = vi.fn();
  ask.mockReset().mockResolvedValue({ data: false, error: null });
  window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user: { id: TEST_USER.id } }));
});
afterEach(() => { window.localStorage.clear(); window.sessionStorage.clear(); });
const reconnecting = { auth: { status: 'reconnecting', user: null } } as const;
const as = (role: 'owner' | 'admin' | 'member', slug = 'wmt') => ({ spaces: [{ ...TEST_SPACE, role, slug }] });

it('the owner has the tab, with every text, and is told they aren’t checked', async () => {
  renderApp('/grow/adhkaar', as('owner'));
  expect(await screen.findByText('Only a few people can see Adhkaar for now, to check it. If something isn’t right, tell Muheez which one and what it should say.')).toBeTruthy();
  expect(screen.getByRole('button', { name: /After Salah/ }).textContent).toContain('13 adhkaar');
  expect(screen.getByText('Adhkaar', { selector: '[role="tab"], [role="tab"] *, button, a' })).toBeTruthy();
});

it.each([['a member', as('member')], ['an admin', as('admin')], ['the owner of another Space', as('owner', 'other')]])('%s has neither the tab nor its pages', async (_who, who) => {
  for (const at of ['/grow/adhkaar', '/grow/adhkaar/morning', '/grow/adhkaar/everyday/one']) {
    const view = renderApp(at, who);
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/grow/quran'));
    expect(screen.queryByText('Adhkaar')).toBeNull();
    expect(screen.queryByText("Qur'an, adhkaar, learning and money")).toBeNull();
    view.unmount();
  }
});

it('with no connection it’s offered only where it was opened before', async () => {
  const first = renderApp('/today', reconnecting);
  expect(await screen.findByRole('heading', { name: 'Reconnecting…' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Say your adhkaar' })).toBeNull();
  first.unmount();
  const open = renderApp('/grow/adhkaar', as('owner'));
  await screen.findByRole('button', { name: /After Salah/ });
  open.unmount();
  renderApp('/today', reconnecting);
  expect(await screen.findByRole('button', { name: 'Say your adhkaar' })).toBeTruthy();
});

it.each(['/grow/adhkaar', '/grow/adhkaar/morning'])('a member the owner named to check them has %s', async (at) => {
  ask.mockResolvedValue({ data: true, error: null });
  const { router } = renderApp(at, as('member'));
  expect(await screen.findByText(at.endsWith('morning') ? 'Morning adhkaar' : /^Only a few people can see Adhkaar/)).toBeTruthy();
  expect(router.state.location.pathname).toBe(at);
  expect(ask).toHaveBeenCalledWith({ p_space: TEST_SPACE.id });
});

it('asked, and the database has no answer: as before for a member, and the owner is never asked about', async () => {
  ask.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'no function' } });
  const { router, unmount } = renderApp('/grow/adhkaar', as('member'));
  await waitFor(() => expect(router.state.location.pathname).toBe('/grow/quran'));
  expect(screen.queryByText('Adhkaar')).toBeNull();
  unmount();
  ask.mockClear();
  renderApp('/grow/adhkaar', as('owner'));
  await screen.findByRole('button', { name: /After Salah/ });
  expect(ask).not.toHaveBeenCalled();
});

it('no longer named: the tab goes, even on a phone that had it', async () => {
  window.localStorage.setItem(`wmt.adhkaar.${TEST_USER.id}`, '{}');
  const { router } = renderApp('/grow/adhkaar', as('member'));
  await waitFor(() => expect(router.state.location.pathname).toBe('/grow/quran'));
});

it('ADHKAAR-SEARCH: a word finds a du’a in the list, and back is at what was found. The address never has the word', async () => {
  const { router } = renderApp('/grow/adhkaar/everyday', as('owner'));
  const box = await screen.findByRole('searchbox', { name: 'Search the du’as' });
  expect(screen.getByRole('button', { name: 'Travel Supplication' })).toBeTruthy();
  fireEvent.change(box, { target: { value: 'toilet' } });
  expect(screen.getByRole('status').textContent).toBe('2 found');
  expect(screen.queryByRole('button', { name: 'Travel Supplication' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Supplication Leaving the Bathroom' }));
  expect(await screen.findByRole('heading', { name: 'Supplication Leaving the Bathroom' })).toBeTruthy();
  expect(router.state.location.pathname + router.state.location.search).toBe('/grow/adhkaar/everyday/one');
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect((await screen.findByRole('searchbox') as HTMLInputElement).value).toBe('toilet');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzqx' } });
  expect(screen.getByRole('status').textContent).toBe('Nothing found. Try one word, like “sleep” or “rain”.');
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(screen.getByRole('button', { name: 'Travel Supplication' })).toBeTruthy();
  expect(router.state.location.state).toBeNull();
});

it('ADHKAAR-COUNTER: counts any dhikr, keeps the number, and starts again', async () => {
  const { router, unmount } = renderApp('/grow/adhkaar/everyday', as('owner'));
  fireEvent.click(await screen.findByRole('button', { name: /^Counter/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/grow/adhkaar/everyday/counter'));
  const tap = () => fireEvent.click(screen.getByRole('button', { name: /said\. Tap/ }));
  expect(screen.queryByRole('button', { name: 'Start again' })).toBeNull();
  tap(); tap(); tap();
  expect(screen.getByRole('button', { name: /^3 said/ })).toBeTruthy();
  unmount();
  const again = renderApp('/grow/adhkaar/everyday', as('owner'));
  expect((await screen.findByRole('button', { name: /^Counter/ })).textContent).toContain('You’re at 3');
  again.unmount();
  renderApp('/grow/adhkaar/everyday/counter', as('owner'));
  fireEvent.click(await screen.findByRole('button', { name: 'Start again' }));
  expect(screen.getByRole('button', { name: /^0 said/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Put back 3' }));
  tap();
  expect(screen.getByRole('button', { name: /^4 said/ })).toBeTruthy();
});
