import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthContext, useAuth, type AuthState } from '../../auth/context';
import { OfflineOpen, STORE_WAIT_MS } from './OfflineOpen';
import { acceptSignIn } from './pass';
import { standIn } from './standIn';

// The part that is fetched beside the first screen can't be: no connection, and an older version on the phone.
vi.mock('./OfflineWork', () => { throw new Error('not fetched'); });
vi.mock('../../auth/session', () => ({ freshAccessToken: async () => null }));

const user = { id: 'u1', email: 'u1@example.test' };
function Screen() { return <p data-testid="s">{useAuth().status}</p>; }
const tree = (auth: AuthState) => (
  <QueryClientProvider client={new QueryClient()}><AuthContext.Provider value={auth}><OfflineOpen open={standIn().open}><Screen /></OfflineOpen></AuthContext.Provider></QueryClientProvider>
);
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear(); });

it('OFFLINE-2: without its second file the app is as it was: "Reconnecting", never held at loading, and signed in when the server says so', async () => {
  vi.useFakeTimers();
  window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user }));
  acceptSignIn('u1');
  const view = render(tree({ status: 'reconnecting', user: null }));
  await wait(STORE_WAIT_MS + 1);
  expect(screen.getByTestId('s').textContent).toBe('reconnecting');
  view.rerender(tree({ status: 'signed-in', user }));
  await wait(0);
  expect(screen.getByTestId('s').textContent).toBe('signed-in');
});
