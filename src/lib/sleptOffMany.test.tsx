import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useSleptOffUses } from './sleptOff';

// Claude 9 (#830, 24 Dec): the API returns at most 1,000 rows. 112 members who use "I slept off" through January.
const MEMBERS = Array.from({ length: 112 }, (_, i) => `m${i}`);
const DAYS = Array.from({ length: 31 }, (_, i) => `2027-01-${String(i + 1).padStart(2, '0')}`);
const uses = vi.hoisted(() => ({ rows: [] as unknown[] }));
uses.rows = MEMBERS.map((user_id, i) => ({ id: `u${i}`, user_id, day: DAYS[30 - Math.floor(i / 4)], used_at: '', open_until: '' }));

vi.mock('./supabase', () => ({
  supabase: () => ({
    rpc: () => Promise.resolve({ data: [], error: null }),
    from: (table: string) => {
      const within: Record<string, string[]> = {};
      const rows = () => (table === 'slept_off_uses' ? uses.rows
        : (within.day ?? DAYS).flatMap((day) => (within.user_id ?? MEMBERS).map((user_id) => ({ user_id, day, status: 'missed' })))
          .sort((a, b) => b.day.localeCompare(a.day))).slice(0, 1000);
      const q: Record<string, unknown> = { then: (done: (r: unknown) => void) => done({ data: rows(), error: null }) };
      for (const step of ['select', 'eq', 'order', 'limit']) q[step] = () => q;
      q.in = (column: string, values: string[]) => { within[column] = values; return q; };
      return q;
    },
  }),
}));

it('Slept-off days: the oldest use still says what came of it', async () => {
  const client = new QueryClient();
  const { result } = renderHook(() => useSleptOffUses('space', true), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await waitFor(() => expect(result.current.data).toHaveLength(112));
  expect(result.current.data!.filter((u) => u.status === null)).toEqual([]);
});
