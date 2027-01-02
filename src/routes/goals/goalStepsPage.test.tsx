// GOAL-STEPS with its switch on: saving a new goal, changing a saved one, adding mid-month, asking for a change, and setting a goal again.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { myActionRequestsKey } from '../../lib/actionRequests';
import { GOAL_TEMPLATES, goalProgressKey, goalsKey, goalsWithActions, type Goal, type TaskRow } from '../../lib/goals';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

const db = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../../lib/supabase', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/supabase')>()), supabase: () => db }));

const coach = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock('../../lib/coach', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/coach')>()), useCoach: () => ({ data: coach.data }) }));

const JAN = '2027-01-01', FEB = '2027-02-01';
const row = (n: number, title: string, from: string, to: string | null, for_days: number | null, after: number | null, rest: Partial<TaskRow> = {}): TaskRow => ({
  id: `t${n}`, goal_id: 'g1', series_id: `s${n}`, title, schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false, amount: 1, target: '2 hours',
  effective_from: from, effective_to: to, step: n, for_days, after_series: after === null ? null : `s${after}`, ...rest,
});
const goalOf = (month: string, tasks: TaskRow[], title = 'Build my product') =>
  goalsWithActions([{ id: 'g1', month, pillar: 'work', title, why: null, target_value: 20, target_unit: 'actions', target_auto: true, position: 0, dropped_from: null }], tasks, new Set())[0]!;
const PLAN = goalOf(JAN, [
  row(1, 'Research', '2027-01-04', '2027-01-08', 5, null), row(2, 'Build', '2027-01-09', '2027-01-18', 10, 1), row(3, 'Test', '2027-01-19', '2027-01-23', 5, 2),
]);

let leave = () => undefined as void;
function visit(path: string, months: Record<string, Goal[]> = {}, firstDay: string | null = null, opening: object | null = null) {
  leave();
  const view = renderApp(path);
  const q = view.queryClient;
  for (const m of ['2026-12-01', JAN, FEB]) {
    q.setQueryData(goalsKey(TEST_SPACE.id, TEST_USER.id, m), months[m] ?? []);
    q.setQueryData(goalProgressKey(TEST_SPACE.id, TEST_USER.id, m), new Map<string, number>());
  }
  q.setQueryData(['first-counted-day', TEST_SPACE.id, TEST_USER.id], firstDay);
  q.setQueryData(['goal-opening', TEST_SPACE.id, TEST_USER.id], opening);
  q.setQueryData(myActionRequestsKey(TEST_SPACE.id), []);
  vi.spyOn(q, 'invalidateQueries').mockResolvedValue(undefined);
  leave = () => { view.unmount(); leave = () => undefined; };
  return view;
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const clock = (d: number, h = 10) => vi.setSystemTime(new Date(2027, 0, d, h, 0));
const sent = (fn: string) => db.rpc.mock.calls.filter(([name]) => name === fn).map(([, args]) => args as { p: Record<string, unknown> & { actions: Array<Record<string, unknown>> }; p_goal: string; p_actions: Array<Record<string, unknown>> });
const text = (el: Element | null) => (el?.textContent ?? '').replace(/\u00a0/g, ' ');

beforeEach(() => {
  vi.stubEnv('VITE_GOAL_STEPS', 'true');
  window.localStorage.clear();
  coach.data = undefined;
  vi.useFakeTimers({ toFake: ['Date'] });
  clock(2);
  db.rpc.mockReset().mockImplementation((name: string) => Promise.resolve({ data: name === 'save_goal' ? 'new' : null, error: null, status: 200 }));
});
afterEach(() => { leave(); vi.useRealTimers(); vi.unstubAllEnvs(); });

async function writeOne() {
  await heading('Set your big goal');
  type('My goal', 'Learn to cook');
  press('Next: break it into actions');
  await heading('Break it into actions');
  press('Add your first action');
  await heading('First action');
  type('What will you do?', 'Cook one meal');
  fireEvent.click(screen.getByRole('radio', { name: 'A few days' }));
  press('Add action');
  await heading('Break it into actions');
}

describe('a new goal', () => {
  it('is today’s page while the switch is off', async () => {
    vi.stubEnv('VITE_GOAL_STEPS', 'false');
    visit('/goals/new');
    expect(await screen.findByLabelText('Your goal')).toBeTruthy();
  });

  it('with nothing added, adding comes first, and the next step says what’s missing', async () => {
    visit('/goals/new');
    await heading('Set your big goal');
    type('My goal', 'Learn to cook');
    press('Next: break it into actions');
    await heading('Break it into actions');
    press('Next: see my plan');
    expect(screen.getByRole('alert').textContent).toBe('Add at least one action.');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add your first action' }));
  });

  it('is sent with its plan, once, under its own id; a lost answer is sent again as the same goal', async () => {
    visit('/goals/new');
    await writeOne();
    press('Next: see my plan');
    await heading('Here’s your plan');
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 });
    press('Save my goal');
    expect((await screen.findByRole('alert')).textContent).toContain('No connection');
    press('Save my goal');
    await heading('Your goal is saved');
    const [first, second] = sent('save_goal');
    expect(first!.p).toMatchObject({ month: JAN, title: 'Learn to cook', steps: true, target_auto: true, target_value: 5, target_unit: 'actions' });
    expect(first!.p.actions).toEqual([expect.objectContaining({ id: '', title: 'Cook one meal', for_days: 5, after: null, amount: 1 })]);
    expect(first!.p.actions[0]!.ref).toBeTruthy();
    expect(second).toEqual(first);
    expect(first!.p.new_id).toBeTruthy();
    expect(window.localStorage.getItem('wmt.goal-drafts.v1') ?? '{}').not.toContain('Learn to cook');
  });

  it('a lost answer that did arrive: opened again it’s a new goal, and typing doesn’t bring the old one back', async () => {
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 });
    visit('/goals/new');
    await writeOne();
    press('Next: see my plan');
    await heading('Here’s your plan');
    press('Save my goal');
    await screen.findByRole('alert');
    const id = sent('save_goal')[0]!.p.new_id as string;
    visit('/goals/new?step=plan', { [JAN]: [{ ...PLAN, id, title: 'Learn to cook' }] });
    await heading('Set your big goal');
    expect(screen.getByText('Your last goal was saved. It’s in Goals.')).toBeTruthy();
    for (const words of ['Run', 'Run 5k']) { type('My goal', words); await heading('Set your big goal'); }
    expect(screen.getByLabelText<HTMLTextAreaElement>('My goal').value).toBe('Run 5k');
    visit('/goals/new', { [JAN]: [PLAN] });
    await heading('Set your big goal');
    expect(screen.queryByText('Your last goal was saved. It’s in Goals.')).toBeNull();
  });

  it('adding to a saved goal: a half-written action waits there too, and isn’t sent', async () => {
    clock(12);
    visit('/goals/g1/edit', { [JAN]: [PLAN] });
    await heading('Break it into actions');
    press('Add the next action');
    await heading('Next action');
    type('What will you do?', 'Half of one');
    press('Back');
    await heading('Break it into actions');
    press('Add the next action');
    await heading('Next action');
    type('What will you do?', 'A whole one');
    press('Add action');
    await heading('Break it into actions');
    visit('/goals/g1/edit', { [JAN]: [PLAN] });
    await heading('Break it into actions');
    expect(screen.getByRole('button', { name: /Half of one\s*Not finished/ })).toBeTruthy();
    press('Next: see my plan');
    await heading('Here’s your plan');
    press('Add the action');
    await waitFor(() => expect(sent('add_goal_actions')).toHaveLength(1));
    expect(sent('add_goal_actions')[0]!.p_actions.map((a) => a.title)).toEqual(['A whole one']);
  });

  it('half written, it’s still there', async () => {
    visit('/goals/new');
    await writeOne();
    visit('/goals/new');
    expect(await screen.findByText('We kept what you’d started.')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('My goal').value).toBe('Learn to cook');
  });

  it('starts on a newcomer’s first counted day, not before', async () => {
    visit('/goals/new', {}, '2027-01-06');
    await writeOne();
    expect(text(screen.getByRole('button', { name: /^1?Cook one meal/ }))).toContain('Wed 6 Jan');
  });
});

