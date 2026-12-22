import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { changeLine, changesBetween, draftOf, type OwnerSettings } from '../../lib/ownerSettings';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/supabase')>();
  return { ...real, supabase: () => ({ rpc }) };
});
vi.mock('../../lib/auth', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/auth')>();
  return { ...real, assuranceLevel: vi.fn(() => Promise.resolve('aal2')) };
});
afterEach(() => rpc.mockReset());

const base: OwnerSettings = {
  name: 'Sample Circle', slug: 'sample', charging: 'allowed', takes_donations: true, asked_fee_kobo: null, asked_trial_days: null,
  settings: {
    daily_standard_pct: 80, lock_time: '23:00', miss_reflection_note: true, miss_buddy_note: true, miss_pledge_kobo: null, leave_credits_per_month: 1, slept_off: false,
    miss_notes_whatsapp: false, module_quran: true, module_courses: true, module_money: true, membership_fee_kobo: 500_000, trial_days: 10,
  },
  invites: [{ id: 'i1', code: 'abc', role: 'member', use_count: 2, max_uses: 30, expires_at: null, created_at: '2026-12-01T09:00:00Z' }],
  changes: [],
};
function answers(first: OwnerSettings | null, calls: Record<string, (args: Record<string, unknown>) => unknown> = {}) {
  rpc.mockImplementation((name: string, args: Record<string, unknown>) => {
    if (name === 'feature_enabled') return Promise.resolve({ data: first !== null && args.p_key === 'owner_settings', error: null });
    if (name === 'owner_settings') return Promise.resolve({ data: first, error: null });
    try { return Promise.resolve({ data: calls[name]?.(args) ?? null, error: null }); } catch (error) { return Promise.resolve({ data: null, error }); }
  });
}
const said = (name: string) => rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args as Record<string, unknown>);
const open = (role: 'owner' | 'admin' = 'owner') => renderApp('/admin/space', { spaces: [{ ...TEST_SPACE, role }] });
const pick = (group: string, choice: string) => userEvent.click(within(screen.getByRole('group', { name: group })).getByRole('radio', { name: choice }));
const save = () => screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;

