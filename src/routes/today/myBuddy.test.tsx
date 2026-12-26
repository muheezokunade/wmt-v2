// MY-BUDDY (#27, Reviewer 20 Dec): Muheez: "there is nowhere to see your primary buddy". Today gets a
// "Your buddy" card and You a Buddy row; with no buddy, both say an admin will pair you soon.
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { buddyAction, buddyNoteForMeKey, myBuddy, NO_BUDDY } from '../../lib/buddy';
import { adminMembersKey, type AdminMember } from '../../lib/adminMembers';
import { missItemsKey, type MissItem } from '../../lib/missed';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/ticks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/ticks')>();
  return { ...real, flushTicks: vi.fn().mockResolvedValue({ sent: 0, refused: [], offline: true }) };
});
vi.mock('../../lib/overdue', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/overdue')>();
  return { ...real, fetchOverdue: vi.fn().mockResolvedValue([]) };
});

const family = (buddy: boolean): MyDay['family'] => ({
  id: 'f1', name: 'Falah',
  members: [
    { user_id: TEST_USER.id, first_name: 'Amina', me: true, buddy: false, pct: 50 },
    { user_id: 'b1', first_name: 'Aisha', me: false, buddy, pct: 75 },
    { user_id: 'm2', first_name: 'Hafsa', me: false, buddy: false, pct: 100 },
  ],
});
const day = (fam: MyDay['family']): MyDay => ({
  day: '2027-03-10', now: '2027-03-10T07:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [{ id: 't1', title: 'Pray Fajr on time', anchor: 'at_time', at_time: '05:20', must: false, goal_id: 'g1', pillar: 'faith', done: true }],
  result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
  family: fam, has_goals: true, plan_month: null,
});
const owed: MissItem = {
  id: 'n1', space_id: TEST_SPACE.id, owner_id: TEST_USER.id, member_id: 'b1', day: '2027-03-09', kind: 'buddy_note',
  due_at: '2099-03-10T08:00:00Z', min_seconds: 120, amount_kobo: null, status: 'open', note: null, submitted_at: null,
  member: { first_name: 'Aisha', gender: 'sister' },
};
const heard: MissItem = { ...owed, id: 'h1', owner_id: 'b1', member_id: TEST_USER.id, status: 'submitted', submitted_at: '2027-03-10T06:00:00Z' };

function today(fam: MyDay['family'], items: MissItem[] = [], forMe: MissItem | null = null) {
  const view = renderApp('/today');
  view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), items);
  view.queryClient.setQueryData(buddyNoteForMeKey(TEST_SPACE.id, TEST_USER.id), forMe);
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), day(fam));
  return view;
}

