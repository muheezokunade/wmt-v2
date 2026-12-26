// PLAN-KEEPS (UX Auditor, #27, 23 Dec): what someone chose on Plan the month is still chosen after "Add a new goal", and a
// confirmed plan opens again as it was confirmed. With the auditor's Mediums 7, 8 and 9.
import { onlineManager } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetGoalDrafts, keepGoalDraft, keptGoalEdit } from '../../lib/goalDrafts';
import * as goals from '../../lib/goals';
import { keepPlan, keptPlan } from '../../lib/planDraft';
import * as requests from '../../lib/actionRequests';
import { myDayKey } from '../../lib/today';
import { addActionOnPage } from '../../test/goalPage';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/goals', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/goals')>()), saveGoal: vi.fn(), confirmMonthPlan: vi.fn() }));
vi.mock('../../lib/slowReads', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/slowReads')>()), SLOW_AFTER_MS: 400 })); // 8 seconds in the app
vi.mock('../../lib/actionRequests', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/actionRequests')>()), requestActionChange: vi.fn().mockResolvedValue('r1') }));

const DEC = '2026-12-01', JAN = '2027-01-01', FEB = '2027-02-01';
const goal = (id: string, title: string, month = JAN, kept_from: string | null = null): goals.Goal => ({
  id, month, pillar: 'faith', title, why: '', target_value: 30, target_unit: 'days', position: 0, dropped_from: null, kept_from,
  actions: [{ id: `${id}-t`, series_id: `${id}-s`, title: `${title} daily`, schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false, amount: 1, target: null }],
});
const WALK = goal('walk', 'Walk'), READ = goal('read', 'Read'), SLEEP = goal('sleep', 'Sleep');
const KEPT_WALK = goal('walk-feb', 'Walk', FEB, 'walk');

let leave = () => undefined as void;
function visit(path: string, byMonth: Record<string, goals.Goal[]>, { space = TEST_SPACE, day }: { space?: typeof TEST_SPACE; day?: object } = {}) {
  leave();
  const view = renderApp(path, { spaces: [space] });
  for (const [month, list] of Object.entries(byMonth)) {
    view.queryClient.setQueryData(goals.goalsKey(space.id, TEST_USER.id, month), list);
    view.queryClient.setQueryData(goals.goalProgressKey(space.id, TEST_USER.id, month), new Map<string, number>());
  }
  if (day) view.queryClient.setQueryData(myDayKey(space.id, TEST_USER.id), day);
  vi.spyOn(view.queryClient, 'invalidateQueries').mockResolvedValue(undefined); // no server here to read again from
  leave = () => { view.unmount(); leave = () => undefined; };
  return userEvent.setup();
}
const choiceOf = (title: string) => within(screen.getByRole('radiogroup', { name: new RegExp(`^${title}:`) })).getAllByRole<HTMLInputElement>('radio').find((r) => r.checked)?.parentElement?.textContent;
const pick = async (user: ReturnType<typeof userEvent.setup>, title: string, what: string) =>
  user.click(within(await screen.findByRole('radiogroup', { name: new RegExp(`^${title}:`) })).getByRole('radio', { name: what }));

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 31, 13, 0)); // 31 January, 1pm: February's window is open
});
afterEach(() => { leave(); vi.useRealTimers(); vi.clearAllMocks(); });

