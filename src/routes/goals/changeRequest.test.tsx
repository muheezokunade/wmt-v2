import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as requests from '../../lib/actionRequests';
import { goalsKey, monthStart, type Goal } from '../../lib/goals';
import { adminPauseRequestsKey } from '../../lib/pauseRequests';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// CHANGE-REQUEST (Reviewer, 21 Dec): outside the month-end window a member asks to change or delete an action.
vi.mock('../../lib/actionRequests', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/actionRequests')>();
  return {
    ...real,
    requestActionChange: vi.fn().mockResolvedValue('r-new'),
    cancelActionRequest: vi.fn().mockResolvedValue(null),
    decideActionRequest: vi.fn().mockResolvedValue(null),
  };
});

const MID_MONTH = new Date(2027, 2, 15, 10, 0); // 15 Mar, 10:00: the window is closed
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MID_MONTH);
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const MARCH = '2027-03-01';
const GOAL: Goal = {
  id: 'g1', month: MARCH, pillar: 'faith', title: 'Closer to the Quran', why: null, target_value: 30, target_unit: 'days', position: 0, dropped_from: null,
  actions: [
    { id: 't1', series_id: 's1', title: 'Read 2 pages', schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: true, amount: 1, target: null },
    { id: 't2', series_id: 's2', title: 'Listen to a lecture', schedule: 'daily', days: null, anchor: 'evening', at_time: null, must: false, amount: 1, target: null },
  ],
};
const reason = 'My new shift starts at 6am on weekdays.';
const shape = (a: Goal['actions'][number]) => requests.shapeOf(a);

function open(path: Parameters<typeof renderApp>[0], mine: requests.MyActionRequest[] = [], goal: Goal = GOAL) {
  const view = renderApp(path);
  view.queryClient.setQueryData(goalsKey(TEST_SPACE.id, TEST_USER.id, MARCH), [goal]);
  view.queryClient.setQueryData(goalsKey(TEST_SPACE.id, TEST_USER.id, monthStart(MID_MONTH)), [goal]);
  view.queryClient.setQueryData(requests.myActionRequestsKey(TEST_SPACE.id), mine);
  return view;
}

describe('CHANGE-REQUEST: the fields side by side', () => {
  it('lists only what changes, as she reads it', () => {
    const before = shape(GOAL.actions[0]!);
    const after = { ...before, schedule: 'days' as const, days: [1, 3, 5], must: false };
    expect(requests.changes(before, after)).toEqual([
      { label: 'How often', before: 'Every day', after: 'Mon, Wed, Fri' },
      { label: 'MUST', before: 'Yes', after: 'No' },
    ]);
    expect(requests.changes(before, before)).toEqual([]);
  });
});

describe('CHANGE-REQUEST: the goal page', () => {
  it('mid-month, each saved action offers "Request a change", and a waiting one says so', async () => {
    open('/goals/g1/edit?month=2027-03-01', [{
      id: 'r1', kind: 'edit', task_id: 't2', series_id: 's2', goal_id: 'g1', before: shape(GOAL.actions[1]!), after: { ...shape(GOAL.actions[1]!), title: 'A lecture' },
      status: 'waiting', reason, note: null, has_photo: false, effective_from: null, created_at: '2027-03-14T09:00:00Z', decided_at: null,
    }]);
    const links = await screen.findAllByRole('link', { name: /Request a change|See your request/ });
    expect(links.map((l) => l.textContent)).toEqual(['Request a change', 'See your request']);
    expect(links[0]!.getAttribute('href')).toBe('/goals/g1/change/t1?month=2027-03-01');
    expect(screen.getByText('Change request: Waiting for an admin')).toBeTruthy();
  });
});

