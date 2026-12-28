import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as auth from '../../lib/auth';
import { certificatesKey } from '../../lib/certificates';
import { historyKey } from '../../lib/history';
import { myDayKey } from '../../lib/today';
import * as onb from '../../lib/onboarding';
import * as you from '../../lib/you';
import { crc32, makeZip } from '../../lib/zip';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/you', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/you')>();
  return {
    ...real,
    savePrayerPlace: vi.fn(async () => undefined),
  savePrayerMethod: vi.fn(async () => undefined),
  updateProfile: vi.fn().mockResolvedValue(undefined),
    requestAccountDeletion: vi.fn().mockResolvedValue(undefined),
    buildMyDataZip: vi.fn(),
  };
});
vi.mock('../../lib/auth', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/auth')>();
  return { ...real, signOut: vi.fn().mockResolvedValue(undefined), signOutEverywhere: vi.fn().mockResolvedValue(undefined) };
});
afterEach(() => vi.clearAllMocks());

const PROFILE: you.Profile = {
  id: TEST_USER.id,
  first_name: 'Amina',
  gender: 'sister',
  time_zone: 'Africa/Lagos',
  family_visibility_at: null,
  deletion_requested_at: null,
  created_at: '2026-11-03T09:00:00Z',
};

function open(path: string, profile: you.Profile = PROFILE, spaces = [TEST_SPACE]) {
  const view = renderApp(path, { spaces });
  view.queryClient.setQueryData(you.profileKey(TEST_USER.id), profile);
  view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], null);
  return view;
}

/** Reads a stored zip back: the names and bytes from the central directory. */
function unzip(zip: Uint8Array): Array<{ name: string; data: Uint8Array; crc: number }> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  expect(v.getUint32(end, true)).toBe(0x06054b50);
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    expect(v.getUint32(at, true)).toBe(0x02014b50);
    const crc = v.getUint32(at + 16, true);
    const size = v.getUint32(at + 20, true);
    const nameLength = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    expect(v.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + v.getUint16(local + 26, true);
    out.push({ name, data: zip.subarray(start, start + size), crc });
    at += 46 + nameLength;
  }
  return out;
}

describe('the data download zip (G-10)', () => {
  it('uses the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('writes a zip any unzip tool can read back', () => {
    const enc = new TextEncoder();
    const entries = [
      { name: 'README.txt', data: enc.encode('Your WMT data') },
      { name: 'files/2026-11-03-reflection_note.webm', data: new Uint8Array([1, 2, 3, 255]) },
    ];
    const read = unzip(makeZip(entries));
    expect(read.map((e) => e.name)).toEqual(entries.map((e) => e.name));
    read.forEach((e, i) => {
      expect([...e.data]).toEqual([...(entries[i]?.data ?? [])]);
      expect(e.crc).toBe(crc32(e.data));
    });
  });
});