describe('MY-BUDDY: Today', () => {
  it('MY-BUDDY-1b: at the standard or over, it says on track', async () => {
    const at = family(true)!;
    today({ ...at, members: at.members.map((m) => (m.buddy ? { ...m, pct: 90 } : m)) });
    const card = within(await screen.findByRole('region', { name: 'Your buddy' }));
    // TODAY-BACK: the old row: the family name under the name, the % green on the right.
    expect(card.getByText('Falah family')).toBeTruthy();
    expect(card.getByText('90% today, on track')).toBeTruthy();
    expect(card.getByText('90%').closest('[data-tone]')!.getAttribute('data-tone')).toBe('good');
  });

  it('MY-BUDDY-1: a "Your buddy" card names the buddy, and their progress, and opens the family', async () => {
    today(family(true));
    const card = await screen.findByRole('region', { name: 'Your buddy' });
    const who = within(card).getByRole('link', { name: /Aisha/ });
    expect(who.getAttribute('href')).toBe('/community/family');
    expect(who.textContent).toBe('AIAishaFalah family75%today75% today'); // TODAY-BACK: the old row: family under the name, % on the right
    expect(within(card).getByText('See how their day is going.')).toBeTruthy();
    expect(within(card).getByRole('link', { name: 'Check on them' }).getAttribute('href')).toBe('/community/family');
  });

  it('MY-BUDDY-2: a voice note owed to the buddy is the action due now', async () => {
    const at = family(true)!;
    today({ ...at, members: at.members.map((m) => (m.buddy ? { ...m, pct: 90 } : m)) }, [owed]);
    const card = await screen.findByRole('region', { name: 'Your buddy' });
    expect(within(card).getByText(/^Send Aisha a voice note by \d+:\d\d[ap]m (today|tomorrow|\w+ \d+ \w+)\.$/)).toBeTruthy();
    // M-14: red words where a good day's % sits, and asked for once.
    expect(within(card).getByRole('link', { name: /Aisha/ }).textContent).toMatch(/^AIAishaMissed yesterday/);
    expect(within(card).getByText('Missed yesterday').className).toMatch(/subMissed/);
    expect(screen.getAllByRole('link', { name: 'Send voice note' })).toHaveLength(1);
    // M-14 (Reviewer, #830 26 Dec): at 90% the % still isn't green on the day after their miss.
    expect(within(card).getByText(/^\d+%$/).closest('[data-tone]')?.getAttribute('data-tone') ?? null).not.toBe('good');
    expect(within(card).getByRole('link', { name: 'Send voice note' }).getAttribute('href')).toBe('/today/item/n1');
  });

  const mine: MissItem = { ...owed, id: 'own', member_id: TEST_USER.id, kind: 'reflection_note', member: { first_name: 'Amina', gender: 'sister' } };
  it.each([['theirs first', [owed, mine]], ['mine first', [mine, owed]]])('when we both missed, my own day has its card and theirs is on their card (%s)', async (_, items) => {
    today(family(true), items);
    const card = await screen.findByRole('region', { name: 'Your buddy' });
    expect(within(card).getByRole('link', { name: 'Send voice note' }).getAttribute('href')).toBe('/today/item/n1');
    const next = screen.getByRole('region', { name: 'Next step' });
    expect(within(next).getByText(/^You missed yesterday\. Send your voice note by/)).toBeTruthy();
    const record = within(next).getByRole('link', { name: 'Send voice note' });
    expect(record.getAttribute('href')).toBe('/today/item/own');
    expect(record.className).toMatch(/secondary/); // TODAY-BACK: the old outlined button
  });

  it('an overdue note says which day they missed, and is asked for once, at the top', async () => {
    today(family(true), [{ ...owed, day: '2027-03-01', due_at: '2020-01-01T08:00:00Z' }]);
    const card = await screen.findByRole('region', { name: 'Your buddy' });
    expect(within(card).getByText('Missed Mon 1 Mar')).toBeTruthy();
    expect(within(card).queryByRole('link', { name: 'Send voice note' })).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Send voice note' })).toHaveLength(1);
    expect(within(screen.getByRole('region', { name: 'Ticking is paused' })).getByText(/overdue/)).toBeTruthy();
  });

  it('MY-BUDDY-3: a voice note from the buddy is there to listen to', async () => {
    today(family(true), [], heard);
    const card = await screen.findByRole('region', { name: 'Your buddy' });
    expect(within(card).getByText('Aisha sent you a voice note.')).toBeTruthy();
    expect(within(card).getByRole('link', { name: 'Listen' }).getAttribute('href')).toBe('/today/item/h1');
  });

  it('MY-BUDDY-4: no buddy (or no family yet) says an admin will pair you soon', async () => {
    const view = today(family(false));
    const card = await screen.findByRole('region', { name: 'Your buddy' });
    expect(within(card).getByText(NO_BUDDY)).toBeTruthy();
    expect(within(card).queryAllByRole('link')).toEqual([]);
    view.unmount();
    today(null);
    expect(within(await screen.findByRole('region', { name: 'Your buddy' })).getByText(NO_BUDDY)).toBeTruthy();
  });
});

