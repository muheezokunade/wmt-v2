import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as pauses from '../../lib/pauseRequests';
import { goalsKey, isoDate, monthStart, type Goal } from '../../lib/goals';
import { membershipKey } from '../../lib/membership';
import { adminMembersKey } from '../../lib/adminMembers';
import { StoryCircle, storyStatus } from '../../components/ui';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/pauseRequests', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/pauseRequests')>();
  return {
    ...real,
    requestPause: vi.fn().mockResolvedValue('r-new'),
    cancelPauseRequest: vi.fn().mockResolvedValue(null),
    cancelBookedPause: vi.fn().mockResolvedValue(null),
    decidePauseRequest: vi.fn().mockResolvedValue(null),
    adminCreatePause: vi.fn().mockResolvedValue('r-admin'),
    adminEndPause: vi.fn().mockResolvedValue({ started: true, counted: 1, kept: 1 }),
  };
});
afterEach(() => { vi.clearAllMocks(); vi.useRealTimers(); });
/** Only the date is made up, so clicks and waits still run. */
const itIs = (at: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(at) });
const [LAST_MINUTE, MIDNIGHT] = ['2026-12-31T22:59:00Z', '2026-12-31T23:00:00Z']; // 11:59pm on 31 December and midnight, in Lagos

const today = isoDate(new Date());
const tomorrow = pauses.addDays(today, 1);
const reason = 'My mother is in hospital and I am with her.';

const GOALS: Goal[] = [{
  id: 'g1', month: monthStart(new Date(`${tomorrow}T12:00:00`)), pillar: 'faith', title: 'Closer to the Quran', why: null, target_value: 30,
  target_unit: 'days', position: 0, dropped_from: null,
  actions: [
    { id: 'a1', title: 'Read 2 pages', schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: true },
    { id: 'a2', title: 'Listen to a lecture', schedule: 'daily', days: null, anchor: 'evening', at_time: null, must: false },
  ],
}];

function openPause(requests: pauses.MyPauseRequest[] = []) {
  const view = renderApp('/you/grace/pause');
  view.queryClient.setQueryData(pauses.myPauseRequestsKey(TEST_SPACE.id), requests);
  view.queryClient.setQueryData(goalsKey(TEST_SPACE.id, TEST_USER.id, GOALS[0]!.month), GOALS);
  return view;
}

const mine = (over: Partial<pauses.MyPauseRequest> = {}): pauses.MyPauseRequest => ({
  id: 'r1', start_day: pauses.addDays(today, 3), end_day: pauses.addDays(today, 5), effective_from: null, all_actions: true, status: 'waiting',
  reason, note: null, has_photo: false, created_at: new Date().toISOString(), decided_at: null, by_admin: false, actions: [], ...over,
});

describe('Request a pause (PAUSE-REQUEST)', () => {
  it('PAUSE-REQUEST-UI-1: says nothing changes until an admin approves, needs a 20-character reason, and sends all actions', async () => {
    const user = userEvent.setup();
    openPause();
    expect(await screen.findByText(pauses.PAUSE_PENDING_LINE)).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Send request' }) as HTMLButtonElement;
    await user.type(screen.getByLabelText('Reason'), 'Too short');
    expect(send.disabled).toBe(true);
    await user.clear(screen.getByLabelText('Reason'));
    await user.type(screen.getByLabelText('Reason'), reason);
    await user.selectOptions(screen.getByLabelText('For'), '3');
    expect(send.disabled).toBe(false);
    await user.click(send);
    await waitFor(() => expect(pauses.requestPause).toHaveBeenCalledWith({
      spaceId: TEST_SPACE.id, start: tomorrow, end: pauses.addDays(tomorrow, 2), allActions: true, taskIds: [], reason, photo: null,
    }));
    expect(await screen.findByText(/Sent. An admin will look at it/)).toBeTruthy();
  });

  it('PAUSE-REQUEST-UI-2: some actions: her actions grouped by goal, and only the ticked ones are sent', async () => {
    const user = userEvent.setup();
    openPause();
    await user.click(await screen.findByRole('radio', { name: 'Some actions' }));
    const group = within(screen.getByRole('group', { name: 'Closer to the Quran' }));
    await user.click(group.getByRole('button', { name: 'Read 2 pages (MUST)' }));
    await user.type(screen.getByLabelText('Reason'), reason);
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(pauses.requestPause).toHaveBeenCalledWith(expect.objectContaining({ allActions: false, taskIds: ['a1'] })));
  });

  it('PAUSE-PRAYERS-UI-1: once every action is chosen, the five prayers are paused too; with only some, they stay on the list', async () => {
    const user = userEvent.setup();
    openPause();
    expect(await screen.findByText(pauses.PRAYERS_TOO)).toBeTruthy();          // All my actions
    await user.click(screen.getByRole('radio', { name: 'Some actions' }));
    expect(screen.queryByText(pauses.PRAYERS_TOO) ?? screen.queryByText(pauses.prayersStay(false, 'Your'))).toBeNull();   // nothing chosen yet
    const group = within(screen.getByRole('group', { name: 'Closer to the Quran' }));
    await user.click(group.getByRole('button', { name: 'Read 2 pages (MUST)' }));
    expect(screen.getByText(pauses.prayersStay(false, 'Your'))).toBeTruthy();
    await user.click(group.getByRole('button', { name: 'Listen to a lecture' }));
    expect(screen.getByText(pauses.PRAYERS_TOO)).toBeTruthy();
    expect(screen.queryByText(pauses.prayersStay(false, 'Your'))).toBeNull();
  });

  it('PAUSE-REQUEST-UI-3: shows each request with its status and the admin\'s note, and cancels one that waits', async () => {
    const user = userEvent.setup();
    openPause([mine(), mine({ id: 'r2', status: 'not_approved', note: 'Please book leave days instead.', start_day: pauses.addDays(today, -9), end_day: pauses.addDays(today, -8) })]);
    expect(await screen.findByText('WAITING FOR AN ADMIN')).toBeTruthy();
    expect(screen.getByText('NOT APPROVED')).toBeTruthy();
    expect(screen.getByText("Admin's note: “Please book leave days instead.”")).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel the request' }));
    await waitFor(() => expect(pauses.cancelPauseRequest).toHaveBeenCalledWith('r1'));
  });
});

