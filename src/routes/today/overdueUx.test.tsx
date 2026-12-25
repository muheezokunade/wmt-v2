import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as ticks from '../../lib/ticks';
import * as overdue from '../../lib/overdue';
import { missItemsKey, type MissItem } from '../../lib/missed';
import { overdueKey, type OverdueItem } from '../../lib/overdue';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// OVERDUE-UX (#27, 19 Dec): Muheez's tick was refused on production and nothing on Today said what was
// overdue or where to fix it. Today now reads what blocks the tick from the server, by the same rule.
vi.mock('../../lib/ticks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/ticks')>();
  return { ...real, flushTicks: vi.fn().mockResolvedValue({ sent: 0, refused: [], offline: true }) };
});
vi.mock('../../lib/overdue', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/overdue')>();
  return { ...real, fetchOverdue: vi.fn().mockResolvedValue([]) };
});

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.clearAllMocks());

const today: MyDay = {
  day: '2027-03-10', now: '2027-03-10T12:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [
    { id: 't1', title: 'Pray Fajr on time', anchor: 'at_time', at_time: '05:20', must: true, goal_id: 'g1', pillar: 'faith', done: true },
    { id: 't2', title: "Read 2 pages of Qur'an", anchor: 'after_fajr', at_time: null, must: false, goal_id: 'g1', pillar: 'faith', done: false },
  ],
  result: null, yesterday: null, stats: { coins: 46, xp: 2860, streak: 12, best_streak: 20 }, week: { on_track: 3, closed: 3 },
  family: null, has_goals: true, plan_month: null,
};
const note: OverdueItem = {
  id: 'i1', kind: 'reflection_note', day: '2027-03-09', due_at: '2027-03-10T08:00:00Z', status: 'open',
  submitted_via: null, note: null, amount_kobo: null, member_first_name: null, after_trial: null,
};

function open(owed?: OverdueItem[]) {
  const view = renderApp('/today');
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), today);
  if (owed) view.queryClient.setQueryData(overdueKey(TEST_SPACE.id, TEST_USER.id), owed);
  return view;
}

describe('OVERDUE-UX: Today says what is overdue and where to fix it', () => {
  it('the card names the item and its due time, with the way back first, and ticking is paused', async () => {
    open([note]);
    const alert = await screen.findByRole('region', { name: 'Ticking is paused' });
    expect(within(alert).getByText("Your voice note for Tue 9 Mar, due 9:00am Wed 10 Mar. Ticking is paused until it's done.")).toBeTruthy();
    expect(within(alert).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Record voice note', '/today/item/i1'], ['See what happened', '/today/missed/2027-03-09']]);
    expect(screen.queryByRole('button', { name: 'Later' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: /Read 2 pages/ }).getAttribute('aria-disabled')).toBe('true');
  });

  it('Muheez’s case: the item can’t be read from miss_items, but the server names it anyway', async () => {
    const view = open([note]);
    view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), []);
    expect(await screen.findByText(/^Your voice note for Tue 9 Mar/)).toBeTruthy();
  });

  it('the card follows the server, not its own reading: nothing blocks, nothing is paused', async () => {
    const view = open([]);
    // An item that looks overdue on the phone, but the server doesn't block on it (a pardon is being decided, say).
    const item: MissItem = {
      id: 'i9', space_id: TEST_SPACE.id, owner_id: TEST_USER.id, member_id: TEST_USER.id, day: '2027-03-09', kind: 'reflection_note',
      due_at: '2027-03-10T08:00:00Z', min_seconds: 300, amount_kobo: null, status: 'open', note: null, submitted_at: null,
      member: { first_name: 'Amina', gender: 'sister' },
    };
    view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), [item]);
    expect(await screen.findByRole('button', { name: /^\d+ done/, description: /^Pray Fajr on time/ })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Ticking is paused' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: /Read 2 pages/ }).hasAttribute('aria-disabled')).toBe(false);
  });

  it('the fee while payments are switched off: says so plainly, and no button that does nothing', async () => {
    open([{ ...note, id: 's1', kind: 'membership_fee', day: '2027-03-06', due_at: '2027-03-06T10:00:00Z', amount_kobo: 500000, after_trial: false }]);
    const alert = await screen.findByRole('region', { name: 'Ticking is paused' });
    expect(within(alert).getByText(/^Membership fee: your grace ended on Sat 6 Mar\. .*payments aren't switched on in the app yet/)).toBeTruthy();
    expect(within(alert).queryAllByRole('link')).toEqual([]);
    expect(within(alert).queryAllByRole('button')).toEqual([]);
    expect(screen.getByText(/paused until your membership is renewed/, { selector: 'span' })).toBeTruthy();
  });

  it('a refused tick: the notice names what refused it', async () => {
    const user = userEvent.setup();
    open([]);
    vi.mocked(overdue.fetchOverdue).mockResolvedValue([note]);
    vi.mocked(ticks.flushTicks).mockImplementation(async () => {
      const queued = JSON.parse(window.localStorage.getItem('wmt.pending-ticks.v1') ?? '[]') as ticks.PendingTick[];
      window.localStorage.removeItem('wmt.pending-ticks.v1');
      return { sent: 0, refused: queued.map((tick) => ({ tick, reason: 'ticking_blocked' })), offline: false };
    });
    await user.click(await screen.findByRole('checkbox', { name: /Read 2 pages/ }));
    await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' }));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(await screen.findByText("A tick is waiting. Do your voice note for Tue 9 Mar before ticking closes, and it will count.")).toBeTruthy();
    expect(overdue.fetchOverdue).toHaveBeenCalledWith(TEST_SPACE.id);
    // And the card the server named comes up with it.
    expect(await screen.findByRole('region', { name: 'Ticking is paused' })).toBeTruthy();
  });
});
