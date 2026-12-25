// KEEP-GOAL (Reviewer, #27, 23 Dec): a goal half written on Add or Edit goal is still there after leaving the page.
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { forgetGoalDrafts } from '../../lib/goalDrafts';
import * as goals from '../../lib/goals';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/goals', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/goals')>()), saveGoal: vi.fn(), dropGoal: vi.fn() }));

const FEB = '2027-02-01';
const GOAL: goals.Goal = {
  id: 'goal-1', month: FEB, pillar: 'faith', title: 'Pray all five on time', why: '', target_value: 150, target_unit: 'prayers', position: 0, dropped_from: null,
  actions: [{ id: 't1', title: 'Pray Fajr on time', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: true }],
};
const KEPT = 'We kept what you’d started.';
let latest: ReturnType<typeof renderApp>;
let leave = () => undefined as void;
/** Opens the page as someone coming back to it, on the same phone. */
function visit(path: string, { goal = GOAL, space = TEST_SPACE }: { goal?: goals.Goal; space?: typeof TEST_SPACE } = {}) {
  leave();
  const view = renderApp(path, { spaces: [space] });
  view.queryClient.setQueryData(goals.goalsKey(space.id, TEST_USER.id, FEB), [goal]);
  latest = view;
  leave = () => { view.unmount(); leave = () => undefined; };
  return userEvent.setup();
}
const title = async () => (await screen.findByLabelText<HTMLTextAreaElement>('What do you want to achieve?'));

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 1, 1, 9, 0)); // the window is open, so February's goal can change
});
afterEach(() => { leave = () => undefined; vi.useRealTimers(); vi.clearAllMocks(); });

it('a new goal is still there, says so in one line, and Start again empties it', async () => {
  let user = visit('/goals/new');
  await user.type(await title(), 'Finish Juz Amma');
  // GOAL-TIME: the target is set in its own sheet.
  await user.click(screen.getByRole('button', { name: /^Target this month/ }));
  await user.type(screen.getByLabelText('Target number'), '30');
  await user.type(screen.getByLabelText('What are you counting?'), 'surahs');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
  await user.type(screen.getByLabelText('Action'), 'Memorise 3 ayat');
  expect(screen.queryByText(KEPT)).toBeNull();

  user = visit('/goals/new');
  expect((await title()).value).toBe('Finish Juz Amma');
  expect(screen.getByRole('button', { name: /^Target this month30 surahs/ })).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Action').value).toBe('Memorise 3 ayat');
  await user.click(within(screen.getByText(KEPT).parentElement!).getByRole('button', { name: 'Start again' }));
  expect((await title()).value).toBe('');
  expect(screen.queryByText(KEPT)).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));

  visit('/goals/new');
  expect((await title()).value).toBe('');
  expect(screen.queryByText(KEPT)).toBeNull();
});

it('only looking, or only touching the pillar, keeps nothing', async () => {
  const user = visit('/goals/new');
  await user.click(await screen.findByRole('radio', { name: 'Health' }));
  visit('/goals/goal-1/edit');
  await title();
  expect(window.localStorage.getItem('wmt.goal-drafts.v1')).toBeNull();
});

it('saving it lets it go; a save that fails keeps it', async () => {
  let user = visit('/goals/new');
  await user.type(await title(), 'Walk every day');
  // GOAL-TIME: the target is set in its own sheet.
  await user.click(screen.getByRole('button', { name: /^Target this month/ }));
  await user.type(screen.getByLabelText('Target number'), '30');
  await user.type(screen.getByLabelText('What are you counting?'), 'walks');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
  await user.type(screen.getByLabelText('Action'), 'Walk 20 minutes');
  vi.mocked(goals.saveGoal).mockRejectedValueOnce(new goals.GoalError('network'));
  await user.click(screen.getByRole('button', { name: 'Save goal' }));
  expect(await screen.findByText('No connection. Check your internet and try again.')).toBeTruthy();

  user = visit('/goals/new');
  expect((await title()).value).toBe('Walk every day');
  vi.mocked(goals.saveGoal).mockResolvedValueOnce('g9');
  await user.click(screen.getByRole('button', { name: 'Save goal' }));
  await waitFor(() => expect(screen.queryByLabelText('What do you want to achieve?')).toBeNull());
  // OWN-IDS: it's the same goal, even after the app was closed, so what did reach us isn't saved twice.
  const [first, second] = vi.mocked(goals.saveGoal).mock.calls.map((call) => call[1].new_id);
  expect(first).toMatch(/^[0-9a-f-]{36}$/);
  expect(second).toBe(first);
  visit('/goals/new');
  expect((await title()).value).toBe('');
});

// TRUE-WORDS (Reviewer, #830, 24 Dec): a fault on our side doesn't blame the goal, and what was typed stays.
it('a save that fails on our side says so, not that the goal was refused', async () => {
  const user = visit('/goals/new');
  await user.type(await title(), 'Walk every day');
  // GOAL-TIME: the target is set in its own sheet.
  await user.click(screen.getByRole('button', { name: /^Target this month/ }));
  await user.type(screen.getByLabelText('Target number'), '30');
  await user.type(screen.getByLabelText('What are you counting?'), 'walks');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
  await user.type(screen.getByLabelText('Action'), 'Walk 20 minutes');
  vi.mocked(goals.saveGoal).mockRejectedValueOnce(new goals.GoalError('server'));
  await user.click(screen.getByRole('button', { name: 'Save goal' }));
  expect(await screen.findByText("We couldn't save your goal just now. Everything you typed is still here. Try again.")).toBeTruthy();
  expect(screen.queryByText(/Something in the goal was refused/)).toBeNull();
  expect((await title()).value).toBe('Walk every day');
});

