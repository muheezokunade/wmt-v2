import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as families from '../../lib/families';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/families', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/families')>();
  return { ...real, createFamily: vi.fn(), addFamilyMember: vi.fn(), setBuddyPair: vi.fn(), removeFamilyMember: vi.fn(), setMemberGender: vi.fn() };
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

  it('tells a member without a family that one is coming', async () => {
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], null);
    expect(await screen.findByText("We'll match you with a buddy family within 24 hours.")).toBeTruthy();
  });
});

describe('Building families (D-07, owners and admins)', () => {
  it('is closed to members', async () => {
    renderApp('/admin/families');
    expect(await screen.findByText('Only the Space owner and admins can build families.')).toBeTruthy();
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

    expect(screen.queryByLabelText('Add a member to Ihsan')).toBeNull(); // ten already: full
    await user.selectOptions(screen.getByLabelText('First member'), 'u0');
    await user.selectOptions(screen.getByLabelText('Second member'), 'u1');
    await user.click(screen.getByRole('button', { name: 'Pair them' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Buddies must both be brothers or both be sisters.');
  });

  it('lets an admin change Brother/Sister after confirming (DEC-33)', async () => {
    const user = userEvent.setup();
    vi.mocked(families.setMemberGender).mockResolvedValue(1);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const admin = { ...TEST_SPACE, role: 'admin' as const };
    const view = renderApp('/admin/families', { spaces: [admin] });
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [FAMILY], unassigned: [] });
    const buttons = await screen.findAllByRole('button', { name: 'Make sister' });
    await user.click(buttons[0]!);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('A buddy pair that would be mixed ends today.'));
    await waitFor(() => expect(families.setMemberGender).toHaveBeenCalledWith(TEST_SPACE.id, 'u0', 'sister'));
    confirm.mockRestore();
  });
});