describe('MY-BUDDY: the rules', () => {
  it('MY-BUDDY-5: only the flagged buddy counts, and an overdue note comes before listening', () => {
    expect(myBuddy({ family: family(false) })).toBeNull();
    const buddy = myBuddy({ family: family(true) })!;
    expect(buddy).toEqual({ userId: 'b1', firstName: 'Aisha', familyName: 'Falah family', pct: 75 });
    const late = { ...owed, due_at: '2027-03-10T08:00:00Z' };
    expect(buddyAction(buddy, [late], heard, 'Africa/Lagos', Date.parse('2027-03-10T09:00:00Z')))
      .toEqual({ text: 'Your voice note to Aisha is overdue.', label: 'Send voice note', to: '/today/item/n1', missed: '2027-03-09' });
    // A note owed to someone else in the family isn't the buddy's.
    expect(buddyAction(buddy, [{ ...owed, member_id: 'm2' }], null, 'Africa/Lagos').label).toBe('Check in');
  });

  it('SOLO: my_day\'s own buddy wins, wherever they are; a buddy in another family has no family name here', () => {
    const outside = { user_id: 'b2', first_name: 'Zainab', family_name: 'Nur', same_family: false, pct: 40, must_left: null };
    expect(myBuddy({ family: family(true), buddy: outside })).toEqual({ userId: 'b2', firstName: 'Zainab', familyName: '', pct: 40, mustLeft: null });
    expect(myBuddy({ family: null, buddy: { ...outside, same_family: true, family_name: 'Falah' } })?.familyName).toBe('Falah family');
    // 920000 on, null means no buddy, even if an old family row still marks one.
    expect(myBuddy({ family: family(true), buddy: null })).toBeNull();
  });

  it('SOLO: a buddy in my own family comes without their day from my_day, which is read from the family instead', () => {
    const inFamily = { user_id: 'b1', first_name: 'Aisha', family_name: 'Falah', same_family: true, pct: null, must_left: null, day_in_family: true };
    expect(myBuddy({ family: family(true), buddy: inFamily })).toEqual({ userId: 'b1', firstName: 'Aisha', familyName: 'Falah family', pct: 75, mustLeft: null });
    expect(myBuddy({ family: null, buddy: inFamily })?.pct).toBeNull();
  });
});

describe('MY-BUDDY: You', () => {
  const member = (id: string, extra: Partial<AdminMember>): AdminMember => ({
    user_id: id, first_name: id, gender: 'sister', email: null, role: 'member', membership_status: 'active', joined_at: '2027-01-01T00:00:00Z',
    time_zone: 'Africa/Lagos', family_id: 'f1', family_name: 'Falah', buddy_id: null, buddy_name: null, avg7: null, missed7: 0, blocked: false,
    quiet_days: 0, xp: 0, coins: 0, streak: 0, leave_left: null, subscription_status: null, trial_ends_at: null, current_period_end: null,
    grace_ends_at: null, pardon_reviewer: false, status: 'on_track', ...extra,
  });
  function you(pairs: Array<{ id: string; a: string; b: string; kind: 'buddy' | 'support' }>, admin = false) {
    const view = renderApp('/you', admin ? { spaces: [{ ...TEST_SPACE, role: 'admin' }] } : undefined);
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], {
      id: 'f1', name: 'Falah',
      members: [{ userId: TEST_USER.id, firstName: 'Amina', gender: 'sister' }, { userId: 'b1', firstName: 'Aisha', gender: 'sister' }],
      pairs,
    });
    // SOLO: You takes the buddy from my_day (private.buddy_card), as Today does. A support pair is no buddy there.
    const buddy = pairs.some((p) => p.kind === 'buddy') ? { user_id: 'b1', first_name: 'Aisha', family_name: 'Falah', same_family: true, pct: 75, must_left: null } : null;
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), { ...day(family(true)), buddy });
    if (admin) {
      view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), [
        member('a', { buddy_id: 'b' }), member('c', {}), member('d', {}), member('e', { status: 'inactive' }), member('g', { family_id: null }),
      ]);
    }
    return view;
  }

  it('MY-BUDDY-6: You has a "Your buddy" row, "Aisha · Falah family", opening the family', async () => {
    you([{ id: 'p1', a: TEST_USER.id, b: 'b1', kind: 'buddy' }]);
    const row = await screen.findByRole('link', { name: /^Your buddy/ });
    expect(row.textContent).toContain('Aisha');
    expect(row.textContent).toContain('Falah family');
    expect(row.getAttribute('href')).toBe('/community/family');
  });

  it('MY-BUDDY-7: a support pair is not a buddy: the card says an admin will pair you', async () => {
    you([{ id: 'p1', a: TEST_USER.id, b: 'b1', kind: 'support' }]);
    expect(await screen.findByText('No buddy yet')).toBeTruthy();
    expect(screen.getByText('An admin will pair you soon.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Your buddy/ })).toBeNull();
  });

  it('MY-BUDDY-8: admins see how many members are waiting for a buddy', async () => {
    you([], true);
    const row = await screen.findByRole('link', { name: /^Admin tools/ });
    expect(row.textContent).toContain('2 in a family with no buddy');
    // An admin with no buddy can put that right: the card opens Families.
    expect((await screen.findByRole('link', { name: /^Your buddy.*No buddy yet/ })).getAttribute('href')).toBe('/admin/families');
  });
});
