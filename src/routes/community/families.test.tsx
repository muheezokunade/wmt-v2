import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as families from '../../lib/families';
import * as familySpace from '../../lib/familySpace';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/families', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/families')>();
  return { ...real, createFamily: vi.fn(), addFamilyMember: vi.fn(), setBuddyPair: vi.fn(), removeFamilyMember: vi.fn(), setMemberGender: vi.fn() };
});
vi.mock('../../lib/familySpace', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/familySpace')>();
  return { ...real, nudgeFamilyMember: vi.fn(), postFamilyMessage: vi.fn() };
});
afterEach(() => vi.clearAllMocks());

const names = ['Abdullah', 'Yusuf', 'Halimah', 'Zainab', 'Ibrahim', 'Maryam', 'Tunde', 'Aisha', 'Kareem'];
const FAMILY: families.Family = {
  id: 'fam-1',
  name: 'Ihsan',
  members: [
    { userId: TEST_USER.id, firstName: 'Amina', gender: 'sister' },
    ...names.map((n, i) => ({ userId: `u${i}`, firstName: n, gender: (i % 2 ? 'sister' : 'brother') as families.Gender })),
  ],
  pairs: [{ id: 'p1', a: TEST_USER.id, b: 'u3', kind: 'buddy' }],
};

describe('family helpers (D-07)', () => {
  it('makes initials and finds my buddy', () => {
    expect(families.initials('Amina')).toBe('AM');
    expect(families.initials('Abdul Rahman')).toBe('AR');
    expect(families.initials(null)).toBe('?');
    expect(families.buddyOf(FAMILY, TEST_USER.id)?.firstName).toBe('Zainab');
  });

  it('words the database refusals for admins', () => {
    expect(families.familyMessage(new Error('mixed_gender_buddies'))).toBe('Buddies must both be brothers or both be sisters.');
    expect(families.familyMessage(new Error('family_full'))).toBe('That family already has ten members.');
  });
});

