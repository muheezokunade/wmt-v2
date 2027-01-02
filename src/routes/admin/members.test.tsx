import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as adminMembers from '../../lib/adminMembers';
import * as families from '../../lib/families';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

vi.mock('../../lib/adminMembers', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/adminMembers')>();
  return { ...real, useAdminMembers: vi.fn(), moveFamilyMember: vi.fn(), setPardonReviewer: vi.fn(),
    useSupportPlan: vi.fn(() => ({ isLoading: false, data: null })), startSupportPlan: vi.fn(), endSupportPlan: vi.fn() };
});
vi.mock('../../lib/families', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/families')>();
  return { ...real, useFamiliesAdmin: vi.fn(), setBuddyPair: vi.fn(), setMemberGender: vi.fn() };
});

const base: adminMembers.AdminMember = {
  user_id: 'u', first_name: 'Name', gender: 'sister', email: 'n@example.test', role: 'member', membership_status: 'active',
  joined_at: '2026-05-04T09:00:00Z', time_zone: 'Africa/Lagos', family_id: 'f1', family_name: 'Ihsan', buddy_id: null, buddy_name: null,
  avg7: 88, missed7: 0, blocked: false, quiet_days: 0, xp: 2140, coins: 38, streak: 6, leave_left: 1,
  subscription_status: 'active', trial_ends_at: null, current_period_end: '2027-01-14T09:00:00Z', grace_ends_at: null,
  pardon_reviewer: false, status: 'on_track',
};
const MEMBERS: adminMembers.AdminMember[] = [
  { ...base, user_id: 'h', first_name: 'Halimah', avg7: 48, missed7: 3, status: 'at_risk' },
  { ...base, user_id: 'z', first_name: 'Zainab', quiet_days: 4, status: 'quiet' },
  { ...base, user_id: 'a', first_name: 'Aisha', family_id: 'f2', family_name: 'Falah', subscription_status: 'trialing', trial_ends_at: '2099-01-01T00:00:00Z' },
  { ...base, user_id: 'x', first_name: 'Xavier', gender: 'brother', membership_status: 'left', status: 'inactive', family_id: null, family_name: null },
];
const FAMILIES = {
  families: [
    { id: 'f1', name: 'Ihsan', members: [{ userId: 'h', firstName: 'Halimah', gender: 'sister' as const }, { userId: 'z', firstName: 'Zainab', gender: 'sister' as const }], pairs: [] },
    { id: 'f2', name: 'Falah', members: [{ userId: 'a', firstName: 'Aisha', gender: 'sister' as const }], pairs: [] },
  ],
  unassigned: [],
};

beforeEach(() => {
  vi.mocked(adminMembers.useAdminMembers).mockReturnValue({ data: MEMBERS, isPending: false, isError: false } as never);
  vi.mocked(families.useFamiliesAdmin).mockReturnValue({ data: FAMILIES } as never);
  vi.mocked(adminMembers.moveFamilyMember).mockResolvedValue();
  vi.mocked(adminMembers.setPardonReviewer).mockResolvedValue();
  vi.mocked(families.setBuddyPair).mockResolvedValue('pair');
});
afterEach(() => vi.clearAllMocks());

const asAdmin = { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] };