describe('a saved goal, mid-month', () => {
  const open = async () => {
    clock(12);
    visit('/goals/g1/edit', { [JAN]: [PLAN] });
    await heading('Break it into actions');
  };

  it('only what’s new is sent, and it can wait for an action that’s saved', async () => {
    await open();
    expect(screen.queryByRole('button', { name: 'Next: see my plan' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete this goal' })).toBeNull();
    press('Add the next action');
    await heading('Next action');
    // One that has ended isn't offered.
    expect(screen.getAllByRole('radio', { name: /^After “/ }).map((r) => text(r.closest('label')))).toEqual(['After “Build”It ends Mon 18 Jan', 'After “Test”It ends Sat 23 Jan']);
    type('What will you do?', 'Launch it');
    fireEvent.click(screen.getByRole('radio', { name: 'A few days' }));
    press('Add action');
    await heading('Break it into actions');
    press('Next: see my plan');
    await heading('Here’s your plan');
    press('Add the action');
    await waitFor(() => expect(sent('add_goal_actions')).toHaveLength(1));
    const [args] = sent('add_goal_actions');
    expect(args!.p_goal).toBe('g1');
    expect(args!.p_actions).toEqual([expect.objectContaining({ title: 'Launch it', for_days: 5, after: 's3' })]);
    expect(sent('save_goal')).toHaveLength(0);
    expect(await screen.findByText('Added. Each action shows on Today when it’s time for it.')).toBeTruthy();
  });

  it('a saved action shows its days and asks for a change; its amount saves by itself', async () => {
    await open();
    press(/^2?Build/);
    await heading('Build');
    expect(screen.getByRole('link', { name: 'Request a change' }).getAttribute('href')).toBe('/goals/g1/change/t2?month=2027-01-01');
    type(/How much each time/, '3 hours');
    press('Save how much');
    expect(await screen.findByText('Saved. Today shows it from today.')).toBeTruthy();
  });

  it('asking for a change shows its days, and says first what would move', async () => {
    clock(12);
    visit('/goals/g1/change/t2?month=2027-01-01', { [JAN]: [PLAN] });
    expect(text((await screen.findByText('For')).parentElement)).toBe('For10 days, Sat 9 Jan to Mon 18 Jan');
    fireEvent.click(screen.getByRole('radio', { name: 'Weekdays' }));
    expect(text(screen.getByText(/would then/))).toBe('If it’s approved today, “Test” would then start Thu 21 Jan.');
  });
});

describe('a saved goal, while the window is open', () => {
  const NEXT = goalOf(FEB, [row(1, 'Research', FEB, '2027-02-05', 5, null), row(2, 'Build', '2027-02-06', '2027-02-15', 10, 1)]);
  const open = async () => {
    clock(31, 13);
    visit('/goals/g1/edit?month=2027-02-01', { [FEB]: [NEXT] });
    await heading('Break it into actions');
  };

  it('is sent whole, each saved action with its id', async () => {
    await open();
    press(/^1?Research/);
    await heading('Change this action');
    press('One day more');
    press('Save action');
    await heading('Break it into actions');
    expect(text(screen.getByRole('button', { name: /^2?Build/ }))).toContain('Sun 7 Feb');
    press('Next: see my plan');
    await heading('Here’s your plan');
    press('Save my changes');
    await waitFor(() => expect(sent('save_goal')).toHaveLength(1));
    const { p } = sent('save_goal')[0]!;
    expect(p).toMatchObject({ id: 'g1', steps: true, target_auto: true, target_value: 16 });
    expect(p.actions.map((a) => [a.id, a.for_days, a.after, a.ref])).toEqual([['t1', 6, null, 's1'], ['t2', 10, 's1', 's2']]);
  });

  it('a refusal keeps what they wrote and names the action', async () => {
    await open();
    press('Next: see my plan');
    await heading('Here’s your plan');
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: 'plan_no_days', code: '22023', details: '2', hint: '1' }, status: 400 });
    press('Save my changes');
    expect((await screen.findByRole('alert')).textContent).toBe('February ends before “Research” is done, so nothing can follow it. Give it fewer days.');
  });
});