describe('You (G-10)', () => {
  it('shows the profile, the belt journey and the rows', async () => {
    open('/you');
    expect(await screen.findByText('Amina')).toBeTruthy();
    expect(screen.getByText('day streak')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'White belt' })).toBeTruthy();
    expect(screen.getByText('With WMT since November 2026')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Settings and covenant/ }).getAttribute('href')).toBe('/you/settings');
    expect(screen.queryByText('Families')).toBeNull(); // admins only
    // YOU-LOOK: three short groups, and nothing claimed that couldn't be read.
    for (const name of ['Your account', 'Your record', 'Help and settings']) expect(screen.getByRole('region', { name })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Membership/ }).textContent).toBe('MembershipPlan, payments and receipts');
  });

  it('YOU-LOOK: each row leads with its live fact, and the week ends today', async () => {
    const view = open('/you');
    const day = '2027-01-02';
    view.queryClient.setQueryData(['my-day', TEST_SPACE.id, TEST_USER.id], {
      day, now: `${day}T09:00:00Z`, lock_at: `${day}T22:00:00Z`, time_zone: 'Africa/Lagos', standard_pct: 80, tasks: [], result: null, yesterday: null,
      stats: { coins: 1, xp: 2860, streak: 12, best_streak: 19 }, week: { on_track: 0, closed: 0 }, has_goals: true, plan_month: null,
      family: { id: 'f', name: 'Ihsan', members: [{ user_id: 'b', first_name: 'Zainab', me: false, buddy: true, pct: 85 }] },
    });
    view.queryClient.setQueryData(['my-last-days', TEST_SPACE.id, TEST_USER.id, day], [{ day: '2026-12-31', status: 'missed' }, { day: '2027-01-01', status: 'met' }]);
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], {
      id: 'f', name: 'Ihsan', members: [{ userId: TEST_USER.id, firstName: 'Amina', gender: 'sister' }, { userId: 'b', firstName: 'Zainab', gender: 'sister' }], pairs: [{ id: 'p', a: TEST_USER.id, b: 'b', kind: 'buddy' }],
    });
    view.queryClient.setQueryData(['grace', TEST_SPACE.id, 'left', TEST_USER.id], 2);
    view.queryClient.setQueryData(['certificates', TEST_USER.id], [{ id: '1', revoked_at: null }, { id: '2', revoked_at: '2026-12-01T00:00:00Z' }]);
    view.queryClient.setQueryData(['membership', TEST_SPACE.id, TEST_USER.id], {
      subscription: { id: 's', status: 'past_due', trial_ends_at: null, current_period_end: '2026-12-30T09:00:00Z', next_charge_at: null }, plan: null, card: null, payments: [],
    });
    const week = within(await screen.findByRole('region', { name: 'Last 7 days' }));
    expect(week.getByText('1 of 2 days on track')).toBeTruthy();
    expect(week.getAllByRole('listitem').at(-1)?.textContent).toContain('Saturday: today');
    const row = (name: RegExp) => screen.getByRole('link', { name }).textContent;
    expect(row(/^Coins/)).toContain('1 coin · ');
    expect(row(/^Leave and grace/)).toContain('2 leave days · ');
    expect(row(/^Medals/)).toContain('1 earned · '); // a withdrawn one isn't counted
    expect(row(/^Membership/)).toContain('Payment due · ');
    expect(row(/^Your buddy/)).toContain('Ihsan family · 85% today'); // not "on track": a must-do may be open
  });
});

