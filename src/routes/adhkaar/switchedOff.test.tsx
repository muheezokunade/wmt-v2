import { screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { TEST_USER, renderApp } from '../../test/renderApp';

// ADHKAAR is off everywhere until VITE_ADHKAAR is "true": the app is as it was.
afterEach(() => { window.localStorage.clear(); });

it('switched off: no tab, and its address goes where an unknown one does', async () => {
  const view = renderApp('/grow/adhkaar');
  await waitFor(() => expect(view.router.state.location.pathname).not.toBe('/grow/adhkaar'));
  expect(screen.queryByText('Adhkaar')).toBeNull();
});

it('switched off: Reconnecting offers what it did before', async () => {
  window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user: { id: TEST_USER.id } }));
  renderApp('/today', { auth: { status: 'reconnecting', user: null } });
  expect(await screen.findByRole('heading', { name: 'Reconnecting…' })).toBeTruthy();
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Try again', 'Sign out']);
});
