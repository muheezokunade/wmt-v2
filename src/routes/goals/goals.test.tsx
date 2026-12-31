import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as goals from '../../lib/goals';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/goals', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/goals')>();
  return { ...real, saveGoal: vi.fn(), dropGoal: vi.fn(), confirmMonthPlan: vi.fn() };
});

vi.mock('../../lib/actionTime', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/actionTime')>();
  return { ...real, setActionTime: vi.fn().mockResolvedValue(undefined) };
});

const MID_MONTH = new Date(2027, 0, 15, 10, 0); // 15 Jan, 10:00: window closed
const LAST_DAY = new Date(2027, 0, 31, 13, 0); // 31 Jan, 13:00: February's window open

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MID_MONTH);
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const JAN = '2027-01-01';
const GOAL: goals.Goal = {
  id: 'goal-1',
  month: JAN,
  pillar: 'faith',
  title: 'Pray all five on time',
  why: 'Salah first',
  target_value: 150,
  target_unit: 'prayers on time',
  position: 0,
  dropped_from: null,
  actions: [
    { id: 't1', title: 'Pray Fajr on time', schedule: 'daily', days: null, anchor: 'at_time', at_time: '05:24', must: true },
    { id: 't2', title: "Read 2 pages of Qur'an", schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: false },
  ],
};

function withGoals(path: string, byMonth: Record<string, goals.Goal[]>) {
  const view = renderApp(path);
  for (const [month, list] of Object.entries(byMonth)) {
    view.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, month), list);
    view.queryClient.setQueryData(goals.goalProgressKey(TEST_SPACE.id, TEST_USER.id, month), new Map<string, number>());
  }
  return view;
}

describe('the month-end window (DEC-29)', () => {
  it('is open from noon on the last day to noon on the 1st, for the month that starts then', () => {
    expect(goals.goalWindow(new Date(2027, 0, 31, 11, 59)).open).toBe(false);
    expect(goals.goalWindow(new Date(2027, 0, 31, 12, 0))).toMatchObject({ open: true, month: '2027-02-01' });
    expect(goals.goalWindow(new Date(2027, 1, 1, 11, 59))).toMatchObject({ open: true, month: '2027-02-01' });
    expect(goals.goalWindow(new Date(2027, 1, 1, 12, 0))).toMatchObject({ open: false, month: '2027-03-01' });
  });

  it('changes on the last day start on the 1st; changes on the 1st start that day', () => {
    const feb = '2027-02-01';
    expect(goals.goalChange(LAST_DAY, feb, { id: 'g' })).toMatchObject({ allowed: true });
    expect(goals.isoDate(goals.goalChange(LAST_DAY, feb, { id: 'g' }).starts)).toBe(feb);
    expect(goals.isoDate(goals.goalChange(new Date(2027, 1, 1, 9), feb, { id: 'g' }).starts)).toBe(feb);
  });

  it('mid-month: changing an existing goal waits for the window; adding is always allowed, from the next day', () => {
    expect(goals.goalChange(MID_MONTH, JAN, { id: 'g' }).allowed).toBe(false);
    const add = goals.goalChange(MID_MONTH, JAN, undefined);
    expect(add.allowed).toBe(true);
    expect(goals.isoDate(add.starts)).toBe('2027-01-16');
    // Adding a goal for next month starts on its 1st.
    expect(goals.isoDate(goals.goalChange(MID_MONTH, '2027-02-01', undefined).starts)).toBe('2027-02-01');
  });

  it('says adding is always allowed, and when changing opens', () => {
    expect(goals.windowSentence(goals.goalWindow(MID_MONTH))).toBe(
      'You can change or drop goals between noon on Sun 31 Jan and noon on Mon 1 Feb. You can add a goal or an action any time.',
    );
    // On the month's last day there is no day left for a new action.
    expect(goals.windowSentence(goals.goalWindow(new Date(2027, 0, 31, 9)), false)).toContain('You can add a goal any time.');
  });
});

