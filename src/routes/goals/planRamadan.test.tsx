// COACH-RAMADAN: "Plan April" after Ramadan: the plan that ended is shown with nothing to choose, and isn't in what is confirmed.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as goals from '../../lib/goals';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

const ended = vi.hoisted(() => ({ ids: new Set<string>() }));
vi.mock('../../lib/ramadanPlans', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/ramadanPlans')>()), useEndedPlans: () => ended.ids }));
vi.mock('../../lib/goals', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/goals')>()), confirmMonthPlan: vi.fn(async () => ({})) }));

const MAR = '2027-03-01', APR = '2027-04-01';
const goal = (id: string, title: string): goals.Goal => ({ id, month: MAR, pillar: 'faith', title, why: '', target_value: 8, target_unit: 'days', position: 0, dropped_from: null,
  actions: [{ id: `${id}-t`, title: `${title} daily`, schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false }] });
function visit(list: goals.Goal[]) {
  const view = renderApp('/goals/plan', { spaces: [TEST_SPACE] });
  for (const [month, all] of [[MAR, list], [APR, []]] as const) {
    view.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, month), all);
    view.queryClient.setQueryData(goals.goalProgressKey(TEST_SPACE.id, TEST_USER.id, month), new Map<string, number>());
  }
  vi.spyOn(view.queryClient, 'invalidateQueries').mockResolvedValue(undefined);
  return view;
}
beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2027, 2, 31, 13, 0)); });
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); ended.ids = new Set(); });

it('says that it ended, offers no choice for it, and confirms only the rest', async () => {
  ended.ids = new Set(['moon']);
  const view = visit([goal('walk', 'Walk'), goal('moon', 'A steady Ramadan')]);
  expect(await screen.findByText('It ended with Ramadan.')).toBeTruthy();
  expect(screen.getAllByRole('radiogroup').map((r) => r.getAttribute('aria-label'))).toEqual(['Walk: keep, change or drop']);
  expect(screen.getByText('1 kept · 0 to change · 0 dropped')).toBeTruthy();
  await userEvent.setup().click(screen.getByRole('button', { name: /confirm/i }));
  const sheet = screen.queryByRole('dialog');
  if (sheet) await userEvent.setup().click(within(sheet).getAllByRole('button')[0]!);
  await waitFor(() => expect(goals.confirmMonthPlan).toHaveBeenCalledWith(TEST_SPACE.id, APR, [{ goal_id: 'walk', decision: 'keep' }]));
  view.unmount();
});

it('nothing ended, or it couldn’t be read: the page is as it was', async () => {
  const view = visit([goal('walk', 'Walk'), goal('read', 'Read')]);
  expect(await screen.findAllByRole('radiogroup')).toHaveLength(2);
  expect(screen.queryByText('It ended with Ramadan.')).toBeNull();
  view.unmount();
});
