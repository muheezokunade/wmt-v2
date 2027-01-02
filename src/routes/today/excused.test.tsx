// EXCUSED-2 (Muheez's decisions, #27, 20 Dec): excused days on her account, with an end date, and the
// actions she marks set aside on those days. Brothers never see any of it.
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as excused from '../../lib/excused';
import { FIRST_PRAYERS_LINE, myDayKey, type MyDay } from '../../lib/today';
import { profileKey } from '../../lib/you';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/ticks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/ticks')>();
  return { ...real, flushTicks: vi.fn().mockResolvedValue({ sent: 0, refused: [], offline: true }) };
});
vi.mock('../../lib/overdue', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/overdue')>();
  return { ...real, fetchOverdue: vi.fn().mockResolvedValue([]) };
});
vi.mock('../../lib/excused', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/excused')>();
  return { ...real, startExcused: vi.fn().mockResolvedValue(undefined), endExcused: vi.fn().mockResolvedValue(undefined) };
});
beforeEach(() => window.localStorage.clear());
afterEach(() => vi.clearAllMocks());

const prayer = (id: string, title: string, builtin: 'fajr' | 'asr', anchor: 'after_fajr' | 'after_asr') =>
  ({ id, title, anchor, at_time: null, must: false, goal_id: null, pillar: 'faith' as const, done: false, builtin });
const day = (over: Partial<MyDay> = {}): MyDay => ({
  day: '2027-03-10', now: '2027-03-10T12:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [
    { id: 't3', title: 'Walk 6,000 steps', anchor: 'evening', at_time: null, must: false, goal_id: 'g2', pillar: 'health', done: false },
    prayer('p1', 'Fajr', 'fajr', 'after_fajr'), prayer('p4', 'Asr', 'asr', 'after_asr'),
  ],
  result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
  family: null, has_goals: true, plan_month: null, ...over,
});
const onExcused = (): Partial<MyDay> => ({
  excused: { ends_on: '2027-03-13' },
  set_aside: [{ id: 'x1', title: 'Read from the Mushaf', anchor: 'after_fajr', at_time: null, must: true, goal_id: 'g1', pillar: 'faith' }],
});

function open(data: MyDay, gender: 'sister' | 'brother' = 'sister') {
  const view = renderApp('/today');
  view.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Amina', gender, time_zone: 'Africa/Lagos' });
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), data);
  return view;
}

describe('EXCUSED-2 on Today', () => {
  it('EXCUSED-2-UI-1: during her period: until when, End now, Remember Allaah, and her marked actions set aside', async () => {
    open(day(onExcused()));
    expect(await screen.findByText('Until Sat 13 Mar · your streak is safe')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'End now' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /^Remember Allaah, Asr time/ })).toBeTruthy();
    const aside = screen.getByRole('region', { name: 'Paused while you’re excused' });
    expect(within(aside).getByText('Read from the Mushaf')).toBeTruthy();
    expect(within(aside).getByText('These don’t count today. They come back when your excused days end.')).toBeTruthy();
    expect(within(aside).queryAllByRole('checkbox')).toEqual([]);
    expect(screen.getByRole('checkbox', { name: /Walk 6,000 steps/ })).toBeTruthy();
  });

  it('EXCUSED-2-UI-2: Start asks when she expects to be back: 7 days by default, at most 15', async () => {
    const user = userEvent.setup();
    open(day());
    await user.click(await screen.findByRole('button', { name: 'Start excused days' }));
    const sheet = screen.getByRole('dialog', { name: 'When do you expect to be back?' });
    const date = within(sheet).getByLabelText('Back on') as HTMLInputElement;
    expect(within(sheet).getByRole('button', { name: 'About Back on' })).toBeTruthy();
    expect([date.value, date.min, date.max]).toEqual(['2027-03-17', '2027-03-11', '2027-03-25']);
    await user.click(within(sheet).getByRole('button', { name: 'Start excused days' }));
    expect(excused.startExcused).toHaveBeenCalledWith('2027-03-17');
  });

  it('PAUSE-PRAYERS-UI-4: with every action paused, the prayers are paused too, and she can still start her excused days', async () => {
    const paused = (t: MyDay['tasks'][number]) => ({ id: t.id, title: t.title, anchor: t.anchor, at_time: t.at_time, must: t.must,
      goal_id: t.goal_id, pillar: t.pillar, builtin: t.builtin, why: 'paused' as const });
    const all = day();
    open({ ...all, tasks: [], set_aside: [...all.tasks.filter((t) => t.builtin), ...all.tasks.filter((t) => !t.builtin)].map(paused) });
    const aside = await screen.findByRole('region', { name: 'Paused today' });
    expect(within(aside).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Fajr', 'Asr', 'Walk 6,000 steps']);
    expect(within(aside).queryAllByRole('checkbox')).toEqual([]);
    expect(screen.getByRole('button', { name: 'Start excused days' })).toBeTruthy();
  });

  it('FIRST-PRAYERS-UI-1: the first day the prayers count, one quiet line above the list; not on other days', async () => {
    const view = open(day({ prayers_first: true }), 'brother');
    expect(await screen.findByText(FIRST_PRAYERS_LINE)).toBeTruthy();
    view.unmount();
    open(day(), 'brother');
    await screen.findByRole('checkbox', { name: /Walk 6,000 steps/ });
    expect(screen.queryByText(FIRST_PRAYERS_LINE)).toBeNull();
  });

  it('GOAL-STEPS: an action that waits for another has one quiet line, only when there is one', async () => {
    const view = open(day({ up_next: { id: 'n1', title: 'Build the prototype', day: '2027-01-08' } }), 'brother');
    expect((await screen.findByText('Build the prototype')).parentElement!.textContent).toBe('Up next: Build the prototype, Fri 8 Jan');
    view.unmount();
    open(day(), 'brother');
    await screen.findByRole('checkbox', { name: /Walk 6,000 steps/ });
    expect(screen.queryByText(/Up next/)).toBeNull();
  });

  it('EXCUSED-2-UI-3: End now ends it', async () => {
    const user = userEvent.setup();
    open(day(onExcused()));
    await user.click(await screen.findByRole('button', { name: 'End now' }));
    expect(excused.endExcused).toHaveBeenCalledTimes(1);
  });

  it('EXCUSED-2-UI-4: the old phone switch moves to her account once: a 7-day period, and the phone forgets it', async () => {
    window.localStorage.setItem('wmt.excused-days', '1');
    open(day());
    await vi.waitFor(() => expect(excused.startExcused).toHaveBeenCalledWith('2027-03-17'));
    expect(window.localStorage.getItem('wmt.excused-days')).toBeNull();
  });

  it('EXCUSED-2-UI-5: brothers never see any of it', async () => {
    open(day(), 'brother');
    expect(await screen.findByRole('checkbox', { name: /Asr/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start excused days' })).toBeNull();
    expect(screen.queryByText(/Excused days/)).toBeNull();
  });
});