describe('the coach, above a new goal', () => {
  const line = 'Not sure yet? Plan it with the coach';
  it.each([['/goals/new', true, 1], ['/goals/new', false, 0], ['/goals/new?from=welcome', true, 0], [`/goals/new?template=${GOAL_TEMPLATES[0]!.key}`, true, 0]] as const)('%s, with the coach %s', async (path, open, times) => {
    coach.data = { open, agreed: null, full: false, session: null };
    visit(path);
    await heading('Set your big goal');
    expect(screen.queryAllByRole('button', { name: line })).toHaveLength(times);
  });
});

describe('a database without the updates yet', () => {
  it('Goals says it couldn’t load, with a way to try again', async () => {
    const view = visit('/goals');
    act(() => view.queryClient.getQueryCache().find({ queryKey: goalsKey(TEST_SPACE.id, TEST_USER.id, JAN) })!
      .setState({ data: undefined, status: 'error', error: Object.assign(new Error('column goals.target_auto does not exist'), { code: '42703' }), fetchStatus: 'idle' }));
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn\'t load your goals. Check your connection and try again.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(view.container.textContent).not.toContain('target_auto');
  });
});

describe('goal setting opened by the owner, mid-month', () => {
  const OPEN = { until: new Date(2027, 0, 14, 21).toISOString(), month: JAN, starts: '2027-01-13' };
  const open = async () => {
    clock(12);
    const view = visit('/goals/g1/edit', { [JAN]: [PLAN] }, null, OPEN);
    await heading('Break it into actions');
    return view;
  };
  const longer = async () => {
    press(/^2?Build/);
    await heading('Change this action');
    press('One day more');
    press('Save action');
    await heading('Break it into actions');
  };

  it('Goals says until when, and that changes start tomorrow', async () => {
    clock(12);
    visit('/goals', { [JAN]: [PLAN] }, null, OPEN);
    expect(await screen.findByText('Goal setting is open until Thu 14 Jan, 9:00pm. You can change your goals, and your changes start tomorrow, Wed 13 Jan.')).toBeTruthy();
    expect(screen.queryByText(/between noon on/)).toBeNull();
  });

  it('a change moves what follows, and what has ended stays and is still sent', async () => {
    await open();
    expect(screen.getByText('Goal setting is open until Thu 14 Jan, 9:00pm. Your changes start tomorrow, Wed 13 Jan.')).toBeTruthy();
    press(/^1?Research/);
    await heading('Research');
    expect(text(screen.getByText(/Ended:/))).toBe('2 hours, every day. Ended: Mon 4 Jan to Fri 8 Jan.');
    press('Done');
    await heading('Break it into actions');
    await longer();
    expect(text(screen.getByRole('button', { name: /^3?Test/ }))).toContain('Wed 20 Jan');
    press('Next: see my plan');
    await heading('Here’s your plan');
    press('Save my changes');
    await waitFor(() => expect(sent('save_goal')).toHaveLength(1));
    expect(sent('save_goal')[0]!.p.actions.map((a) => [a.id, a.for_days])).toEqual([['t1', 5], ['t2', 11], ['t3', 5]]);
  });

  it('opened while they add an action: the page opens up, and what they wrote is there', async () => {
    clock(12);
    const view = visit('/goals/g1/edit', { [JAN]: [PLAN] });
    await heading('Break it into actions');
    expect(screen.getByText(/You can still add an action\./)).toBeTruthy();
    press('Add the next action');
    await heading('Next action');
    type('What will you do?', 'Write it up');
    act(() => { view.queryClient.setQueryData(['goal-opening', TEST_SPACE.id, TEST_USER.id], OPEN); });
    await waitFor(() => expect(screen.getByLabelText<HTMLTextAreaElement>('What will you do?').value).toBe('Write it up'));
    press('Add action');
    await heading('Break it into actions');
    expect(screen.getByText(/^Goal setting is open until/)).toBeTruthy();
    press('Next: see my plan');
    press('Save my changes');
    await waitFor(() => expect(sent('save_goal')).toHaveLength(1));
    expect(sent('save_goal')[0]!.p.actions.map((a) => a.title)).toEqual(['Research', 'Build', 'Test', 'Write it up']);
  });

  it('closed while they write: the page keeps what they wrote, and a refusal says so', async () => {
    const view = await open();
    await longer();
    act(() => { view.queryClient.setQueryData(['goal-opening', TEST_SPACE.id, TEST_USER.id], null); });
    expect(await screen.findByText('Goal setting has closed, so changes can’t be saved now. What you wrote is still here.')).toBeTruthy();
    expect(text(screen.getByRole('button', { name: /^2?Build/ }))).toContain('for 11 days');
    press('Next: see my plan');
    await heading('Here’s your plan');
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: 'edit_window_closed', code: 'P0001' }, status: 400 });
    press('Save my changes');
    expect((await screen.findByRole('alert')).textContent).toContain('What you wrote is still here.');
    // Opened again later, closed, the goal shows as it's saved; what they wrote is back once it's open again.
    visit('/goals/g1/edit', { [JAN]: [PLAN] });
    await heading('Break it into actions');
    expect(text(screen.getByRole('button', { name: /^2?Build/ }))).toContain('for 10 days');
    await open();
    expect(text(screen.getByRole('button', { name: /^2?Build/ }))).toContain('for 11 days');
  });
});