describe('CHANGE-REQUEST: asking', () => {
  it('an edit: old and new side by side, the line, then sent with the action as she wants it', async () => {
    const user = userEvent.setup({ advanceTimers: () => undefined });
    open('/goals/g1/change/t1?month=2027-03-01');
    await user.clear(await screen.findByLabelText('Action', { selector: 'input' }));
    await user.type(screen.getByLabelText('Action', { selector: 'input' }), 'Read 3 pages');
    await user.click(screen.getByRole('switch', { name: 'This is a MUST' }));
    const table = screen.getByRole('table', { name: 'What changes' });
    expect(within(table).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['ActionRead 2 pagesRead 3 pages', 'MUSTYesNo']);
    expect(screen.getByText(requests.CHANGE_PENDING_LINE)).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Send request' });
    expect(send.hasAttribute('disabled')).toBe(true); // no reason yet
    await user.type(screen.getByLabelText('Why?'), reason);
    await user.click(send);
    await waitFor(() => expect(requests.requestActionChange).toHaveBeenCalled());
    expect(vi.mocked(requests.requestActionChange).mock.calls[0]![0]).toMatchObject({
      taskId: 't1', kind: 'edit', reason, after: { ...shape(GOAL.actions[0]!), title: 'Read 3 pages', must: false },
    });
    expect(await screen.findByText(/Sent\. An admin will look at it/)).toBeTruthy();
  });

  it('nothing changed yet: it can\'t be sent', async () => {
    const user = userEvent.setup({ advanceTimers: () => undefined });
    open('/goals/g1/change/t1?month=2027-03-01');
    await user.type(await screen.findByLabelText('Why?'), reason);
    expect(screen.getByRole('button', { name: 'Send request' }).hasAttribute('disabled')).toBe(true);
  });

  it('a delete: picked, with a reason', async () => {
    const user = userEvent.setup({ advanceTimers: () => undefined });
    open('/goals/g1/change/t2?month=2027-03-01');
    await user.click(await screen.findByRole('radio', { name: 'Delete it' }));
    expect(screen.getByText(/stops from the day after it.s approved/)).toBeTruthy();
    await user.type(screen.getByLabelText('Why?'), reason);
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(requests.requestActionChange).toHaveBeenCalledWith(expect.objectContaining({ taskId: 't2', kind: 'delete', after: null })));
  });

  it('while one waits: no new request, and she can cancel it', async () => {
    const user = userEvent.setup({ advanceTimers: () => undefined });
    open('/goals/g1/change/t2?month=2027-03-01', [{
      id: 'r1', kind: 'delete', task_id: 't2', series_id: 's2', goal_id: 'g1', before: shape(GOAL.actions[1]!), after: null,
      status: 'waiting', reason, note: null, has_photo: false, effective_from: null, created_at: '2027-03-14T09:00:00Z', decided_at: null,
    }]);
    expect(await screen.findByText('WAITING FOR AN ADMIN')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send request' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Cancel the request' }));
    await waitFor(() => expect(requests.cancelActionRequest).toHaveBeenCalledWith('r1'));
  });

  it('not approved: she reads the admin\'s note', async () => {
    open('/goals/g1/change/t2?month=2027-03-01', [{
      id: 'r1', kind: 'delete', task_id: 't2', series_id: 's2', goal_id: 'g1', before: shape(GOAL.actions[1]!), after: null,
      status: 'not_approved', reason, note: 'Keep it until April', has_photo: false, effective_from: null, created_at: '2027-03-14T09:00:00Z', decided_at: '2027-03-14T12:00:00Z',
    }]);
    expect(await screen.findByText('NOT APPROVED')).toBeTruthy();
    expect(screen.getByText(/Keep it until April/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send request' })).toBeTruthy();
  });
});

