import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { queueFilter, settledLists, useMissedQueue, type QueueItem } from './adminMissed';

// A stand-in that answers as the API does: at most 1,000 rows, without saying it stopped.
type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({ tables: {} as Record<string, Row[]>, inLists: [] as Array<[string, number]>, asked: [] as string[] }));
/** PostgREST's "or", as far as the queue uses it: in, eq, gte, and and(). */
function anyOf(filter: string): (r: Row) => boolean {
  const parts = filter.match(/and\((?:[^()]|\([^()]*\))*\)|[^,()]+(?:\([^)]*\))?/g) ?? [];
  const one = (part: string): ((r: Row) => boolean) => {
    if (part.startsWith('and(')) { const all = part.slice(4, -1).match(/[^,()]+(?:\([^)]*\))?/g)!.map(one); return (r) => all.every((f) => f(r)); }
    const [, column, op, value] = /^(\w+)\.(in|eq|gte)\.(.+)$/.exec(part)!;
    if (op === 'in') return (r) => value!.slice(1, -1).split(',').includes(String(r[column!]));
    return (r) => r[column!] != null && (op === 'eq' ? r[column!] === value : Date.parse(String(r[column!])) >= Date.parse(value!));
  };
  const any = parts.map(one);
  return (r) => any.some((f) => f(r));
}
vi.mock('./people', () => ({ peopleOrNone: vi.fn().mockResolvedValue(new Map()) }));
vi.mock('./supabase', () => ({
  supabase: () => ({
    from: (table: string) => {
      const keep: Array<(r: Row) => boolean> = [];
      let part: [number, number] = [0, 999];
      const query = {
        select: () => query, order: () => query,
        or: (f: string) => { server.asked.push(f); keep.push((r) => anyOf(f)(r)); return query; },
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
afterEach(() => { server.tables = {}; server.inLists = []; server.asked = []; });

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

describe('MISSED-TABS: only what is to do, and what an admin or coins settled in 30 days', () => {
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const row = (id: string, more: Row): Row => ({ id, owner_id: id, member_id: id, day: day(100), kind: 'donation', due_at: ago(40), submitted_at: null, bailed_at: null,
    confirmed_at: null, cleared_at: null, file_id: null, ...more });
  const ROWS = [
    row('open', { status: 'open' }), row('sent', { status: 'submitted', submitted_at: ago(1) }), row('open-old', { status: 'open', due_at: ago(200) }),
    row('confirmed', { status: 'confirmed', confirmed_at: ago(29) }), row('confirmed-old', { status: 'confirmed', confirmed_at: ago(31) }),
    row('coins', { status: 'bailed_out', bailed_at: ago(29) }), row('coins-old', { status: 'bailed_out', bailed_at: ago(31) }),
    row('cleared', { status: 'void', cleared_at: ago(29) }), row('cleared-old', { status: 'void', cleared_at: ago(31) }),
    row('cleared-sent', { status: 'confirmed', confirmed_at: ago(2), cleared_at: ago(2) }),
    row('aside', { status: 'void', voided_at: ago(1) }), row('aside-2', { status: 'void', bailed_at: ago(2) }),
    row('aside-3', { status: 'void', confirmed_at: ago(2), submitted_at: ago(3) }),
  ];
  const ids = (l: Array<{ key: string }>) => l.map((x) => x.key);

  it('never asks for what the system put aside', async () => {
    server.tables.miss_items = ROWS;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useMissedQueue('s1'), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
    await waitFor(() => expect(result.current.data).toBeTruthy());
    expect(result.current.data!.items.map((i) => i.id)).toEqual(['open', 'sent', 'open-old', 'confirmed', 'coins', 'cleared', 'cleared-sent']);
    expect(server.asked[0]).toMatch(/^status\.in\.\(open,submitted\),/);
  });

  it('puts each in one tab at most, and never lists what the system put aside', () => {
    const items = ROWS.map((r) => ({ ...r, owner: { first_name: 'A', time_zone: 'Africa/Lagos' }, member: { first_name: 'A' } })) as unknown as QueueItem[];
    const undone = (id: string, reason: string | null, days = 1) => ({ day: day(1), reason: reason as string, followed: false, undone_at: ago(days), by: null, member: { id, first_name: 'A' } });
    const { confirmed, cleared } = settledLists(items, [undone('u', 'A mistake on our side.'), undone('system', null), undone('u-old', 'A mistake on our side.', 30.5)]);
    expect(ids(confirmed)).toEqual(['confirmed']);
    expect(cleared.map((l) => [l.key, l.how])).toEqual([[`u:${day(1)}`, 'undone'], ['cleared-sent', 'cleared'], ['cleared', 'cleared'], ['coins', 'coins']]);
  });

  it('the filter is one address-safe line', () => {
    expect(queueFilter('2027-01-01T00:00:00.000Z')).not.toMatch(/\s/);
  });
});
