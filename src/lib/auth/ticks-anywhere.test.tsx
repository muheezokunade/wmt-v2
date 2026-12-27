import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TICKS_KEY } from '../ticksKey';

// TICK-WAITING (#830, c568): waiting ticks go when the app opens on any page and when the connection is back; lib/ticks
// loads only when something waits, and Today is left to send its own.
const { flushTicks, watch } = vi.hoisted(() => ({ flushTicks: vi.fn(async () => ({ sent: 0, refused: [], offline: false })), watch: { tell: (() => undefined) as (user: unknown) => void } }));
vi.mock('../ticks', () => ({ flushTicks }));
vi.mock('../pushOff', () => ({ dropPushHere: vi.fn(async () => undefined), keepPushHere: vi.fn(async () => undefined), stopPushHere: vi.fn(), stopPushEverywhere: vi.fn(), doneLeaving: vi.fn() }));
vi.mock('../journalQueue', () => ({ flushEntries: vi.fn(async () => undefined) }));
vi.mock('../supabase', async (importOriginal) => ({ ...(await importOriginal<typeof import('../supabase')>()), isSupabaseConfigured: true }));
vi.mock('./session', async (importOriginal) => ({ ...(await importOriginal<typeof import('./session')>()), watchUser: (tell: (u: unknown) => void) => { watch.tell = tell; return () => undefined; } }));
const { AuthProvider } = await import('./AuthProvider');

const signIn = async (path: string) => {
  window.history.replaceState(null, '', path);
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider>x</AuthProvider></QueryClientProvider>);
  act(() => { watch.tell({ id: 'u1', email: 'a@example.test' }); });
  await act(async () => { await Promise.resolve(); });
};
const online = async () => {
  act(() => { window.dispatchEvent(new Event('online')); });
  await vi.waitFor(() => undefined);
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};

beforeEach(() => { flushTicks.mockClear(); window.localStorage.clear(); });
afterEach(() => { window.history.replaceState(null, '', '/'); });

it('a tick waiting: sent when the app opens on another page, and again when the connection is back', async () => {
  window.localStorage.setItem(TICKS_KEY, '[{"id":"made-up"}]');
  await signIn('/community');
  await vi.waitFor(() => expect(flushTicks).toHaveBeenCalledWith('u1'));
  await online();
  await vi.waitFor(() => expect(flushTicks).toHaveBeenCalledTimes(2));
});

it('nothing waiting: lib/ticks is never asked', async () => {
  await signIn('/community');
  await online();
  expect(flushTicks).not.toHaveBeenCalled();
});

it('on Today it is left to Today', async () => {
  window.localStorage.setItem(TICKS_KEY, '[{"id":"made-up"}]');
  await signIn('/today');
  await online();
  expect(flushTicks).not.toHaveBeenCalled();
});
