// START-DAY (Muheez, 28 Dec; Reviewer, #830 16:22): in a month's last 7 days a new goal can start tomorrow or on the 1st.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goalDraftKey, keepGoalDraft, keptNewGoalMonth } from '../../lib/goalDrafts';
import * as goals from '../../lib/goals';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/goals', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/goals')>()), saveGoal: vi.fn(), dropGoal: vi.fn() }));

const DEC = '2026-12-01';
const JAN = '2027-01-01';
const JAN_GOAL: goals.Goal = {
  id: 'jan-1', month: JAN, pillar: 'learning', title: 'Finish the Arabic course', why: '', target_value: 20, target_unit: 'lessons', position: 0, dropped_from: null,
  actions: [{ id: 'a1', title: 'One lesson', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false }],
};
function open(path: string, byMonth: Record<string, goals.Goal[]> = {}) {
  const view = renderApp(path);
  for (const [m, list] of Object.entries({ [DEC]: [], [JAN]: [], ...byMonth })) {
    view.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, m), list);
    view.queryClient.setQueryData(goals.goalProgressKey(TEST_SPACE.id, TEST_USER.id, m), new Map<string, number>());
  }
  return { view, user: userEvent.setup() };
}
async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('Your goal'), 'Read the seerah');
  await user.type(screen.getByLabelText('Target number'), '30');
  await user.type(screen.getByLabelText('What are you counting?'), 'days');
  await user.type(screen.getByLabelText('Action'), 'Read 5 pages');
}

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T10:00:00Z'));   // Monday 28 December, 11am in Lagos
});
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe('START-DAY: which days ask', () => {
  it('the last 7 days of a month, but not its last day (tomorrow is the 1st anyway), by the member\'s own date', () => {
    expect(goals.startChoiceMonth('Africa/Lagos', new Date('2026-12-24T10:00:00Z'))).toBeNull();
    expect(goals.startChoiceMonth('Africa/Lagos', new Date('2026-12-25T10:00:00Z'))).toBe(JAN);
    expect(goals.startChoiceMonth('Africa/Lagos', new Date('2026-12-30T23:30:00Z'))).toBeNull();   // already the 31st in Lagos
    expect(goals.startChoiceMonth('America/Los_Angeles', new Date('2026-12-31T06:00:00Z'))).toBe(JAN);   // still the 30th there
    expect(goals.startChoiceMonth('Africa/Lagos', new Date('2027-02-22T10:00:00Z'))).toBe('2027-03-01');
  });
});