describe('PAUSE-FOLLOWUPS: a pause booked before requests, and the photo box', () => {
  const booked = (over = {}) => ({ id: 'b1', start_day: pauses.addDays(today, 9), end_day: pauses.addDays(today, 15), created_at: '2026-12-10T09:00:00Z', ...over });
  const openBooked = (rows: ReturnType<typeof booked>[]) => {
    const view = openPause();
    view.queryClient.setQueryData(['pause-requests', 'booked', TEST_SPACE.id], rows);
    return view;
  };

  it('PAUSE-FOLLOWUPS-UI-1: a pause she booked herself shows, and she can cancel it before it starts', async () => {
    const user = userEvent.setup();
    openBooked([booked()]);
    expect(await screen.findByRole('heading', { name: 'Already booked' })).toBeTruthy();
    expect(screen.getByText('BOOKED')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel the pause' }));
    // UX Auditor (22 Dec): it asks first, since a new pause needs an admin.
    expect(pauses.cancelBookedPause).not.toHaveBeenCalled();
    const ask = within(screen.getByRole('dialog', { name: 'Cancel this pause?' }));
    expect(ask.getByText('To pause again, you’ll need to ask an admin.')).toBeTruthy();
    await user.click(ask.getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(pauses.cancelBookedPause).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel the pause' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel the pause' }));
    await waitFor(() => expect(pauses.cancelBookedPause).toHaveBeenCalledWith('b1'));
    expect(await screen.findByText('Pause cancelled.')).toBeTruthy();
  });

  it('PAUSE-FOLLOWUPS-UI-5: an approved pause asks too, and says when the fee moves back to', async () => {
    const user = userEvent.setup();
    const start = pauses.addDays(today, 3);
    const view = openPause([mine({ status: 'approved', effective_from: start, decided_at: LAST_MINUTE })]); // 3 days, all her actions
    view.queryClient.setQueryData(membershipKey(TEST_SPACE.id, TEST_USER.id), {
      subscription: { id: 's1', status: 'active', trial_ends_at: null, current_period_end: '2027-03-20T12:00:00Z', next_charge_at: '2027-03-20T12:00:00Z' },
      plan: null, card: null, payments: [],
    });
    await user.click(await screen.findByRole('button', { name: 'Cancel the pause' }));
    const ask = within(screen.getByRole('dialog', { name: 'Cancel this pause?' }));
    expect(ask.getByText('To pause again, you’ll need to ask an admin. Your next fee moves back from Sat 20 Mar to Wed 17 Mar.')).toBeTruthy();
    await user.click(ask.getByRole('button', { name: 'Cancel the pause' }));
    await waitFor(() => expect(pauses.cancelPauseRequest).toHaveBeenCalledWith('r1'));
  });

  const paying = {
    subscription: { id: 's1', status: 'active', trial_ends_at: null, current_period_end: '2027-03-20T12:00:00Z', next_charge_at: '2027-03-20T12:00:00Z' },
    plan: null, card: null, payments: [],
  };
  const inFreeDays = {
    subscription: { id: 's1', status: 'trialing', trial_ends_at: '2027-03-20T12:00:00Z', current_period_end: null, next_charge_at: null },
    plan: { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 }, card: null, payments: [],
  };

  it('PAUSE-FEE-UI-0: the words and the database go by the same date', () => {
    const sql = readFileSync('supabase/migrations/20270222996000_pause_keeps_fee_date.sql', 'utf8');
    expect(/select date '(\d{4}-\d{2}-\d{2})' {3}-- THE DATE/.exec(sql)?.[1]).toBe(pauses.PAUSE_FEE_RULE_FROM);
  });

  it('PAUSE-FEE-UI-1: cancelling a pause approved from midnight on, Lagos, says nothing about the fee; asked for before makes no difference', async () => {
    const user = userEvent.setup();
    const view = openPause([mine({ status: 'approved', effective_from: pauses.addDays(today, 3), created_at: LAST_MINUTE, decided_at: MIDNIGHT })]);
    view.queryClient.setQueryData(membershipKey(TEST_SPACE.id, TEST_USER.id), paying);
    await user.click(await screen.findByRole('button', { name: 'Cancel the pause' }));
    expect(within(screen.getByRole('dialog', { name: 'Cancel this pause?' })).getByText('To pause again, you’ll need to ask an admin.')).toBeTruthy();
  });

  it('PAUSE-FEE-UI-2: a pause she booked herself before the date, cancelled after it, still says the fee moves back', async () => {
    itIs('2027-01-05T09:00:00Z');
    const user = userEvent.setup();
    const view = openBooked([booked({ start_day: '2027-01-20', end_day: '2027-01-26' })]);
    view.queryClient.setQueryData(membershipKey(TEST_SPACE.id, TEST_USER.id), paying);
    await user.click(await screen.findByRole('button', { name: 'Cancel the pause' }));
    expect(screen.getByRole('dialog').textContent).toContain('Your next fee moves back from Sat 20 Mar to Sat 13 Mar.');
  });

  it('PAUSE-FEE-UI-3: asking for a pause: the fee line until 11:59pm on 31 December in Lagos, and none from midnight', async () => {
    const user = userEvent.setup();
    itIs(LAST_MINUTE);
    const before = openPause();
    before.queryClient.setQueryData(membershipKey(TEST_SPACE.id, TEST_USER.id), paying);
    expect(await screen.findByText(/Your next fee would move from Sat 20 Mar to Sat 27 Mar\.$/)).toBeTruthy();
    await user.click(screen.getByText('Some actions'));
    expect(screen.getByText(/Pausing some actions doesn’t change when your fee is due\.$/)).toBeTruthy();
    before.unmount();
    itIs(MIDNIGHT);
    openPause().queryClient.setQueryData(membershipKey(TEST_SPACE.id, TEST_USER.id), paying);
    expect(await screen.findByText(/^Your pause ends on .+ You start again on [^.]+\.\s*$/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\bfee\b/);
    await user.click(screen.getByText('Some actions'));
    expect(document.body.textContent).not.toMatch(/\bfee\b/);
  });

  it('PAUSE-FEE-UI-4: in the free days the same words, before and after', async () => {
    const user = userEvent.setup();
    for (const at of [LAST_MINUTE, MIDNIGHT]) {
      itIs(at);
      const view = openPause([mine({ status: 'approved', start_day: '2027-01-05', end_day: '2027-01-07', effective_from: '2027-01-05', decided_at: at })]);
      view.queryClient.setQueryData(membershipKey(TEST_SPACE.id, TEST_USER.id), inFreeDays);
      expect(await screen.findByText(/Your 10 days would end on Sat 27 Mar instead of Sat 20 Mar\.$/)).toBeTruthy();
      await user.click(screen.getByText('Some actions'));
      expect(screen.getByText(/Pausing some actions doesn’t change when your fee is due\.$/)).toBeTruthy();
      await user.click(screen.getByRole('button', { name: 'Cancel the pause' }));
      expect(screen.getByRole('dialog').textContent).toContain('Your 10 days end on Wed 17 Mar instead of Sat 20 Mar.');
      view.unmount();
    }
  });

  it('PAUSE-FOLLOWUPS-UI-6: the fee isn’t mentioned when it won’t move', () => {
    const sub = (over: object) => ({ id: 's1', status: 'active' as const, trial_ends_at: null, current_period_end: '2027-03-20T12:00:00Z', next_charge_at: '2027-03-20T12:00:00Z', ...over });
    expect(pauses.feeMoveLine(null, 3)).toBe('');
    expect(pauses.feeMoveLine(sub({ status: 'past_due' }), 3)).toBe('');
    expect(pauses.feeMoveLine(sub({ status: 'cancelled' }), 3)).toBe('');
    expect(pauses.feeMoveLine(sub({ next_charge_at: null }), 3)).toBe('');
    expect(pauses.feeMoveLine(sub({ status: 'trialing', next_charge_at: null, trial_ends_at: '2027-03-20T12:00:00Z' }), 3)).toBe(' Your free days end on Wed 17 Mar instead of Sat 20 Mar.');
  });

  it('PAUSE-FOLLOWUPS-UI-2: once it has started it only shows', async () => {
    openBooked([booked({ start_day: today })]);
    expect(await screen.findByText('BOOKED')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel the pause' })).toBeNull();
  });

  it('PAUSE-FOLLOWUPS-UI-3: after sending, the photo box is empty again', async () => {
    const user = userEvent.setup();
    openPause();
    await user.type(await screen.findByLabelText('Reason'), reason);
    const box = () => screen.getByLabelText(/^(Add a|Change the) photo/) as HTMLInputElement;
    const ticket = new File(['x'], 'ticket.png', { type: 'image/png' });
    await user.upload(box(), ticket);
    expect(screen.getByText('ticket.png')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.queryByText('ticket.png')).toBeNull();
    expect(box().files).toHaveLength(0);
    await user.upload(box(), ticket);
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    await screen.findByText(/Sent. An admin will look at it/);
    expect(vi.mocked(pauses.requestPause).mock.calls[0]![0].photo).toBe(ticket);
    expect(box().files).toHaveLength(0);
    expect(screen.queryByText('ticket.png')).toBeNull();
  });
});

/** FIND-MEMBER: who the box shows, and choosing one by typing. */
const found = () => within(screen.getByRole('list', { name: 'Members found' })).getAllByRole('button').map((b) => b.textContent);
const choose = async (user: ReturnType<typeof userEvent.setup>, letters: string, name: RegExp) => {
  await user.type(await screen.findByLabelText('Find a member'), letters);
  await user.click(screen.getByRole('button', { name }));
};

describe('Pause requests for admins (PAUSE-REQUEST)', () => {
  it('FIND-MEMBER-UI-1: by keyboard alone: find two alike, change your mind, and the one shown is the one paused', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/pause-requests', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(pauses.adminPauseRequestsKey(TEST_SPACE.id), []);
    const row = (user_id: string, first_name: string, family_name: string | null) => ({ user_id, first_name, family_name, email: null, joined_at: '2026-12-01T10:00:00Z' });
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), [row('a1', 'Aisha', 'Noor'), row('a2', 'Aisha', 'Sabr'), row('b1', 'Bilal', 'Noor')]);
    for (const id of ['a1', 'a2']) view.queryClient.setQueryData(pauses.memberTicksKey(TEST_SPACE.id, id), { today: 0, yesterday: 0 });
    (await screen.findByLabelText('Find a member')).focus();
    await user.keyboard('ais');
    expect(screen.getByText('2 members').getAttribute('role')).toBe('status');
    await user.tab();
    expect(document.activeElement?.textContent).toBe('Aisha · Noor · joined Dec 2026');
    await user.keyboard('{Enter}');
    // Shown in place of the box, and the keyboard is on the way to change them.
    const chosen = within(screen.getByRole('group', { name: 'Member' }));
    expect(chosen.getByText('Aisha · Noor · joined Dec 2026')).toBeTruthy();
    expect(screen.queryByLabelText('Find a member')).toBeNull();
    expect(document.activeElement).toBe(chosen.getByRole('button', { name: 'Change' }));
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByLabelText('Find a member'));
    await user.keyboard('aisha sabr');
    await user.tab();
    await user.keyboard('{Enter}');
    expect(screen.getByText('Aisha · Sabr · joined Dec 2026')).toBeTruthy();
    await user.type(screen.getByLabelText(/^Reason/), 'Raised on WhatsApp: in hospital this week.');
    await user.click(screen.getByRole('button', { name: 'Pause them' }));
    await user.click(await screen.findByRole('button', { name: 'Yes, pause Aisha' }));
    await waitFor(() => expect(pauses.adminCreatePause).toHaveBeenCalledWith(expect.objectContaining({ memberId: 'a2' })));
    // Done: nobody is chosen, and the message is there to read.
    expect(await screen.findByText(/^Aisha · Sabr: paused/)).toBeTruthy();
    expect(screen.getByLabelText('Find a member')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Pause them' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('FIND-MEMBER-UI-2: nobody found and more than eight each say so', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/pause-requests', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(pauses.adminPauseRequestsKey(TEST_SPACE.id), []);
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), Array.from({ length: 11 }, (_, i) => ({ user_id: `m${i}`, first_name: `Musa${i}`, family_name: 'Noor' })));
    const box = await screen.findByLabelText('Find a member');
    await user.type(box, 'xyz');
    expect(screen.getByText(/^Nobody by that name\./)).toBeTruthy();
    await user.clear(box);
    await user.type(box, 'mus');
    expect(found()).toHaveLength(8);
    await user.click(screen.getByRole('button', { name: 'Show 3 more' }));
    expect(found()).toHaveLength(11);
  });

  it('PAUSE-FOLLOWUPS-UI-4: "Pause a member" tells two members with one first name apart', async () => {
    const view = renderApp('/admin/pause-requests', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(pauses.adminPauseRequestsKey(TEST_SPACE.id), []);
    const row = (user_id: string, family_name: string | null, extra = {}) => ({ user_id, first_name: 'Aisha', family_name, email: `${user_id}@example.test`, ...extra });
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), [
      row('a1', 'Noor'), row('a2', 'Sabr'), row('a3', 'Sabr'), row('a4', null), row('a5', 'Falah', { membership_status: 'left' }),
    ]);
    // FIND-MEMBER: nobody is listed until something is typed; who has left isn't found.
    const box = await screen.findByLabelText('Find a member');
    expect(screen.queryByRole('list', { name: 'Members found' })).toBeNull();
    await userEvent.type(box, 'ais');
    // c599: every name with a near match shows what tells it apart, not only identical ones.
    expect(found()).toEqual([
      'Aisha · Noor · a1@example.test', 'Aisha · Sabr · a2@example.test', 'Aisha · Sabr · a3@example.test', 'Aisha · no family · a4@example.test',
    ]);
  });

  it('END-PAUSE-UI-3: names one or two letters apart: the list and the sheet tell them apart, and an existing pause is named', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/pause-requests', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(pauses.adminPauseRequestsKey(TEST_SPACE.id), [{
      ...waiting, id: 'r7', status: 'approved', all_actions: false, effective_from: today, start_day: today, end_day: pauses.addDays(today, 5),
      member: { id: 'z1', first_name: 'Zainab', time_zone: 'Africa/Lagos' },
    }]);
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), [
      { user_id: 'z1', first_name: 'Zainab', family_name: 'Sabr', role: 'admin', joined_at: '2026-11-03T10:00:00Z', email: null, gender: 'sister' },
      { user_id: 'z2', first_name: 'Zaynab', family_name: 'Sabr', role: 'member', joined_at: '2026-12-20T10:00:00Z', email: null },
      { user_id: 'b1', first_name: 'Bilal', family_name: 'Noor', role: 'member', joined_at: '2026-12-01T10:00:00Z', email: null },
    ]);
    view.queryClient.setQueryData(pauses.memberTicksKey(TEST_SPACE.id, 'z1'), { today: 0, yesterday: 0 });
    const box = await screen.findByLabelText('Find a member');
    await user.type(box, 'bil');
    expect(found()).toEqual(['Bilal · Noor']);
    await user.clear(box);
    await user.type(box, 'Zainab');
    expect(found()).toEqual(['Zainab · Sabr · joined Nov 2026', 'Zaynab · Sabr · joined Dec 2026']);
    await user.click(screen.getByRole('button', { name: 'Zainab · Sabr · joined Nov 2026' }));
    await user.type(screen.getByLabelText(/^Reason/), 'Raised on WhatsApp: in hospital this week.');
    await user.click(screen.getByRole('button', { name: 'Pause them' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Pause Zainab?' }));
    expect(sheet.getByText('Admin · joined Nov 2026')).toBeTruthy();
    expect(sheet.getByText('Zaynab has a similar name (Sabr, joined Dec 2026). You’ve chosen Zainab (Sabr, joined Nov 2026).')).toBeTruthy();
    expect(sheet.getByText(/The app won’t count her five daily prayers on those days either\./)).toBeTruthy();
    expect(sheet.getByText(/^Zainab already has a pause of some actions \(.*\)\. This one replaces it on the days they share\.$/)).toBeTruthy();
    expect(sheet.getByRole('button', { name: 'Yes, pause Zainab' })).toBeTruthy();
  });

  it('END-PAUSE-UI-4: already paused with all actions on every chosen day: nothing to add, so no button', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/pause-requests', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(pauses.adminPauseRequestsKey(TEST_SPACE.id), [{
      ...waiting, id: 'r8', status: 'approved', all_actions: true, effective_from: today, start_day: today, end_day: pauses.addDays(today, 9),
      member: { id: 'z1', first_name: 'Zainab', time_zone: 'Africa/Lagos' },
    }]);
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), [
      { user_id: 'z1', first_name: 'Zainab', family_name: 'Sabr', role: 'member', joined_at: '2026-11-03T10:00:00Z', email: null, gender: 'sister' },
    ]);
    view.queryClient.setQueryData(pauses.memberTicksKey(TEST_SPACE.id, 'z1'), { today: 0, yesterday: 0 });
    await choose(user, 'zai', /^Zainab/);
    await user.type(screen.getByLabelText(/^Reason/), 'Raised on WhatsApp: in hospital this week.');
    await user.click(screen.getByRole('button', { name: 'Pause them' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Pause Zainab?' }));
    expect(sheet.getByText('Zainab is already paused on all of these days.')).toBeTruthy();
    expect(sheet.queryByRole('button', { name: 'Yes, pause Zainab' })).toBeNull();
    expect(sheet.getByRole('button', { name: 'Choose someone else' })).toBeTruthy();
  });


  const waiting: pauses.AdminPauseRequest = {
    id: 'r1', status: 'waiting', start_day: '2027-03-11', end_day: '2027-03-12', effective_from: null, all_actions: false, reason,
    note: null, photo_file_id: null, created_at: '2027-03-10T09:00:00Z', decided_at: null, by_admin: false,
    member: { id: 'u2', first_name: 'Aisha', time_zone: 'Africa/Lagos' }, family: 'Sabr', actions: ['Read 2 pages'],
    history: { pauses: [{ start_day: '2027-01-04', end_day: '2027-01-10' }], partial_pauses: 0, leave_days: 2, pardons: 1, missed_days: 3 },
  };

  it('PAUSE-REQUEST-UI-4: shows who, her family, the actions, the reason and her last 90 days; not approving needs a note', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/pause-requests', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(pauses.adminPauseRequestsKey(TEST_SPACE.id), [waiting]);
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), []);
    const card = within(await screen.findByRole('region', { name: 'Aisha: pause request' }));
    expect(card.getByText('Aisha asks to pause · Sabr')).toBeTruthy();
    // CHANGE-REQUEST: the other list (action changes) can't be read here. The pause still shows, beside the error, and
    // the page doesn't give a count or say there's nothing more.
    expect((await screen.findByText(/We couldn't load the requests/)).closest('[role=alert]')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Waiting for an answer' })).toBeTruthy();
    expect(screen.queryByText('No requests waiting.')).toBeNull();
    expect(card.getByText('Actions: Read 2 pages')).toBeTruthy();
    expect(card.getByText(`“${reason}”`)).toBeTruthy();
    expect(card.getByText(/Last 90 days: paused Mon 4 Jan to Sun 10 Jan · 2 leave days · 1 pardon · 3 missed days/)).toBeTruthy();
    expect((card.getByRole('button', { name: "Don't approve" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(card.getByRole('button', { name: 'Approve' }));
    expect(pauses.decidePauseRequest).toHaveBeenCalledWith('r1', true, '');
  });

  it.each([
    [['missed_day'], 'Has something overdue: a missed-day item'],
    [['fee'], 'Has something overdue: their membership fee'],
    [['missed_day', 'fee'], 'Has something overdue: a missed-day item and their membership fee'],
    [[], null], [undefined, null],
  ] as const)('PAUSE-OVERDUE-UI-1: %j is shown on the request as %j', async (overdue, line) => {
    const view = renderApp('/admin/pause-requests', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(pauses.adminPauseRequestsKey(TEST_SPACE.id), [{ ...waiting, overdue }]);
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), []);
    const card = within(await screen.findByRole('region', { name: 'Aisha: pause request' }));
    expect(card.queryByText(/overdue/)?.textContent ?? null).toBe(line);
  });

  it('PAUSE-REQUEST-UI-5: an admin pauses a member directly, with a reason', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/pause-requests', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    view.queryClient.setQueryData(pauses.adminPauseRequestsKey(TEST_SPACE.id), []);
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), [{ user_id: 'u3', first_name: 'Bilal' }]);
    view.queryClient.setQueryData(pauses.memberTicksKey(TEST_SPACE.id, 'u3'), { today: 0, yesterday: 0 });
    await choose(user, 'bil', /^Bilal/);
    await user.type(screen.getByLabelText(/^Reason/), 'Raised on WhatsApp: his phone was stolen.');
    await user.click(screen.getByRole('button', { name: 'Pause them' }));
    // END-PAUSE (c591): nothing is saved until the check is answered.
    const sheet = within(await screen.findByRole('dialog', { name: 'Pause Bilal?' }));
    expect(pauses.adminCreatePause).not.toHaveBeenCalled();
    expect(sheet.queryByRole('alert')).toBeNull();
    await user.click(sheet.getByRole('button', { name: 'Yes, pause Bilal' }));
    await waitFor(() => expect(pauses.adminCreatePause).toHaveBeenCalledWith({
      spaceId: TEST_SPACE.id, memberId: 'u3', start: today, end: pauses.addDays(today, 2), reason: 'Raised on WhatsApp: his phone was stolen.',
    }));
  });

  it('END-PAUSE-UI-1: the check names a member who ticked today, and "Choose someone else" keeps the dates and reason', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/pause-requests', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    view.queryClient.setQueryData(pauses.adminPauseRequestsKey(TEST_SPACE.id), []);
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), [{ user_id: 'u3', first_name: 'Bilal', family_name: 'Sabr' }]);
    view.queryClient.setQueryData(pauses.memberTicksKey(TEST_SPACE.id, 'u3'), { today: 7, yesterday: 9 });
    await choose(user, 'bil', /^Bilal/);
    await user.selectOptions(screen.getByLabelText('For'), '5');
    await user.type(screen.getByLabelText(/^Reason/), 'Raised on WhatsApp: his phone was stolen.');
    await user.click(screen.getByRole('button', { name: 'Pause them' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Pause Bilal?' }));
    expect(sheet.getByText('Bilal · Sabr')).toBeTruthy();
    expect(sheet.getByRole('alert').textContent).toBe('Bilal ticked 7 actions today. Are you sure this is the right person?');
    expect(sheet.getByText(/The app won’t count their five daily prayers on those days either\./)).toBeTruthy();
    await user.click(sheet.getByRole('button', { name: 'Choose someone else' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    const box = screen.getByLabelText('Find a member') as HTMLInputElement;
    expect(box.value).toBe('');
    expect(document.activeElement).toBe(box);
    expect((screen.getByLabelText('For') as HTMLSelectElement).value).toBe('5');
    expect((screen.getByLabelText(/^Reason/) as HTMLTextAreaElement).value).toBe('Raised on WhatsApp: his phone was stolen.');
    expect(pauses.adminCreatePause).not.toHaveBeenCalled();
  });

  it('END-PAUSE-UI-2: ending a running pause: two ways, what each does, and a reason of 10 characters', async () => {
    const user = userEvent.setup();
    const running: pauses.AdminPauseRequest = {
      ...waiting, id: 'r9', status: 'approved', all_actions: true, start_day: pauses.addDays(today, -2), effective_from: pauses.addDays(today, -2),
      end_day: pauses.addDays(today, 4), decided_at: new Date().toISOString(), ending: { today },
    };
    const view = renderApp('/admin/pause-requests', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(pauses.adminPauseRequestsKey(TEST_SPACE.id), [running]);
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), []);
    view.queryClient.setQueryData(pauses.endPreviewKey('r9'), {
      today, fee_now: null,
      end: { started: true, counted: 0, kept: 2, fee_after: null }, mistake: { started: true, counted: 2, kept: 0, fee_after: null },
    });
    await user.click(await screen.findByRole('button', { name: 'End this pause' }));
    const sheet = within(screen.getByRole('dialog', { name: 'End Aisha’s pause?' }));
    expect(sheet.getByText(/The days already paused stay paused/)).toBeTruthy();
    await user.click(sheet.getByRole('radio', { name: 'It was a mistake: count the days too' }));
    expect(sheet.getByText('2 days will count.')).toBeTruthy();
    const endIt = sheet.getByRole('button', { name: 'End the pause' }) as HTMLButtonElement;
    await user.type(sheet.getByLabelText(/^Reason/), 'Too short');
    expect(endIt.disabled).toBe(true);
    await user.type(sheet.getByLabelText(/^Reason/), ' and now long enough');
    await user.click(endIt);
    await waitFor(() => expect(pauses.adminEndPause).toHaveBeenCalledWith('r9', true, 'Too short and now long enough'));
    expect(await screen.findByText('Ended. 1 day counts again, and they’ve been told.')).toBeTruthy();
  });

  it('PAUSE-PRAYERS-UI-2: the admin\'s card says whether the five prayers are paused too', async () => {
    const view = renderApp('/admin/pause-requests', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(pauses.adminPauseRequestsKey(TEST_SPACE.id), [
      { ...waiting, prayers_too: false },
      { ...waiting, id: 'r2', member: { id: 'u3', first_name: 'Hafsa', time_zone: 'Africa/Lagos' }, prayers_too: true },
      { ...waiting, id: 'r3', member: { id: 'u4', first_name: 'Maryam', time_zone: 'Africa/Lagos' } },
    ]);
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), []);
    expect(within(await screen.findByRole('region', { name: 'Aisha: pause request' })).getByText(pauses.prayersStay(false, 'Their'))).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Hafsa: pause request' })).getByText(pauses.PRAYERS_TOO_ADMIN)).toBeTruthy();
    // An older server sends no answer: the card says nothing rather than guess.
    const older = within(screen.getByRole('region', { name: 'Maryam: pause request' }));
    expect(older.queryByText(pauses.PRAYERS_TOO_ADMIN) ?? older.queryByText(pauses.prayersStay(false, 'Their'))).toBeNull();
  });

  it('PAUSE-PRAYERS-UI-3: an admin\'s own pause says the app won\'t count their prayers either', async () => {
    itIs(LAST_MINUTE);
    const view = renderApp('/admin/pause-requests', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    view.queryClient.setQueryData(pauses.adminPauseRequestsKey(TEST_SPACE.id), []);
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), []);
    const pausing = within(await screen.findByRole('region', { name: 'Pause a member' }));
    expect(pausing.getByText(`For an emergency raised another way, like on WhatsApp. It pauses all their actions and moves their fee. ${pauses.PRAYERS_TOO_ADMIN}`)).toBeTruthy();
  });

  it.each([
    [LAST_MINUTE, true, 'Their fee date moves 3 days later, from 20 Mar to 23 Mar.'], [MIDNIGHT, true, null], [LAST_MINUTE, false, null], [MIDNIGHT, false, null],
  ])('PAUSE-FEE-UI-5: "Pause a member" and its check at %s, paying %s: the fee line is %s', async (at, pays, line) => {
    itIs(at);
    const user = userEvent.setup();
    const view = renderApp('/admin/pause-requests', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    view.queryClient.setQueryData(pauses.adminPauseRequestsKey(TEST_SPACE.id), []);
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), [{
      user_id: 'u3', first_name: 'Bilal', subscription_status: pays ? 'active' : 'trialing', current_period_end: pays ? '2027-03-20T12:00:00Z' : null, trial_ends_at: pays ? null : '2027-03-20T12:00:00Z',
    }]);
    view.queryClient.setQueryData(pauses.memberTicksKey(TEST_SPACE.id, 'u3'), { today: 0, yesterday: 0 });
    const card = within(await screen.findByRole('region', { name: 'Pause a member' }));
    expect(card.getByText(`For an emergency raised another way, like on WhatsApp. It pauses all their actions${at === LAST_MINUTE ? ' and moves their fee' : ''}. ${pauses.PRAYERS_TOO_ADMIN}`)).toBeTruthy();
    await choose(user, 'bil', /^Bilal/);
    await user.type(screen.getByLabelText(/^Reason/), 'Raised on WhatsApp: his phone was stolen.');
    await user.click(screen.getByRole('button', { name: 'Pause them' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Pause Bilal?' }));
    expect(sheet.queryByText(/fee date/)?.textContent ?? null).toBe(line);
  });

  it('PAUSE-REQUEST-UI-6: members can\'t see them', async () => {
    renderApp('/admin/pause-requests');
    expect(await screen.findByText('Only the group owner and admins can see requests.')).toBeTruthy();
  });
});

describe('Family rings on a pause (PAUSE-REQUEST)', () => {
  it('PAUSE-REQUEST-UI-7: a member on a full pause shows as "on pause", before quiet or a %', () => {
    expect(storyStatus({ pct: 0, target: 80, quietDays: 5, paused: true })).toBe('paused');
    expect(storyStatus({ pct: 0, target: 80, paused: false })).toBe('behind');
    render(<StoryCircle name="Aisha" face="A" status="paused" />);
    expect(screen.getByRole('img', { name: 'Aisha, on pause' })).toBeTruthy();
  });

  it('WHATS-THIS (Dec-35): a short explainer on the request and on what to pause', async () => {
    const user = userEvent.setup();
    openPause();
    await user.click(await screen.findByRole('button', { name: 'About New request' }));
    expect(screen.getByRole('dialog', { name: 'New request' }).textContent).toMatch(/1 to 30\. An admin approves it or doesn't\. Until it's approved, your actions count as normal\./);
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.getByRole('button', { name: 'About What to pause' })).toBeTruthy();
  });
});