describe('Plan the month keeps what they chose', () => {
  const months = { [JAN]: [WALK, READ, SLEEP], [FEB]: [] };

  it('adding a goal on the way comes back to the plan, with every choice as it was', async () => {
    const user = visit('/goals/plan', months);
    vi.mocked(goals.saveGoal).mockResolvedValue('new');
    await pick(user, 'Walk', 'Drop');
    await pick(user, 'Read', 'Change');
    await user.click(screen.getByRole('button', { name: /Add a new goal/ }));
    await user.click(screen.getByRole('link', { name: /Sleep earlier/ }));
    await user.click(await screen.findByRole('button', { name: 'Save goal' }));
    expect(await screen.findByRole('heading', { name: 'Plan February' })).toBeTruthy();
    expect(await screen.findByText('1 kept · 1 to change · 1 dropped')).toBeTruthy();
    expect([choiceOf('Walk'), choiceOf('Read'), choiceOf('Sleep')]).toEqual(['Drop', 'Change', 'Keep']);
  });

  it('Back from the new goal does too, and so does opening the app again', async () => {
    let user = visit('/goals/plan', months);
    await pick(user, 'Walk', 'Drop');
    await user.click(screen.getByRole('button', { name: /Add a new goal/ }));
    await user.click(screen.getByRole('link', { name: 'Write my own' }));
    await screen.findByRole('heading', { name: 'New goal' }); // Plan the month has a Back of its own
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('2 kept · 0 to change · 1 dropped')).toBeTruthy();
    user = visit('/goals/plan', months);
    expect(await screen.findByText('2 kept · 0 to change · 1 dropped')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Confirm February plan' }));
    await waitFor(() => expect(goals.confirmMonthPlan).toHaveBeenCalledWith(TEST_SPACE.id, FEB, [
      { goal_id: 'walk', decision: 'drop' }, { goal_id: 'read', decision: 'keep' }, { goal_id: 'sleep', decision: 'keep' }]));
  });

  it('a new goal opened from Goals still goes back to Goals', async () => {
    const user = visit(`/goals/new?month=${FEB}`, months);
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Goals' })).toBeTruthy();
  });

  it('is theirs alone: not in another group, not for the next month, and gone when they sign out', async () => {
    const user = visit('/goals/plan', months);
    await pick(user, 'Walk', 'Drop');
    visit('/goals/plan', months, { space: { ...TEST_SPACE, id: 'other-group' } });
    expect(await screen.findByText('3 kept · 0 to change · 0 dropped')).toBeTruthy();
    expect(keptPlan(TEST_USER.id, TEST_SPACE.id, FEB).choice).toEqual({ walk: 'drop' });
    expect(keptPlan(TEST_USER.id, TEST_SPACE.id, '2027-03-01').choice).toEqual({});
    forgetGoalDrafts(TEST_USER.id);
    expect(keptPlan(TEST_USER.id, TEST_SPACE.id, FEB).choice).toEqual({});
  });
});

describe('a plan already made', () => {
  it('opens again as it was confirmed, and Goals says so', async () => {
    const months = { [JAN]: [WALK, READ], [FEB]: [KEPT_WALK] };
    visit('/goals/plan', months, { day: { plan_month: null, plan_carried: false } });
    expect(await screen.findByText('1 kept · 0 to change · 1 dropped')).toBeTruthy();
    expect([choiceOf('Walk'), choiceOf('Read')]).toEqual(['Keep', 'Drop']);
    visit('/goals', months);
    expect(await screen.findByRole('link', { name: 'See my February plan' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Plan February' })).toBeNull();
  });

  it('with every goal dropped there is nothing in the new month, and it still counts as made', async () => {
    const months = { [JAN]: [WALK, READ], [FEB]: [] };
    const user = visit('/goals/plan', months);
    vi.mocked(goals.confirmMonthPlan).mockResolvedValue({});
    await pick(user, 'Walk', 'Drop');
    await pick(user, 'Read', 'Drop');
    await user.click(screen.getByRole('button', { name: 'Confirm February plan' }));
    expect(await screen.findByRole('link', { name: 'See my February plan' })).toBeTruthy();
    visit('/goals/plan', months);
    expect(await screen.findByText('0 kept · 0 to change · 2 dropped')).toBeTruthy();
  });

  it('copies the job made at noon are not a plan: a goal it hasn’t copied yet still starts on Keep', async () => {
    visit('/goals/plan', { [JAN]: [WALK, READ], [FEB]: [KEPT_WALK] }, { day: { plan_month: FEB, plan_carried: true } });
    expect(await screen.findByText('2 kept · 0 to change · 0 dropped')).toBeTruthy();
  });

  it('until the plan is confirmed or carried on, Goals still offers it, even with a goal of their own in the new month', async () => {
    visit('/goals', { [JAN]: [WALK], [FEB]: [goal('own', 'Swim', FEB)] });
    expect(await screen.findByRole('link', { name: 'Plan February' })).toBeTruthy();
  });
});

describe('what a confirmed plan shows is read afresh first', () => {
  const chooser = () => screen.queryByRole('radiogroup', { name: /^Walk:/ });

  it('an old copy of the new month, still being read again, can’t show a kept goal as dropped', async () => {
    keepPlan(TEST_USER.id, TEST_SPACE.id, { month: FEB, choice: {}, confirmed: true });
    leave();
    const { queryClient, unmount } = renderApp('/goals', { spaces: [TEST_SPACE] });
    leave = () => { unmount(); leave = () => undefined; };
    queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, JAN), [WALK]);
    queryClient.setQueryData(goals.goalProgressKey(TEST_SPACE.id, TEST_USER.id, JAN), new Map<string, number>());
    const february = goals.goalsKey(TEST_SPACE.id, TEST_USER.id, FEB);
    queryClient.setQueryData(february, []);
    let answer: (list: goals.Goal[]) => void = () => undefined;
    void queryClient.fetchQuery({ queryKey: february, staleTime: 0, queryFn: () => new Promise<goals.Goal[]>((done) => { answer = done; }) });
    await userEvent.setup().click(await screen.findByRole('link', { name: 'See my February plan' }));
    await screen.findByRole('heading', { name: 'Your January goals' });
    expect(chooser()).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Confirm February plan' }).disabled).toBe(true);
    answer([KEPT_WALK]);
    await waitFor(() => expect(choiceOf('Walk')).toBe('Keep'));
  });

  it('on another phone, a day that can’t be read never puts a dropped goal back on Keep', async () => {
    visit('/goals/plan', { [JAN]: [WALK, READ], [FEB]: [KEPT_WALK] }); // nothing here answers my_day
    await screen.findByRole('heading', { name: 'Your January goals' });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(chooser()).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Confirm February plan' }).disabled).toBe(true);
  });
});

describe('no internet, with the goals already on the phone', () => {
  afterEach(() => onlineManager.setOnline(true));
  const old = { updatedAt: new Date(2027, 0, 31, 12, 0).getTime() };
  function opened(feb: goals.Goal[]) {
    leave();
    const { queryClient, unmount } = renderApp('/goals', { spaces: [TEST_SPACE] });
    leave = () => { unmount(); leave = () => undefined; };
    queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, JAN), [WALK]);
    queryClient.setQueryData(goals.goalProgressKey(TEST_SPACE.id, TEST_USER.id, JAN), new Map<string, number>());
    const february = goals.goalsKey(TEST_SPACE.id, TEST_USER.id, FEB);
    queryClient.setQueryData(february, feb, old);
    onlineManager.setOnline(false);
    return { queryClient, february };
  }
  const says = async () => {
    await screen.findByText('Walk');
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Confirm February plan' }).disabled).toBe(true);
  };

  it('the new month waiting to be read again says so', async () => {
    const { queryClient, february } = opened([]);
    void queryClient.fetchQuery({ queryKey: february, staleTime: 0, queryFn: () => Promise.resolve([]) }).catch(() => undefined);
    await userEvent.setup().click(await screen.findByRole('link', { name: 'Plan February' }));
    await says();
  });

  it('a read that hangs says so after the usual wait, not never', async () => {
    const { queryClient, february } = opened([]);
    onlineManager.setOnline(true);
    void queryClient.fetchQuery({ queryKey: february, staleTime: 0, queryFn: () => new Promise<goals.Goal[]>(() => undefined) }).catch(() => undefined);
    await userEvent.setup().click(await screen.findByRole('link', { name: 'Plan February' }));
    await screen.findByText('Walk');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    await says();
  });

  it('the day waiting to be read says so too', async () => {
    opened([KEPT_WALK]);
    await userEvent.setup().click(await screen.findByRole('link', { name: 'See my February plan' }));
    await says();
  });
});

