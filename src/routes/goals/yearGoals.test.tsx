import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawShareCard } from '../../lib/drawShareCard';
import { goalProgressKey, goalsKey, monthStart, type Goal } from '../../lib/goals';
import * as cards from '../../lib/shareCards';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/drawShareCard', () => ({ drawShareCard: vi.fn(() => Promise.resolve(new Blob(['png'], { type: 'image/png' }))) }));
vi.mock('../../lib/shareCards', async (original) => ({ ...(await original<typeof cards>()), saveYearGoals: vi.fn() }));
Object.assign(URL, { createObjectURL: () => 'blob:card', revokeObjectURL: () => undefined });
const save = vi.mocked(cards.saveYearGoals);
// In braces: Vitest calls whatever beforeEach returns as a clean-up.
beforeEach(() => { save.mockReset().mockResolvedValue(undefined); });
afterEach(() => { cleanup(); vi.mocked(drawShareCard).mockClear(); });

const ON: cards.MyShareCards = { on: true, worship_hidden: false };
const year = cards.planningYear(new Date());
const month = monthStart(new Date());
function open(path: string, mine: cards.MyShareCards, goals: cards.YearGoal[] = []) {
  const view = renderApp(path);
  view.queryClient.setQueryData(cards.shareCardsKey(TEST_SPACE.id, TEST_USER.id), mine);
  view.queryClient.setQueryData(cards.yearGoalsKey(TEST_SPACE.id, TEST_USER.id, year), goals);
  return view;
}
const goal = (id: string, title: string, pillar: Goal['pillar'], target: number, unit: string): Goal =>
  ({ id, month, pillar, title, why: null, target_value: target, target_unit: unit, position: 0, dropped_from: null, actions: [] });