describe('goal helpers (D-01)', () => {
  it('words an action the way the canvas does', () => {
    expect(goals.actionWhen(GOAL.actions[0]!)).toBe('Daily · 5:24am');
    expect(goals.actionWhen(GOAL.actions[1]!)).toBe('Daily · after Fajr');
    expect(goals.actionWhen({ schedule: 'days', days: [1, 4], anchor: 'evening', at_time: null })).toBe('Mon, Thu · evening');
  });

  it('refuses vague goals before saving', () => {
    const vague = { month: JAN, pillar: 'work' as const, title: 'Be better', why: '', target_value: 0, target_unit: '', actions: [] };
    expect(goals.draftProblems(vague)).toEqual(['Give it a target you can count, like 150 prayers on time.', 'Add at least one daily action.']);
  });
});

describe('Goals tab (D-01)', () => {
  it("lists this month's goals and, mid-month, says when they can change", async () => {
    const user = userEvent.setup();
    withGoals('/goals', { [JAN]: [GOAL] });
    expect(await screen.findByText('1 goal this month')).toBeTruthy();
    expect(await screen.findByText('You can change or drop goals between noon on Sun 31 Jan and noon on Mon 1 Feb. You can add a goal or an action any time.')).toBeTruthy(); // finding 37
    expect(screen.queryByRole('link', { name: /^Plan / })).toBeNull();
    await user.click(screen.getByRole('button', { name: /Pray all five on time/ }));
    expect(screen.getByText('MUST')).toBeTruthy();
    // N-38: 16 days out there is nothing to look back on, so one quiet line. N-41: how much of the month has gone.
    expect(screen.getByText('Your January review opens Fri 29 Jan.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Review January' })).toBeNull();
    expect(screen.getByText(/of the way to this month.s targets/).textContent).toContain('48% of the month gone');
  });

  it('M-35: says what a goal is waiting for, whichever month it is for', () => {
    expect(goals.lockedLine(MID_MONTH, '2027-02-01')).toBe('You can change this goal from noon on Sun 31 Jan.');
    expect(goals.lockedLine(LAST_DAY, JAN)).toBe('This goal is set for January. Plan February to change it.');
    expect(goals.isoDate(goals.reviewOpens(new Date(2027, 1, 10)))).toBe('2027-02-26');
  });

  it('on the morning of the 1st, goals that carried on are there to see, not to plan', async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 9, 0));
    withGoals('/goals', { [JAN]: [GOAL] });
    expect((await screen.findByRole('link', { name: 'See my January plan' })).getAttribute('href')).toBe('/goals/plan');
  });

  it('offers Plan February from noon on the last day', async () => {
    vi.setSystemTime(LAST_DAY);
    withGoals('/goals', { [JAN]: [GOAL] });
    expect((await screen.findByRole('link', { name: 'Plan February' })).getAttribute('href')).toBe('/goals/plan');
  });

  it('TH-01: adds a goal for this month, and on the last day for the next, since a new goal starts the day after', async () => {
    withGoals('/goals', { [JAN]: [GOAL] });
    expect((await screen.findByRole('link', { name: '+ Add a goal for January' })).getAttribute('href')).toBe('/goals/new');
  });

  it('TH-01: on the last day of the month, "Add a goal" names next month and opens it', async () => {
    vi.setSystemTime(LAST_DAY);
    withGoals('/goals', { [JAN]: [GOAL] });
    expect((await screen.findByRole('link', { name: '+ Add a goal for February' })).getAttribute('href')).toBe('/goals/new?month=2027-02-01');
  });
});

