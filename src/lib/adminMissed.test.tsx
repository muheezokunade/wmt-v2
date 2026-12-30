import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMissedQueue } from './adminMissed';

// A stand-in that answers as the API does: at most 1,000 rows, without saying it stopped.
type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({ tables: {} as Record<string, Row[]>, inLists: [] as Array<[string, number]> }));
vi.mock('./people', () => ({ peopleOrNone: vi.fn().mockResolvedValue(new Map()) }));
vi.mock('./supabase', () => ({
  supabase: () => ({
    from: (table: string) => {
      const keep: Array<(r: Row) => boolean> = [];
      let part: [number, number] = [0, 999];
      const query = {
        select: () => query, or: () => query, order: () => query,
        eq: (c: string, v: unknown) => { if (c !== 'space_id') keep.push((r) => r[c] === v); return query; },
        gte: (c: string, v: string) => { keep.push((r) => String(r[c]) >= v); return query; },
        in: (c: string, v: unknown[]) => { server.inLists.push([table, v.length]); keep.push((r) => v.includes(r[c])); return query; },
        range: (from: number, to: number) => { part = [from, Math.min(to, from + 999)]; return query; },
        then: (done: (a: { data: Row[]; error: null }) => unknown) =>
          Promise.resolve({ data: (server.tables[table] ?? []).filter((r) => keep.every((k) => k(r))).slice(part[0], part[1] + 1), error: null }).then(done),
      };
      return query;
    },
    // PRAYERS-APART: the % comes through admin_day_pcts, with the members and days as arguments.
    rpc: (name: string, args: { p_members: string[]; p_days: string[] }) => {
      let part: [number, number] = [0, 999];
      server.inLists.push([name, args.p_members.length]);
      const query = {
        order: () => query,
        range: (from: number, to: number) => { part = [from, Math.min(to, from + 999)]; return query; },
        then: (done: (a: { data: Row[]; error: null }) => unknown) =>
          Promise.resolve({ data: (server.tables.day_results ?? []).filter((r) => args.p_members.includes(r.user_id as string) && args.p_days.includes(r.day as string))
            .map(({ user_id, day, pct }) => ({ user_id, day, pct })).slice(part[0], part[1] + 1), error: null }).then(done),
      };
      return query;
    },
  }),
}));
afterEach(() => { server.tables = {}; server.inLists = []; });

const day = (n: number) => new Date(Date.UTC(2026, 8, 1 + n)).toISOString().slice(0, 10);

describe('FULL-QUEUE: a week with many missed days', () => {
  it('reads every item, its score and its file, and never puts more than 100 ids in one address', async () => {
    // 110 members with 128 days each (from 1 September to 6 January); 11 items each, over their last 4 days.
    const members = Array.from({ length: 110 }, (_, i) => `m${i}`);
    server.tables.day_results = members.flatMap((user_id) => Array.from({ length: 128 }, (_, n) => ({ user_id, day: day(n), pct: n % 80, blocked: false })));
    server.tables.miss_items = members.flatMap((m) => Array.from({ length: 11 }, (_, k) => (
      { id: `${m}-${k}`, owner_id: m, member_id: m, day: day(124 + (k % 4)), kind: 'donation', due_at: '2027-01-09T22:00:00Z', status: 'submitted', file_id: `f-${m}-${k}` })));
    server.tables.files = server.tables.miss_items.map((i) => ({ id: i.file_id, duration_seconds: null, mime: 'application/pdf' }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useMissedQueue('s1'), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
    await waitFor(() => expect(result.current.data).toBeTruthy());
    const items = result.current.data!.items;
    expect(items).toHaveLength(1210);
    expect(items.filter((i) => i.pct === null)).toHaveLength(0);
    expect(items.filter((i) => i.file?.mime !== 'application/pdf')).toHaveLength(0); // without it a PDF proof can't be opened
    expect(Math.max(...server.inLists.map(([, n]) => n))).toBeLessThanOrEqual(100);
  });
});
