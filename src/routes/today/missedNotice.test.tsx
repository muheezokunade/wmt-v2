// B-02 (UX audit, 22 Dec): "You missed yesterday. Record your voice note by 9:00am." sat under the whole list. A notice
// with a deadline goes right under the header, and Today waits a moment for it so the list doesn't jump.
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as missed from '../../lib/missed';
import type { MissItem } from '../../lib/missed';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/ticks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/ticks')>();
  return { ...real, flushTicks: vi.fn().mockResolvedValue({ sent: 0, refused: [], offline: true }) };
});
vi.mock('../../lib/overdue', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/overdue')>();
  return { ...real, fetchOverdue: vi.fn().mockResolvedValue([]) };
});

const day = (missedYesterday = true): MyDay => ({
  day: '2027-03-10', now: '2027-03-10T07:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [{ id: 't1', title: 'Read 2 pages', anchor: 'any_time', at_time: null, must: false, goal_id: 'g1', pillar: 'faith', done: false }],
  result: null, yesterday: missedYesterday ? { status: 'missed', pct: 40 } : { status: 'met', pct: 90 },
  stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
  family: { id: 'f1', name: 'Falah', members: [{ user_id: TEST_USER.id, first_name: 'Amina', me: true, buddy: false, pct: 50 }, { user_id: 'b1', first_name: 'Aisha', me: false, buddy: true, pct: 75 }] },
  has_goals: true, plan_month: null,
});
const mine: MissItem = {
  id: 'n1', space_id: TEST_SPACE.id, owner_id: TEST_USER.id, member_id: TEST_USER.id, day: '2027-03-09', kind: 'reflection_note',
  due_at: '2099-03-10T08:00:00Z', min_seconds: 300, amount_kobo: null, status: 'open', note: null, submitted_at: null,
  member: { first_name: 'Amina', gender: 'sister' },
};
const forBuddy: MissItem = { ...mine, id: 'n2', member_id: 'b1', kind: 'buddy_note', due_at: '2099-03-10T07:00:00Z', member: { first_name: 'Aisha', gender: 'sister' } };

function today(items: MissItem[] | undefined, missedYesterday = true) {
  const view = renderApp('/today');
  if (items) view.queryClient.setQueryData(missed.missItemsKey(TEST_SPACE.id, TEST_USER.id), items);
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), day(missedYesterday));
  return view;
}
const isBefore = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('B-02: the missed-day notice', () => {
  afterEach(() => window.localStorage.clear());

  it('comes before the day and the list, with its button', async () => {
    today([mine]);
    const words = await screen.findByText(/^You missed yesterday\. Record your voice note by /);
    expect(isBefore(words, screen.getByRole('region', { name: /^Your day from/ }))).toBe(true);
    expect(isBefore(words, screen.getByRole('button', { name: /Today's actions/ }))).toBe(true);
    expect(screen.getByRole('link', { name: 'Record voice note' }).getAttribute('href')).toBe('/today/item/n1');
  });

  it('can still be put off for the day', async () => {
    today([mine]);
    await screen.findByText(/^You missed yesterday/);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByText(/^You missed yesterday/)).toBeNull();
  });

  it('is not hidden by a buddy note due first: "Your buddy" already says that one', async () => {
    today([forBuddy, mine]);
    expect(await screen.findByText(/^You missed yesterday/)).toBeTruthy();
    expect(screen.getByText(/^Aisha missed yesterday\. Send a voice note by /)).toBeTruthy();
  });

  it('other next steps stay under the list', async () => {
    today([forBuddy]);
    const step = await screen.findByRole('region', { name: 'Next step' });
    expect(isBefore(screen.getByRole('button', { name: /Today's actions/ }), step)).toBe(true);
  });

  /** The read of what she owes is on its way and doesn't answer. */
  function slow(missedYesterday: boolean) {
    const view = renderApp('/today');
    void view.queryClient.fetchQuery({ queryKey: missed.missItemsKey(TEST_SPACE.id, TEST_USER.id), queryFn: () => new Promise<MissItem[]>(() => undefined) });
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), day(missedYesterday));
  }
  const list = () => screen.queryByRole('button', { name: /Today's actions/ });

  it('waits for the notice before the list shows, but not for long', async () => {
    slow(true);
    await act(() => new Promise((done) => { setTimeout(done, 700); }));
    expect(screen.getByRole('heading', { name: 'Today' })).toBeTruthy();
    expect(list()).toBeNull();
    await waitFor(() => expect(list()).toBeTruthy(), { timeout: 2_500 });
  });

  it("doesn't wait when yesterday wasn't missed", async () => {
    slow(false);
    await waitFor(() => expect(list()).toBeTruthy(), { timeout: 700 });
  });
});
