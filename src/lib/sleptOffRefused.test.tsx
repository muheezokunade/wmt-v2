import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { useSleptOff } from './sleptOff';

const read = vi.hoisted(() => ({ asked: [] as string[], fail: false, hang: false }));
vi.mock('./supabase', () => ({
  supabase: () => ({
    rpc: async () => ({ data: { enabled: true, month: '2027-03-01', available: true, used: null }, error: null }),
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      const at = (name: string) => (...a: unknown[]) => { read.asked.push(`${table}.${name}(${a.slice(0, 2).join(', ')})`); return q; };
      for (const name of ['select', 'eq', 'gte']) q[name] = at(name);
      q.then = (done: (r: unknown) => unknown) =>
        read.hang ? undefined : done(read.fail ? { data: null, error: new Error('offline') } : { data: [{ day: table === 'day_results' ? '2027-03-08' : '2027-03-06' }], error: null });
      return q;
    },
  }),
}));
const state = async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useSleptOff('space', 'me'), { wrapper });
  await waitFor(() => expect(result.current.data).toBeTruthy(), { timeout: 3500 });
  return result.current.data;
};

it('asks which of my missed days can’t be reopened, along with the voucher', async () => {
  expect((await state())?.refused).toEqual(['2027-03-08', '2027-03-06']);
  expect(read.asked).toEqual(expect.arrayContaining([
    'day_results.eq(user_id, me)', 'day_results.eq(blocked, true)', 'pardon_requests.eq(member_id, me)', 'pardon_requests.eq(status, open)',
  ]));
});

it('still offers it when that can’t be read: the server has the last word', async () => {
  read.fail = true;
  expect(await state()).toMatchObject({ available: true, refused: [] });
});

it('still offers it when that never answers, after 3 seconds (Claude 9, 24 Dec)', async () => {
  read.hang = true;
  expect(await state()).toMatchObject({ available: true, refused: [] });
});