it('one that did reach us is not offered again: the page is empty for another', async () => {
  const user = visit('/goals/new');
  await user.type(await title(), 'Walk every day');
  // GOAL-TIME: the target is set in its own sheet.
  await user.click(screen.getByRole('button', { name: /^Target this month/ }));
  await user.type(screen.getByLabelText('Target number'), '30');
  await user.type(screen.getByLabelText('What are you counting?'), 'walks');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
  await user.type(screen.getByLabelText('Action'), 'Walk 20 minutes');
  vi.mocked(goals.saveGoal).mockRejectedValueOnce(new goals.GoalError('network'));
  await user.click(screen.getByRole('button', { name: 'Save goal' }));
  await screen.findByText('No connection. Check your internet and try again.');
  visit('/goals/new', { goal: { ...GOAL, id: vi.mocked(goals.saveGoal).mock.calls[0]![1].new_id!, title: 'Walk every day' } });
  await waitFor(() => expect(screen.getByLabelText<HTMLTextAreaElement>('What do you want to achieve?').value).toBe(''));
  expect(screen.queryByText(KEPT)).toBeNull();
});

it('begun on the 31st and finished on the 1st, it goes in the new month', async () => {
  vi.setSystemTime(new Date(2027, 0, 31, 23, 50));
  let user = visit('/goals/new');
  await user.type(await title(), 'Read daily');
  vi.setSystemTime(new Date(2027, 1, 1, 0, 10));
  user = visit('/goals/new');
  expect((await title()).value).toBe('Read daily');
  // GOAL-TIME: the target is set in its own sheet.
  await user.click(screen.getByRole('button', { name: /^Target this month/ }));
  await user.type(screen.getByLabelText('Target number'), '28');
  await user.type(screen.getByLabelText('What are you counting?'), 'pages');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
  await user.type(screen.getByLabelText('Action'), 'Read a page');
  await user.click(screen.getByRole('button', { name: 'Save goal' }));
  await waitFor(() => expect(goals.saveGoal).toHaveBeenCalled());
  expect(vi.mocked(goals.saveGoal).mock.calls[0]![1].month).toBe(FEB);
});

it('an example and an empty page each keep their own, and so does each group', async () => {
  const user = visit('/goals/new');
  await user.type(await title(), 'Mine');
  visit(`/goals/new?month=${FEB}&template=walk`);
  expect((await title()).value).toBe(goals.GOAL_TEMPLATES.find((t) => t.key === 'walk')!.title);
  expect(screen.queryByText(KEPT)).toBeNull();
  visit('/goals/new', { space: { ...TEST_SPACE, id: 'another-group' } });
  expect((await title()).value).toBe('');
  visit('/goals/new');
  expect((await title()).value).toBe('Mine');
});

it('Edit goal keeps its changes too, until the goal itself has changed since', async () => {
  let user = visit('/goals/goal-1/edit');
  await user.type(await title(), ' in the masjid');
  user = visit('/goals/goal-1/edit');
  expect((await title()).value).toBe('Pray all five on time in the masjid');
  expect(screen.getByText(KEPT)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Start again' }));
  expect((await title()).value).toBe(GOAL.title);

  await user.type(await title(), ' again');
  visit('/goals/goal-1/edit', { goal: { ...GOAL, title: 'Changed on my laptop' } });
  expect((await title()).value).toBe('Changed on my laptop');
  expect(screen.queryByText(KEPT)).toBeNull();
});

it('a goal changed on another phone while this page was only open isn’t kept as theirs', async () => {
  visit('/goals/goal-1/edit');
  await title();
  act(() => { latest.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, FEB), [{ ...GOAL, title: 'Changed on my laptop' }]); });
  await waitFor(() => expect(window.localStorage.getItem('wmt.goal-drafts.v1')).toBeNull());
  visit('/goals/goal-1/edit', { goal: { ...GOAL, title: 'Changed on my laptop' } });
  expect((await title()).value).toBe('Changed on my laptop');
});

it('signing out clears theirs and nobody else’s', async () => {
  const user = visit('/goals/new');
  await user.type(await title(), 'Mine');
  const all = JSON.parse(window.localStorage.getItem('wmt.goal-drafts.v1')!) as Record<string, unknown>;
  window.localStorage.setItem('wmt.goal-drafts.v1', JSON.stringify({ ...all, 'someone-else|s|new': Object.values(all)[0] }));
  forgetGoalDrafts(TEST_USER.id);
  expect(Object.keys(JSON.parse(window.localStorage.getItem('wmt.goal-drafts.v1')!) as object)).toEqual(['someone-else|s|new']);
});

it('nonsense in the phone’s storage opens an empty page', async () => {
  window.localStorage.setItem('wmt.goal-drafts.v1', '{"x":');
  visit('/goals/new');
  expect((await title()).value).toBe('');
});