describe('Family space (D-07)', () => {
  it('shows all ten members, me first, and my buddy', async () => {
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
    expect(await screen.findByRole('heading', { name: 'Ihsan family' })).toBeTruthy();
    expect(screen.getByText('10 members · your buddy is Zainab')).toBeTruthy();
    const people = screen.getAllByRole('listitem');
    expect(people).toHaveLength(10);
    expect(people[0]?.textContent).toContain('You');
    expect(screen.getByText('Your buddy')).toBeTruthy();
    expect(screen.getByText('Family target 80%')).toBeTruthy();
  });

  it('FAMILY-MUST: at 80% or more with a non-negotiable open, the % says so, with a Nudge', async () => {
    const user = userEvent.setup();
    vi.mocked(familySpace.nudgeFamilyMember).mockResolvedValue('sent');
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
    const others = FAMILY.members.filter((m) => m.userId !== TEST_USER.id);
    view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), {
      id: FAMILY.id, name: FAMILY.name, target: 80, week_pct: 74,
      members: [
        { user_id: TEST_USER.id, first_name: 'Me', me: true, buddy: false, pct: 100, quiet_days: null },
        { user_id: others[0]!.userId, first_name: 'Abdullah', me: false, buddy: false, pct: 85, quiet_days: 0, must_left: 1 },
        { user_id: others[1]!.userId, first_name: 'Yusuf', me: false, buddy: false, pct: 90, quiet_days: 0, must_left: null },
      ],
    });
    view.queryClient.setQueryData(familySpace.threadKey(FAMILY.id), []);
    expect(await screen.findByLabelText('Abdullah: 85% today, 1 non-negotiable left')).toBeTruthy();
    expect(screen.getByLabelText('Yusuf: 90% today')).toBeTruthy();
    const row = screen.getByRole('region', { name: 'A non-negotiable left' });
    expect(row.textContent).toContain('Abdullah is at 85% with 1 non-negotiable left.');
    await user.click(screen.getByRole('button', { name: 'Nudge' }));
    expect(familySpace.nudgeFamilyMember).toHaveBeenCalledWith(TEST_SPACE.id, others[0]!.userId);
  });

  it('shows today, the quiet alert with Nudge, and the check-in thread (D-13)', async () => {
    const user = userEvent.setup();
    vi.mocked(familySpace.nudgeFamilyMember).mockResolvedValue('sent');
    vi.mocked(familySpace.postFamilyMessage).mockResolvedValue();
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
    const others = FAMILY.members.filter((m) => m.userId !== TEST_USER.id);
    view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), {
      id: FAMILY.id, name: FAMILY.name, target: 80, week_pct: 74,
      members: [
        { user_id: TEST_USER.id, first_name: 'Me', me: true, buddy: false, pct: 100, quiet_days: null },
        { user_id: others[0]!.userId, first_name: others[0]!.firstName, me: false, buddy: false, pct: 0, quiet_days: 2 },
      ],
    });
    view.queryClient.setQueryData(familySpace.threadKey(FAMILY.id), [
      { id: 'p1', author_id: null, kind: 'prompt', body: 'Thursday check-in: how is your week going?', created_at: '2027-03-11T07:00:00Z' },
      { id: 'p2', author_id: others[0]!.userId, kind: 'text', body: 'Alhamdulillah, a good week', created_at: '2027-03-11T08:00:00Z' },
    ]);
    expect(await screen.findByText('74')).toBeTruthy();
    expect(screen.getByText('100%')).toBeTruthy();
    expect(screen.getByText(/hasn.t ticked anything for 2 days/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Nudge' }));
    expect(familySpace.nudgeFamilyMember).toHaveBeenCalledWith(TEST_SPACE.id, others[0]!.userId);
    expect(await screen.findByText('Nudge sent. They get a notification.')).toBeTruthy();
    expect(screen.getByText(/^WMT check-in · /)).toBeTruthy();
    expect(screen.getByText('Alhamdulillah, a good week')).toBeTruthy();
    await user.type(screen.getByLabelText('Message to your family'), 'Salaam all');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(familySpace.postFamilyMessage).toHaveBeenCalledWith(TEST_SPACE.id, 'Salaam all');
  });

  it("opens for the staging owner's shape: three members, a support pair but no buddy (Reviewer, 12 Dec)", async () => {
    const view = renderApp('/community/family');
    const small: families.Family = {
      id: 'fam-2', name: 'Test family',
      members: [{ userId: TEST_USER.id, firstName: 'Me', gender: 'brother' }, { userId: 'o1', firstName: 'Bilal', gender: 'brother' }, { userId: 'o2', firstName: 'Umar', gender: 'brother' }],
      pairs: [{ id: 'p1', a: 'o1', b: 'o2', kind: 'buddy' }, { id: 'p2', a: TEST_USER.id, b: 'o1', kind: 'support' }],
    };
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], small);
    view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), {
      id: small.id, name: small.name, target: 80, week_pct: 0,
      members: [
        { user_id: TEST_USER.id, first_name: 'Me', me: true, buddy: false, pct: 0, quiet_days: null },
        { user_id: 'o1', first_name: 'Bilal', me: false, buddy: false, pct: 0, quiet_days: 0 },
        { user_id: 'o2', first_name: 'Umar', me: false, buddy: false, pct: 0, quiet_days: 3 },
      ],
    });
    view.queryClient.setQueryData(familySpace.threadKey(small.id), [
      { id: 't1', author_id: 'o1', kind: 'text', body: 'Salaam', created_at: '2026-12-03T08:00:00Z', voice_file_id: null, voice: null },
      { id: 't2', author_id: null, kind: 'prompt', body: 'Check-in', created_at: '2026-12-10T07:00:00Z', voice_file_id: null, voice: null },
    ]);
    expect(await screen.findByRole('heading', { name: 'Test family' })).toBeTruthy();
    expect(screen.getByText('3 members')).toBeTruthy();
    expect(screen.queryByText('Your buddy')).toBeNull();
    expect(screen.getByText(/Umar/, { selector: 'strong' })).toBeTruthy();
    expect(screen.getByText('Salaam')).toBeTruthy();
  });

  it('plays voice notes in the thread and offers to record one (D-13 follow-up)', async () => {
    const user = userEvent.setup();
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], FAMILY);
    const others = FAMILY.members.filter((m) => m.userId !== TEST_USER.id);
    view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), {
      id: FAMILY.id, name: FAMILY.name, target: 80, week_pct: 74,
      members: [{ user_id: TEST_USER.id, first_name: 'Me', me: true, buddy: false, pct: 100, quiet_days: null }],
    });
    view.queryClient.setQueryData(familySpace.threadKey(FAMILY.id), [
      { id: 'v1', author_id: others[0]!.userId, kind: 'text', body: '', created_at: '2027-03-11T08:00:00Z',
        voice_file_id: 'file-1', voice: { duration_seconds: 42 } },
    ]);
    expect(await screen.findByRole('button', { name: new RegExp(`Play voice note from ${others[0]!.firstName}, 0:42`) })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Record a voice note' }));
    expect(screen.getByRole('button', { name: 'Cancel voice note' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel voice note' }));
    expect(screen.getByRole('button', { name: 'Record a voice note' })).toBeTruthy();
  });

  it('tells a member without a family that one is coming', async () => {
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], null);
    expect(await screen.findByText("We'll match you with a family within 24 hours.")).toBeTruthy();
  });

  it('QA-1g: tells an owner or admin without a family where every family is', async () => {
    for (const role of ['owner', 'admin'] as const) {
      const view = renderApp('/community/family', { spaces: [{ ...TEST_SPACE, role }] });
      view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], null);
      expect((await screen.findByText(/You're not in a family/)).textContent)
        .toBe("You're not in a family. Admins can see every family in Admin › Families.");
      expect(screen.getByRole('link', { name: 'Admin › Families' }).getAttribute('href')).toBe('/admin/families');
      expect(screen.queryByText(/within 24 hours/)).toBeNull();
      // The sky ends under the words, so the skyline is never behind them.
      expect(screen.getByText(/You're not in a family/).closest('[data-sky-end]')).toBeTruthy();
      view.unmount();
    }
  });
});

describe('Building families (D-07, owners and admins)', () => {
  it('is closed to members', async () => {
    renderApp('/admin/families');
    expect(await screen.findByText('Only the group owner and admins can build families.')).toBeTruthy();
  });

  it('lets an admin create a family, add a member and pair buddies', async () => {
    const user = userEvent.setup();
    vi.mocked(families.createFamily).mockResolvedValue('fam-2');
    vi.mocked(families.setBuddyPair).mockRejectedValue(new Error('mixed_gender_buddies'));
    const admin = { ...TEST_SPACE, role: 'admin' as const };
    const view = renderApp('/admin/families', { spaces: [admin] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], {
      families: [FAMILY],
      unassigned: [{ userId: 'new', firstName: 'Bilal', gender: 'brother' }],
    });
    await user.type(await screen.findByLabelText('New family'), 'Noor');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(families.createFamily).toHaveBeenCalledWith(TEST_SPACE.id, 'Noor'));

    const card = within(screen.getByRole('region', { name: 'Ihsan family' }));
    expect(card.queryByRole('button', { name: 'Add member' })).toBeNull(); // ten already: full
    expect(screen.queryByRole('combobox')).toBeNull(); // N-109: no forms until one is asked for
    await user.click(card.getByRole('button', { name: 'Pair two members' }));
    await user.selectOptions(screen.getByLabelText('First member'), 'u0');
    // Buddies are the same gender (DEC-25), so only brothers are offered to Abdullah.
    const second = screen.getByLabelText('Second member');
    expect([...second.querySelectorAll('option')].slice(1).every((o) => o.textContent?.includes('(brother)'))).toBe(true);
    await user.selectOptions(second, 'u2');
    await user.click(screen.getByRole('button', { name: 'Pair them' }));
    expect(families.setBuddyPair).toHaveBeenCalledWith('fam-1', 'u0', 'u2', 'buddy');
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toBe('Buddies must both be brothers or both be sisters.');
  });

  it('M-21: Remove says who it affects and asks, and brother or sister is not beside it', async () => {
    const user = userEvent.setup();
    vi.mocked(families.removeFamilyMember).mockResolvedValue(undefined as never);
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    const family = { id: 'fam-9', name: 'Sabr', members: [{ userId: 'h', firstName: 'Hafsa', gender: 'sister' as const }, { userId: 'z', firstName: 'Zainab', gender: 'sister' as const }],
      pairs: [{ id: 'p', a: 'h', b: 'z', kind: 'buddy' as const }] };
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [family], unassigned: [] });
    await user.click(await screen.findByRole('button', { name: 'Remove Hafsa' }));
    const sheet = screen.getByRole('dialog', { name: 'Remove Hafsa from Sabr family?' });
    expect(sheet.textContent).toContain('The pair with Zainab ends tomorrow too, so both will need a new buddy.');
    expect(families.removeFamilyMember).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Keep' }));
    expect(families.removeFamilyMember).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remove Hafsa' }));
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(families.removeFamilyMember).toHaveBeenCalledWith('fam-9', 'h'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('button', { name: /Make (brother|sister)/ })).toBeNull();
  });

  it('N-109: each row says who their buddy is, and a new pair says which one it ends', async () => {
    const user = userEvent.setup();
    vi.mocked(families.setBuddyPair).mockResolvedValue('p9');
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], {
      families: [{ ...FAMILY, pairs: [...FAMILY.pairs, { id: 'p2', a: 'u0', b: 'u1', kind: 'support' }] }], unassigned: [],
    });
    expect((await screen.findAllByText('Buddy: Amina'))).toHaveLength(1);
    expect(screen.getByText('Buddy: Zainab')).toBeTruthy();
    expect(screen.getByText('Support: Yusuf')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Pair two members' }));
    await user.selectOptions(screen.getByLabelText('First member'), 'u3'); // Zainab, Amina's buddy
    expect(screen.getByLabelText('Second member').textContent).not.toContain('Amina'); // paired already
    await user.selectOptions(screen.getByLabelText('Second member'), 'u1');
    expect(screen.getByText('Zainab and Amina stop being buddies today.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Pair them' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(families.setBuddyPair).toHaveBeenCalledWith('fam-1', 'u3', 'u1', 'buddy');
  });

  it('N-109: a support link joins any two; Add member lists only people with no family', async () => {
    const user = userEvent.setup();
    vi.mocked(families.addFamilyMember).mockResolvedValue(undefined as never);
    const small = { ...FAMILY, members: FAMILY.members.slice(0, 3), pairs: [] };
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [small], unassigned: [{ userId: 'n1', firstName: 'Bilal', gender: 'brother' }] });
    await user.click(await screen.findByRole('button', { name: 'Pair two members' }));
    await user.selectOptions(screen.getByLabelText('Kind of pair'), 'support');
    expect(screen.getByText(/Nobody owes a voice note/)).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('First member'), TEST_USER.id);
    expect(screen.getByLabelText('Second member').textContent).toContain('Abdullah (brother)');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Add member' }));
    const who = screen.getByLabelText('Member with no family yet');
    expect([...who.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Choose a member', 'Bilal (brother)']);
    await user.selectOptions(who, 'n1');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(families.addFamilyMember).toHaveBeenCalledWith('fam-1', 'n1'));
    expect((await screen.findByRole('status')).textContent).toBe('Bilal added.');
  });

  it('N-109: someone with no name yet is told apart by the day they joined', async () => {
    const user = userEvent.setup();
    vi.mocked(families.addFamilyMember).mockResolvedValue(undefined as never);
    const noName = (userId: string, joinedAt: string) => ({ userId, firstName: null, gender: null, joinedAt });
    const small = { ...FAMILY, members: [...FAMILY.members.slice(0, 2), noName('x1', '2026-12-18T09:00:00Z')], pairs: [] };
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [small], unassigned: [noName('n1', '2026-12-19T09:00:00Z'), noName('n2', '2026-12-20T23:30:00Z')] });
    expect(await screen.findByRole('button', { name: 'Remove No name yet, joined 18 Dec' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Add member' }));
    const who = screen.getByLabelText('Member with no family yet');
    expect([...who.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Choose a member',
      'No name yet, joined 19 Dec (brother or sister not set)', 'No name yet, joined 21 Dec (brother or sister not set)']); // the day in Lagos
    await user.selectOptions(who, 'n2');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect((await screen.findByRole('status')).textContent).toBe('This member added.');
  });

  it('M-59: members with no family come first, each with a family to pick', async () => {
    const user = userEvent.setup();
    vi.mocked(families.addFamilyMember).mockResolvedValue(undefined as never);
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], {
      families: [FAMILY, { id: 'fam-2', name: 'Noor', members: [], pairs: [] }],
      unassigned: [{ userId: 'n1', firstName: 'Bilal', gender: 'brother' }, { userId: 'n2', firstName: 'Hafsa', gender: 'sister' }],
    });
    expect(await screen.findByText('2 members have no family yet')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Place them' }));
    const pick = screen.getByLabelText(/^Bilal/);
    expect([...pick.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Choose a family', 'Noor (0 of 10)']); // Ihsan is full
    expect(screen.getByRole('button', { name: 'Place Bilal' }).hasAttribute('disabled')).toBe(true);
    await user.selectOptions(pick, 'fam-2');
    await user.click(screen.getByRole('button', { name: 'Place Bilal' }));
    await waitFor(() => expect(families.addFamilyMember).toHaveBeenCalledWith('fam-2', 'n1'));
  });

  it('M-59: after the last one is placed, the notice goes and the sheet says so', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [FAMILY], unassigned: [{ userId: 'n1', firstName: 'Bilal', gender: 'brother' }] });
    await user.click(await screen.findByRole('button', { name: 'Place this member' }));
    act(() => { view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [FAMILY], unassigned: [] }); });
    expect(await screen.findByRole('dialog', { name: 'Everyone has a family' })).toBeTruthy();
    expect(screen.queryByText(/0 members/)).toBeNull();
  });

  it('M-59: says nothing when everyone has a family', async () => {
    const view = renderApp('/admin/families', { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [FAMILY], unassigned: [] });
    expect(await screen.findByLabelText('New family')).toBeTruthy();
    expect(screen.queryByText(/no family yet/)).toBeNull();
  });
});
