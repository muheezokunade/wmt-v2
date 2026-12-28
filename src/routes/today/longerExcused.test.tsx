// LONGER-EXCUSED (Reviewer, #830 27 Dec c665): on a sister's Today, the longer choice only when its number is set, Extend
// while they run, the last day's line, and putting the end back once. Made-up member.
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as excused from '../../lib/excused';
import { excusedOptionsKey, type ExcusedOptions } from '../../lib/excused';
import { myDayKey, type MyDay } from '../../lib/today';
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
  return {
    ...real,
    startExcused: vi.fn().mockResolvedValue(undefined), endExcused: vi.fn().mockResolvedValue(undefined),
    extendExcused: vi.fn().mockResolvedValue(undefined), reopenExcused: vi.fn().mockResolvedValue(undefined),
    declineReopenExcused: vi.fn().mockResolvedValue(undefined),
  };
});
beforeEach(() => window.localStorage.clear());
afterEach(() => vi.clearAllMocks());

const day = (over: Partial<MyDay> = {}): MyDay => ({
  day: '2027-03-10', now: '2027-03-10T12:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [{ id: 't3', title: 'Walk 6,000 steps', anchor: 'evening', at_time: null, must: false, goal_id: 'g2', pillar: 'health', done: false }],
  result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
  family: null, has_goals: true, plan_month: null, ...over,
});
function open(data: MyDay, options: ExcusedOptions) {
  const view = renderApp('/today');
  view.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos' });
  view.queryClient.setQueryData(excusedOptionsKey(TEST_USER.id), options);
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), data);
  return view;
}
const none: ExcusedOptions = { longest: null, current: null, reopen: null };