describe('START-DAY: New goal', () => {
  it('"Tomorrow" is picked; "1 January" moves it to January and keeps what was typed; saved, Goals says where it went', async () => {
    vi.mocked(goals.saveGoal).mockResolvedValue('new-goal');
    const { view, user } = open('/goals/new');
    await fill(user);
    expect(screen.getByRole('radio', { name: 'Tomorrow' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('This goal starts tomorrow, Tue 29 Dec.')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: '1 January' }));
    expect(screen.getByText('This goal starts on Fri 1 Jan.')).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>('Your goal').value).toBe('Read the seerah');
    expect(screen.getByLabelText<HTMLInputElement>('Action').value).toBe('Read 5 pages');
    // And back: still all there.
    await user.click(screen.getByRole('radio', { name: 'Tomorrow' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Your goal').value).toBe('Read the seerah');
    await user.click(screen.getByRole('radio', { name: '1 January' }));
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledTimes(1));
    expect(vi.mocked(goals.saveGoal).mock.calls[0]![1]).toMatchObject({ month: JAN, title: 'Read the seerah' });
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/goals'));
    expect(await screen.findByText('Saved for January, in shaa Allaah. It starts on Fri 1 Jan.')).toBeTruthy();
  });

  it('saved for tomorrow, it says nothing new and goes in December, as before', async () => {
    vi.mocked(goals.saveGoal).mockResolvedValue('new-goal');
    const { user } = open('/goals/new');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledTimes(1));
    expect(vi.mocked(goals.saveGoal).mock.calls[0]![1]).toMatchObject({ month: DEC });
    expect(screen.queryByText(/Saved for January/)).toBeNull();
  });

  it('a goal begun for January and left opens on January again, with what was typed', async () => {
    keepGoalDraft(goalDraftKey(TEST_USER.id, TEST_SPACE.id, 'new'), { month: JAN, pillar: 'faith', title: 'Learn ten duas', why: '', target_value: 10, target_unit: 'duas', actions: [{ title: 'One dua', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false }] });
    open('/goals/new');
    expect((await screen.findByLabelText<HTMLTextAreaElement>('Your goal')).value).toBe('Learn ten duas');
    expect(screen.getByRole('radio', { name: '1 January' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('This goal starts on Fri 1 Jan.')).toBeTruthy();
  });

  it('never asked: earlier in the month, from Plan the month, for a given month, or when editing', async () => {
    vi.setSystemTime(new Date('2026-12-20T10:00:00Z'));
    open('/goals/new');
    await screen.findByLabelText('Your goal');
    expect(screen.queryByRole('radiogroup', { name: 'Starts' })).toBeNull();
  });

  it('from Plan the month it isn\'t asked', async () => {
    open('/goals/new?from=plan');
    await screen.findByLabelText('Your goal');
    expect(screen.queryByRole('radiogroup', { name: 'Starts' })).toBeNull();
  });
});

describe('START-DAY: Goals', () => {
  it('goals saved for January show in their own part until it begins, with when they can change', async () => {
    open('/goals', { [JAN]: [JAN_GOAL] });
    expect(await screen.findByRole('heading', { name: 'January · starts Fri 1 Jan' })).toBeTruthy();
    expect(screen.getByText('Finish the Arabic course')).toBeTruthy();
    expect(screen.getByText(/You can change or drop goals between noon on Thu 31 Dec and noon on Fri 1 Jan/)).toBeTruthy();
  });

  it('earlier in the month there is no such part', async () => {
    vi.setSystemTime(new Date('2026-11-20T10:00:00Z'));
    open('/goals', { '2026-11-01': [], [JAN]: [JAN_GOAL], [DEC]: [JAN_GOAL] });
    await screen.findByText('Your month starts with one goal.');
    expect(screen.queryByRole('heading', { name: /starts Tue 1 Dec/ })).toBeNull();
  });
});

describe('START-DAY: the Reviewer\'s two checks (#830 16:45)', () => {
  it('Goals: the add button names no month while New goal asks which', async () => {
    open('/goals', { [DEC]: [{ ...JAN_GOAL, id: 'd1', month: DEC }] });
    expect((await screen.findByRole('link', { name: '+ Add a goal' })).getAttribute('href')).toBe('/goals/new');
  });

  it('the January part lists every goal saved for it, a very long title in full', async () => {
    const long = 'Memorise Surah al-Mulk, with its meaning, and recite it every night before sleeping, as the Prophet ﷺ did, all month long';
    const many = ['Read the seerah', 'Walk 8,000 steps', 'One Arabic lesson', long, 'Call my mother'].map((title, i) => ({ ...JAN_GOAL, id: `j${i}`, title, position: i }));
    open('/goals', { [JAN]: many });
    await screen.findByRole('heading', { name: 'January · starts Fri 1 Jan' });
    for (const g of many) expect(screen.getByText(g.title)).toBeTruthy();
  });

  it('saved with no connection: the page stays, with what was typed and "1 January", and it is kept for January', async () => {
    vi.mocked(goals.saveGoal).mockRejectedValue(new TypeError('Failed to fetch'));
    const { view, user } = open('/goals/new');
    await fill(user);
    await user.click(screen.getByRole('radio', { name: '1 January' }));
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledTimes(1));
    expect(view.router.state.location.pathname).toBe('/goals/new');
    expect(screen.getByLabelText<HTMLTextAreaElement>('Your goal').value).toBe('Read the seerah');
    expect(screen.getByRole('radio', { name: '1 January' }).getAttribute('aria-checked')).toBe('true');
    expect(keptNewGoalMonth(goalDraftKey(TEST_USER.id, TEST_SPACE.id, 'new'))).toBe(JAN);
  });
});

describe('START-DAY: a January goal saved early can be opened (Reviewer #830 17:09)', () => {
  it('each goal in the January part opens it for January', async () => {
    open('/goals', { [JAN]: [JAN_GOAL] });
    const row = await screen.findByRole('link', { name: 'Finish the Arabic course' });
    expect(row.getAttribute('href')).toBe('/goals/jan-1/edit?month=2027-01-01');
  });

  it('before noon on the 31st it opens locked, with its usual sentence', async () => {
    vi.setSystemTime(new Date('2026-12-30T10:00:00Z'));
    open('/goals/jan-1/edit?month=2027-01-01', { [JAN]: [JAN_GOAL] });
    expect(await screen.findByText(/You can change this goal from noon on Thu 31 Dec\./)).toBeTruthy();
    expect(screen.queryByLabelText('Your goal')).toBeNull();
  });

  it('from noon on the 31st it can be changed, and saved it is still January\'s; back on Goals', async () => {
    vi.setSystemTime(new Date('2026-12-31T12:30:00Z'));   // after noon on the 31st in Lagos and in UTC (CI's clock)
    vi.mocked(goals.saveGoal).mockResolvedValue('jan-1');
    const { view, user } = open('/goals/jan-1/edit?month=2027-01-01', { [JAN]: [JAN_GOAL] });
    const title = await screen.findByLabelText<HTMLTextAreaElement>('Your goal');
    await user.clear(title);
    await user.type(title, 'Finish the Arabic course, book 1');
    await user.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledTimes(1));
    expect(vi.mocked(goals.saveGoal).mock.calls[0]![1]).toMatchObject({ id: 'jan-1', month: JAN, title: 'Finish the Arabic course, book 1' });
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/goals'));
  });

  it('from noon on the 31st it can be deleted, and Goals reads January again', async () => {
    vi.setSystemTime(new Date('2026-12-31T12:30:00Z'));
    vi.mocked(goals.dropGoal).mockResolvedValue(undefined);
    const { view, user } = open('/goals/jan-1/edit?month=2027-01-01', { [JAN]: [JAN_GOAL] });
    const refetch = vi.spyOn(view.queryClient, 'invalidateQueries');
    await user.click(await screen.findByRole('button', { name: 'Goal options' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Goal options' })).getByRole('button', { name: 'Delete goal' }));
    await user.click(within(screen.getByRole('dialog', { name: /^Delete “.+”\?$/ })).getByRole('button', { name: 'Delete goal' }));
    await waitFor(() => expect(goals.dropGoal).toHaveBeenCalledWith('jan-1'));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/goals'));
    expect(refetch).toHaveBeenCalledWith({ queryKey: ['goals'] });
  });
});
