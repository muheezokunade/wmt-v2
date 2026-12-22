// UX-TRUTH, B-01 (UX audit, 22 Dec): when a read fails, a screen says so and offers "Try again". It never fills the gap
// with a fact it doesn't know: "0 goals this month", "NOT PAID YET", "0 leave days left". There's no Supabase here, so
// every read fails.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoadError } from '../components/ui';
import { notLoaded } from '../lib/loaded';
import { TEST_SPACE, renderApp } from '../test/renderApp';

// Set up, but every request comes back as an error.
vi.mock('../lib/supabase', async (original) => {
  const reply = { data: null, error: new Error('no connection') };
  const failing: unknown = new Proxy(() => undefined, {
    get: (_, key) => (key === 'then' ? (done: (value: unknown) => void) => done(reply) : failing),
    apply: () => failing,
  });
  return { ...(await original<object>()), isSupabaseConfigured: true, supabase: () => failing };
});

beforeEach(() => window.localStorage.clear());

const SCREENS: Array<{ path: string; what: string; never: RegExp[]; admin?: boolean }> = [
  { path: '/today', what: 'your day', never: [/pull to refresh/] },
  { path: '/goals', what: 'your goals', never: [/0 goals/, /Your month starts with one goal/] },
  { path: '/goals/year', what: 'your year goals', never: [/0 goals/, /Goal-Setting Night/] },
  { path: '/goals/archive', what: 'your past months', never: [/0 goals/, /Past months show here/] },
  { path: '/goals/plan', what: 'goals', never: [/No goals this month/] },
  { path: '/goals/g1/edit', what: 'this goal', never: [/no longer there/] },
  { path: '/goals/wrapped/2026', what: 'your 2026 Wrapped', never: [/Loading your year/] },
  { path: '/notifications', what: 'your notifications', never: [/Nothing yet/] },
  { path: '/community/family', what: 'your family', never: [/within 24 hours/] },
  { path: '/community/post/p1', what: 'this post', never: [/unavailable/] },
  { path: '/you', what: 'your streak, XP and belt', never: [/0 of 7 days/, /White belt/, /0 of 1,000 XP/] },
  { path: '/you/membership', what: 'your membership', never: [/NOT PAID YET/, /No card saved/, /No payments yet/] },
  { path: '/you/grace', what: 'your leave days', never: [/leave days? left/, /None needed right now/] },
  { path: '/you/grace/pause', what: 'your requests', never: [] },
  { path: '/you/grace/comeback', what: "today's actions", never: [/no actions today/] },
  { path: '/you/settings', what: 'your profile', never: [/Not set yet/] },
  { path: '/you/certificates/c1', what: 'this certificate', never: [/isn’t in your list/] },
  { path: '/today/slept-off/2026-12-20', what: 'that day', never: [/isn't open to tick/] },
  { path: '/admin/families', what: 'the families', never: [/not in a family yet/], admin: true },
  { path: '/admin/free-days', what: 'the free days', never: [/No free days ahead/], admin: true },
  { path: '/admin/missed-days', what: 'the missed days', never: [/Every missed day is dealt with/, /^Nobody/], admin: true },
];

describe('B-01: a failed read is never shown as an empty one', () => {
  it.each(SCREENS)('$path', async ({ path, what, never, admin }) => {
    renderApp(path, admin ? { spaces: [{ ...TEST_SPACE, role: 'admin' }] } : undefined);
    const words = await screen.findByText(new RegExp(`We couldn't load .*${what}\\. Check your connection and try again\\.`));
    expect(within(words.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Try again' })).toBeTruthy();
    for (const claim of never) expect(screen.queryAllByText(claim), String(claim)).toEqual([]);
  });

  it('knows a failed read from one still loading, one saved from before and one that is truly empty', () => {
    const refetch = vi.fn();
    expect(notLoaded({ isError: true, refetch })).toBe(true);
    // No connection, so it hasn't even started.
    expect(notLoaded({ isError: false, fetchStatus: 'paused', refetch })).toBe(true);
    expect(notLoaded({ isError: false, fetchStatus: 'fetching', refetch })).toBe(false);
    expect(notLoaded({ data: [], isError: true, refetch })).toBe(false);
    expect(notLoaded({ data: null, isError: false, refetch })).toBe(false);
  });

  it('"Try again" asks only for what is missing', async () => {
    const [here, missing] = [vi.fn(), vi.fn()];
    render(<LoadError what="your goals" reads={[{ data: [], refetch: here }, { isError: true, refetch: missing }]} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(missing).toHaveBeenCalledTimes(1));
    expect(here).not.toHaveBeenCalled();
  });
});