describe('Settings (G-10)', () => {
  it('saves the first name when she leaves it; Brother/Sister is read-only (DEC-33)', async () => {
    const user = userEvent.setup();
    open('/you/settings');
    const name = await screen.findByLabelText('First name');
    await waitFor(() => expect((name as HTMLInputElement).value).toBe('Amina'));
    await user.clear(name);
    await user.type(name, 'Aminah');
    expect(you.updateProfile).not.toHaveBeenCalled();
    await user.tab();
    await waitFor(() => expect(you.updateProfile).toHaveBeenCalledWith(TEST_USER.id, { first_name: 'Aminah' }));
    expect((await screen.findByText('Saved')).getAttribute('role')).toBe('status');

    expect(screen.getByText('Sister')).toBeTruthy();
    expect(screen.getByText('Ask an admin to change it.')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Brother' })).toBeNull();
  });

  it('M-19: groups the settings in four cards', async () => {
    open('/you/settings');
    await screen.findByLabelText('First name');
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['You', 'Prayer and Qur’an', 'Reminders and sharing', 'Account and data']);
  });

  it('a name that didn’t save keeps saying so while something else saves', async () => {
    const user = userEvent.setup();
    open('/you/settings');
    const name = (await screen.findByLabelText('First name')) as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe('Amina'));
    vi.mocked(you.updateProfile).mockRejectedValueOnce(new Error('offline'));
    await user.type(name, 'h{Enter}');
    await screen.findByRole('alert');
    await user.selectOptions(screen.getByLabelText(/calculation method/i), '5');
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Not saved. Check your connection and try again.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('M-19: an emptied name isn’t saved, and a failed save says so and can be tried again', async () => {
    const user = userEvent.setup();
    open('/you/settings');
    const name = (await screen.findByLabelText('First name')) as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe('Amina'));
    await user.clear(name);
    await user.tab();
    expect(name.value).toBe('Amina');
    expect(you.updateProfile).not.toHaveBeenCalled();
    vi.mocked(you.updateProfile).mockRejectedValueOnce(new Error('offline'));
    await user.type(name, 'h{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain('Not saved. Check your connection and try again.');
    expect(name.value).toBe('Aminah');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(you.updateProfile).toHaveBeenCalledTimes(2);
  });

  it('UNIQUE-NAMES: a taken name says so under the box, keeps what she typed, names nobody, and she can try another', async () => {
    const user = userEvent.setup();
    open('/you/settings');
    const name = (await screen.findByLabelText('First name')) as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe('Amina'));
    vi.mocked(you.updateProfile).mockRejectedValueOnce({ code: '23505', message: 'name_taken' });
    await user.type(name, 'h{Enter}');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('That name is taken. Please choose another, for example by adding your surname.');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(name.value).toBe('Aminah');
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(name.getAttribute('aria-describedby')).toBe(alert.id);
    await user.type(name, ' Bello{Enter}');
    await waitFor(() => expect(you.updateProfile).toHaveBeenLastCalledWith(TEST_USER.id, { first_name: 'Aminah Bello' }));
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(name.getAttribute('aria-invalid')).toBeNull();
  });

  it('UNIQUE-NAMES: going back to the saved name clears "taken" without saving', async () => {
    const user = userEvent.setup();
    open('/you/settings');
    const name = (await screen.findByLabelText('First name')) as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe('Amina'));
    vi.mocked(you.updateProfile).mockRejectedValueOnce({ code: '23505', message: 'name_taken' });
    await user.type(name, 'h{Enter}');
    await screen.findByRole('alert');
    await user.type(name, '{Backspace}{Enter}');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(you.updateProfile).toHaveBeenCalledTimes(1);
  });

  it('M-19: city and country are saved together, and the method on its own leaves her place alone', async () => {
    const user = userEvent.setup();
    open('/you/settings', { ...PROFILE, prayer_city: 'Lagos', prayer_country: 'Nigeria', prayer_method: 3 });
    const city = (await screen.findByLabelText('Or type your city')) as HTMLInputElement;
    await waitFor(() => expect(city.value).toBe('Lagos'));
    await user.clear(city);
    await user.type(city, 'London');
    await user.tab(); // on to Country: "London, Nigeria" is never saved
    expect(you.savePrayerPlace).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText('Country'));
    await user.tab();
    expect((await screen.findByRole('alert')).textContent).toBe('Add the country too.');
    expect(you.savePrayerPlace).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Country'), 'United Kingdom');
    await user.tab();
    await waitFor(() => expect(you.savePrayerPlace).toHaveBeenCalledWith(TEST_USER.id, 'London', 'United Kingdom', 3));
    vi.mocked(you.savePrayerPlace).mockClear();
    await user.selectOptions(screen.getByLabelText('Calculation method'), '4');
    await waitFor(() => expect(you.savePrayerMethod).toHaveBeenCalledWith(TEST_USER.id, 4));
    expect(you.savePrayerPlace).not.toHaveBeenCalled();
  });

  it('says what the Buddy Family sees, with no switch (DEC-34)', async () => {
    const view = open('/you/settings', { ...PROFILE, family_visibility_at: '2026-11-03T09:00:00Z' });
    view.queryClient.setQueryData(onb.familyConsentKey(TEST_SPACE.id, TEST_USER.id), { perSpace: true, at: '2026-11-03T09:00:00Z' });
    expect(
      await screen.findByText(/Your family and your buddy see your daily %, and if you’re paused or go quiet, as you agreed when you joined\. They don’t see your goals or actions\. When you’re at 80% or more with a MUST action still open, they also see how many are left, never which\. To leave your family, ask an admin\./),
    ).toBeTruthy();
    // No switch in the Buddy Family section (the notification topics have switches of their own, elsewhere).
    expect(within(screen.getByRole('region', { name: 'Your family' })).queryByRole('switch')).toBeNull();
  });

  it('A-02: consent given in another Space is not shown as given in this one', async () => {
    const view = open('/you/settings', { ...PROFILE, family_visibility_at: '2026-11-03T09:00:00Z' });
    view.queryClient.setQueryData(onb.familyConsentKey(TEST_SPACE.id, TEST_USER.id), { perSpace: true, at: null });
    expect(await screen.findByText(/Your family and your buddy see your daily %, and if you’re paused or go quiet\. They don’t see your goals or actions\./)).toBeTruthy();
  });

  it('only shows the Space switcher to members of more than one Space', async () => {
    open('/you/settings');
    await screen.findByLabelText('First name');
    expect(screen.queryByRole('heading', { name: 'Your groups' })).toBeNull();
  });

  it('downloads my data as a zip, saying "Preparing your data…" then "Downloaded." by the button', async () => {
    const user = userEvent.setup();
    let finish: (v: { blob: Blob; missing: number }) => void = () => undefined;
    vi.mocked(you.buildMyDataZip).mockImplementation(() => new Promise((r) => (finish = r)));
    const createObjectURL = vi.fn(() => 'blob:wmt');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    open('/you/settings');
    await user.click(await screen.findByRole('button', { name: 'Download my data' }));
    expect((await screen.findByText('Preparing your data…')).getAttribute('role')).toBe('status');
    finish({ blob: new Blob(['zip']), missing: 0 });
    expect(await screen.findByText('Downloaded. Check your downloads folder.')).toBeTruthy();
    expect(createObjectURL).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    click.mockRestore();
  });

  it('F-11: says when the hourly download limit is reached, not "check your connection"', async () => {
    const user = userEvent.setup();
    vi.mocked(you.buildMyDataZip).mockRejectedValue({ code: 'PT429', message: 'slow_down', hint: 'Try again in 3600 seconds' });
    open('/you/settings');
    await user.click(await screen.findByRole('button', { name: 'Download my data' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'You’ve downloaded your data several times this hour. Please try again in an hour.',
    );
  });
});