describe('LONGER-EXCUSED on Today', () => {
  it('with no number set: no longer choice and no number but 15, exactly as before', async () => {
    const user = userEvent.setup();
    open(day(), none);
    await user.click(await screen.findByRole('button', { name: 'Start excused days' }));
    expect(screen.queryByText('How long')).toBeNull();
    expect(screen.queryByText(/giving birth/)).toBeNull();
    expect((screen.getByLabelText('Back on') as HTMLInputElement).max).toBe('2027-03-25');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Start excused days' }));
    expect(excused.startExcused).toHaveBeenCalledWith('2027-03-17');
  });

  it('on a database without it (null): as before', async () => {
    const user = userEvent.setup();
    open(day(), null);
    await user.click(await screen.findByRole('button', { name: 'Start excused days' }));
    expect(screen.queryByText('How long')).toBeNull();
  });

  it('with the number set (40 here): the longer choice, and its calendar goes to 40 days', async () => {
    const user = userEvent.setup();
    open(day(), { ...none, longest: 40 });
    await user.click(await screen.findByRole('button', { name: 'Start excused days' }));
    expect(screen.getByText('How long')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'After giving birth, up to 40 days' }));
    const back = screen.getByLabelText('Back on') as HTMLInputElement;
    expect(back.max).toBe('2027-04-19');
    expect(back.value).toBe('2027-04-19');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Start excused days' }));
    expect(excused.startExcused).toHaveBeenCalledWith('2027-04-19', true);
  });

  it("while they run: Extend, up to the period's latest day, without ending them", async () => {
    const user = userEvent.setup();
    open(day({ excused: { ends_on: '2027-03-13' } }), { ...none, current: { starts_on: '2027-03-08', ends_on: '2027-03-13', long: false, latest: '2027-03-23' } });
    await user.click(await screen.findByRole('button', { name: 'Extend' }));
    expect(screen.getByRole('dialog', { name: 'Until when?' })).toBeTruthy();
    const back = screen.getByLabelText('Back on') as HTMLInputElement;
    expect([back.min, back.max, back.value]).toEqual(['2027-03-14', '2027-03-23', '2027-03-20']);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Extend' }));
    expect(excused.extendExcused).toHaveBeenCalledWith('2027-03-20');
    expect(excused.endExcused).not.toHaveBeenCalled();
  });

  it("no Extend once they can't go further", async () => {
    open(day({ excused: { ends_on: '2027-03-13' } }), { ...none, current: { starts_on: '2027-02-26', ends_on: '2027-03-13', long: false, latest: '2027-03-13' } });
    expect(await screen.findByText('Until Sat 13 Mar · your streak is safe')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Extend' })).toBeNull();
  });

  it('the last day: "Your excused days end tomorrow. Extend them or carry on.", and Carry on puts the usual row back', async () => {
    const user = userEvent.setup();
    open(day({ excused: { ends_on: '2027-03-11' } }), { ...none, current: { starts_on: '2027-03-01', ends_on: '2027-03-11', long: false, latest: '2027-03-16' } });
    expect(await screen.findByText('Your excused days end tomorrow. Extend them or carry on.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Extend' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Carry on' }));
    expect(screen.queryByText(/end tomorrow/)).toBeNull();
    expect(screen.getByText('Until Thu 11 Mar · your streak is safe')).toBeTruthy();
  });

  it("they ran out and she hadn't finished: put the end back, once", async () => {
    const user = userEvent.setup();
    open(day(), { ...none, reopen: { ended_on: '2027-03-08', latest: '2027-03-16' } });
    expect(await screen.findByText('They ended on Mon 8 Mar. Not finished?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Put them back' }));
    expect(screen.getByText('The days since they ended become excused days too, and close again. You can do this once.')).toBeTruthy();
    const back = screen.getByLabelText('Back on') as HTMLInputElement;
    expect([back.min, back.max, back.value]).toEqual(['2027-03-11', '2027-03-16', '2027-03-16']);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Put them back' }));
    expect(excused.reopenExcused).toHaveBeenCalledWith('2027-03-16');
  });

  // Reviewer 18:51, 3: from the short choice, Extend offers the longer one too, counted from the day they started.
  it('Extend from the short choice offers the longer one, counted from the start', async () => {
    const user = userEvent.setup();
    open(day({ excused: { ends_on: '2027-03-13' } }), { ...none, longest: 40, current: { starts_on: '2027-03-08', ends_on: '2027-03-13', long: false, latest: '2027-03-23' } });
    await user.click(await screen.findByRole('button', { name: 'Extend' }));
    expect(screen.getByText('How long')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'After giving birth, up to 40 days from Mon 8 Mar' }));
    const back = screen.getByLabelText('Back on') as HTMLInputElement;
    expect([back.min, back.max, back.value]).toEqual(['2027-03-14', '2027-04-17', '2027-04-17']);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Extend' }));
    expect(excused.extendExcused).toHaveBeenCalledWith('2027-04-17', true);
  });

  it('with the 15 days used up, Extend still shows, with the longer choice already chosen', async () => {
    const user = userEvent.setup();
    open(day({ excused: { ends_on: '2027-03-13' } }), { ...none, longest: 40, current: { starts_on: '2027-02-26', ends_on: '2027-03-13', long: false, latest: '2027-03-13' } });
    await user.click(await screen.findByRole('button', { name: 'Extend' }));
    expect((screen.getByRole('radio', { name: /Up to 15 days \(reached\)/ }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('radio', { name: /After giving birth/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Back on') as HTMLInputElement).value).toBe('2027-04-07');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Extend' }));
    expect(excused.extendExcused).toHaveBeenCalledWith('2027-04-07', true);
  });

  it('already on the longer one: Extend asks only for the day', async () => {
    const user = userEvent.setup();
    open(day({ excused: { ends_on: '2027-03-13' } }), { ...none, longest: 40, current: { starts_on: '2027-03-08', ends_on: '2027-03-13', long: true, latest: '2027-04-17' } });
    await user.click(await screen.findByRole('button', { name: 'Extend' }));
    expect(screen.queryByText('How long')).toBeNull();
  });

  // Reviewer 18:51, 4: one box with one button, in place of the start row; "They've finished" closes it for good.
  it('"put back" is one box with one button, and "They’ve finished" closes it', async () => {
    const user = userEvent.setup();
    open(day(), { ...none, reopen: { ended_on: '2027-03-08', latest: '2027-03-16' } });
    expect(await screen.findByText('They ended on Mon 8 Mar. Not finished?')).toBeTruthy();
    expect(screen.queryByText('Not praying these days?')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start excused days' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Put them back' })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'They’ve finished' }));
    expect(excused.declineReopenExcused).toHaveBeenCalledTimes(1);
    expect(excused.reopenExcused).not.toHaveBeenCalled();
  });

  // Reviewer 19:58: 15 days used and three days late, with the number set: put back with the longer choice.
  it('putting back after all 15 days offers the longer choice, already chosen', async () => {
    const user = userEvent.setup();
    open(day(), { ...none, longest: 40, reopen: { ended_on: '2027-03-07', latest: '2027-03-07', starts_on: '2027-02-20', long: false } });
    await user.click(await screen.findByRole('button', { name: 'Put them back' }));
    expect((screen.getByRole('radio', { name: /Up to 15 days \(reached\)/ }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('radio', { name: 'After giving birth, up to 40 days from Sat 20 Feb' }) as HTMLInputElement).checked).toBe(true);
    const back = screen.getByLabelText('Back on') as HTMLInputElement;
    expect([back.min, back.max, back.value]).toEqual(['2027-03-11', '2027-04-01', '2027-03-17']);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Put them back' }));
    expect(excused.reopenExcused).toHaveBeenCalledWith('2027-03-17', true);
  });
});