describe('Plan the month', () => {
  it('with only goals that have ended, it says so, and Confirm still settles the month', async () => {
    clock(31, 13);
    visit('/goals/plan', { [JAN]: [PLAN] });
    await screen.findByText('Nothing carries on into February.');
    expect(screen.queryByRole('radiogroup')).toBeNull();
    press('Confirm February plan');
    await waitFor(() => expect(sent('confirm_month_plan')).toMatchObject([{ p_month: FEB, p_decisions: [{ goal_id: 'g1', decision: 'drop' }] }]));
    // On the 1st, Goals doesn't ask them to bring what can't come.
    vi.setSystemTime(new Date(2027, 1, 1, 9, 0));
    visit('/goals', { [JAN]: [PLAN] });
    await screen.findByText('Last month’s goals have ended. You can set one again until noon today.');
    expect(screen.queryByText(/You can still bring/)).toBeNull();
  });

  it('a goal whose actions all ended can be set again, filled in, from the 1st', async () => {
    clock(31, 13);
    visit('/goals/plan', { [JAN]: [PLAN, { ...goalOf(JAN, [row(1, 'Walk', JAN, null, null, null)], 'Walk more'), id: 'g2' }] });
    const again = await screen.findByRole('link', { name: 'Set it again: Build my product' });
    expect(screen.getAllByRole('radiogroup')).toHaveLength(1);
    expect(screen.getByText('1 kept · 0 to change · 0 dropped')).toBeTruthy();
    fireEvent.click(again);
    await heading('Set your big goal');
    expect(screen.getByLabelText<HTMLInputElement>('My goal').value).toBe('Build my product');
    press('Next: break it into actions');
    await heading('Break it into actions');
    expect(within(screen.getByRole('button', { name: /^3?Test/ })).getByText(/Starts after/).textContent!.replace(/\u00a0/g, ' ')).toBe('Starts after “Build” · Tue 16 Feb');
    press('Next: see my plan');
    await heading('Here’s your plan');
    press('Save my goal');
    await heading('Your goal is saved');
    expect(sent('save_goal')[0]!.p).toMatchObject({ month: FEB, title: 'Build my product', target_value: 20 });
    expect(sent('save_goal')[0]!.p.id).toBeFalsy();
    press('Set another goal');
    await heading('Set your big goal');
    expect(screen.getByLabelText<HTMLInputElement>('My goal').value).toBe('');
  });
});
