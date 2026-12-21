import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { taskTargetsKey } from './actionTarget';
import { myBeltKey } from './belts';
import { unreadKey } from './inbox';
import { membershipKey, useMembershipNow } from './membership';
import { onboardingKey } from './onboarding';
import { overdueKey } from './overdue';
import { prayerLocationKey } from './prayerLocation';
import { mySpacesKey } from './spaces';
import { mustRuleKey, myDayKey } from './today';
import { fillFromStart, useTodayStart } from './todayStart';
import { profileKey } from './you';

let pending: Promise<unknown> | null = null;
vi.mock('./startRead', () => ({ startPending: () => pending, startUsed: () => { pending = null; } }));
const from = vi.fn();
vi.mock('./supabase', () => ({ supabase: () => ({ from }) }));

const START = {
  spaces: [{ id: 's1' }], space_id: 's1', profile: { id: 'u1' }, location: null, unread: 2, onboarding: { step: 6 },
  day: { day: '2027-03-10', tasks: [{ id: 'salah-fajr', builtin: 'fajr' }, { id: 't1' }] },
  must_rule: true, belt: { belt: 'white', unseen: null }, overdue: [], targets: { t1: '2 pages' },
};
const answer = (over: object = {}) => ({ userId: 'u1', at: 1000, start: { ...START, ...over } });

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  pending = null;
  from.mockReset();
});

describe('the first read fills what the screens look for (TODAY-FAST)', () => {
  it('puts every part under its own key, dated when it arrived', () => {
    fillFromStart(client, answer());
    expect(client.getQueryData(mySpacesKey('u1'))).toEqual(START.spaces);
    expect(client.getQueryData(profileKey('u1'))).toEqual(START.profile);
    expect(client.getQueryData(prayerLocationKey('u1'))).toBeNull();
    expect(client.getQueryData(unreadKey('u1'))).toBe(2);
    expect(client.getQueryData(onboardingKey('s1', 'u1'))).toEqual({ step: 6 });
    expect(client.getQueryData(myDayKey('s1', 'u1'))).toEqual(START.day);
    expect(client.getQueryState(myDayKey('s1', 'u1'))?.dataUpdatedAt).toBe(1000);
    expect(client.getQueryData(mustRuleKey('s1'))).toBe(true);
    expect(client.getQueryData(myBeltKey('s1', 'u1'))).toEqual(START.belt);
    expect(client.getQueryData(overdueKey('s1', 'u1'))).toEqual([]);
    expect(client.getQueryData(taskTargetsKey(['t1']))).toEqual(new Map([['t1', '2 pages']]));
  });

  it('leaves a missing profile or a paused Space to its own read', () => {
    fillFromStart(client, answer({ profile: null, day: undefined }));
    expect(client.getQueryData(profileKey('u1'))).toBeUndefined();
    expect(client.getQueryData(onboardingKey('s1', 'u1'))).toBeUndefined();
    expect(client.getQueryData(myDayKey('s1', 'u1'))).toBeUndefined();
  });

  it.each([
    ['none (it failed or was slow)', null],
    ['one for someone else', { ...answer(), userId: 'u2' }],
    ['empty', { userId: 'u1', at: 1, start: null }],
    ['not what we expect', { userId: 'u1', at: 1, start: [] }],
  ])('lets the app carry on, with nothing filled in, when the answer is %s', async (_name, given) => {
    pending = Promise.resolve(given);
    const { result } = renderHook(() => useTodayStart('u1'), { wrapper });
    expect(result.current).toBe(false);
    await waitFor(() => expect(result.current).toBe(true));
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it('waits for the answer, then has it ready', async () => {
    pending = Promise.resolve(answer());
    const { result } = renderHook(() => useTodayStart('u1'), { wrapper });
    await waitFor(() => expect(result.current).toBe(true));
    expect(client.getQueryData(myDayKey('s1', 'u1'))).toEqual(START.day);
    expect(pending).toBeNull();
  });

  it('never waits when there was no first read', () => {
    expect(renderHook(() => useTodayStart('u1'), { wrapper }).result.current).toBe(true);
  });
});

describe("Today's copy of the membership (TODAY-FAST)", () => {
  const key = membershipKey('s1', 'u1');
  const sub = (status: string) => ({ subscription: { status }, plan: null, card: null });

  it('takes the copy You › Membership has just read, and asks for nothing', () => {
    client.setQueryData([...key, 'now'], sub('past_due'), { updatedAt: Date.now() - 5000 });
    client.setQueryData(key, { ...sub('active'), payments: [] }, { updatedAt: Date.now() - 1000 });
    const { result } = renderHook(() => useMembershipNow('s1', 'u1'), { wrapper });
    expect(result.current?.subscription?.status).toBe('active');
    expect(from).not.toHaveBeenCalled();
  });

  it('takes its own when that is the newer one', () => {
    client.setQueryData(key, { ...sub('active'), payments: [] }, { updatedAt: Date.now() - 50_000 });
    client.setQueryData([...key, 'now'], sub('past_due'), { updatedAt: Date.now() - 1000 });
    const { result } = renderHook(() => useMembershipNow('s1', 'u1'), { wrapper });
    expect(result.current?.subscription?.status).toBe('past_due');
  });

  it('waits until it is wanted, and never reads the payment history', async () => {
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'neq', 'is', 'order', 'limit']) chain[m] = () => chain;
    chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
    from.mockReturnValue(chain);
    const { rerender, result } = renderHook(({ on }) => useMembershipNow('s1', 'u1', on), { wrapper, initialProps: { on: false } });
    expect(from).not.toHaveBeenCalled();
    rerender({ on: true });
    await waitFor(() => expect(result.current).toBeDefined());
    expect(from.mock.calls.map(([table]) => table as string)).not.toContain('payments');
  });
});
