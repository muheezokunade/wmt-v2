import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// ADHKAAR-OWNER (Muheez, 2 Jan 2027): on in the live app for WMT's owner alone. For everybody else the app is as it was.
vi.hoisted(() => { vi.stubEnv('VITE_ADHKAAR', 'true'); vi.stubEnv('VITE_ADHKAAR_OWNER_ONLY', 'true'); vi.stubEnv('VITE_WMT_BUILD', 'production'); });
vi.mock('../../lib/quranReader', async (original) => ({ ...(await original<object>()), readerContent: () => Promise.reject(new Error('offline')) }));
const { renderApp, TEST_SPACE, TEST_USER } = await import('../../test/renderApp');

beforeEach(() => {
  window.scrollTo = vi.fn();
  window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user: { id: TEST_USER.id } }));
});
afterEach(() => { window.localStorage.clear(); window.sessionStorage.clear(); });
const reconnecting = { auth: { status: 'reconnecting', user: null } } as const;
const as = (role: 'owner' | 'admin' | 'member', slug = 'wmt') => ({ spaces: [{ ...TEST_SPACE, role, slug }] });

it('the owner has the tab, with every text, and is told they aren’t checked', async () => {
  renderApp('/grow/adhkaar', as('owner'));
  expect(await screen.findByText('Only you can see Adhkaar for now. A person of knowledge hasn’t checked these texts yet.')).toBeTruthy();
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
