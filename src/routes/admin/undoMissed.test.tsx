import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as undo from '../../lib/undoMissed';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

// UNDO-MISS (Muheez, 22 Dec): an admin undoes a day that wrongly counted as missed.
vi.mock('../../lib/undoMissed', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/undoMissed')>();
  return { ...real, undoMissedDay: vi.fn() };
});
afterEach(() => vi.clearAllMocks());

const row = (id: string, first_name: string, day: string, more: Partial<undo.MissedDay> = {}): undo.MissedDay => ({
  day, pct: 16, blocked: false, must_missed: false, pardon_open: false, own: false, member: { id, first_name }, ...more,
});
function open(missed: undo.MissedDay[], role: 'admin' | 'member' = 'admin') {
  const view = renderApp('/admin/missed-days/undo', { spaces: [{ ...TEST_SPACE, role }] });
  view.queryClient.setQueryData(undo.undoMissedKey(TEST_SPACE.id), { missed, undone: [] } satisfies undo.MissedDays);
  return view;
}

describe('UNDO-MISS: Admin › Missed days › Undo a missed day', () => {
  it('asks for a reason, then says which days were undone', async () => {
    const user = userEvent.setup();
    vi.mocked(undo.undoMissedDay).mockResolvedValue({ kept_own: [], undone: [
      { user_id: 'h', first_name: 'Halimah', day: '2027-03-10', followed: false },
      { user_id: 'h', first_name: 'Halimah', day: '2027-03-11', followed: true },
      { user_id: 'z', first_name: 'Zainab', day: '2027-03-11', followed: true },
    ] });
    open([row('h', 'Halimah', '2027-03-10'), row('t', 'Tunde', '2027-03-09')]);
    await user.type(await screen.findByLabelText('Find a member'), 'hal');
    expect(screen.queryByRole('button', { name: /Tunde/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /Halimah · Wed,? 10 Mar/ }));
    const sheet = screen.getByRole('dialog', { name: 'Undo this missed day?' });
    expect(sheet.textContent).toContain("this can't be put back");
    const go = within(sheet).getByRole('button', { name: 'Undo the missed day' });
    expect(go.hasAttribute('disabled')).toBe(true);
    await user.type(within(sheet).getByLabelText('Why was it wrong?'), 'Ticks did not save that night');
    await user.click(go);
    expect(undo.undoMissedDay).toHaveBeenCalledWith(TEST_SPACE.id, 'h', '2027-03-10', 'Ticks did not save that night');
    expect((await screen.findByRole('status')).textContent).toMatch(/^Undone: Halimah, Wed,? 10 Mar\. Also undone, because they were missed only for that reason: Halimah, Thu,? 11 Mar; Zainab, Thu,? 11 Mar\.$/);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says when your own day stays missed', () => {
    expect(undo.undoneWords({ undone: [{ user_id: 'h', first_name: 'Halimah', day: '2027-03-10', followed: false }], kept_own: ['2027-03-12'] }))
      .toMatch(/^Undone: Halimah, Wed,? 10 Mar\. Your own day on Fri,? 12 Mar stays missed: another admin can undo it\.$/);
  });

  it('your own day and one the panel is voting on can\'t be picked, and say why', async () => {
    open([row('me', 'Amina', '2027-03-10', { own: true }), row('k', 'Kareem', '2027-03-09', { pardon_open: true })]);
    expect(await screen.findByText(/yours: another admin can undo it/)).toBeTruthy();
    expect(screen.getByText(/the pardon panel is voting on it/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Amina|Kareem/ })).toBeNull();
  });

  it('a blocked day points to the earlier one, and a refusal is explained', async () => {
    const user = userEvent.setup();
    vi.mocked(undo.undoMissedDay).mockRejectedValue(new Error('not_missed'));
    open([row('h', 'Halimah', '2027-03-11', { blocked: true, pct: 0 })]);
    await user.click(await screen.findByRole('button', { name: /Halimah.*blocked by something overdue/ }));
    expect(screen.getByText(/If the mistake was an earlier missed day, undo that one instead/)).toBeTruthy();
    await user.type(screen.getByLabelText('Why was it wrong?'), 'Ticks did not save');
    await user.click(screen.getByRole('button', { name: 'Undo the missed day' }));
    expect((await screen.findByRole('alert')).textContent).toBe('That day no longer counts as missed. Refresh and look again.');
  });

  it('Undone lately: an undo gives its reason and who, and a day the app put right says only that', async () => {
    const view = renderApp('/admin/missed-days/undo', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    const row = (id: string, more: Partial<undo.UndoneDay>): undo.UndoneDay =>
      ({ day: '2027-03-10', reason: 'The app was down.', followed: false, undone_at: '2027-03-12T09:00:00Z', by: 'Amina', member: { id, first_name: id }, ...more });
    view.queryClient.setQueryData(undo.undoMissedKey(TEST_SPACE.id), { missed: [], undone: [
      row('Halimah', {}), row('Zainab', { followed: true, by: null }), row('Yusuf', { reason: null, followed: true, by: null }),
    ] } satisfies undo.MissedDays);
    expect(await screen.findByText('“The app was down.” · Amina')).toBeTruthy();
    expect(screen.getByText('Followed from another day · “The app was down.” · an admin')).toBeTruthy();
    expect(screen.getByText('Put right by the app').parentElement?.textContent).toMatch(/^Yusuf · Wed,? 10 MarPut right by the app$/);
    expect(document.body.textContent).not.toMatch(/null/);
  });

  it('members can\'t open it', async () => {
    open([], 'member');
    expect(await screen.findByText('Only the group\'s owner and admins can undo a missed day.')).toBeTruthy();
  });
});
