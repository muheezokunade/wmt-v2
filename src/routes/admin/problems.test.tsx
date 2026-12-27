import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as coachAnswers from '../../lib/coachAnswers';
import * as problems from '../../lib/problems';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

vi.mock('../../lib/problems', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/problems')>();
  return { ...real, reportProblem: vi.fn().mockResolvedValue(undefined), handleProblem: vi.fn().mockResolvedValue(undefined) };
});
afterEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

describe('Report a problem (Dec-58)', () => {
  it('sends the message with the screen the member came from', async () => {
    const user = userEvent.setup();
    sessionStorage.setItem('wmt.lastScreen', '/today');
    renderApp('/you/settings');
    await user.click(await screen.findByRole('button', { name: 'Report a problem' }));
    const sheet = screen.getByRole('dialog', { name: 'Report a problem' });
    expect(within(sheet).getByText(/the screen you were on \(Today\), the app version and the time/)).toBeTruthy();
    // WHATS-THIS (Dec-35): the field has its short explainer.
    expect(within(sheet).getByRole('button', { name: 'About What happened?' })).toBeTruthy();
    const send = within(sheet).getByRole('button', { name: 'Send report' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    await user.type(within(sheet).getByLabelText('What happened?'), 'Fajr did not stay ticked.');
    await user.click(send);
    await waitFor(() => expect(problems.reportProblem).toHaveBeenCalledWith(TEST_SPACE.id, 'Fajr did not stay ticked.', '/today'));
    expect(await screen.findByText('Thank you. An admin will look at it.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says so when it could not send, and keeps the words', async () => {
    const user = userEvent.setup();
    vi.mocked(problems.reportProblem).mockRejectedValueOnce(new Error('Failed to fetch'));
    renderApp('/you/settings');
    await user.click(await screen.findByRole('button', { name: 'Report a problem' }));
    const sheet = screen.getByRole('dialog', { name: 'Report a problem' });
    await user.type(within(sheet).getByLabelText('What happened?'), 'Close your day froze.');
    await user.click(within(sheet).getByRole('button', { name: 'Send report' }));
    expect(await within(sheet).findByText("Couldn't send that. Check your connection and try again.")).toBeTruthy();
    expect((within(sheet).getByLabelText('What happened?') as HTMLTextAreaElement).value).toBe('Close your day froze.');
  });
});

describe('Admin → Problems (Dec-58)', () => {
  const report = (over: Partial<problems.ProblemReport>): problems.ProblemReport => ({
    id: 'p1', user_id: 'u1', message: 'Fajr did not stay ticked.', screen: '/today', app_version: 'abc1234',
    created_at: '2027-03-01T08:00:00Z', handled_at: null, member: { first_name: 'Hafsa' }, ...over,
  });

  it('is for owners and admins only', async () => {
    renderApp('/admin/problems');
    expect(await screen.findByText('Only the group owner and admins can read problem reports.')).toBeTruthy();
  });

  it('lists what to look at, with the screen and version, and marks one handled', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/problems', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(problems.problemsKey(TEST_SPACE.id), [
      report({}),
      report({ id: 'p2', message: 'Old one', handled_at: '2027-03-02T08:00:00Z' }),
    ]);
    expect(await screen.findByText('Fajr did not stay ticked.')).toBeTruthy();
    // N-118: the screen by its name; the path and build are for whoever fixes it.
    expect(screen.getByText('On: Today')).toBeTruthy();
    // N-119: the time as the other admin pages write it (9am in Lagos).
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === 'Hafsa · Mon 1 Mar, 9:00am')).toBeTruthy();
    // N-119: her name opens her in Members.
    expect(screen.getByRole('link', { name: 'Hafsa' }).getAttribute('href')).toMatch(/^\/admin\/members\?member=/);
    const details = screen.getByText('For whoever fixes it: page /today, app version abc1234').closest('details')!;
    expect(details.open).toBe(false);
    await user.click(within(details).getByText('Details'));
    expect(details.open).toBe(true);
    expect(screen.queryByText('Old one')).toBeNull();
    expect(screen.getByRole('button', { name: 'To look at 1' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Mark handled' }));
    await waitFor(() => expect(problems.handleProblem).toHaveBeenCalledWith('p1', true));
    await user.click(screen.getByRole('button', { name: 'Handled' }));
    expect(await screen.findByText('Old one')).toBeTruthy();
  });

  it('N-119: with nothing to look at, says where members send them from', async () => {
    const view = renderApp('/admin/problems', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(problems.problemsKey(TEST_SPACE.id), []);
    expect(await screen.findByText('Nothing to look at. Members send these from Settings.')).toBeTruthy();
  });

  // COACH-REPORT: the owner alone, and never who sent one.
  const coach = [
    { id: 'r1', reason: 'religion', line: 'Not how I learnt it', answer: 'Read after Fajr.', version: 'abc', day: '2026-12-30', handled: false },
    { id: 'r2', reason: 'unkind', line: null, answer: null, version: null, day: '2026-12-29', handled: true },
  ];
  it('COACH-REPORT: the owner sees the coach answers in their own part, without a name, and marks one handled', async () => {
    const user = userEvent.setup();
    const handled = vi.spyOn(coachAnswers, 'handleCoachAnswer').mockResolvedValue(undefined);
    const view = renderApp('/admin/problems', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    view.queryClient.setQueryData(problems.problemsKey(TEST_SPACE.id), [report({})]);
    view.queryClient.setQueryData(coachAnswers.coachAnswersKey(TEST_SPACE.id), coach);
    const part = within(await screen.findByRole('region', { name: 'Coach answers' }));
    expect(screen.getByRole('button', { name: 'To look at 2' })).toBeTruthy();
    expect(part.getByText('A member · Wed 30 Dec')).toBeTruthy();
    expect(part.getByText('It’s about religion')).toBeTruthy();
    expect(part.getByText('Read after Fajr.')).toBeTruthy();
    expect(part.queryByRole('link')).toBeNull();
    await user.click(part.getByRole('button', { name: 'Mark handled' }));
    await waitFor(() => expect(handled).toHaveBeenCalledWith('r1', true));
    await user.click(screen.getByRole('button', { name: 'Handled' }));
    expect(await screen.findByText('They didn\'t send the answer.')).toBeTruthy();
  });

  it('COACH-REPORT: an admin sees no part for it, even with something in the cache', async () => {
    const view = renderApp('/admin/problems', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(problems.problemsKey(TEST_SPACE.id), [report({})]);
    view.queryClient.setQueryData(coachAnswers.coachAnswersKey(TEST_SPACE.id), coach);
    expect(await screen.findByText('Fajr did not stay ticked.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'To look at 1' })).toBeTruthy();
    expect(screen.queryByText('Coach answers')).toBeNull();
  });
});
