// GOAL-SIM 3 on the real pages: the month review, the simulator and Your Future Self. Made-up goals only.
import { act, cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '../../lib/simulator/change';
import type { SimLines } from '../../lib/simulator/lines';

const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), channel: vi.fn(), auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } }));
vi.mock('../../lib/supabase', async (original) => ({ ...await original<object>(), isSupabaseConfigured: false, supabase: () => db }));

beforeEach(() => {
  window.localStorage.clear();
  window.scrollTo = vi.fn();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-03-30T09:00:00Z'));
  // Only the history answers. Everything else a page reads stays unanswered, as before it has loaded.
  const waits = new Promise<never>(() => undefined);
  db.rpc.mockImplementation((name: string) => (name === 'keep_goal_snapshots' ? Promise.resolve({ data: 0, error: null }) : waits));
  const answer = (table: string): unknown => new Proxy({}, { get: (_, k) => (k === 'then' ? (done: (v: unknown) => void) => { if (table === 'goal_snapshots') done({ data: [], error: null }); } : () => answer(table)) });
  db.from.mockImplementation(answer);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllEnvs(); vi.resetModules(); vi.clearAllMocks(); });

/** The real routes with the switches as given. `lines`: by the day and month they're worked out for. */
async function visit(path: string, on: [string, string, string], more: { lines?: Record<string, SimLines>; kept?: Record<string, Snapshot[]>; cards?: { on: boolean; worship_hidden: boolean } } = {}) {
  vi.stubEnv('VITE_GOAL_SIMULATOR', on[0]); vi.stubEnv('VITE_GOAL_SIMULATOR_2', on[1]); vi.stubEnv('VITE_GOAL_SIMULATOR_3', on[2]);
  vi.resetModules();
  const goals = await import('../../lib/goals');
  const { goalSimKey } = await import('../../lib/goalSimRecord');
  const { snapshotsKey } = await import('../../lib/goalSnapshots');
  const { monthRecapKey, firstDayKey } = await import('../../lib/monthReview');
  const { profileKey } = await import('../../lib/you');
  const { shareCardsKey } = await import('../../lib/shareCards');
  const app = await import('../../test/renderApp');
  const { sampleFutureGoals, sampleFutureLines } = await import('../dev/goalSimSamples');
  const [space, user] = [app.TEST_SPACE.id, app.TEST_USER.id];
  const view = app.renderApp(path);
  await act(async () => {
    const qc = view.queryClient;
    qc.setQueryData(profileKey(user), { id: user, first_name: 'Test', gender: 'brother', time_zone: 'Africa/Lagos', created_at: '2026-03-02T09:00:00Z' });
    qc.setQueryData(shareCardsKey(space, user), more.cards ?? { on: true, worship_hidden: false });
    for (const month of ['2027-02-01', '2027-03-01']) {
      qc.setQueryData(goals.goalsKey(space, user, month), sampleFutureGoals(month));
      qc.setQueryData(goals.goalProgressKey(space, user, month), new Map());
      qc.setQueryData(firstDayKey(space, user), '2026-03-02');
      qc.setQueryData(monthRecapKey(space, user, month), { month, ready: true, days_on_track: 22, days_counted: 28, perfect_days: 4, goals: [{ id: 'f3', title: 'Read more books', pillar: 'learning', target: 240, unit: 'pages', progress: 200, pct: 83, hit: true }], review: null });
    }
    for (const [day, found] of Object.entries(more.lines ?? { '2027-03-30': sampleFutureLines('2027-03-30', false) })) qc.setQueryData(goalSimKey(space, user, day), found);
    for (const [month, rows] of Object.entries(more.kept ?? {})) qc.setQueryData(snapshotsKey(space, user, month), rows);
  });
  return { view, sampleFutureLines };
}
const ON: [string, string, string] = ['true', 'true', 'true'];
const sent = () => db.rpc.mock.calls.filter(([name]) => name === 'keep_goal_snapshots').map(([, args]) => (args as { p_rows: Array<{ goal: string; until: string }> }).p_rows);
const read = () => db.from.mock.calls.filter(([table]) => table === 'goal_snapshots').length;
const books = (day: string): Snapshot => ({ goal: 'f3', day, until: '2027-12-31', recorded: 1700, from: '2027-01-01', projected: 2432, activity: 'general', unit: 'pages', basis: 'own', rate: 0.8, perWeek: 70, each: 10, series: ['fs3'], engine: 1 });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });

