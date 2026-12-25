import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { changeLine, changesBetween, draftOf, unsavedLines, type OwnerSettings, type SettingsDraft } from '../../lib/ownerSettings';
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
// N-128: one save bar. "Save N changes" lists them in words first; the same button then saves.
const saveButton = () => screen.getByRole('button', { name: /^(Save \d+ changes?|Nothing to save)$/ }) as HTMLButtonElement;
const save = async () => { await userEvent.click(saveButton()); await userEvent.click(saveButton()); };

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
    expect(saveButton().disabled).toBe(true);
    expect(saveButton().textContent).toBe('Nothing to save');
    await userEvent.clear(name);
    await userEvent.type(name, 'New  Name ');
    await pick('A day counts when this much is done', '70%');
    await userEvent.click(screen.getByRole('switch', { name: /Money/ }));
    expect(screen.getByText('3 unsaved changes')).toBeTruthy();
    await userEvent.click(screen.getByRole('switch', { name: /Money/ }));
    // N-128: before saving, the changes in plain words, and that they count for everyone from today.
    await userEvent.click(saveButton());
    expect(screen.getByText('Save these 2 changes?')).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Save these 2 changes?' })).getByText('Name: New Name (was Sample Circle)')).toBeTruthy();
    expect(screen.getByText('A day counts at: 70% (was 80%)')).toBeTruthy();
    expect(screen.getByText('The rules count from today, for everyone in the group.')).toBeTruthy();
    expect(said('save_owner_settings')).toEqual([]);
    await userEvent.click(saveButton());
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(said('save_owner_settings')).toEqual([{ p_space: TEST_SPACE.id, p_changes: { name: 'New Name', daily_standard_pct: 70 } }]);
    expect(saveButton().disabled).toBe(true);
  });
  it('N-128: a change that isn’t a rule doesn’t say the rules count from today', async () => {
    answers(base);
    open();
    await userEvent.type(await screen.findByLabelText('Name'), 's');
    await userEvent.click(screen.getByRole('switch', { name: /Money/ }));
    await userEvent.click(saveButton());
    expect(screen.getByText('Save these 2 changes?')).toBeTruthy();
    expect(screen.queryByText(/The rules count from today/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await userEvent.click(screen.getByRole('switch', { name: 'I slept off' }));
    await userEvent.click(saveButton());
    expect(screen.getByText('The rules count from today, for everyone in the group.')).toBeTruthy();
  });
  it('N-128: every setting that can be saved is listed in words, so the list is as long as the button says', () => {
    const all: Required<SettingsDraft> = {
      ...base.settings, name: 'Sample Circle', default_time_zone: 'Africa/Lagos', use_member_time_zone: false, quiet_start: '23:30', quiet_end: '04:30',
      salah_built_in: true, module_community: true, module_seasons: true, module_shop: true, module_certificates: true,
    };
    const lines = unsavedLines(all, all);
    expect(lines).toHaveLength(Object.keys(all).length);
    expect(lines.filter((l) => /^undefined|_/.test(l))).toEqual([]);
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
    await save();
    expect((await screen.findByRole('alert')).textContent).toMatch(/day would close at once/);
    expect((screen.getByRole('radio', { name: '9pm' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('1 unsaved change')).toBeTruthy();
  });
  it('paid with no price doesn’t save; free sends 0', async () => {
    answers(base, { save_owner_settings: () => ({ ...base, settings: { ...base.settings, membership_fee_kobo: 0 } }) });
    open();
    await userEvent.clear(await screen.findByLabelText('Price a month (₦)'));
    await save();
    expect(screen.getByText('Add a price of ₦100 or more.')).toBeTruthy();
    expect(said('save_owner_settings')).toEqual([]);
    await pick('Membership', 'Free');
    await save();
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
    expect((await screen.findByText(/^2 of 30 joined/)).textContent).toBe('2 of 30 joined · no end date');
    // M-65: named by a short code, not the long address; Copy link on the left, Stop link apart.
    expect(screen.getByText('Member link')).toBeTruthy();
    expect(screen.queryByText(/\/invite\/abc/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Copy link: member ABC' })).toBeTruthy();
    await pick('How many people', '10');
    await pick('Works for', '7 days');
    await userEvent.click(screen.getByRole('button', { name: 'Make a link' }));
    expect(await screen.findByText('Your new link is ready.')).toBeTruthy();
    expect(said('make_space_invite')).toEqual([{ p_space: TEST_SPACE.id, p_uses: 10, p_days: 7 }]);
    await userEvent.click(screen.getByRole('button', { name: 'Stop link: member ABC' }));
    expect(screen.getByText(/Stop this link\? Anyone who opens it after this can’t join with it\./)).toBeTruthy();
    expect(said('stop_space_invite')).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Stop this link' }));
    expect(await screen.findByText(/No links are working/)).toBeTruthy();
    expect(said('stop_space_invite')).toEqual([{ p_space: TEST_SPACE.id, p_invite: 'i1' }]);
  });
  it('M-65: an admin link has its own block, saying what it gives', async () => {
    answers({ ...base, invites: [...base.invites, { id: 'i2', code: 'xyz789', role: 'admin', use_count: 0, max_uses: 1, expires_at: '2026-12-29T09:00:00Z', created_at: '2026-12-22T09:00:00Z' }] });
    open();
    const admins = await screen.findByRole('list', { name: 'Admin links' });
    expect(within(admins).getByText(/^New admin link/)).toBeTruthy();
    expect(within(admins).getByText(/^Gives full admin access · 0 of 1 joined · until 29 Dec 2026$/)).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Member links' })).queryByText(/admin/)).toBeNull();
    expect(screen.getByText(/never a group chat/)).toBeTruthy();
  });
  it('N-128: the price reads 5,000, and only its digits are kept', async () => {
    answers(base, { save_owner_settings: () => base });
    open();
    const price = await screen.findByLabelText('Price a month (₦)') as HTMLInputElement;
    expect(price.value).toBe('5,000');
    await userEvent.clear(price);
    await userEvent.type(price, '12000');
    expect(price.value).toBe('12,000');
    await save();
    await waitFor(() => expect(said('save_owner_settings')[0]?.p_changes).toEqual({ membership_fee_kobo: 1_200_000 }));
  });
  it.each([
    [{ lock_time: { from: '22:00:00', to: '23:00:00' }, leave_credits_max: { from: 2, to: 4 } }, 'Day closes: 10pm to 11pm'],
    [{ miss_pledge_kobo: { from: null, to: 500_000 }, module_money: { from: true, to: false } }, 'Donation: none to ₦5,000 · Money: on to off'],
    [{ membership_fee_kobo: { from: 0, to: 300_000 } }, 'Price: free to ₦3,000'],
    [{ quiet_start: { from: '23:30:00', to: '22:00:00' } }, 'Quiet hours start: 23:30 to 10pm'],
    [{ something_new: { from: 1, to: 2 } }, 'Another setting'],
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
    await screen.findByText(/^2 of 30 joined/); // Claude 7's rows add "· no end date" (c4-sunday join)
    expect(screen.queryByRole('button', { name: 'Close this group' })).toBeNull();
  });
});