describe('Add or edit a goal (D-01)', () => {
  it('a goal can be added mid-month, even when the month already has goals, and starts the next day', async () => {
    const user = userEvent.setup();
    vi.mocked(goals.saveGoal).mockResolvedValue('new-goal');
    withGoals('/goals/new', { [JAN]: [GOAL] });
    await user.click(await screen.findByRole('radio', { name: 'Health' }));
    await user.type(screen.getByLabelText('Your goal'), 'Walk every day');
    await user.type(screen.getByLabelText('Target number'), '30');
    await user.type(screen.getByLabelText('What are you counting?'), 'walks');
    await user.type(screen.getByLabelText('Action'), 'Walk 20 minutes');
    expect(screen.getByText('This goal starts tomorrow, Sat 16 Jan.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledTimes(1));
    expect(vi.mocked(goals.saveGoal).mock.calls[0]![1]).toMatchObject({ pillar: 'health', title: 'Walk every day', target_value: 30 });
  });

  it('on the last day of the month a new goal is for next month, wherever it was opened from: its actions start tomorrow', async () => {
    const user = userEvent.setup();
    vi.setSystemTime(LAST_DAY);
    vi.mocked(goals.saveGoal).mockResolvedValue('new-goal');
    withGoals('/goals/new', { [JAN]: [GOAL] });
    expect(await screen.findByText('For February')).toBeTruthy();
    await user.type(screen.getByLabelText('Your goal'), 'Walk every day');
    await user.type(screen.getByLabelText('Target number'), '28');
    await user.type(screen.getByLabelText('What are you counting?'), 'walks');
    await user.type(screen.getByLabelText('Action'), 'Walk 20 minutes');
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledTimes(1));
    expect(vi.mocked(goals.saveGoal).mock.calls[0]![1]).toMatchObject({ month: '2027-02-01', title: 'Walk every day' });
  });

  it('the last day is the member’s own, not the phone’s', () => {
    vi.setSystemTime(new Date('2027-01-31T02:00:00Z')); // 3am on the 31st in Lagos, 9pm on the 30th in Toronto
    expect(goals.newGoalMonth('Africa/Lagos')).toBe('2027-02-01');
    expect(goals.newGoalMonth('America/Toronto')).toBe(JAN);
  });

  it('explains the three terms a member may not know, and nothing else (Dec-35, N-07)', async () => {
    const user = userEvent.setup();
    withGoals('/goals/new', { [JAN]: [GOAL] });
    // UI audit finding 13: each explanation is an info button ("About <field>") that opens a sheet.
    expect(await screen.findAllByRole('button', { name: /^About / })).toHaveLength(1); // Target
    await user.click(screen.getByRole('button', { name: /^More options/ }));
    const buttons = screen.getAllByRole('button', { name: /^About / });
    expect(buttons).toHaveLength(3); // and Each tick counts as, This is a MUST
    expect(screen.queryByText(/your days are judged on your daily actions/)).toBeNull();
    await user.click(buttons[0]!);
    expect(within(screen.getByRole('dialog')).getByText(/your days are judged on your daily actions/)).toBeTruthy();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    // MUST is explained on its switch itself, not as a second row.
    expect(screen.queryByText('MUST', { selector: 'span' })).toBeNull();
    await user.click(buttons[2]!);
    expect(screen.getByText(/An action you can't skip\. It shows MUST beside it on Today\./).hidden).toBe(false);
    expect(screen.getByRole('switch', { name: /^This is a MUST/ })).toBeTruthy();
  });

  it('M-35: mid-month a goal reads as set, not as a form, and the first line says why and what still works', async () => {
    withGoals('/goals/goal-1/edit', { [JAN]: [GOAL] });
    // The window opens February's copy, so January's goal is never promised a change it won't get.
    expect(await screen.findByText('This goal is set for January. You can change it for February from noon on Sun 31 Jan. You can still add an action.')).toBeTruthy();
    for (const role of ['radio', 'textbox']) expect(screen.queryAllByRole(role)).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.getByText('150 prayers on time')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add an action' }).hasAttribute('disabled')).toBe(false);
    // GOAL-LOOK: Delete is in the ⋯ menu now.
    fireEvent.click(screen.getByRole('button', { name: 'Goal options' }));
    expect(within(screen.getByRole('dialog', { name: 'Goal options' })).getByRole('button', { name: 'Delete goal' }).hasAttribute('disabled')).toBe(true);
  });

  it('PLACE-ACTIONS: mid-month, with the goal locked, its action\'s time of day still changes at once, from today', async () => {
    const user = userEvent.setup();
    const { setActionTime } = await import('../../lib/actionTime');
    withGoals('/goals/goal-1/edit', { [JAN]: [GOAL] });
    const first = GOAL.actions[0]!;
    await user.click(await screen.findByRole('button', { name: `When do you usually do ${first.title}?` }));
    const sheet = screen.getByRole('dialog', { name: 'When do you usually do this?' });
    await user.click(within(sheet).getByRole('radio', { name: 'After Isha' }));
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(setActionTime).toHaveBeenCalledWith(first.id, 'after_isha', null);
    expect(await screen.findByText(/after Isha/)).toBeTruthy();
    expect(goals.saveGoal).not.toHaveBeenCalled();
  });

  it('on the 1st before noon, edits save and start that day', async () => {
    const user = userEvent.setup();
    vi.setSystemTime(new Date(2027, 1, 1, 9, 0));
    vi.mocked(goals.saveGoal).mockResolvedValue('goal-1');
    const feb = { ...GOAL, month: '2027-02-01' };
    withGoals('/goals/goal-1/edit', { '2027-02-01': [feb] });
    expect(await screen.findByText('Your changes start today, Mon 1 Feb.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalled());
    expect(vi.mocked(goals.saveGoal).mock.calls[0]![1].actions.map((a) => a.id)).toEqual(['t1', 't2']);
  });
});

describe('Plan the month (D-01, 07 C7)', () => {
  it("shows the month's real percentage, not a fixed 0%", async () => {
    vi.setSystemTime(LAST_DAY);
    const view = withGoals('/goals/plan', { [JAN]: [{ ...GOAL, target_value: 10 }], '2027-02-01': [] });
    view.queryClient.setQueryData(goals.goalProgressKey(TEST_SPACE.id, TEST_USER.id, JAN), new Map([[GOAL.id, 6]]));
    const hero = (await screen.findByText('JANUARY SO FAR')).parentElement!;
    await waitFor(() => expect(hero.textContent).toContain('60%'));
  });

  it('keeps by default, and confirms February during its window', async () => {
    const user = userEvent.setup();
    vi.setSystemTime(LAST_DAY);
    vi.mocked(goals.confirmMonthPlan).mockResolvedValue({ 'goal-1': 'goal-feb' });
    withGoals('/goals/plan', { [JAN]: [GOAL], '2027-02-01': [] });
    expect(await screen.findByRole('heading', { name: 'Plan February' })).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'Drop' }));
    await user.click(screen.getByRole('button', { name: 'Confirm February plan' }));
    await waitFor(() =>
      expect(goals.confirmMonthPlan).toHaveBeenCalledWith(TEST_SPACE.id, '2027-02-01', [{ goal_id: 'goal-1', decision: 'drop' }]),
    );
  });

  it('adds new goals from templates', async () => {
    const user = userEvent.setup();
    vi.setSystemTime(LAST_DAY);
    withGoals('/goals/plan', { [JAN]: [GOAL], '2027-02-01': [] });
    await user.click(await screen.findByRole('button', { name: /Add a new goal/ }));
    const walk = screen.getByRole('link', { name: /Walk every day/ });
    expect(walk.getAttribute('href')).toBe('/goals/new?month=2027-02-01&from=plan&template=walk');
    expect(screen.getByRole('link', { name: 'Write my own' })).toBeTruthy();
    await user.click(walk);
    expect(((await screen.findByLabelText('Your goal')) as HTMLInputElement).value).toBe('Walk every day');
    expect(screen.getByText('This goal starts tomorrow, Mon 1 Feb.')).toBeTruthy();
  });

  it('mid-month: Keep / Change / Drop wait for the window, but Add a new goal works', async () => {
    const user = userEvent.setup();
    withGoals('/goals/plan', { [JAN]: [GOAL], '2027-02-01': [] });
    expect(await screen.findByText('You can change your goals for February from noon on Sun 31 Jan. You can add a new goal now.')).toBeTruthy();
    // N-37: nothing grey to tap; the goals are listed with how far each one got.
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm February plan' })).toBeNull();
    expect(screen.getByText('Pray all five on time').parentElement!.textContent).toBe('Pray all five on time0%');
    await user.click(screen.getByRole('button', { name: /Add a new goal/ }));
    await user.click(screen.getByRole('link', { name: /Sleep earlier/ }));
    expect(((await screen.findByLabelText('Your goal')) as HTMLInputElement).value).toBe('Sleep earlier');
    expect(screen.getByRole('button', { name: 'Save goal' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByText('This goal starts on Mon 1 Feb.')).toBeTruthy();
  });
});

describe('goal progress (D-15 follow-up)', () => {
  it('counts each ticked action as 1 toward the target, capped at 100%', () => {
    expect(goals.goalPercent(30, 150)).toBe(20);
    expect(goals.goalPercent(0, 25)).toBe(0);
    expect(goals.goalPercent(160, 150)).toBe(100);
    const half = { ...GOAL, id: 'half', target_value: 10 };
    const over = { ...GOAL, id: 'over', target_value: 10 };
    expect(goals.monthPercent([half, over], new Map([['half', 5], ['over', 30]]))).toBe(75);
    expect(goals.monthPercent([], new Map())).toBe(0);
  });

  it('shows each goal’s ring and count, the month’s average, and how it’s counted', async () => {
    const walk: goals.Goal = { ...GOAL, id: 'goal-2', pillar: 'health', title: 'Walk every day', target_value: 25, target_unit: 'days walked', actions: [] };
    const view = withGoals('/goals', { [JAN]: [GOAL, walk] });
    view.queryClient.setQueryData(goals.goalProgressKey(TEST_SPACE.id, TEST_USER.id, JAN), new Map([['goal-1', 30], ['goal-2', 10]]));
    expect(await screen.findByRole('img', { name: 'Pray all five on time: 20%' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Walk every day: 40%' })).toBeTruthy();
    expect(screen.getByText('30 of 150 prayers on time')).toBeTruthy();
    expect(screen.getByText('30')).toBeTruthy(); // (20 + 40) / 2
    expect(screen.queryByText(/Each tick adds its action's amount toward the goal's target/)).toBeNull(); // finding 37: the rings say it
  });
});

describe('action amounts (Dec-41)', () => {
  it('sends each action\'s amount (1 when not set, kept between 1 and 1,000,000)', async () => {
    vi.mocked(goals.saveGoal).mockClear();
    const real = await vi.importActual<typeof import('../../lib/goals')>('../../lib/goals');
    const rpc = vi.fn().mockResolvedValue({ data: 'g1', error: null, status: 200 });
    const supa = await import('../../lib/supabase');
    const spy = vi.spyOn(supa, 'supabase').mockReturnValue({ rpc } as never);
    await real.saveGoal('space', {
      month: JAN, pillar: 'learning', title: 'Read the Seerah', why: '', target_value: 60, target_unit: 'pages',
      actions: [
        { title: 'Read 2 pages', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false, amount: 2 },
        { title: 'Walk', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false },
        { title: 'Huge', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false, amount: 5_000_000 },
      ],
    } as never);
    const sent = rpc.mock.calls[0]?.[1] as { p: { actions: Array<{ amount: number }> } };
    expect(sent.p.actions.map((a) => a.amount)).toEqual([2, 1, 1_000_000]);
    spy.mockRestore();
  });

  it('BIG-NUMBERS: a big target and a big tick are kept as typed, with commas, and saved', async () => {
    vi.mocked(goals.saveGoal).mockClear();
    vi.mocked(goals.saveGoal).mockResolvedValue('g1');
    const user = userEvent.setup();
    withGoals('/goals/new', { [JAN]: [] });
    await user.type(await screen.findByLabelText('Your goal'), 'Walk every day');
    const target = screen.getByLabelText<HTMLInputElement>('Target number');
    await user.type(target, '300000');
    expect(target.value).toBe('300,000');
    await user.type(screen.getByLabelText('What are you counting?'), 'steps');
    await user.type(screen.getByLabelText('Action'), 'Walk 10,000 steps');
    await user.click(screen.getByRole('button', { name: /^More options/ }));
    const tick = screen.getByLabelText<HTMLInputElement>('Each tick counts as');
    await user.clear(tick);
    expect(tick.value).toBe(''); // it stayed at 1, so typing 5 made 15
    await user.type(tick, '10000');
    expect(tick.value).toBe('10,000');
    expect(screen.queryByText(/^Up to/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalled());
    const sent = vi.mocked(goals.saveGoal).mock.calls[0]![1];
    expect([sent.target_value, sent.actions[0]!.amount]).toEqual([300_000, 10_000]);
  });

  it('BIG-NUMBERS: past the top, or with a dot, nothing typed changes: a line says why and it is not saved', async () => {
    vi.mocked(goals.saveGoal).mockClear();
    const user = userEvent.setup();
    withGoals('/goals/new', { [JAN]: [] });
    await user.type(await screen.findByLabelText('Your goal'), 'Save for the house');
    const target = screen.getByLabelText<HTMLInputElement>('Target number');
    await user.type(target, '100000000');
    expect(screen.queryByText('Up to 100,000,000')).toBeNull();
    await user.type(target, '0');
    expect(target.value).toBe('1,000,000,000');
    expect(screen.getByText('Up to 100,000,000')).toBeTruthy();
    expect(target.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(target.getAttribute('aria-describedby')!)?.textContent).toBe('Up to 100,000,000');
    await user.type(screen.getByLabelText('What are you counting?'), 'naira saved');
    await user.type(screen.getByLabelText('Action'), 'Put some away');
    await user.click(screen.getByRole('button', { name: /^More options/ }));
    const tick = screen.getByLabelText<HTMLInputElement>('Each tick counts as');
    await user.clear(tick);
    await user.type(tick, '1000001');
    expect(screen.getByText('Up to 1,000,000')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    expect(goals.saveGoal).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Target this month: up to 100,000,000.Each tick counts as: a whole number, up to 1,000,000.');

    await user.clear(tick);
    await user.type(tick, '2.5');
    await user.clear(target);
    await user.type(target, '2.5');
    await user.tab();
    expect([target.value, tick.value]).toEqual(['2.5', '2.5']);
    expect(screen.getAllByText('Whole numbers only')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    expect(goals.saveGoal).not.toHaveBeenCalled();
    await user.clear(tick);
    await user.tab();
    expect(tick.value).toBe('1'); // left empty, a tick counts as 1
    await user.clear(tick);
    await user.type(tick, '0');
    await user.tab();
    expect(tick.value).toBe('1');
    await user.click(screen.getByRole('button', { name: 'Raise the target' }));
    expect(target.value).toBe('1');
    expect(screen.queryByText('Whole numbers only')).toBeNull();
    window.localStorage.clear(); // what was typed is kept for next time (KEEP-GOAL)
  });

  it('HALVES: thousands typed with their comma stay thousands, and the help says it only where it can be done', async () => {
    const user = userEvent.setup();
    withGoals('/goals/new', { [JAN]: [] });
    await user.click(await screen.findByRole('button', { name: /^More options/ }));
    const tick = screen.getByLabelText<HTMLInputElement>('Each tick counts as');
    for (const typed of ['1,500', '2,500', '8,000', '10,000', '1,000,000']) {
      await user.clear(tick);
      await user.type(tick, typed);
      expect(tick.value).toBe(typed);
      expect(screen.queryByText('Whole numbers only')).toBeNull();
    }
    await user.clear(tick);
    await user.type(tick, '0.5');
    expect(screen.getByText('Say what you’re counting first, like pages. Then it can be counted in halves.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'About Each tick counts as' }));
    expect(await screen.findByText(/Doing half\? Type 0\.5\.$/)).toBeTruthy();
    window.localStorage.clear();
  });

  it.each(['0.5', '0,5'])('HALVES: half a page a day, typed as %s, can be counted in half pages', async (typed) => {
    vi.mocked(goals.saveGoal).mockClear();
    const user = userEvent.setup();
    withGoals('/goals/new', { [JAN]: [] });
    await user.type(await screen.findByLabelText('Your goal'), 'Memorise Juz Amma');
    await user.type(screen.getByLabelText('Target number'), '15');
    await user.type(screen.getByLabelText('What are you counting?'), 'Pages');
    await user.type(screen.getByLabelText('Action'), 'Memorise half a page');
    await user.click(screen.getByRole('button', { name: /^More options/ }));
    const tick = screen.getByLabelText<HTMLInputElement>('Each tick counts as');
    expect(tick.inputMode, 'a phone’s number keys have a dot').toBe('decimal');
    await user.clear(tick);
    await user.type(tick, typed);
    expect(tick.value).toBe('0.5');
    expect(screen.getByText('Count this goal in half pages instead. Your target becomes 30, and each tick counts as 1.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Count in half pages' }));
    expect(tick.value).toBe('1');
    expect(screen.queryByText('Whole numbers only')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Count in half pages' })).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('Target number').value).toBe('30');
    expect(screen.getByLabelText<HTMLInputElement>('What are you counting?').value).toBe('half pages');
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalled());
    const sent = vi.mocked(goals.saveGoal).mock.calls[0]![1];
    expect([sent.target_value, sent.target_unit, sent.actions[0]!.amount]).toEqual([30, 'half pages', 1]);
    window.localStorage.clear();
  });

  it('BIG-NUMBERS: a number that can\'t be used, in an action they closed, is in front of them when Save refuses it', async () => {
    const user = userEvent.setup();
    withGoals('/goals/new', { [JAN]: [] });
    await user.type(await screen.findByLabelText('Your goal'), 'Walk every day');
    await user.type(screen.getByLabelText('Target number'), '30');
    await user.type(screen.getByLabelText('What are you counting?'), 'walks');
    await user.type(screen.getByLabelText('Action'), 'Walk');
    await user.click(screen.getByRole('button', { name: /^More options/ }));
    await user.clear(screen.getByLabelText('Each tick counts as'));
    await user.type(screen.getByLabelText('Each tick counts as'), '2000000');
    await user.click(screen.getByRole('button', { name: /^More options/ }));
    expect(screen.getByText('Up to 1,000,000')).toBeTruthy(); // it can't be closed over
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByLabelText('Each tick counts as')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    expect(screen.getByLabelText<HTMLInputElement>('Each tick counts as').value).toBe('2,000,000');
    expect(screen.getByText('Up to 1,000,000')).toBeTruthy();
    expect(screen.getByLabelText('Action').getAttribute('aria-invalid')).not.toBe('true'); // its name is fine
    window.localStorage.clear();
  });

  it('M-32, M-33: a new action asks its name and how often; the rest is under More options, and a tick says what it counts', async () => {
    const user = userEvent.setup();
    withGoals('/goals/new', { [JAN]: [] });
    const name = await screen.findByLabelText('Action');
    expect(document.activeElement).not.toBe(name); // N-13: the screen doesn't open with the keyboard over its fifth section
    expect(screen.queryByLabelText('When')).toBeNull();
    await user.type(screen.getByLabelText('What are you counting?'), 'pages');
    await user.click(screen.getByRole('button', { name: /^More options/ }));
    expect(screen.getByLabelText('Each tick counts as').parentElement!.textContent).toBe('pages');
    await user.selectOptions(screen.getByLabelText('When'), 'after_fajr');
    await user.click(screen.getByRole('switch', { name: /^This is a MUST/ }));
    await user.click(screen.getByRole('button', { name: /^More options/ }));
    // Closed again, it still says what was chosen.
    expect(screen.getByRole('button', { name: /^More options/ }).textContent).toBe('More optionsAfter Fajr · MUST');
    await user.click(screen.getByRole('button', { name: 'Add an action' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Action'));
  });
});
