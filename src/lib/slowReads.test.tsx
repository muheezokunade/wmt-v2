import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LoadError } from '../components/ui';
import { notLoaded } from './loaded';
import { SLOW_AFTER_MS, watchSlowReads } from './slowReads';

// M-01 (UX audit, 22 Dec): on a weak connection some screens showed their loading shape for ever.
type Ask = { answer: (value: string) => void; fail: () => void };
let asks: Ask[] = [];
let client: QueryClient;
let stop: () => void;
const read = () => new Promise<string>((resolve, reject) => { asks.push({ answer: resolve, fail: () => reject(new Error('down')) }); });

beforeEach(() => {
  vi.useFakeTimers();
  asks = [];
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  stop = watchSlowReads(client);
});
afterEach(() => {
  stop();
  client.clear();
  vi.useRealTimers();
});

function Screen() {
  const goals = useQuery({ queryKey: ['goals'], queryFn: read });
  const name = useQuery({ queryKey: ['name'], queryFn: read });
  if (notLoaded(goals)) return <LoadError what="your goals" reads={[goals]} />;
  return <p>{goals.data ?? 'loading'} {name.data}</p>;
}
const open = () => render(<QueryClientProvider client={client}><Screen /></QueryClientProvider>);
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it('a read with no answer after 8 seconds shows "We couldn\'t load", not a loading shape for ever', async () => {
  open();
  await wait(SLOW_AFTER_MS - 100);
  expect(screen.queryByRole('alert')).toBeNull();
  await wait(200);
  expect(screen.getByRole('alert').textContent).toMatch(/We couldn't load your goals/);
});

it('an answer that comes late still shows, by itself', async () => {
  open();
  await wait(SLOW_AFTER_MS + 100);
  asks[0]!.answer('three goals');
  await wait(50);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText(/three goals/)).toBeTruthy();
});

it('"Try again" asks afresh for everything that hangs, and waits another 8 seconds', async () => {
  open();
  await wait(SLOW_AFTER_MS + 100);
  expect(asks).toHaveLength(2);
  act(() => screen.getByRole('button', { name: 'Try again' }).click());
  await wait(50);
  expect(asks).toHaveLength(4);
  expect(screen.getByText(/loading/)).toBeTruthy();
  // The answer to the first request is no longer wanted.
  asks[0]!.answer('old');
  await wait(50);
  expect(screen.queryByText(/old/)).toBeNull();
  await wait(SLOW_AFTER_MS + 100);
  expect(screen.getByRole('alert')).toBeTruthy();
  asks[2]!.answer('new');
  asks[3]!.answer('Amina');
  await wait(50);
  expect(screen.getByText('new Amina')).toBeTruthy();
});

it('leaves a screen with something to show alone', async () => {
  client.setQueryData(['goals'], 'saved goals', { updatedAt: 1 });
  client.setQueryData(['name'], 'Amina', { updatedAt: 1 });
  open();
  await wait(SLOW_AFTER_MS * 3);
  expect(asks.length).toBeGreaterThan(0);
  expect(screen.getByText('saved goals Amina')).toBeTruthy();
  expect(client.getQueryState(['goals'])?.status).toBe('success');
});
