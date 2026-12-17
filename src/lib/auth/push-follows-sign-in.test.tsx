import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';

type User = { id: string; email: string } | null;
const { dropPushHere, keepPushHere, watch } = vi.hoisted(() => ({ dropPushHere: vi.fn(async () => undefined), keepPushHere: vi.fn(async () => undefined), watch: { tell: (() => undefined) as (user: unknown) => void } }));
vi.mock('../pushOff', () => ({ dropPushHere, keepPushHere, stopPushHere: vi.fn(), stopPushEverywhere: vi.fn(), doneLeaving: vi.fn() }));
vi.mock('../supabase', async (importOriginal) => ({ ...(await importOriginal<typeof import('../supabase')>()), isSupabaseConfigured: true }));
vi.mock('./session', async (importOriginal) => ({ ...(await importOriginal<typeof import('./session')>()), watchUser: (tell: (u: unknown) => void) => { watch.tell = tell; return () => undefined; } }));
const { AuthProvider } = await import('./AuthProvider');

beforeEach(() => { dropPushHere.mockClear(); keepPushHere.mockClear(); });

it('SESS-01b: signed in, the device is kept when the app opens and when the connection is back; signed out, it is dropped', async () => {
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider>x</AuthProvider></QueryClientProvider>);
  const say = (user: User) => act(() => { watch.tell(user); });
  expect(keepPushHere, 'not before we know who it is').not.toHaveBeenCalled();
  say({ id: 'u1', email: 'a@example.test' });
  expect(keepPushHere).toHaveBeenCalledTimes(1);
  act(() => { window.dispatchEvent(new Event('online')); });
  expect(keepPushHere).toHaveBeenCalledTimes(2);
  expect(dropPushHere).not.toHaveBeenCalled();
  say(null);
  expect(dropPushHere).toHaveBeenCalledTimes(1);
  act(() => { window.dispatchEvent(new Event('online')); });
  expect(dropPushHere).toHaveBeenCalledTimes(2);
  expect(keepPushHere).toHaveBeenCalledTimes(2);
});