describe('Sign out everywhere (SESS-01)', () => {
  it('asks first, says when it could not be done, then signs out', async () => {
    const user = userEvent.setup();
    const view = open('/you/settings');
    const visited: string[] = [];
    view.router.subscribe((state) => visited.push(state.location.pathname));
    await user.click(await screen.findByRole('button', { name: 'Sign out everywhere' }));
    const sheet = screen.getByRole('dialog', { name: 'Sign out everywhere?' });
    expect(auth.signOutEverywhere).not.toHaveBeenCalled();
    vi.mocked(auth.signOutEverywhere).mockRejectedValueOnce(new Error('network'));
    await user.click(within(sheet).getByRole('button', { name: 'Sign out everywhere' }));
    expect((await within(sheet).findByRole('alert')).textContent).toContain('your devices may still be signed in');
    expect(visited).not.toContain('/signin');
    await user.click(within(sheet).getByRole('button', { name: 'Sign out everywhere' }));
    await waitFor(() => expect(visited).toContain('/signin'));
  });
});

describe('Delete my account (G-10)', () => {
  it('needs DELETE typed, then asks for deletion and signs out', async () => {
    const user = userEvent.setup();
    const view = open('/you/delete');
    const visited: string[] = [];
    view.router.subscribe((state) => visited.push(state.location.pathname));
    expect((await screen.findByText(/This deletes everything below for good\./)).textContent).toBe("This deletes everything below for good. It can't be undone.");
    const list = screen.getByRole('list', { name: 'What is deleted' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Your goals and historyEvery tick, review and plan',
      'Your coins and medalsYour balance, medals and their certificates',
      'Your posts and commentsEverything you shared in Community',
      "Your sign-upsFor 2027 or an event, made with your account's email address",
    ]);
    const button = screen.getByRole('button', { name: 'Delete my account' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    // Empty until they type: a grey DELETE in it looked filled in already (UX Auditor).
    expect(screen.getByLabelText('Type DELETE to confirm').getAttribute('placeholder')).toBeNull();
    await user.type(screen.getByLabelText('Type DELETE to confirm'), 'delete');
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await user.clear(screen.getByLabelText('Type DELETE to confirm'));
    await user.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
    await user.click(button);
    // Sent to sign in. (Here the test session stays signed in, so /signin passes it on again.)
    await waitFor(() => expect(visited).toContain('/signin'));
    expect(you.requestAccountDeletion).toHaveBeenCalledTimes(1);
    expect(auth.signOutEverywhere).toHaveBeenCalledTimes(1);
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('M-49: says what happens to the membership and card, offers the download here, and a way out', async () => {
    const user = userEvent.setup();
    vi.mocked(you.buildMyDataZip).mockRejectedValue({ code: 'PT429' });
    open('/you/delete');
    const money = await screen.findByRole('region', { name: 'Your membership' });
    expect(money.textContent).toContain("If you have one, it ends as soon as you confirm. Your saved card is switched off and won't be charged again. What you've already paid isn't refunded.");
    // Privacy says the same: private.delete_account unlinks the person, and the records stay (DEC-32).
    expect(money.textContent).toContain('We keep payment records for 6 years, without your name, email or card details.');
    await user.click(screen.getByRole('button', { name: 'Download my data' }));
    expect((await screen.findByRole('alert')).textContent).toContain('try again in an hour');
    expect(screen.getByRole('link', { name: 'Keep my account' }).getAttribute('href')).toBe('/you/settings');
    expect(you.requestAccountDeletion).not.toHaveBeenCalled();
  });

  it('M-49: counts what goes when it knows, and only for someone in one group', async () => {
    const know = (view: ReturnType<typeof open>) => {
      view.queryClient.setQueryData(historyKey(TEST_SPACE.id, TEST_USER.id), { days: Array.from({ length: 296 }, (_, i) => ({ day: String(i), status: 'met', pct: 90 })), sleptOff: [], xp: [], coins: [], streak: 0, bestStreak: 0 });
      view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), { stats: { coins: 40, xp: 0, streak: 0, best_streak: 0 } });
      view.queryClient.setQueryData(certificatesKey(TEST_USER.id), [{ id: 'c1', revoked_at: null }, { id: 'c2', revoked_at: null }, { id: 'c3', revoked_at: '2026-12-01' }]);
    };
    know(open('/you/delete'));
    expect(await screen.findByText('296 days of ticks, reviews and plans')).toBeTruthy();
    expect(screen.getByText('40 coins, 2 medals and their certificates')).toBeTruthy();
    cleanup();
    // Deleting takes every group with it, so this group's numbers would be too small.
    know(open('/you/delete', PROFILE, [TEST_SPACE, { ...TEST_SPACE, id: 'space-2', slug: 'two' }]));
    expect(await screen.findByText('Every tick, review and plan')).toBeTruthy();
    expect(screen.queryByText(/296/)).toBeNull();
  });

  it('still signs out here when the other devices could not be reached', async () => {
    const user = userEvent.setup();
    vi.mocked(auth.signOutEverywhere).mockRejectedValueOnce(new Error('network'));
    open('/you/delete');
    await user.type(await screen.findByLabelText('Type DELETE to confirm'), 'DELETE');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));
    await waitFor(() => expect(auth.signOut).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/Nothing was deleted/)).toBeNull();
  });

  it('keeps an account waiting for deletion out of the app', async () => {
    open('/today', { ...PROFILE, deletion_requested_at: '2026-12-01T10:00:00Z' });
    expect(await screen.findByText('Your account is being deleted')).toBeTruthy();
  });
});