describe('Goals on the 1st with none yet (Medium 9)', () => {
  beforeEach(() => vi.setSystemTime(new Date(2027, 0, 1, 9, 0)));

  it('offers last month’s only when there were some', async () => {
    visit('/goals', { [JAN]: [], [DEC]: [goal('old', 'Walk', DEC)] });
    expect(await screen.findByText(/You can still bring last month's goals into January/)).toBeTruthy();
    visit('/goals', { [JAN]: [], [DEC]: [] });
    expect(await screen.findByText('Your month starts with one goal.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Plan January' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Add a goal' })).toBeTruthy();
  });

  it('and a plan with nothing to keep has no Confirm', async () => {
    visit('/goals/plan', { [JAN]: [], [DEC]: [] });
    expect(await screen.findByText('No goals in December. Start January with a new one.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Confirm/ })).toBeNull();
  });
});

it('Medium 7: a problem stops being red as soon as it’s put right, and the others stay', async () => {
  const user = visit('/goals/new', { [FEB]: [] });
  // GOAL-TIME: a number that can't be used is kept when she goes back from the action's page, and Save brings it back.
  await user.click(await screen.findByRole('button', { name: 'Add an action' }));
  await user.type(screen.getByLabelText('What will you do?'), 'Walk to work');
  await user.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.change(screen.getByLabelText('One tick counts as'), { target: { value: '2000000' } });
  await user.click(screen.getByRole('button', { name: 'Back to the goal' }));
  await user.click(screen.getByRole('button', { name: 'Save goal' }));
  const tick = 'One tick counts as: a whole number, up to 1,000,000.', name = 'Say what you want to achieve.';
  expect(await screen.findByText(tick)).toBeTruthy();
  // Said in the list by Save and beside the goal's field, which comes first.
  expect(screen.getAllByText(name)).toHaveLength(2);
  await user.type(screen.getByLabelText('What do you want to achieve?'), 'Walk');
  expect(screen.queryByText(name)).toBeNull();
  expect(screen.getByText(tick)).toBeTruthy();
  // Its target put right too, Save opens the action on the number, and putting it right takes the line away.
  await user.click(screen.getByRole('button', { name: /^Target this month/ }));
  await user.type(screen.getByLabelText('Target number'), '30');
  await user.type(screen.getByLabelText('What are you counting?'), 'walks');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
  await user.click(screen.getByRole('button', { name: 'Save goal' }));
  expect(await screen.findByText('Up to 1,000,000')).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('One tick counts as')));
  fireEvent.change(screen.getByLabelText('One tick counts as'), { target: { value: '2' } });
  await waitFor(() => expect(screen.queryByText('Up to 1,000,000')).toBeNull());
  await user.click(screen.getByRole('button', { name: 'Save this action' }));
  expect(screen.queryByText(tick)).toBeNull();
});

it('a goal with no action says so, and an action with a name takes that away', async () => {
  const user = visit('/goals/new', { [FEB]: [] });
  await user.click(await screen.findByRole('button', { name: 'Save goal' }));
  const said = () => [...document.querySelectorAll('[data-save-bar] li')].map((li) => li.textContent);
  expect(said()).toEqual(['Say what you want to achieve.', 'Give it a target you can count, like 150 prayers on time.', 'Add at least one daily action.']);
  await user.click(screen.getByRole('button', { name: 'Add an action' }));
  await user.type(screen.getByLabelText('What will you do?'), 'W');
  await user.click(screen.getByRole('button', { name: 'Add this action' }));
  // One letter isn't a name: the page says so and stays.
  expect(screen.getByRole('alert').textContent).toBe("Write what you'll do, or pick an idea.");
  expect(screen.getByLabelText('What will you do?').getAttribute('aria-invalid')).toBe('true');
  await user.type(screen.getByLabelText('What will you do?'), 'alk');
  expect(screen.queryByRole('alert')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Add this action' }));
  expect(said()).toEqual(['Say what you want to achieve.', 'Give it a target you can count, like 150 prayers on time.']);
});

it('the same action twice is said on its page, and goes as soon as it changes', async () => {
  const user = visit('/goals/new', { [FEB]: [] });
  await user.type(await screen.findByLabelText('What do you want to achieve?'), 'Walk more');
  // GOAL-TIME: the target is set in its own sheet.
  await user.click(screen.getByRole('button', { name: /^Target this month/ }));
  await user.type(screen.getByLabelText('Target number'), '30');
  await user.type(screen.getByLabelText('What are you counting?'), 'days');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
  await addActionOnPage(user, 'Walk');
  await addActionOnPage(user, 'Walk');
  expect(screen.getByRole('alert').textContent).toBe('That action is already on this goal.');
  expect(screen.getByLabelText('What will you do?').getAttribute('aria-invalid')).toBe('true');
  await user.type(screen.getByLabelText('What will you do?'), ' home');
  expect(screen.queryByRole('alert')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Add this action' }));
  vi.mocked(goals.saveGoal).mockResolvedValue('g1');
  await user.click(screen.getByRole('button', { name: 'Save goal' }));
  await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledOnce());
  expect(vi.mocked(goals.saveGoal).mock.calls[0]![1].actions.map((a) => a.title)).toEqual(['Walk', 'Walk home']);
});

it('Medium 8: the photo for a change request opens from its own button, is named, and can be taken off', async () => {
  vi.setSystemTime(new Date(2027, 0, 15, 10, 0));
  const user = visit(`/goals/walk/change/walk-t?month=${JAN}`, { [JAN]: [WALK] });
  const box = await screen.findByLabelText<HTMLInputElement>('Add a photo (optional)');
  expect(box.closest('label')?.textContent).toBe('Add a photo');
  await user.upload(box, new File(['x'], 'rota.jpg', { type: 'image/jpeg' }));
  expect(screen.getByText('rota.jpg').getAttribute('role')).toBe('status');
  await user.click(screen.getByRole('button', { name: 'Remove' }));
  expect(screen.queryByText('rota.jpg')).toBeNull();
  await user.upload(screen.getByLabelText('Add a photo (optional)'), new File(['x'], 'letter.jpg', { type: 'image/jpeg' }));
  await user.click(screen.getByRole('radio', { name: 'Delete it' }));
  await user.type(screen.getByLabelText('Why?'), 'My new shift starts at 6am on weekdays.');
  await user.click(screen.getByRole('button', { name: 'Send request' }));
  await waitFor(() => expect(requests.requestActionChange).toHaveBeenCalled());
  expect(vi.mocked(requests.requestActionChange).mock.calls[0]![0].photo?.name).toBe('letter.jpg');
});

it('an edit kept before this update is still there after it', () => {
  const old = { ...WALK };
  delete old.kept_from;
  keepGoalDraft('k', { ...old, title: 'Walk more' }, old);
  expect(keptGoalEdit('k', WALK)?.title).toBe('Walk more');
});
