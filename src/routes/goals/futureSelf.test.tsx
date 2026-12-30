// GOAL-SIM 2: the pages, with both switches on. They read once, write nothing, and hand over to the pages that save.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { vi.stubEnv('VITE_GOAL_SIMULATOR', 'true'); vi.stubEnv('VITE_GOAL_SIMULATOR_2', 'true'); });
vi.mock('../../lib/goals', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/goals')>()), saveGoal: vi.fn(), dropGoal: vi.fn() }));
vi.mock('../../lib/goalSimRecord', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/goalSimRecord')>()) }));

const goals = await import('../../lib/goals');
const { goalSimKey } = await import('../../lib/goalSimRecord');
const { profileKey } = await import('../../lib/you');
const { TEST_SPACE, TEST_USER, renderApp } = await import('../../test/renderApp');
const { sampleFutureGoals, sampleFutureLines } = await import('../dev/goalSimSamples');

const TODAY = '2027-03-10';
const MONTH = '2027-03-01';
let view: ReturnType<typeof renderApp>;
async function visit(path: string, fresh = false) {
  view = renderApp(path);
  const { queryClient: qc } = view;
  qc.setDefaultOptions({ queries: { staleTime: Infinity, retry: false } });
  await act(async () => {
    qc.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Test', gender: 'brother', time_zone: 'Africa/Lagos', created_at: '2026-03-02T09:00:00Z' });
    qc.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, MONTH), sampleFutureGoals(MONTH));
    qc.setQueryData(goals.goalProgressKey(TEST_SPACE.id, TEST_USER.id, MONTH), new Map());
    qc.setQueryData(goalSimKey(TEST_SPACE.id, TEST_USER.id, TODAY), sampleFutureLines(TODAY, fresh));
  });
  return userEvent.setup();
}

beforeEach(() => {
  window.localStorage.clear();
  window.scrollTo = vi.fn();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-03-10T09:00:00Z'));
});
afterEach(() => { view?.unmount(); vi.useRealTimers(); vi.clearAllMocks(); vi.restoreAllMocks(); });

const number = (id: string) => document.querySelector<HTMLInputElement>(id)!;

describe('Your Future Self', () => {
  it('opens on a year from today, by pillar, each at their own pace or labelled as the plan', async () => {
    await visit('/goals/future');
    expect(await screen.findByText('10 March 2028')).toBeTruthy();
    expect(within(await screen.findByRole('region', { name: 'Learning' })).getByRole('button', { name: /Read more books At your own pace, 6 days in 10/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Learn to sew From your plan, keeping 8 times in 10/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Memorise Juz Amma New memorisation, before revision/ })).toBeTruthy();
  });

  it('a goal left out and put back; reading added only when they say it’s extra', async () => {
    const user = await visit('/goals/future');
    await user.click(await screen.findByRole('switch', { name: 'Count Learn to sew' }));
    expect(screen.getByRole('button', { name: /^Left out ?Learn to sew/ })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Count Read the Qur’an daily' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Extra reading' }));
    expect(screen.getByRole('switch', { name: 'Count Read the Qur’an daily' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'The same' }));
    expect(screen.queryByRole('switch', { name: 'Count Read the Qur’an daily' })).toBeNull();
  });

  it('nothing is asked of the network while a control moves, and an age is kept nowhere', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
    const beacon = vi.fn();
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
    const user = await visit('/goals/future');
    await user.click(await screen.findByRole('radio', { name: 'The same for all' }));
    fetched.mockClear();
    const slider = screen.getByRole('slider', { name: 'How often you keep them' });
    for (let v = 0; v <= 20; v++) fireEvent.change(slider, { target: { value: String(v) } });
    await user.click(screen.getByRole('radio', { name: 'At an age' }));
    await user.type(number('#future-age'), '29');
    await user.type(number('#future-then'), '35');
    expect(screen.getByText('10 March 2033')).toBeTruthy();
    expect(fetched).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
    // The address (which Sentry and the page counts read) and the page's history hold nothing they typed.
    const { pathname, search, hash, state } = view.router.state.location;
    expect([pathname, search, hash, state]).toEqual(['/goals/future', '', '', null]);
    expect(JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }, view.queryClient.getQueryCache().getAll().map((q) => q.state.data)])).not.toMatch(/"age"|2033/);
  });

  it('an age is gone once they leave the page', async () => {
    const user = await visit('/goals/future');
    await user.click(await screen.findByRole('radio', { name: 'At an age' }));
    await user.type(number('#future-age'), '29');
    await act(() => view.router.navigate('/goals'));
    await act(() => view.router.navigate('/goals/future'));
    await user.click(await screen.findByRole('radio', { name: 'At an age' }));
    expect(number('#future-age').value).toBe('');
  });

  it('nothing kept is no error', async () => {
    const user = await visit('/goals/future', true);
    await user.click(await screen.findByRole('radio', { name: 'The same for all' }));
    fireEvent.change(screen.getByRole('slider', { name: 'How often you keep them' }), { target: { value: '0' } });
    expect(screen.getAllByText(/^About (0|₦0)/).length).toBe(5);
  });
});