describe('MT-02: who sees it', () => {
  it('an admin can’t, and nothing is asked for', async () => {
    answers(base);
    open('admin');
    expect(await screen.findByText(/Only the group’s owner/)).toBeTruthy();
    expect(said('owner_settings')).toEqual([]);
  });
  it('closed: the owner is told, with no link to it in the admin menu', async () => {
    answers(null);
    open();
    expect(await screen.findByText(/aren’t open yet/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Group settings' })).toBeNull();
    expect(said('owner_settings')).toEqual([]);
  });
});

describe('MT-02: saving', () => {
  it('sends only what changed, and says it saved', async () => {
    answers(base, { save_owner_settings: () => ({ ...base, name: 'New Name', settings: { ...base.settings, daily_standard_pct: 70 } }) });
    open();
    const name = await screen.findByLabelText('Name');
    expect(save().disabled).toBe(true);
    await userEvent.clear(name);
    await userEvent.type(name, 'New  Name ');
    await pick('A day counts when this much is done', '70%');
    await userEvent.click(screen.getByRole('switch', { name: /Money/ }));
    expect(screen.getByText('3 unsaved changes')).toBeTruthy();
    await userEvent.click(screen.getByRole('switch', { name: /Money/ }));
    await userEvent.click(save());
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(said('save_owner_settings')).toEqual([{ p_space: TEST_SPACE.id, p_changes: { name: 'New Name', daily_standard_pct: 70 } }]);
    expect(save().disabled).toBe(true);
  });
  it('a free Space isn’t offered donations', async () => {
    answers({ ...base, charging: 'off', takes_donations: false, settings: { ...base.settings, membership_fee_kobo: 0 } });
    open();
    expect(await screen.findByText(/A free group can’t ask for donations/)).toBeTruthy();
    expect(screen.queryByRole('switch', { name: /A donation/ })).toBeNull();
  });
  it('refused near closing time: says why, and keeps what she chose', async () => {
    answers(base, { save_owner_settings: () => { throw { message: 'closing_now' }; } });
    open();
    await screen.findByLabelText('Name');
    await pick('The day closes at', '9pm');
    await userEvent.click(save());
    expect((await screen.findByRole('alert')).textContent).toMatch(/day would close at once/);
    expect((screen.getByRole('radio', { name: '9pm' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('1 unsaved change')).toBeTruthy();
  });
  it('paid with no price doesn’t save; free sends 0', async () => {
    answers(base, { save_owner_settings: () => ({ ...base, settings: { ...base.settings, membership_fee_kobo: 0 } }) });
    open();
    await userEvent.clear(await screen.findByLabelText('Price a month (₦)'));
    await userEvent.click(save());
    expect(screen.getByText('Add a price of ₦100 or more.')).toBeTruthy();
    expect(said('save_owner_settings')).toEqual([]);
    await pick('Membership', 'Free');
    await userEvent.click(save());
    await waitFor(() => expect(said('save_owner_settings')[0]?.p_changes).toEqual({ membership_fee_kobo: 0 }));
  });
  it('a price that’s waiting shows as asked, and isn’t a change by itself', () => {
    const waiting: OwnerSettings = { ...base, charging: 'waiting', asked_fee_kobo: 300_000, asked_trial_days: 7, settings: { ...base.settings, membership_fee_kobo: 0, trial_days: 0 } };
    expect(draftOf(waiting)).toMatchObject({ membership_fee_kobo: 300_000, trial_days: 7 });
    expect(changesBetween(draftOf(waiting), draftOf(waiting))).toEqual({});
  });
});

describe('MT-02: invite links and the record', () => {
  it('makes one as asked, and asks before stopping one', async () => {
    answers(base, { make_space_invite: () => base, stop_space_invite: () => ({ ...base, invites: [] }) });
    open();
    await screen.findByText('2 of 30 joined');
    await pick('New link: how many people', '10');
    await pick('New link: works for', '7 days');
    await userEvent.click(screen.getByRole('button', { name: 'Make a link' }));
    expect(await screen.findByText('Your new link is ready.')).toBeTruthy();
    expect(said('make_space_invite')).toEqual([{ p_space: TEST_SPACE.id, p_uses: 10, p_days: 7 }]);
    await userEvent.click(screen.getByRole('button', { name: /^Stop / }));
    expect(said('stop_space_invite')).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Stop this link' }));
    expect(await screen.findByText(/No links are working/)).toBeTruthy();
    expect(said('stop_space_invite')).toEqual([{ p_space: TEST_SPACE.id, p_invite: 'i1' }]);
  });
  it.each([
    [{ lock_time: { from: '22:00:00', to: '23:00:00' }, leave_credits_max: { from: 2, to: 4 } }, 'Day closes: 10pm to 11pm'],
    [{ miss_pledge_kobo: { from: null, to: 500_000 }, module_money: { from: true, to: false } }, 'Donation: none to ₦5,000 · Money: on to off'],
    [{ membership_fee_kobo: { from: 0, to: 300_000 } }, 'Price: free to ₦3,000'],
    [{ quiet_start: { from: '23:30:00', to: '22:00:00' } }, 'Another setting'],
  ])('a change reads as words: %j', (changed, words) => expect(changeLine({ id: '1', at: '', by: null, action: 'space_settings.update', changed })).toBe(words));
});

describe('SPACES-EXIT: closing the group', () => {
  it('says what happens, and closes only once they confirm', async () => {
    answers(base, { close_space: () => null });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Close this group' }));
    expect(screen.getByText(/Nothing is missed or charged/)).toBeTruthy();
    expect(said('close_space')).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Close Sample Circle' }));
    await waitFor(() => expect(said('close_space')).toEqual([{ p_space: TEST_SPACE.id }]));
  });
  it('a payout on its way stops it, in words', async () => {
    answers(base, { close_space: () => { throw { message: 'payout_in_progress' }; } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Close this group' }));
    await userEvent.click(screen.getByRole('button', { name: 'Close Sample Circle' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/payout to you is on its way/);
  });
  it('isn’t there for WMT', async () => {
    answers({ ...base, slug: 'wmt' });
    open();
    await screen.findByText('2 of 30 joined');
    expect(screen.queryByRole('button', { name: 'Close this group' })).toBeNull();
  });
});