describe('goals for the year (CARD-02)', () => {
  it('design 2: with the cards off, she can still write, see and change her goals, with no share button', async () => {
    const user = userEvent.setup();
    const OFF: cards.MyShareCards = { on: false, worship_hidden: false };
    const view = open('/goals/year', OFF);
    expect(screen.queryByText(/Your year goals come from Goal-Setting Night/)).toBeNull();
    await user.click(await screen.findByRole('button', { name: `Write my ${year} goals` }));
    await user.type(screen.getByRole('textbox', { name: 'Goal 1' }), 'Run a 10k');
    await user.click(screen.getByRole('button', { name: 'Save my goals' }));
    expect(save).toHaveBeenCalledWith(TEST_SPACE.id, year, [{ title: 'Run a 10k', pillar: 'faith' }]);
    view.queryClient.setQueryData(cards.yearGoalsKey(TEST_SPACE.id, TEST_USER.id, year), [{ title: 'Run a 10k', pillar: 'health' }]);
    expect(await screen.findByText('Run a 10k')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change them' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Share my/ })).toBeNull();
  });

  it('N-39: names Goal-Setting Night until it has ended, and never after', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    for (const [at, shown] of [['2026-12-30T20:29:00Z', true], ['2026-12-30T20:31:00Z', false]] as const) {
      vi.setSystemTime(new Date(at));
      const { queryClient } = renderApp('/goals/year');
      queryClient.setQueryData(cards.shareCardsKey(TEST_SPACE.id, TEST_USER.id), { on: false, worship_hidden: false });
      queryClient.setQueryData(cards.yearGoalsKey(TEST_SPACE.id, TEST_USER.id, 2027), []);
      await screen.findByRole('button', { name: 'Write my 2027 goals' });
      expect(await screen.findByRole('heading', { name: 'My 2027 goals' })).toBeTruthy();
      expect(screen.queryByRole('link', { name: 'Goal-Setting Night, Wed 30 Dec' }) !== null).toBe(shown);
      cleanup();
    }
    vi.useRealTimers();
  });

  it('plans next year from December', () => {
    expect([new Date(2026, 10, 30), new Date(2026, 11, 1), new Date(2027, 0, 1)].map(cards.planningYear)).toEqual([2026, 2027, 2027]);
  });

  it('writes up to five goals, saves them trimmed and without the empty ones, then shares them', async () => {
    const user = userEvent.setup();
    open('/goals/year', ON);
    expect(screen.queryByRole('button', { name: `About Your ${year} goals` })).toBeNull();
    await user.click(await screen.findByRole('button', { name: `Write my ${year} goals` }));
    // WHATS-THIS (Dec-35): while writing them, what they are and who sees them.
    await user.click(screen.getByRole('button', { name: `About Your ${year} goals` }));
    expect(screen.getByRole('dialog', { name: `Your ${year} goals` }).textContent).toMatch(/aren't scored and don't change Today\. Only you see them, unless you share their card\./);
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    await user.type(screen.getByRole('textbox', { name: 'Goal 1' }), '  Finish the Qur’an twice ');
    for (let i = 0; i < 4; i += 1) await user.click(screen.getByRole('button', { name: 'Add another goal' }));
    expect(screen.queryByRole('button', { name: 'Add another goal' })).toBeNull();
    await user.type(screen.getByRole('textbox', { name: 'Goal 3' }), 'Launch my business');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Goal 3: which part of your life' }), 'work');
    await user.click(screen.getByRole('button', { name: 'Save my goals' }));
    const goals = [{ title: 'Finish the Qur’an twice', pillar: 'faith' }, { title: 'Launch my business', pillar: 'work' }];
    expect(save).toHaveBeenCalledWith(TEST_SPACE.id, year, goals);
    await user.click(await screen.findByRole('button', { name: `Share my ${year} goals` }));
    await waitFor(() => expect(drawShareCard).toHaveBeenCalledWith(expect.objectContaining({ label: `MY ${year} GOALS`, visual: { kind: 'goals', goals } }), expect.anything()));
  });

  it('keeps what was typed when saving fails, and won’t save a goal of one or two letters', async () => {
    const user = userEvent.setup();
    save.mockRejectedValue(new Error('offline'));
    open('/goals/year', ON, [{ title: 'Learn data analysis', pillar: 'learning' }]);
    await user.click(await screen.findByRole('button', { name: 'Change them' }));
    const first = screen.getByRole('textbox', { name: 'Goal 1' });
    await user.clear(first);
    await user.type(first, 'Go');
    expect(screen.getByText('A goal needs at least 3 letters.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save my goals' })).toHaveProperty('disabled', true);
    await user.type(first, ' outside');
    await user.click(screen.getByRole('button', { name: 'Save my goals' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/couldn't save/);
    expect(first).toHaveProperty('value', 'Go outside');
  });
});

describe('a goal reached in full (CARD-02)', () => {
  const goals = [goal('g1', 'Read 60 pages', 'faith', 60, 'pages'), goal('g2', 'Walk', 'health', 20, 'walks'), goal('g3', 'Pray all five on time', 'faith', 150, 'prayers on time'), goal('g4', 'Write', 'work', 10, 'pages')];
  const at = (mine: cards.MyShareCards) => {
    const view = open('/goals', mine);
    view.queryClient.setQueryData(goalsKey(TEST_SPACE.id, TEST_USER.id, month), goals);
    view.queryClient.setQueryData(goalProgressKey(TEST_SPACE.id, TEST_USER.id, month), new Map([['g1', 60], ['g2', 20], ['g3', 150], ['g4', 9]]));
  };
  const offered = () => screen.queryAllByRole('button', { name: /^Share “/ }).map((b) => b.getAttribute('aria-label'));

  it('offers the goals at 100%, and never one about prayer', async () => {
    at(ON);
    expect(await screen.findByText('Read 60 pages')).toBeTruthy();
    expect(offered()).toEqual(['Share “Read 60 pages”', 'Share “Walk”']);
    await userEvent.click(screen.getByRole('button', { name: 'Share “Walk”' }));
    await waitFor(() => expect(drawShareCard).toHaveBeenCalledWith(expect.objectContaining({ label: 'GOAL ACHIEVED · HEALTH', value: '20', unit: '/20' }), expect.anything()));
    expect(vi.mocked(drawShareCard).mock.calls[0]![0].stats).toContainEqual({ value: '3 of 4', label: 'goals done' });
  });
  it('leaves out Faith goals for a member who doesn’t want worship cards', async () => {
    at({ on: true, worship_hidden: true });
    expect(await screen.findByText('Walk')).toBeTruthy();
    expect(offered()).toEqual(['Share “Walk”']);
  });
  it('offers nothing while the cards are off', async () => {
    at({ on: false, worship_hidden: false });
    expect(await screen.findByText('Walk')).toBeTruthy();
    expect(offered()).toEqual([]);
  });
  it('knows a goal about prayer by its title or what it counts', () => {
    const is = (title: string, target_unit?: string) => cards.aboutPrayer({ title, ...(target_unit ? { target_unit } : {}) });
    expect([is('Pray Fajr on time'), is('Salah on time'), is('Tahajjud twice a week'), is('Stay steady', 'prayers'), is('Witr every night'), is('TARAWEEH')]).toEqual(Array(6).fill(true));
    expect([is('Read 60 pages', 'pages'), is('Give sadaqah weekly'), is('Finish the Qur’an twice'), is('Praise my children more'), is('Visit Isha’s family')]).toEqual([false, false, false, false, true]);
  });
});