describe('Simulate my future, with part 2', () => {
  it('begins at their own pace, and shows 80% as a step only below it', async () => {
    await visit('/goals/simulate?goal=f3');
    expect(await screen.findByText(/at your own pace, 6 days in 10/)).toBeTruthy();
    expect(await screen.findByText(/^Keeping it 8 days in 10 could add about/)).toBeTruthy();
    view.unmount();
    await visit('/goals/simulate?goal=f2'); // 85%
    expect(await screen.findByText('Your own pace is past WMT’s mark already. Keep showing up.')).toBeTruthy();
    expect(screen.queryByText('WMT’s mark')).toBeNull();
  });

  it('another way fills the controls in, and applying it opens the editor or the request without saving', async () => {
    const user = await visit('/goals/simulate?goal=f3');
    await user.click(await screen.findByRole('button', { name: /^20 pages 3 times a week/ }));
    expect(number('#sim-amount').value).toBe('20');
    expect(screen.getByRole('radio', { name: 'Times a week' }).getAttribute('aria-checked')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Apply to my goal' }));
    expect(await screen.findByRole('heading', { level: 1, name: /change/i })).toBeTruthy(); // the 10th: a request
    expect(goals.saveGoal).not.toHaveBeenCalled();
  });
});

describe('Working back', () => {
  it('a new goal opens filled in, is saved only by Save, and doesn’t replace one half written', async () => {
    window.localStorage.setItem('wmt.goal-drafts.v1', JSON.stringify({ [`${TEST_USER.id}|${TEST_SPACE.id}|new`]: { draft: { month: MONTH, pillar: 'faith', title: 'Half written', why: '', target_value: 3, target_unit: 'x', actions: [] } } }));
    const user = await visit('/goals/simulate/target');
    await screen.findByRole('heading', { level: 1, name: 'Work back from a target' });
    const unit = screen.getByLabelText('What you’re counting');
    await user.clear(unit); await user.type(unit, 'books');
    await user.type(number('#back-target'), '20');
    fireEvent.change(number('#back-date'), { target: { value: addDaysTo(TODAY, 365) } });
    expect(await screen.findByText('About 18 pages')).toBeTruthy(); // brief.md: 17.12, so 18
    await user.click(screen.getByRole('button', { name: 'Make this a goal' }));
    expect((await screen.findByLabelText<HTMLTextAreaElement>('Your goal')).value).toBe('20 books by 9 March 2028');
    expect(screen.getByLabelText<HTMLInputElement>('Action').value).toBe('Read 18 pages');
    expect(screen.getByText(/^From the simulator\. Change anything/)).toBeTruthy();
    expect(goals.saveGoal).not.toHaveBeenCalled();
    const kept = JSON.parse(window.localStorage.getItem('wmt.goal-drafts.v1')!) as Record<string, { draft: { title: string } }>;
    expect(Object.fromEntries(Object.entries(kept).map(([k, v]) => [k.split('|')[2], v.draft.title]))).toEqual({ new: 'Half written', 'new:simulator': '20 books by 9 March 2028' });
  });

  it('more than they’d do offers other ways, and taking one is enough', async () => {
    const user = await visit('/goals/simulate/target?goal=f3');
    await waitFor(() => expect(number('#back-done').value).toBe('1890'));
    await user.type(number('#back-target'), '9000');
    await user.type(number('#back-most'), '12');
    await user.click(await screen.findByRole('button', { name: /^Take longer/ }));
    expect(screen.queryByText('A gentler way there')).toBeNull();
    expect(screen.getByText('About 12 pages')).toBeTruthy();
  });

  it('a prayer isn’t worked out', async () => {
    const user = await visit('/goals/simulate/target?unit=prayers');
    await screen.findByRole('heading', { level: 1, name: 'Work back from a target' });
    await user.type(number('#back-target'), '100');
    expect(screen.getByText(/five prayers aren’t worked out here/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Make this a goal' })).toBeNull();
  });
});

it('Goals has one way in', async () => {
  await visit('/goals');
  expect((await screen.findByRole('link', { name: /^Your Future Self/ })).getAttribute('href')).toBe('/goals/future');
});

function addDaysTo(day: string, n: number) { return new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10); }