describe('Admin members (A-02)', () => {
  it('N-119: opens the member named in the address, as Problems links to her', async () => {
    renderApp('/admin/members?member=h', asAdmin);
    expect(await screen.findByRole('region', { name: 'Halimah' })).toBeTruthy();
  });

  it('is for owners and admins', async () => {
    renderApp('/admin/members');
    expect(await screen.findByText(/Only the group owner and admins/)).toBeTruthy();
  });

  it('M-58: puts whoever needs the admin first, and says how many', async () => {
    vi.mocked(adminMembers.useAdminMembers).mockReturnValue({
      data: [
        { ...base, user_id: '1', first_name: 'Aisha' },
        { ...base, user_id: '2', first_name: 'Bilqis', status: 'quiet', quiet_days: 3 },
        { ...base, user_id: '3', first_name: 'Chinedu', status: 'at_risk', missed7: 4 },
        { ...base, user_id: '4', first_name: 'Dawud', status: 'quiet', quiet_days: 60 },
        { ...base, user_id: '5', first_name: 'Esther', status: 'blocked', blocked: true },
      ],
      isPending: false, isError: false,
    } as never);
    renderApp('/admin/members', asAdmin);
    expect(await screen.findByText('3 need you today: 1 blocked, 1 at risk, 1 quiet for 14 days or more.')).toBeTruthy();
    const rows = screen.getAllByRole('button', { pressed: false }).map((b) => b.textContent ?? '').filter((t) => /Joined/.test(t));
    expect(rows.map((t) => /Aisha|Bilqis|Chinedu|Dawud|Esther/.exec(t)![0])).toEqual(['Esther', 'Chinedu', 'Dawud', 'Bilqis', 'Aisha']);
    expect(rows[2]).toContain('Quiet 60 days');
    expect(rows[4]).toContain('Joined May 2026'); // N-107
    expect(adminMembers.statusChip({ ...base, status: 'quiet', quiet_days: 13 }).tone).toBe('quiet');
    expect(adminMembers.statusChip({ ...base, status: 'quiet', quiet_days: 14 }).tone).toBe('warn');
    // N-108: "New" in the first week, not "On track" beside 0%.
    const joined = Date.parse('2027-03-01T09:00:00Z');
    expect(adminMembers.statusChip({ ...base, joined_at: '2027-03-01T09:00:00Z' }, joined + 6 * 86_400_000).label).toBe('New');
    expect(adminMembers.statusChip({ ...base, joined_at: '2027-03-01T09:00:00Z' }, joined + 7 * 86_400_000).label).toBe('On track');
    expect(adminMembers.needsLine([base])).toBe('Nobody needs you today.');
  });

  it('under No buddy, lists family by family, for pairing (Dec-57)', async () => {
    const user = userEvent.setup();
    vi.mocked(adminMembers.useAdminMembers).mockReturnValue({
      data: [
        { ...base, user_id: 'p1', first_name: 'Amina', buddy_id: 'p2', buddy_name: 'Bilqis' },
        { ...base, user_id: 'p2', first_name: 'Bilqis', buddy_id: 'p1', buddy_name: 'Amina' },
        { ...base, user_id: 'u1', first_name: 'Yusra' },
        { ...base, user_id: 'u2', first_name: 'Umar', gender: 'brother', family_id: 'f2', family_name: 'Falah' },
      ],
      isPending: false, isError: false,
    } as never);
    renderApp('/admin/members', asAdmin);
    await screen.findByText('Yusra');
    const names = () => screen.getAllByRole('button', { pressed: false }).map((b) => b.textContent ?? '').filter((s) => /Amina|Bilqis|Yusra|Umar/.test(s)).map((s) => /Amina|Bilqis|Yusra|Umar/.exec(s)![0]);
    expect(screen.getAllByText(/^No buddy$/)).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'No buddy 2' }));
    expect(names()).toEqual(['Umar', 'Yusra']);
  });

  // ADMIN-WAITING: Admin home's "Members with no buddy" opens here, on that list.
  it('opens on No buddy from Admin home', async () => {
    vi.mocked(adminMembers.useAdminMembers).mockReturnValue({
      data: [
        { ...base, user_id: 'p1', first_name: 'Amina', buddy_id: 'p2', buddy_name: 'Bilqis' },
        { ...base, user_id: 'p2', first_name: 'Bilqis', buddy_id: 'p1', buddy_name: 'Amina' },
        { ...base, user_id: 'u1', first_name: 'Yusra' },
      ],
      isPending: false, isError: false,
    } as never);
    renderApp('/admin/members?show=unpaired', asAdmin);
    await screen.findByText('Yusra');
    expect(screen.getByRole('button', { name: 'No buddy 1' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('Amina')).toBeNull();
  });

  it('lists active members with counts, filters and search', async () => {
    const user = userEvent.setup();
    renderApp('/admin/members', asAdmin);
    expect(await screen.findByText('3 active · 1 on trial · 1 inactive')).toBeTruthy();
    expect(screen.getAllByText('At risk')[0]).toBeTruthy();
    expect(screen.getByText('Quiet 4 days')).toBeTruthy();
    expect(screen.queryByText('Xavier')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'At risk 1' }));
    expect(screen.queryByText('Zainab')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Active 3' }));
    expect(screen.getByText(/1 inactive member is under Inactive\./)).toBeTruthy(); // N-122
    await user.type(screen.getByLabelText('Search members'), 'falah');
    expect(screen.getByText('Aisha')).toBeTruthy();
    expect(screen.queryByText('Halimah')).toBeNull();
  });

  it('SOLO: moving a solo member into a family keeps her buddy unless the admin unticks it', async () => {
    vi.mocked(adminMembers.useAdminMembers).mockReturnValue({ data: [...MEMBERS,
      { ...base, user_id: 's', first_name: 'Safiya', family_id: null, family_name: null, solo: true, buddy_id: 'a', buddy_name: 'Aisha' }],
    isPending: false, isError: false } as never);
    const user = userEvent.setup();
    renderApp('/admin/members?member=s', asAdmin);
    const detail = await screen.findByRole('region', { name: 'Safiya' });
    const keep = within(detail).getByRole('checkbox', { name: /Keep them as buddies/ }) as HTMLInputElement;
    expect(keep.checked).toBe(true);
    expect(within(detail).getByText(/Their buddy pair stays\./)).toBeTruthy();
    await user.selectOptions(within(detail).getByLabelText('Move family'), 'f2');
    await user.type(within(detail).getByLabelText('Reason for the move'), 'Wants a family now');
    await user.click(within(detail).getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(adminMembers.moveFamilyMember).toHaveBeenCalledWith('s', 'f2', 'Wants a family now', true));
  });

  it('moves a member with a reason, pairs a same-gender buddy and sets the pardon panel', async () => {
    const user = userEvent.setup();
    renderApp('/admin/members', asAdmin);
    await user.click(await screen.findByRole('button', { name: /Halimah/ }));
    const detail = screen.getByRole('region', { name: 'Halimah' });
    expect(within(detail).getByText('3 missed days in 7')).toBeTruthy();

    await user.selectOptions(within(detail).getByLabelText('Move family'), 'f2');
    const move = within(detail).getByRole('button', { name: 'Move' });
    expect(move.hasAttribute('disabled')).toBe(true); // no reason yet
    await user.type(within(detail).getByLabelText('Reason for the move'), 'Closer time zone');
    await user.click(move);
    await waitFor(() => expect(adminMembers.moveFamilyMember).toHaveBeenCalledWith('h', 'f2', 'Closer time zone', false));

    await user.type(within(detail).getByLabelText('Change buddy'), 'zai');
    await user.click(within(detail).getByRole('button', { name: /^Zainab/ }));
    expect(within(detail).getByRole('group', { name: 'New buddy' }).textContent).toContain('Zainab');
    await user.click(within(detail).getByRole('button', { name: 'Pair' }));
    await waitFor(() => expect(families.setBuddyPair).toHaveBeenCalledWith('f1', 'h', 'z', 'buddy', []));

    await user.click(within(detail).getByRole('switch', { name: /pardon panel/ }));
    await waitFor(() => expect(adminMembers.setPardonReviewer).toHaveBeenCalledWith(TEST_SPACE.id, 'h', true));
  });

  it('starts a support plan with a mentor, and ends one (D-06, audit 6 Dec)', async () => {
    const user = userEvent.setup();
    renderApp('/admin/members', asAdmin);
    await user.click(await screen.findByRole('button', { name: /Halimah/ }));
    const detail = screen.getByRole('region', { name: 'Halimah' });
    const start = () => within(detail).getByRole('button', { name: 'Start a support plan' }) as HTMLButtonElement;
    expect(start().disabled).toBe(false); // a plan can start with no mentor
    await user.type(within(detail).getByLabelText('Mentor'), 'zai');
    expect(start().disabled).toBe(true); // typed and not chosen: not "no mentor" by mistake
    await user.click(within(detail).getByRole('button', { name: /^Zainab/ }));
    await user.click(start());
    await waitFor(() => expect(adminMembers.startSupportPlan).toHaveBeenCalledWith(TEST_SPACE.id, 'h', 'z'));
  });

  it('shows an active support plan and ends it (D-06)', async () => {
    const user = userEvent.setup();
    vi.mocked(adminMembers.useSupportPlan).mockReturnValue({ isLoading: false, data: { id: 'plan-1', started_on: '2027-03-01', mentor_id: 'z', mentor: { first_name: 'Zainab' } } } as never);
    renderApp('/admin/members', asAdmin);
    await user.click(await screen.findByRole('button', { name: /Halimah/ }));
    const detail = screen.getByRole('region', { name: 'Halimah' });
    expect(within(detail).getByText('Since 1 Mar, with Zainab.')).toBeTruthy();
    await user.click(within(detail).getByRole('button', { name: 'End support plan' }));
    await waitFor(() => expect(adminMembers.endSupportPlan).toHaveBeenCalledWith('plan-1'));
  });

  it('changes brother or sister after asking (DEC-33, moved from Families by M-21)', async () => {
    const user = userEvent.setup();
    vi.mocked(families.setMemberGender).mockResolvedValue(1);
    renderApp('/admin/members', asAdmin);
    await user.click(await screen.findByRole('button', { name: /Halimah/ }));
    await user.click(screen.getByRole('button', { name: 'Change to brother' }));
    const sheet = screen.getByRole('dialog', { name: 'Change Halimah to brother?' });
    expect(families.setMemberGender).not.toHaveBeenCalled();
    await user.click(within(sheet).getByRole('button', { name: 'Change to brother' }));
    await waitFor(() => expect(families.setMemberGender).toHaveBeenCalledWith(TEST_SPACE.id, 'h', 'brother'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('MEMBERS-FILTERS: New, Paused, Nothing to tick, and the owner\'s numbers', () => {
  const DAY = 86_400_000;
  const when = (d: number) => new Date(Date.now() + d * DAY).toISOString();
  const LIST: adminMembers.AdminMember[] = [
    { ...base, user_id: 'n', first_name: 'Nafisa', joined_at: when(-3), nothing_to_tick: { why: 'starts', on: '2027-01-04' }, whatsapp: '+2348000000011' },
    { ...base, user_id: 'p', first_name: 'Rahma', paused_until: when(4).slice(0, 10), nothing_to_tick: null, whatsapp: null },
    { ...base, user_id: 't', first_name: 'Ticked', nothing_to_tick: null, whatsapp: '+447700900123' },
    { ...base, user_id: 's', first_name: 'Setting', set_up: false, nothing_to_tick: { why: 'starts', on: null }, joined_at: when(-1) },
    { ...base, user_id: 'g', first_name: 'Goalless', nothing_to_tick: { why: 'no_goals' } },
    { ...base, user_id: 'q', first_name: 'Quietened', nothing_to_tick: { why: 'paused' } },
    { ...base, user_id: 'w', first_name: 'Weekend', nothing_to_tick: { why: null } },
    { ...base, user_id: 'x', first_name: 'Xavier', membership_status: 'left', status: 'inactive', joined_at: when(-2), nothing_to_tick: null, paused_until: null },
  ];
  const row = (name: string) => screen.queryByText(name)?.closest('button') ?? null;
  const asOwner = { spaces: [{ ...TEST_SPACE, role: 'owner' as const }] };

  beforeEach(() => vi.mocked(adminMembers.useAdminMembers).mockReturnValue({ data: LIST, isPending: false, isError: false } as never));

  it('New: signed up here in the last 30 days, active only; Existing: everyone else who is active', async () => {
    const user = userEvent.setup();
    renderApp('/admin/members', asAdmin);
    await user.click(await screen.findByRole('button', { name: 'New 2' }));
    expect(row('Nafisa')).toBeTruthy();
    expect(row('Setting')).toBeTruthy();
    expect(row('Xavier')).toBeNull();
    expect(row('Ticked')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Existing 5' }));
    expect(row('Ticked')).toBeTruthy();
    expect(row('Rahma')).toBeTruthy();
    expect(row('Nafisa')).toBeNull();
    expect(row('Setting')).toBeNull();
    expect(row('Xavier')).toBeNull();
  });

  // OLD-AND-NEW (Muheez, 1 January): the members moved from the old app were all under New.
  it('someone moved from the old app is never new, by filter or by status', () => {
    const now = Date.parse('2027-01-01T13:00:00+01:00');
    const at = (joined_at: string) => ({ ...base, joined_at });
    const moved = at('2026-12-26T08:54:00+01:00');
    const signedUp = at('2026-12-26T09:19:00+01:00');
    expect([adminMembers.isNew(moved, now), adminMembers.isExisting(moved, now), adminMembers.statusChip(moved, now).label]).toEqual([false, true, 'On track']);
    expect([adminMembers.isNew(signedUp, now), adminMembers.isExisting(signedUp, now), adminMembers.statusChip(signedUp, now).label]).toEqual([true, false, 'New']);
    // After their first month a new member is an existing one.
    const later = Date.parse(signedUp.joined_at) + 30 * DAY;
    expect([adminMembers.isNew(signedUp, later - 1), adminMembers.isNew(signedUp, later), adminMembers.isExisting(signedUp, later)]).toEqual([true, false, true]);
    // Inactive is neither.
    expect([adminMembers.isNew({ ...signedUp, status: 'inactive' }, now), adminMembers.isExisting({ ...moved, status: 'inactive' }, now)]).toEqual([false, false]);
  });

  it('Paused: with the last day', async () => {
    const user = userEvent.setup();
    renderApp('/admin/members', asAdmin);
    await user.click(await screen.findByRole('button', { name: 'Paused 1' }));
    const last = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${when(4).slice(0, 10)}T12:00:00Z`));
    expect(row('Rahma')?.textContent).toContain(`Paused to ${last}`);
    expect(row('Nafisa')).toBeNull();
  });

  it('Nothing to tick: why, where admins may know it; not someone setting up or on a full pause', async () => {
    const user = userEvent.setup();
    renderApp('/admin/members', asAdmin);
    await user.click(await screen.findByRole('button', { name: 'Nothing to tick 4' }));
    expect(row('Nafisa')?.textContent).toContain('Starts Mon 4 Jan');
    expect(row('Goalless')?.textContent).toContain('No goals yet');
    expect(row('Quietened')?.textContent).toContain('All actions paused');
    expect(row('Weekend')?.textContent).not.toMatch(/Starts|No goals|paused|excused/i);
    expect(row('Rahma')).toBeNull();
    expect(row('Ticked')).toBeNull();
    expect(row('Setting')).toBeNull();
  });

  it('the filters come in the order Muheez looks for them, for admins too', async () => {
    renderApp('/admin/members', asAdmin);
    const group = await screen.findByRole('group', { name: 'Show' });
    expect(within(group).getAllByRole('button').map((b) => (b.textContent ?? '').replace(/\s*[\d\u2007]+$/, ''))).toEqual(
      ['Active', 'New', 'Existing', 'Paused', 'Nothing to tick', 'Inactive', 'At risk', 'Blocked', 'Quiet', 'On trial', 'No buddy', 'Not set up']);
  });

  it('the owner: the number under each name as a WhatsApp link, "No number" otherwise; the list asks for numbers', async () => {
    renderApp('/admin/members', asOwner);
    const link = await screen.findByRole('link', { name: 'WhatsApp Nafisa: +234 800 000 0011' });
    expect(link.getAttribute('href')).toBe('https://wa.me/2348000000011');
    expect(link.closest('button')).toBeNull();
    expect(screen.getByRole('link', { name: 'WhatsApp Ticked: +447700900123' }).getAttribute('href')).toBe('https://wa.me/447700900123');
    expect(screen.getAllByText('No number').length).toBe(5);   // Rahma, Setting, Goalless, Quietened, Weekend (Xavier is under Inactive)
    expect(vi.mocked(adminMembers.useAdminMembers)).toHaveBeenCalledWith(TEST_SPACE.id, true, true);
  });

  it('an admin: no numbers, and the list doesn\'t ask for them', async () => {
    renderApp('/admin/members', asAdmin);
    await screen.findByText('Nafisa');
    expect(screen.queryByRole('link', { name: /^WhatsApp/ })).toBeNull();
    expect(screen.queryByText('No number')).toBeNull();
    expect(vi.mocked(adminMembers.useAdminMembers)).toHaveBeenCalledWith(TEST_SPACE.id, true, false);
  });
});