describe('the month review', () => {
  it('says where each goal was heading and is heading now, last on the page; nothing of the page tracker or the reading it asks about', async () => {
    await visit('/goals/review/2027-03-01', ON, { kept: { '2027-03-01': [books('2027-03-02')] } });
    const part = await screen.findByRole('region', { name: 'Where you’re heading' }, { timeout: 4000 });
    const rows = within(part).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toHaveLength(5);
    expect(rows[2]).toMatch(/^Read more booksAt the start of March you were heading for about 16 books by the end of the year\.Now it’s about 1\d books\./);
    expect(rows[0]).toBe('Memorise Juz AmmaWe’ll compare from next month.');
    expect(part.textContent).not.toMatch(/Qur’an/);
    expect(screen.getByRole('button', { name: 'Share my month' }).compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sent()).toHaveLength(1);
  });

  it('a month that has ended is worked out as of its last day, and never kept', async () => {
    const { sampleFutureLines } = await visit('/goals', ON);
    cleanup(); vi.clearAllMocks();
    await visit('/goals/review/2027-02-01', ON, { lines: { '2027-02-28': sampleFutureLines('2027-02-28', false) }, kept: { '2027-02-01': [books('2027-02-02')] } });
    const part = await screen.findByRole('region', { name: 'Where you’re heading' }, { timeout: 4000 });
    expect(part.textContent).toContain('At the start of February you were heading for');
    await settle();
    expect(sent()).toEqual([]);
  });

  it('a month that has ended with nothing kept says nothing, and doesn’t read their record', async () => {
    const { view } = await visit('/goals/review/2027-02-01', ON, { lines: {}, kept: { '2027-02-01': [] } });
    expect(await screen.findByText('Share my month')).toBeTruthy();
    await settle();
    expect(screen.queryByText('Where you’re heading')).toBeNull();
    expect(view.queryClient.getQueryCache().getAll().filter((q) => q.queryKey[0] === 'goal-sim-lines' && q.state.fetchStatus !== 'idle')).toEqual([]);
  });
});

describe('the simulator and Your Future Self', () => {
  it.each(['/goals/simulate?goal=f3', '/goals/future'])('%s keeps where each goal is heading, once, to the year’s end', async (path) => {
    await visit(path, ON);
    await vi.waitFor(() => expect(sent()).toHaveLength(1), { timeout: 4000 });
    await settle();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]!.map((r) => r.goal)).toEqual(['f1', 'f2', 'f3', 'f4', 'f5']);
    expect(new Set(sent()[0]!.map((r) => r.until))).toEqual(new Set(['2027-12-31']));
  });

  it('Your Future Self offers a card of what’s counted, with faith, money and health unticked', async () => {
    const user = userEvent.setup();
    await visit('/goals/future', ON);
    await user.click(await screen.findByRole('switch', { name: 'Count Learn to sew' }));
    await user.click(await screen.findByRole('button', { name: 'Share where I’m heading' }, { timeout: 4000 }));
    const list = (screen.getAllByRole('checkbox') as HTMLInputElement[]).map((b) => [b.closest('label')!.querySelector('span')!.firstChild!.textContent, b.checked]);
    expect(list).toEqual([['My Qur’an reading', false], ['Memorise Juz Amma', false], ['Walk after Asr', false], ['Read more books', true], ['Save for the house', false]]);
  });

  it('no card for someone whose share cards are off', async () => {
    await visit('/goals/future', ON, { cards: { on: false, worship_hidden: false } });
    await vi.waitFor(() => expect(sent()).toHaveLength(1), { timeout: 4000 });
    expect(screen.queryByRole('button', { name: 'Share where I’m heading' })).toBeNull();
  });
});

describe.each([['the third off', ['true', 'true', '']], ['the second off', ['true', '', 'true']], ['the first off', ['', 'true', 'true']], ['all off', ['', '', '']]])('%s', (_, on) => {
  it.each(['/goals/review/2027-03-01', '/goals/simulate?goal=f3', '/goals/future'])('%s: nothing shown, read or kept', async (path) => {
    await visit(path, on as [string, string, string], { kept: { '2027-03-01': [books('2027-03-02')] } });
    await settle();
    expect(screen.queryByText('Where you’re heading')).toBeNull();
    expect(screen.queryByText('Share where I’m heading')).toBeNull();
    expect(sent()).toEqual([]);
    expect(read()).toBe(0);
  });
});