describe('CHANGE-REQUEST: Admin › Requests', () => {
  it('pauses and changes in one list; a change shows before → after and is approved', async () => {
    const user = userEvent.setup({ advanceTimers: () => undefined });
    const view = renderApp('/admin/requests', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(adminPauseRequestsKey(TEST_SPACE.id), []);
    const before = shape(GOAL.actions[0]!);
    view.queryClient.setQueryData(requests.adminActionRequestsKey(TEST_SPACE.id), [{
      id: 'c1', kind: 'edit', status: 'waiting', before, after: { ...before, must: false }, reason, note: null, photo_file_id: null,
      effective_from: null, created_at: '2027-03-14T09:00:00Z', decided_at: null, goal: 'Closer to the Quran',
      member: { id: 'u4', first_name: 'Maryam', gender: 'sister', time_zone: 'Africa/Lagos' }, family: 'Sabr',
      history: { pause_requests: 1, change_requests: 0, pauses: [], leave_days: 2, pardons: 0, missed_days: 1 },
    }] satisfies requests.AdminActionRequest[]);
    expect(await screen.findByRole('heading', { name: 'Requests' })).toBeTruthy();
    const card = screen.getByRole('region', { name: 'Maryam: change request' });
    expect(within(card).getByRole('table', { name: 'Before and after' }).textContent).toContain('Yes');
    expect(within(card).getByText(/1 pause request/)).toBeTruthy();
    expect(within(card).getByRole('button', { name: "Don't approve" }).hasAttribute('disabled')).toBe(true);
    await user.click(within(card).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(requests.decideActionRequest).toHaveBeenCalledWith('c1', true, ''));
  });

  it('uses the member\'s own pronouns: he for a brother, she for a sister, they when it isn\'t set', async () => {
    const view = renderApp('/admin/requests', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(adminPauseRequestsKey(TEST_SPACE.id), []);
    const before = shape(GOAL.actions[0]!);
    const row = (id: string, first_name: string, gender: 'brother' | 'sister' | null, more: Partial<requests.AdminActionRequest>): requests.AdminActionRequest => ({
      id, kind: 'delete', status: 'waiting', before, after: null, reason, note: null, photo_file_id: null, effective_from: null,
      created_at: '2027-03-14T09:00:00Z', decided_at: null, goal: null, member: { id, first_name, gender, time_zone: 'Africa/Lagos' }, family: null,
      history: { pause_requests: 0, change_requests: 0, pauses: [], leave_days: 0, pardons: 0, missed_days: 0 }, ...more,
    });
    view.queryClient.setQueryData(requests.adminActionRequestsKey(TEST_SPACE.id), [
      row('b', 'Tunde', 'brother', {}),
      row('s', 'Maryam', 'sister', { kind: 'edit', after: { ...before, must: false } }),
      row('n', 'Sam', null, {}),
      row('bc', 'Yusuf', 'brother', { status: 'cancelled' }),
      row('sc', 'Aminat', 'sister', { status: 'cancelled' }),
    ]);
    expect((await screen.findByRole('region', { name: 'Tunde: delete request' })).textContent).toContain('His past days stay.');
    expect(screen.getByRole('region', { name: 'Maryam: change request' }).textContent).toContain('it starts on her next day.');
    expect(screen.getByRole('region', { name: 'Sam: delete request' }).textContent).toContain('Their past days stay.');
    expect(screen.getByText('He cancelled it')).toBeTruthy();
    expect(screen.getByText('She cancelled it')).toBeTruthy();
  });
});

describe('GOAL-SIM (Claude 4\'s read, 1): "Apply to my goal" brings the amount', () => {
  it('the editor opens with the simulated amount filled in and one line saying where it came from; nothing is saved', async () => {
    vi.setSystemTime(new Date(2027, 1, 28, 13, 0)); // 28 Feb, 13:00: March's window is open, so the action can be changed here
    open({ pathname: '/goals/g1/edit', search: `?month=${MARCH}`, state: { simulated: { actionId: 't1', amount: 3 } } });
    expect(await screen.findByText('From the simulator: 3 each time. Nothing changes until you tap Save.')).toBeTruthy();
    // The action opens; "Each tick counts as" is under More options.
    await userEvent.setup().click(await screen.findByRole('button', { name: /More options/ }));
    await waitFor(() => expect((document.querySelector('#action-amount') as HTMLInputElement | null)?.value).toBe('3'));
    expect(requests.requestActionChange).not.toHaveBeenCalled();
  });

  it('a running action outside the window: the request opens with the amount filled in, and only sends on its own button', async () => {
    open({ pathname: '/goals/g1/change/t1', search: `?month=${MARCH}`, state: { simulated: { actionId: 't1', amount: 3 } } });
    expect(await screen.findByText('From the simulator: 3 each time. Nothing changes until an admin says yes.')).toBeTruthy();
    expect(requests.requestActionChange).not.toHaveBeenCalled();
  });

  it('used once: the amount leaves the page\'s history, so going back or reloading doesn\'t fill it in again (Reviewer 14:18, C)', async () => {
    vi.setSystemTime(new Date(2027, 1, 28, 13, 0));
    const view = open({ pathname: '/goals/g1/edit', search: `?month=${MARCH}`, state: { simulated: { actionId: 't1', amount: 3 } } });
    await screen.findByText(/From the simulator: 3 each time/);
    await waitFor(() => expect(view.router.state.location.state).toBeNull());
    expect(view.router.state.location.pathname).toBe('/goals/g1/edit');
    expect(view.router.state.location.search).toBe(`?month=${MARCH}`);
  });

  it('the request screen takes it out of the history too, and keeps the amount', async () => {
    const view = open({ pathname: '/goals/g1/change/t1', search: `?month=${MARCH}`, state: { simulated: { actionId: 't1', amount: 3 } } });
    expect(await screen.findByText(/From the simulator: 3 each time/)).toBeTruthy();
    await waitFor(() => expect(view.router.state.location.state).toBeNull());
    expect(screen.getByText(/From the simulator: 3 each time/)).toBeTruthy();
  });

  it('after Start again, the line goes too', async () => {
    vi.setSystemTime(new Date(2027, 1, 28, 13, 0));
    const { keepGoalDraft, goalDraftKey } = await import('../../lib/goalDrafts');
    keepGoalDraft(goalDraftKey(TEST_USER.id, TEST_SPACE.id, 'g1'), { ...GOAL, title: 'Closer to the Quran, kept' }, GOAL);
    open({ pathname: '/goals/g1/edit', search: `?month=${MARCH}`, state: { simulated: { actionId: 't1', amount: 3 } } });
    await screen.findByText(/From the simulator: 3 each time/);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Start again' }));
    expect(screen.queryByText(/From the simulator/)).toBeNull();
  });

  it('GOAL-SIM 2: the action’s name follows its amount, in the request and in the editor; another number is left alone', async () => {
    const goal: Goal = { ...GOAL, actions: [{ ...GOAL.actions[0]!, title: 'Read 10 pages', amount: 10 }, { ...GOAL.actions[1]!, title: 'Read 2 pages of notes', amount: 5 }] };
    const go = async (path: string, actionId: string) => {
      const view = open({ pathname: path, search: `?month=${MARCH}`, state: { simulated: { actionId, amount: 15 } } }, [], goal);
      await screen.findByText(/From the simulator: 15 each time/);
      return view;
    };
    const request = await go('/goals/g1/change/t1', 't1');
    expect(screen.getByDisplayValue('Read 15 pages')).toBeTruthy();
    request.unmount();
    const other = await go('/goals/g1/change/t2', 't2');
    expect(screen.getByDisplayValue('Read 2 pages of notes')).toBeTruthy();
    other.unmount();
    vi.setSystemTime(new Date(2027, 1, 28, 13, 0)); // March's window is open, so the editor changes it
    await go('/goals/g1/edit', 't1');
    expect(await screen.findByDisplayValue('Read 15 pages')).toBeTruthy();
    expect(requests.requestActionChange).not.toHaveBeenCalled();
  });

  it('no simulated amount: the editor opens as before', async () => {
    open(`/goals/g1/edit?month=${MARCH}`);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText(/From the simulator/)).toBeNull();
  });
});
