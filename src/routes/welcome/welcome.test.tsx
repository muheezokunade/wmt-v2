import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetGoalDrafts } from '../../lib/goalDrafts';
import * as goals from '../../lib/goals';
import * as onb from '../../lib/onboarding';
import * as starter from '../../lib/starterPlan';
import { myDayKey, type MyDay } from '../../lib/today';
import * as you from '../../lib/you';
import { mySpacesKey } from '../../lib/spaces';
import { keepWelcome, keptWelcome } from '../../lib/welcomeDraft';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';
import { MUHEEZ_PHONE } from '../../lib/coachWords';
import { WHATSAPP } from '../../lib/support';

vi.mock('../../lib/onboarding', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/onboarding')>();
  return {
    ...real,
    saveOnboarding: vi.fn().mockResolvedValue(undefined),
    saveAboutMe: vi.fn().mockResolvedValue(undefined), freeName: vi.fn().mockResolvedValue(null),
    acceptCovenant: vi.fn().mockResolvedValue('2027-03-10T10:00:00Z'),
    giveFamilyConsent: vi.fn().mockResolvedValue(undefined),
    completeOnboarding: vi.fn().mockResolvedValue('2027-03-10T10:00:00Z'),
  };
});
vi.mock('../../lib/goals', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/goals')>();
  return { ...real, saveGoal: vi.fn().mockResolvedValue('g1'), myGoalTitles: vi.fn().mockResolvedValue([]) };
});
vi.mock('../../lib/you', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/you')>()),
  setMyTimeZone: vi.fn().mockResolvedValue('2027-03-11'),
}));
const db = vi.hoisted(() => ({ rpc: null as unknown }));
vi.mock('../../lib/supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/supabase')>();
  return { ...real, supabase: () => (db.rpc ? { rpc: db.rpc } : real.supabase()) };
});
const device = vi.hoisted(() => ({ zone: 'Africa/Lagos' as string | null }));
vi.mock('../../lib/deviceZone', () => ({ deviceTimeZone: () => device.zone }));
beforeEach(() => { window.localStorage.clear(); device.zone = 'Africa/Lagos'; db.rpc = null; onb.forgetFinishedHere(); });
afterEach(() => vi.clearAllMocks());

const PROFILE: you.Profile = {
  id: TEST_USER.id, first_name: null, gender: null, time_zone: 'Africa/Lagos', adult_confirmed_at: null,
  family_visibility_at: null, deletion_requested_at: null, created_at: '2027-03-10T09:00:00Z',
};

const RULES: onb.SpaceRules = {
  standard: 80, lockTime: '23:00:00', mustFails: true, reflectionMinutes: 5, notesDue: '09:00:00', buddyMinutes: 2,
  pledgeKobo: 500_000, pledgeHours: 72, leave: 1, pardon: true, prayersMust: true,
};

function open(path: string, progress: onb.Onboarding | null, profile: you.Profile = PROFILE, consent: onb.FamilyConsent = { perSpace: true, at: null }) {
  const view = renderApp(path);
  view.queryClient.setQueryData(onb.onboardingKey(TEST_SPACE.id, TEST_USER.id), progress);
  view.queryClient.setQueryData(onb.familyConsentKey(TEST_SPACE.id, TEST_USER.id), consent);
  view.queryClient.setQueryData(you.profileKey(TEST_USER.id), profile);
  view.queryClient.setQueryData(onb.spaceRulesKey(TEST_SPACE.id), RULES);
  view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], null);
  view.queryClient.setQueryData(['rules-accepted', TEST_SPACE.id, TEST_USER.id], new Date().toISOString());
  return view;
}

describe('First 10 days (D-11)', () => {
  it('says which group it is for to someone in more than one, and nothing to anyone else', async () => {
    const view = open('/welcome/1', null);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText(/^Setting up /)).toBeNull();
    act(() => { view.queryClient.setQueryData(mySpacesKey(TEST_USER.id), [TEST_SPACE, { ...TEST_SPACE, id: 's2', slug: 'sample-circle', name: 'Sample Circle' }]); });
    expect(await screen.findByText(`Setting up ${TEST_SPACE.name}`)).toBeTruthy();
  });

  it('takes a member who hasn’t finished to their step, until they finish later', async () => {
    const view = open('/today', { step: 3, focus: [], blockers: [], completed_at: null });
    const now = new Date();
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), {
      day: now.toISOString().slice(0, 10), now: now.toISOString(), lock_at: new Date(now.getTime() + 10 * 3_600_000).toISOString(),
      time_zone: 'Africa/Lagos', standard_pct: 80, tasks: [], result: null, yesterday: null,
      stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
    } satisfies MyDay);
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/3'));
    // The step's page loads after the redirect; under the full suite's load that can take longer than
    // a synchronous lookup allows (failed once on main and on #38, 13 Dec), so wait for the button.
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Save and finish later' }, { timeout: 5_000 }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
    expect(await screen.findByText('Finish setting up: 2 of 6 steps done. It takes a few minutes.')).toBeTruthy();
  });

  it('a member moved from the old app: about me, then the covenant, then the family (no starter plan)', async () => {
    const user = userEvent.setup();
    const moved = { step: 1, focus: [], blockers: [], completed_at: null, from_old_app: true };
    const view = open('/welcome/1', moved, { ...PROFILE, first_name: 'Amina', gender: 'sister' });
    expect(await screen.findByText('Welcome back to WMT.')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Step 1 of 3' })).toBeTruthy();
    // The name is filled from the profile by an effect after the page first draws (Welcome.tsx), so wait
    // for it: read at once, it was '' under CI's load (main and #625, 20 Dec).
    await waitFor(() => expect((screen.getByLabelText('What should we call you?') as HTMLInputElement).value).toBe('Amina'));
    // M-23: Brother or Sister is already set, so it's said, not asked.
    expect(screen.getByText(/We have you as a/).textContent).toBe('We have you as a Sister. Not right? Tell an admin.');
    expect(screen.queryByRole('radio')).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: /18 or over/ }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/5'));
    expect(onb.saveOnboarding).toHaveBeenCalledWith(TEST_SPACE.id, 5);
    // The address changes before React has drawn the next step (the router moves inside a transition), so under CI's
    // load the dots could still read "Step 1 of 3" here (#793, 23 Dec). Wait for the step's own dots.
    expect(await screen.findByRole('img', { name: 'Step 2 of 3' })).toBeTruthy();
    // Back goes to about me, and the skipped steps send them on to the covenant.
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/1'));
    await view.router.navigate('/welcome/4');
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/5'));
    expect(goals.saveGoal).not.toHaveBeenCalled();
  });

  it("Today counts a moved member's three steps", () => {
    expect(onb.welcomeProgress({ step: 5, focus: [], blockers: [], completed_at: null, from_old_app: true })).toEqual({ done: 1, total: 3 });
    expect(onb.welcomeProgress({ step: 3, focus: [], blockers: [], completed_at: null })).toEqual({ done: 2, total: 6 });
    expect(onb.welcomeProgress(null)).toEqual({ done: 0, total: 6 });
  });

  it('step 1: name, Brother or Sister, 18 or over', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/1', null);
    await user.type(await screen.findByLabelText('What should we call you?'), 'Amina');
    await user.click(screen.getByRole('radio', { name: 'Sister' }));
    expect(screen.getByText('Your buddy will be a sister too.')).toBeTruthy();
    expect(screen.getByText('Tick the box to continue.')).toBeTruthy();
    const next = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    await user.click(screen.getByLabelText(/I’m 18 or over\./));
    await user.click(next);
    await waitFor(() => expect(onb.saveAboutMe).toHaveBeenCalledWith(TEST_USER.id, 'Amina', 'sister', true));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/2'));
  });

  it('UNIQUE-NAMES: step 1 says a taken name under the box, stays on the step, and goes on with another', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/1', null, { ...PROFILE, gender: 'sister', adult_confirmed_at: '2027-03-10T09:00:00Z' });
    vi.mocked(onb.saveAboutMe).mockRejectedValueOnce(new Error('name_taken'));
    const name = (await screen.findByLabelText('What should we call you?')) as HTMLInputElement;
    await user.type(name, 'Amina');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('That name is taken. Please choose another, for example by adding your surname.');
    expect(name.getAttribute('aria-describedby')).toBe(alert.id);
    expect(name.value).toBe('Amina');
    expect(view.router.state.location.pathname).toBe('/welcome/1');
    expect(onb.saveOnboarding).not.toHaveBeenCalled();
    await user.type(name, ' Bello');
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(onb.saveAboutMe).toHaveBeenLastCalledWith(TEST_USER.id, 'Amina Bello', null, false));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/2'));
  });

  it('FREE-NAME: a taken name comes with one that is free, and one tap saves it and goes on', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/1', null, { ...PROFILE, gender: 'sister', adult_confirmed_at: '2027-03-10T09:00:00Z' });
    await user.type(await screen.findByLabelText('What should we call you?'), 'Fatima');
    vi.mocked(onb.saveAboutMe).mockRejectedValueOnce(new Error('name_taken'));
    vi.mocked(onb.freeName).mockResolvedValueOnce({ name: 'Fatima', free: 'Fatima 2' });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(await screen.findByRole('button', { name: 'Use “Fatima 2”' }));
    await waitFor(() => expect(onb.saveAboutMe).toHaveBeenLastCalledWith(TEST_USER.id, 'Fatima 2', null, false));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/2'));
  });

  it('FREE-NAME: somebody takes the free one first: the next is made from the name typed, not "Fatima 2 2"', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/1', null, { ...PROFILE, gender: 'sister', adult_confirmed_at: '2027-03-10T09:00:00Z' });
    await user.type(await screen.findByLabelText('What should we call you?'), 'Fatima');
    vi.mocked(onb.saveAboutMe).mockRejectedValueOnce(new Error('name_taken')).mockRejectedValueOnce(new Error('name_taken'));
    vi.mocked(onb.freeName).mockResolvedValueOnce({ name: 'Fatima', free: 'Fatima 2' }).mockResolvedValueOnce({ name: 'Fatima', free: 'Fatima 3' });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(await screen.findByRole('button', { name: 'Use “Fatima 2”' }));
    await user.click(await screen.findByRole('button', { name: 'Use “Fatima 3”' }));
    expect(onb.freeName).toHaveBeenLastCalledWith('Fatima');
    await waitFor(() => expect(onb.saveAboutMe).toHaveBeenLastCalledWith(TEST_USER.id, 'Fatima 3', null, false));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/2'));
  });

  it('SATURDAY: two are offered "Fatima 3" at once; the second, refused, taps Continue with it still in the box and is offered "Fatima 4"', async () => {
    const user = userEvent.setup();
    open('/welcome/1', null, { ...PROFILE, gender: 'sister', adult_confirmed_at: '2027-03-10T09:00:00Z' });
    await user.type(await screen.findByLabelText('What should we call you?'), 'Fatima');
    await waitFor(() => expect(onb.freeName).toHaveBeenCalledTimes(1)); // the first look, with nothing typed yet
    vi.mocked(onb.saveAboutMe).mockRejectedValueOnce(new Error('name_taken')).mockRejectedValueOnce(new Error('name_taken')).mockRejectedValueOnce(new Error('name_taken'));
    vi.mocked(onb.freeName)
      .mockResolvedValueOnce({ name: 'Fatima', free: 'Fatima 3' })
      .mockResolvedValueOnce({ name: 'Fatima', free: 'Fatima 4' })
      .mockResolvedValueOnce({ name: 'Fatima', free: 'Fatima 4' });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(await screen.findByRole('button', { name: 'Use “Fatima 3”' }));
    await screen.findByRole('button', { name: 'Use “Fatima 4”' });
    expect((screen.getByLabelText('What should we call you?') as HTMLInputElement).value).toBe('Fatima 3');
    // She taps Continue, not the new offer: "Fatima 3" is still in the box.
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(onb.freeName).toHaveBeenCalledTimes(4));
    expect(vi.mocked(onb.freeName).mock.calls.slice(1).map((c) => c[0])).toEqual(['Fatima', 'Fatima', 'Fatima']);
    expect(await screen.findByRole('button', { name: 'Use “Fatima 4”' })).toBeTruthy();
  });

  it('FREE-NAME: the name from the Join page is in the box though somebody has it, and the tap leaves the rest to do', async () => {
    const user = userEvent.setup();
    vi.mocked(onb.freeName).mockResolvedValueOnce({ name: 'Fatima', free: 'Fatima 2' });
    open('/welcome/1', null);
    const box = (await screen.findByLabelText('What should we call you?')) as HTMLInputElement;
    await user.click(await screen.findByRole('button', { name: 'Use “Fatima 2”' }));
    expect(box.value).toBe('Fatima 2');
    expect(document.activeElement).toBe(box);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onb.saveAboutMe).not.toHaveBeenCalled();
    expect(screen.getByText('Choose Brother or Sister to continue.')).toBeTruthy();
  });

  it('step 1 offers this phone\'s time zone and saves it (WELCOME)', async () => {
    const user = userEvent.setup();
    device.zone = 'Europe/London';
    const view = open('/welcome/1', null, { ...PROFILE, first_name: 'Amina', gender: 'sister', adult_confirmed_at: '2027-03-10T09:00:00Z' });
    expect(((await screen.findByLabelText('Your time zone')) as HTMLSelectElement).value).toBe('Europe/London');
    expect(screen.getByText(/Your day closes at 11pm on this clock\./)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(you.setMyTimeZone).toHaveBeenCalledWith('Europe/London'));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/2'));
  });

  it('step 1 keeps a zone she already chose, and going on after "too soon" still works', async () => {
    const user = userEvent.setup();
    device.zone = 'Europe/London';
    vi.mocked(you.setMyTimeZone).mockRejectedValueOnce(new Error('too_soon'));
    const view = open('/welcome/1', null, {
      ...PROFILE, first_name: 'Amina', gender: 'sister', adult_confirmed_at: '2027-03-10T09:00:00Z', time_zone_changed_at: '2027-03-10T09:00:00Z',
    });
    const zone = (await screen.findByLabelText('Your time zone')) as HTMLSelectElement;
    expect(zone.value).toBe('Africa/Lagos');
    await user.selectOptions(zone, 'Europe/Paris');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/less than 30 days ago/);
    expect(zone.value).toBe('Africa/Lagos');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/2'));
    expect(you.setMyTimeZone).toHaveBeenCalledTimes(1);
  });

  it('step 3: nothing chosen says so on the button (N-18)', async () => {
    const user = userEvent.setup();
    open('/welcome/3', { step: 3, focus: ['quran'], blockers: [], completed_at: null });
    expect(await screen.findByRole('button', { name: 'None of these' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Work swallows the day' }));
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
  });

  it('step 5 shows the rules this group has now, not fixed words (M-24)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00Z') });   // before PRAYERS-APART, so the old lines
    const view = open('/welcome/5', { step: 5, focus: [], blockers: [], completed_at: null });
    expect(await screen.findByText('80% by 11pm? You’re good.')).toBeTruthy();
    expect(screen.getByText(/You record/).textContent).toBe(
      'You record a 5-minute voice note by 9am the next morning, and give ₦5,000 to a charity you choose, with proof within 72 hours. It goes to the charity, not to WMT. If it’s late, you can’t tick until it’s done, and days you can’t tick are missed too.',
    );
    expect(screen.getByText(/When one of you misses a day, the other sends them a 2-minute voice note\./)).toBeTruthy();
    act(() => view.queryClient.setQueryData(onb.spaceRulesKey(TEST_SPACE.id), { ...RULES, standard: 70, lockTime: '22:30:00', reflectionMinutes: 0, buddyMinutes: 0, leave: 2 }));
    expect(await screen.findByText('70% by 10:30pm? You’re good.')).toBeTruthy();
    expect(screen.getByText(/You give/).textContent).toMatch(/^You give ₦5,000 to a charity you choose, with proof within 72 hours\. It goes to the charity, not to WMT\./);
    expect(screen.queryByText(/2-minute/)).toBeNull();
    expect(screen.getByText(/2 leave days a month/)).toBeTruthy();
    vi.useRealTimers();
  });

  // PRAYERS-APART, SAYS-OTHERWISE 9 (Reviewer c692): the rules step's two lines, from a first day on or after 1 January.
  it('PRAYERS-APART: step 5 says all five prayers count when their first day is on or after 1 January', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T12:00:00Z') });   // their first day: 31 December
    const before = open('/welcome/5', { step: 5, focus: [], blockers: [], completed_at: null });
    expect(await screen.findByText('80% by 11pm? You’re good.')).toBeTruthy();
    expect(screen.getByText('Under 80%? That’s a missed day.')).toBeTruthy();
    before.unmount();
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T12:00:00Z') });   // their first day: 1 January
    const after = open('/welcome/5', { step: 5, focus: [], blockers: [], completed_at: null });
    expect(await screen.findByText('All five prayers and 80% of your actions by 11pm? You’re good.')).toBeTruthy();
    expect(screen.getByText('A prayer left, or under 80%? That’s a missed day.')).toBeTruthy();
    expect(screen.queryByText('Under 80%? That’s a missed day.')).toBeNull();
    act(() => after.queryClient.setQueryData(onb.spaceRulesKey(TEST_SPACE.id), { ...RULES, standard: 70, lockTime: '22:30:00' }));
    expect(await screen.findByText('All five prayers and 70% of your actions by 10:30pm? You’re good.')).toBeTruthy();
    // SOLAH-WORDS: with the group's setting off.
    act(() => after.queryClient.setQueryData(onb.spaceRulesKey(TEST_SPACE.id), { ...RULES, prayersMust: false }));
    expect(await screen.findByText('80% of your actions by 11pm? You’re good.')).toBeTruthy();
    expect(screen.getByText('Under 80%? That’s a missed day.')).toBeTruthy();
    expect(screen.getByText(/^Tick your five prayers too, after you pray each one\. .*leaving one unticked doesn’t make the day missed\./)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/all five|a prayer left/i);
    vi.useRealTimers();
  });

  it('step 4: a starter plan from what you chose; actions start tomorrow', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/4', { step: 4, focus: ['fitness', 'quran'], blockers: [], completed_at: null });
    expect(await screen.findByText('3 chosen. Nice.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Walk for 20 minutes/ }).getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Looks good' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledTimes(3));
    // Tomorrow in the member's own time zone, as the app has it: in Lagos the day changes an hour before UTC.
    const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }).slice(0, 7);
    expect(vi.mocked(goals.saveGoal).mock.calls[0]?.[1].month).toBe(`${tomorrow}-01`);
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/5'));
  });

  // PRAYERS-APART (c666): a newcomer's first counted day is tomorrow, so the new words come the day before the start date.
  it('PRAYERS-APART: step 4 says the prayers stand on their own when their first day is on or after 1 January', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T12:00:00Z') });   // their first day: 31 December
    const before = open('/welcome/4', { step: 4, focus: ['fitness', 'quran'], blockers: [], completed_at: null });
    expect(await screen.findByText('Your five prayers count from your first day too. These are extra.')).toBeTruthy();
    before.unmount();
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T12:00:00Z') });   // their first day: 1 January
    open('/welcome/4', { step: 4, focus: ['fitness', 'quran'], blockers: [], completed_at: null });
    expect(await screen.findByText('Your five prayers come first, and all five must be ticked. These are extra: 80% of them counts the day.')).toBeTruthy();
    vi.useRealTimers();
  });

  // PRAYERS-APART: Welcome's first day is the member's own date + 1, by their profile's time zone. That's the rule
  // private.covenant_version uses (997550) to record which rules they accepted, so the words they read and the version
  // recorded agree. If this fails, change covenant_version with it (Claude 5's test names Welcome's rules step).
  it('PRAYERS-APART: the new words go by the member\'s own date + 1, as private.covenant_version does', async () => {
    // 11:30pm on 30 December in London (already 12:30am on the 31st in Lagos): still the 30th for them, so the old words.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T23:30:00Z') });
    const london = open('/welcome/5', { step: 5, focus: [], blockers: [], completed_at: null }, { ...PROFILE, time_zone: 'Europe/London' });
    expect(await screen.findByText('80% by 11pm? You’re good.')).toBeTruthy();
    london.unmount();
    // The same moment in Lagos is the 31st: their first day is 1 January, so the new words.
    const lagos = open('/welcome/5', { step: 5, focus: [], blockers: [], completed_at: null }, { ...PROFILE, time_zone: 'Africa/Lagos' });
    expect(await screen.findByText('All five prayers and 80% of your actions by 11pm? You’re good.')).toBeTruthy();
    lagos.unmount();
    // Step 4 goes by the same day.
    open('/welcome/4', { step: 4, focus: ['fitness', 'quran'], blockers: [], completed_at: null }, { ...PROFILE, time_zone: 'Europe/London' });
    expect(await screen.findByText('Your five prayers count from your first day too. These are extra.')).toBeTruthy();
    vi.useRealTimers();
  });

  // Reviewer, #830 28 Dec 05:40 (2b): "Read the full rulebook" opens Terms for the same day private.covenant_version records
  // (the member's own date + 1). If this fails, change covenant_version with it.
  it('PRAYERS-APART: the full rulebook from Welcome goes by the day private.covenant_version records', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T23:30:00Z') });
    const london = open('/welcome/5', { step: 5, focus: [], blockers: [], completed_at: null }, { ...PROFILE, time_zone: 'Europe/London' });
    expect((await screen.findByRole('link', { name: 'Read the full rulebook' })).getAttribute('href')).toBe('/terms?day=2026-12-31');
    london.unmount();
    open('/welcome/5', { step: 5, focus: [], blockers: [], completed_at: null }, { ...PROFILE, time_zone: 'Africa/Lagos' });
    expect((await screen.findByRole('link', { name: 'Read the full rulebook' })).getAttribute('href')).toBe('/terms?day=2027-01-01');
    vi.useRealTimers();
  });

  // QA-1a (#27, 19 Dec): Today showed only the 5 salah in Tomorrow's plan until a reload.
  it('QA-1a: step 4 reads Tomorrow\'s plan afresh, so Today shows the new actions at once', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/4', { step: 4, focus: ['fitness', 'quran'], blockers: [], completed_at: null });
    const plan = ['my-tomorrow', TEST_SPACE.id, TEST_USER.id];
    view.queryClient.setQueryData(plan, { day: '2027-03-11', tasks: [], first_day: true });
    view.queryClient.setQueryData(['tomorrow-actions', TEST_SPACE.id], []);
    await user.click(await screen.findByRole('button', { name: 'Looks good' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/5'));
    expect(view.queryClient.getQueryState(plan)?.isInvalidated).toBe(true);
    expect(view.queryClient.getQueryState(['tomorrow-actions', TEST_SPACE.id])?.isInvalidated).toBe(true);
  });

  // QA-1b (#27, 19 Dec): "One focused work session" is weekdays only, so a Sunday plan left it out with no word why.
  it('QA-1b: the work session says it is for weekday mornings', async () => {
    open('/welcome/4', { step: 4, focus: ['career'], blockers: [], completed_at: null });
    const row = await screen.findByRole('button', { name: /One focused work session/ });
    expect(row.textContent).toMatch(/Weekday mornings/);
    expect(starter.STARTER_PLAN.find((p) => p.key === 'focus')?.goal.actions[0]?.schedule).toBe('weekdays');
  });

  it('step 4 pressed again (after going back) saves no goal twice (audit, 6 Dec)', async () => {
    const user = userEvent.setup();
    vi.mocked(goals.myGoalTitles).mockResolvedValue(['Walk every day']);
    open('/welcome/4', { step: 5, focus: ['fitness', 'quran'], blockers: [], completed_at: null });
    await user.click(await screen.findByRole('button', { name: /Read 2 pages/ }));
    await user.click(screen.getByRole('button', { name: 'Looks good' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledTimes(1));
    expect(vi.mocked(goals.saveGoal).mock.calls.map((call) => call[1].title)).toEqual(["Read Qur'an every day"]);
    vi.mocked(goals.myGoalTitles).mockResolvedValue([]);
  });

  // WELCOME-CHOICE (UX Auditor, #830, 23 Dec): opened again later, step 4 ticked our suggestion, and "Looks good" saved it.
  describe('WELCOME-CHOICE: step 4 opened again shows what they chose', () => {
    const PAST4: onb.Onboarding = { step: 5, focus: ['fitness', 'quran', 'sleep'], blockers: [], completed_at: null };
    const ticks = () => starter.STARTER_PLAN.filter((a) => screen.getByRole('button', { name: new RegExp(a.label) }).getAttribute('aria-pressed') === 'true').map((a) => a.key);
    afterEach(() => { vi.useRealTimers(); vi.mocked(goals.myGoalTitles).mockResolvedValue([]); });

    it('after a reload, or "Save and finish later", or on another phone: only the goal they kept, and nothing more is saved', async () => {
      const user = userEvent.setup();
      const first = open('/welcome/4', { ...PAST4, step: 4 });
      await user.click(await screen.findByRole('button', { name: /Walk for 20 minutes/ }));
      await user.click(screen.getByRole('button', { name: /Phone away by 10pm/ }));
      await user.click(screen.getByRole('button', { name: 'Looks good' }));
      await waitFor(() => expect(first.router.state.location.pathname).toBe('/welcome/5'));
      expect(vi.mocked(goals.saveGoal).mock.calls.map((call) => call[1].title)).toEqual(["Read Qur'an every day"]);
      // Back at once, before the goals are read again.
      await user.click(screen.getByRole('button', { name: 'Back' }));
      await screen.findByText('1 chosen.');
      expect(ticks()).toEqual(['quran']);
      first.unmount();
      window.localStorage.clear(); // another phone, or this one after signing in again
      vi.mocked(goals.myGoalTitles).mockResolvedValue(["Read Qur'an every day"]);
      const later = open('/welcome/4', PAST4);
      expect(await screen.findByText('1 chosen.')).toBeTruthy();
      expect(ticks()).toEqual(['quran']);
      await user.click(screen.getByRole('button', { name: 'Looks good' }));
      await waitFor(() => expect(later.router.state.location.pathname).toBe('/welcome/5'));
      expect(goals.saveGoal).toHaveBeenCalledTimes(1);
    });

    it('with only a goal of their own, ticks none of ours', async () => {
      vi.mocked(goals.myGoalTitles).mockResolvedValue(['Learn Python']);
      open('/welcome/4', PAST4);
      expect(await screen.findByText('1 of your own.')).toBeTruthy();
      expect(ticks()).toEqual([]);
    });

    it('says when their goals can’t be read, and never shows the suggestion in their place', async () => {
      const user = userEvent.setup();
      vi.mocked(goals.myGoalTitles).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(["Read Qur'an every day"]);
      open('/welcome/4', PAST4);
      expect((await screen.findByText(/We couldn't load your goals/)).textContent).toBe("We couldn't load your goals. Check your connection and try again.");
      expect(screen.queryByRole('button', { name: 'Looks good' })).toBeNull();
      expect(screen.queryByText(/chosen/)).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText('1 chosen.')).toBeTruthy();
      expect(ticks()).toEqual(['quran']);
    });

    it('a tap that saved only some of it: the ticks stay as they were here, and another phone shows what was saved', async () => {
      const user = userEvent.setup();
      vi.mocked(goals.saveGoal).mockResolvedValueOnce('g1').mockRejectedValueOnce(new Error('Failed to fetch'));
      const here = open('/welcome/4', { ...PAST4, step: 4 });
      await user.click(await screen.findByRole('button', { name: 'Looks good' }));
      await screen.findByRole('alert');
      expect(ticks()).toEqual(['quran', 'walk', 'sleep']);
      here.unmount();
      vi.mocked(goals.myGoalTitles).mockResolvedValue(["Read Qur'an every day"]);
      const again = open('/welcome/4', { ...PAST4, step: 4 });
      await screen.findByText('3 chosen. Nice.');
      again.unmount();
      window.localStorage.clear();
      open('/welcome/4', { ...PAST4, step: 4 });
      expect(await screen.findByText('1 chosen.')).toBeTruthy();
      expect(ticks()).toEqual(['quran']);
    });

    it('on the last day of a month, looks at this month’s goals and the next one’s', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-30T10:00:00Z'));
      expect(goals.startingGoalMonths('Africa/Lagos')).toEqual(['2026-12-01']);
      vi.setSystemTime(new Date('2026-12-31T10:00:00Z'));
      expect(goals.startingGoalMonths('Africa/Lagos')).toEqual(['2026-12-01', '2027-01-01']);
      vi.setSystemTime(new Date('2027-01-01T03:00:00Z')); // still 31 December in Toronto
      expect(goals.startingGoalMonths('America/Toronto')).toEqual(['2026-12-01', '2027-01-01']);
      expect(goals.startingGoalMonths('Africa/Lagos')).toEqual(['2027-01-01']);
    });
  });

  // FIRST-MINUTES (#27, 23 Dec): on a 3G line every Continue took 2.5 to 3 s, most of it waiting to read back what it had just saved.
  it('goes on as soon as a step is saved, without waiting to read it back', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/2', { step: 2, focus: [], blockers: [], completed_at: null });
    await screen.findByRole('heading', { name: /really like to make progress/ });
    const read = vi.fn(() => new Promise<never>(() => {}));
    for (const key of [onb.onboardingKey(TEST_SPACE.id, TEST_USER.id), you.profileKey(TEST_USER.id)]) {
      view.queryClient.getQueryCache().find({ queryKey: key })!.options.queryFn = read;
    }
    await user.click(screen.getByRole('button', { name: "Qur'an" }));
    await user.click(screen.getByRole('button', { name: 'That’s me' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/3'));
    // What was saved is known here already, and is still read afresh behind her.
    expect(view.queryClient.getQueryData(onb.onboardingKey(TEST_SPACE.id, TEST_USER.id))).toMatchObject({ step: 3, focus: ['quran'] });
    expect(view.queryClient.getQueryState(onb.onboardingKey(TEST_SPACE.id, TEST_USER.id))?.isInvalidated).toBe(true);
  });

  // #830 (24 Dec): the same button turned from "That’s me" into "None of these", so a double tap answered step 3 too.
  it('the button on the next step is a new one, so a double tap cannot answer it', async () => {
    const user = userEvent.setup();
    open('/welcome/2', { step: 2, focus: [], blockers: [], completed_at: null });
    await user.click(await screen.findByRole('button', { name: "Qur'an" }));
    const tapped = screen.getByRole('button', { name: 'That’s me' });
    await user.click(tapped);
    expect(await screen.findByRole('button', { name: 'None of these' })).not.toBe(tapped);
  });

  it('says it is still saving after 3 seconds of a grey button, and says whose side it was if it fails', async () => {
    const user = userEvent.setup();
    let fail: (why: Error) => void = () => {};
    vi.mocked(onb.saveOnboarding).mockReturnValueOnce(new Promise((_, no) => { fail = no; }));
    open('/welcome/2', { step: 2, focus: [], blockers: [], completed_at: null });
    await user.click(await screen.findByRole('button', { name: "Qur'an" }));
    await user.click(screen.getByRole('button', { name: 'That’s me' }));
    expect(screen.queryByText('Still saving…')).toBeNull();
    expect(await screen.findByText('Still saving…', undefined, { timeout: 4_000 })).toBeTruthy();
    await act(async () => fail(new TypeError('Failed to fetch')));
    expect(screen.getByRole('alert').textContent).toBe('No connection. Check your internet and try again.');
    expect(screen.queryByText('Still saving…')).toBeNull();
    expect(screen.getByRole('button', { name: 'That’s me' }).hasAttribute('disabled')).toBe(false);
  });

  it('going back and on again never takes her step back', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/2', { step: 5, focus: ['quran'], blockers: [], completed_at: null });
    await user.click(await screen.findByRole('button', { name: 'That’s me' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/3'));
    expect(view.queryClient.getQueryData(onb.onboardingKey(TEST_SPACE.id, TEST_USER.id))).toMatchObject({ step: 5 });
  });

  it('step 4 looks for goals she already has before the tap, and again after a save that failed', async () => {
    const user = userEvent.setup();
    vi.mocked(goals.saveGoal).mockResolvedValueOnce('g1').mockRejectedValueOnce(new Error('Failed to fetch'));
    open('/welcome/4', { step: 4, focus: ['fitness', 'quran'], blockers: [], completed_at: null });
    const next = await screen.findByRole('button', { name: 'Looks good' });
    await waitFor(() => expect(goals.myGoalTitles).toHaveBeenCalledTimes(1));
    await user.click(next);
    await screen.findByRole('alert');
    expect(goals.myGoalTitles).toHaveBeenCalledTimes(1);
    // The second may have been saved with its answer lost: ask, don't guess.
    vi.mocked(goals.myGoalTitles).mockResolvedValueOnce(vi.mocked(goals.saveGoal).mock.calls.map((call) => call[1].title));
    await user.click(next);
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledTimes(3));
    expect(goals.myGoalTitles).toHaveBeenCalledTimes(2);
    expect(new Set(vi.mocked(goals.saveGoal).mock.calls.map((call) => call[1].title)).size).toBe(3);
  });

  describe('WELCOME-KEEPS: nothing chosen is lost before it is saved', () => {
    const AT4: onb.Onboarding = { step: 4, focus: [], blockers: [], completed_at: null };
    const row = (name: RegExp) => screen.findByRole('button', { name });
    const pressed = async (name: RegExp) => (await row(name)).getAttribute('aria-pressed');
    /** The page is closed and opened again, on the same phone. */
    const reload = (view: ReturnType<typeof open>, path: string, progress: onb.Onboarding | null, profile?: you.Profile) => { view.unmount(); return open(path, progress, profile); };

    it('step 4 keeps the ticks through "Write my own", and through a reload', async () => {
      const user = userEvent.setup();
      let view = open('/welcome/4', AT4);
      await user.click(await row(/Phone away by 10pm/));
      await user.click(await row(/One focused work session/));
      const link = screen.getByRole('link', { name: 'Write my own' });
      expect(link.getAttribute('href')).toBe('/goals/new?from=welcome');
      await user.click(link);
      await screen.findByRole('heading', { name: 'New goal' }, { timeout: 5_000 });
      await user.click(screen.getByRole('button', { name: 'Back' }));
      await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/4'));
      expect(await pressed(/Phone away by 10pm/)).toBe('false');
      expect(await pressed(/One focused work session/)).toBe('true');
      view = reload(view, '/welcome/4', AT4);
      expect(await pressed(/Phone away by 10pm/)).toBe('false');
      expect(await pressed(/One focused work session/)).toBe('true');
      await user.click(screen.getByRole('button', { name: 'Looks good' }));
      await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/5'));
      expect(vi.mocked(goals.saveGoal).mock.calls.map(([, g]) => g.title)).toEqual(["Read Qur'an every day", 'Walk every day', 'Do focused work']);
      // Saved, so this phone lets go of it.
      expect(window.localStorage.getItem('wmt.goal-drafts.v1')).toBeNull();
    });

    it('step 4 goes on with only a goal of their own, and says how many they have', async () => {
      const user = userEvent.setup();
      vi.mocked(goals.myGoalTitles).mockResolvedValue(['Learn Python']);
      const view = open('/welcome/4', AT4);
      expect(await screen.findByText('3 chosen, and 1 of your own. Nice.')).toBeTruthy();
      for (const name of [/Read 2 pages/, /Walk for 20/, /Phone away/]) await user.click(await row(name));
      expect(screen.getByText('1 of your own.')).toBeTruthy();
      expect(screen.queryByText('Choose at least one to continue.')).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Looks good' }));
      await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/5'));
      expect(goals.saveGoal).not.toHaveBeenCalled();
      vi.mocked(goals.myGoalTitles).mockResolvedValue([]);
    });

    it('step 4 still needs one when they have none of their own', async () => {
      const user = userEvent.setup();
      open('/welcome/4', AT4);
      for (const name of [/Read 2 pages/, /Walk for 20/, /Phone away/]) await user.click(await row(name));
      expect(screen.getByText('0 chosen.')).toBeTruthy();
      expect(screen.getByText('Choose at least one to continue.')).toBeTruthy();
    });

    it('"Save and finish later" on a complete step 1 saves it behind Today', async () => {
      const user = userEvent.setup();
      const view = open('/welcome/1', null);
      await user.type(await screen.findByLabelText('What should we call you?'), 'Amina');
      await user.click(screen.getByRole('radio', { name: 'Sister' }));
      await user.selectOptions(screen.getByLabelText('Your time zone'), 'Europe/London');
      await user.click(screen.getByLabelText(/I’m 18 or over/));
      await user.click(screen.getByRole('button', { name: 'Save and finish later' }));
      await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
      expect(onb.saveAboutMe).toHaveBeenCalledWith(TEST_USER.id, 'Amina', 'sister', true);
      expect(you.setMyTimeZone).toHaveBeenCalledWith('Europe/London');
      await waitFor(() => expect(onb.saveOnboarding).toHaveBeenCalledWith(TEST_SPACE.id, 2));
      await waitFor(() => expect(window.localStorage.getItem('wmt.goal-drafts.v1')).toBeNull());
      expect(view.queryClient.getQueryData<onb.Onboarding>(onb.onboardingKey(TEST_SPACE.id, TEST_USER.id))?.step).toBe(2);
      expect(view.router.state.location.pathname).toBe('/today');
    });

    it('an incomplete step 1 saves nothing, and is as they left it when they come back', async () => {
      const user = userEvent.setup();
      let view = open('/welcome/1', null);
      await user.type(await screen.findByLabelText('What should we call you?'), 'Amina');
      await user.click(screen.getByRole('radio', { name: 'Sister' }));
      await user.selectOptions(screen.getByLabelText('Your time zone'), 'Europe/London');
      await user.click(screen.getByRole('button', { name: 'Save and finish later' }));
      await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
      expect(onb.saveAboutMe).not.toHaveBeenCalled();
      expect(onb.saveOnboarding).not.toHaveBeenCalled();
      view = reload(view, '/welcome/1', null);
      expect((await screen.findByLabelText('What should we call you?') as HTMLInputElement).value).toBe('Amina');
      expect(screen.getByRole('radio', { name: 'Sister' }).getAttribute('aria-checked')).toBe('true');
      expect((screen.getByLabelText('Your time zone') as HTMLSelectElement).value).toBe('Europe/London');
    });

    it('a save that does not get through leaves it all here for next time', async () => {
      const user = userEvent.setup();
      vi.mocked(onb.saveOnboarding).mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const at2 = { step: 2, focus: [], blockers: [], completed_at: null };
      const view = open('/welcome/2', at2);
      await user.click(await row(/^Study$/));
      await user.click(screen.getByRole('button', { name: 'Save and finish later' }));
      await waitFor(() => expect(onb.saveOnboarding).toHaveBeenCalledWith(TEST_SPACE.id, 3, ['study']));
      reload(view, '/welcome/2', at2);
      expect(await pressed(/^Study$/)).toBe('true');
    });

    it('steps 2 and 3 save when complete; step 3 with nothing chosen, and step 4, save nothing', async () => {
      const user = userEvent.setup();
      let view = open('/welcome/3', { step: 3, focus: ['study'], blockers: [], completed_at: null });
      await user.click(await screen.findByRole('button', { name: 'Save and finish later' }));
      await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
      expect(onb.saveOnboarding).not.toHaveBeenCalled();
      window.localStorage.removeItem('wmt.onboarding-later');
      view = reload(view, '/welcome/3', { step: 3, focus: ['study'], blockers: [], completed_at: null });
      await user.click(await row(/Work swallows the day/));
      await user.click(screen.getByRole('button', { name: 'Save and finish later' }));
      await waitFor(() => expect(onb.saveOnboarding).toHaveBeenCalledWith(TEST_SPACE.id, 4, undefined, ['work']));
      vi.mocked(onb.saveOnboarding).mockClear();
      view = reload(view, '/welcome/4', AT4);
      await user.click(await row(/Phone away/));
      await user.click(screen.getByRole('button', { name: 'Save and finish later' }));
      await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
      expect(goals.saveGoal).not.toHaveBeenCalled();
      expect(onb.saveOnboarding).not.toHaveBeenCalled();
    });

    it('unticking everything stays unticked, whatever was saved before', async () => {
      const user = userEvent.setup();
      const saved = { step: 3, focus: ['study'], blockers: [], completed_at: null };
      const view = open('/welcome/2', saved);
      await user.click(await row(/^Study$/));
      reload(view, '/welcome/2', saved);
      await screen.findByText('Pick at least one to continue.');
      expect(await pressed(/^Study$/)).toBe('false');
    });

    it('someone else on this phone, or the same person in another group, never sees it; signing out clears it', async () => {
      keepWelcome('someone-else', TEST_SPACE.id, { name: 'Khadijah', gender: 'sister', focus: ['study'] });
      keepWelcome(TEST_USER.id, 'another-group', { name: 'Zaynab' });
      open('/welcome/1', null);
      expect((await screen.findByLabelText('What should we call you?') as HTMLInputElement).value).toBe('');
      expect(screen.getByRole('radio', { name: 'Sister' }).getAttribute('aria-checked')).toBe('false');
      forgetGoalDrafts('someone-else');
      expect(keptWelcome('someone-else', TEST_SPACE.id)).toEqual({});
      expect(keptWelcome(TEST_USER.id, 'another-group')).toEqual({ name: 'Zaynab' });
    });
  });

  it('step 5: the covenant needs the box ticked', async () => {
    const user = userEvent.setup();
    open('/welcome/5', { step: 5, focus: [], blockers: [], completed_at: null });
    const commit = (await screen.findByRole('button', { name: 'I commit, bi’idhnillah' })) as HTMLButtonElement;
    expect(commit.disabled).toBe(true);
    expect(screen.getByText('Your first day starts the day after you accept. Until then, nothing counts against you.')).toBeTruthy();
    await user.click(screen.getByLabelText('I’ve read the commitment and accept the WMT rules.'));
    await user.click(commit);
    await waitFor(() => expect(onb.acceptCovenant).toHaveBeenCalledWith(TEST_SPACE.id, expect.stringMatching(/^(2026-12|2027-01)$/)));
  });

  // SHOWN (Reviewer, #830 28 Dec 12:59): "I commit" says which rules were on the screen, from the words themselves.
  it('SHOWN: step 5 sends the version of the rules it showed, the old words before the start date and the new ones from it', async () => {
    const commitWith = async (now: string) => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
      const user = userEvent.setup();
      const view = open('/welcome/5', { step: 5, focus: [], blockers: [], completed_at: null });
      await screen.findByRole('button', { name: 'I commit, bi’idhnillah' });
      const words = screen.queryByText(/^All five prayers and/) ? 'new' : 'old';
      await user.click(screen.getByLabelText('I’ve read the commitment and accept the WMT rules.'));
      await user.click(screen.getByRole('button', { name: 'I commit, bi’idhnillah' }));
      await waitFor(() => expect(onb.acceptCovenant).toHaveBeenCalled());
      const sent = vi.mocked(onb.acceptCovenant).mock.calls.at(-1);
      view.unmount();
      vi.useRealTimers();
      vi.mocked(onb.acceptCovenant).mockClear();
      return [words, sent?.[1]];
    };
    expect(await commitWith('2026-12-30T12:00:00Z')).toEqual(['old', '2026-12']);   // their first day: 31 December
    expect(await commitWith('2026-12-31T12:00:00Z')).toEqual(['new', '2027-01']);   // their first day: 1 January
  });

  it('step 5 keeps the tick while they read the full rulebook', async () => {
    const user = userEvent.setup();
    const at5 = { step: 5, focus: [], blockers: [], completed_at: null };
    const view = open('/welcome/5', at5);
    const box = async () => (await screen.findByRole('checkbox', { name: /accept the WMT rules/ }, { timeout: 5_000 })) as HTMLInputElement;
    await user.click(await box());
    await user.click(screen.getByRole('link', { name: 'Read the full rulebook' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/terms'));
    await act(async () => { await view.router.navigate(-1); });
    expect((await box()).checked).toBe(true);
    expect(onb.acceptCovenant, 'a tick is not the promise').not.toHaveBeenCalled();
    // Unticked before reading: it comes back unticked.
    await user.click(await box());
    await user.click(screen.getByRole('link', { name: 'Read the full rulebook' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/terms'));
    await act(async () => { await view.router.navigate(-1); });
    expect((await box()).checked).toBe(false);
  });

  it('step 6 with no family yet says they will meet them soon, not "Meet the people"', async () => {
    const agreed = { perSpace: true, at: '2027-03-10T09:30:00Z' };
    open('/welcome/6', { step: 6, focus: [], blockers: [], completed_at: null }, PROFILE, agreed);
    expect(await screen.findByText('Soon you’ll meet the people who’ll notice when you go quiet.')).toBeTruthy();
    expect(screen.queryByText(/^Meet the people/)).toBeNull();
    expect(screen.getByText('Within 24 hours:')).toBeTruthy();
  });

  it('A-02: consent given in another Space still asks here, and is given for this Space', async () => {
    const user = userEvent.setup();
    open('/welcome/6', { step: 6, focus: [], blockers: [], completed_at: null },
      { ...PROFILE, first_name: 'Amina', gender: 'sister', family_visibility_at: '2027-01-02T09:00:00Z' });
    expect(await screen.findByRole('heading', { name: 'Your family and your buddy will see your day.' })).toBeTruthy();
    // What they agree to is what the family's screens show.
    expect(document.body.textContent).toMatch(/They don’t see: your goals or actions\./);
    await user.click(screen.getByRole('button', { name: 'I agree, my family and buddy can see my day' }));
    await waitFor(() => expect(onb.giveFamilyConsent).toHaveBeenCalledWith(TEST_SPACE.id));
  });

  it('A-02: consent already given in this Space goes straight to the family', async () => {
    open('/welcome/6', { step: 6, focus: [], blockers: [], completed_at: null },
      { ...PROFILE, first_name: 'Amina', gender: 'sister' }, { perSpace: true, at: '2027-01-02T09:00:00Z' });
    expect(await screen.findByRole('heading', { name: 'One final connection.' })).toBeTruthy();
  });

  it("doesn't tell a member moved from the old app that her first day is tomorrow: her days already count", async () => {
    open('/welcome/6', { step: 6, focus: [], blockers: [], completed_at: null, from_old_app: true }, { ...PROFILE, first_name: 'Amina', gender: 'sister' });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'I agree, my family and buddy can see my day' }));
    const next = await screen.findByRole('region', { name: 'WHAT HAPPENS NEXT' });
    expect(next.textContent).not.toContain('first day');
    expect(next.textContent).not.toContain('Nothing is counted');
  });

  it('RULES-FIRST: who finishes the welcome days after accepting the rules has started already, so nothing says "tomorrow"', async () => {
    const view = open('/welcome/6', { step: 6, focus: [], blockers: [], completed_at: null }, { ...PROFILE, first_name: 'Amina', gender: 'sister' }, { perSpace: true, at: '2027-01-02T09:00:00Z' });
    view.queryClient.setQueryData(['rules-accepted', TEST_SPACE.id, TEST_USER.id], new Date(Date.now() - 3 * 86_400_000).toISOString());
    const next = await screen.findByRole('region', { name: 'WHAT HAPPENS NEXT' });
    expect(next.textContent).not.toContain('first day');
    expect(next.textContent).toContain('Within 24 hours: we match you with a family.');
  });

  it('step 6: a separate consent first, then the family, then the manifesto, then done (MAN-01)', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/6', { step: 6, focus: [], blockers: [], completed_at: null }, { ...PROFILE, first_name: 'Amina', gender: 'sister' });
    expect(await screen.findByRole('heading', { name: 'Your family and your buddy will see your day.' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'I agree, my family and buddy can see my day' }));
    await waitFor(() => expect(onb.giveFamilyConsent).toHaveBeenCalledWith(TEST_SPACE.id));
    expect(await screen.findByRole('heading', { name: 'One final connection.' })).toBeTruthy();
    // QA-1f: what happens next, and the short video on Today.
    const next = screen.getByRole('region', { name: 'WHAT HAPPENS NEXT' });
    expect(next.textContent).toContain('Tomorrow at Fajr: your first day starts. Nothing is counted against you today.');
    expect(next.textContent).toContain('Within 24 hours: we match you with a family.');
    await user.click(screen.getByRole('button', { name: 'Watch: your day on Today (47s)' }));
    expect((await screen.findByRole('dialog', { name: 'Your day on Today' })).querySelector('video')?.getAttribute('src')).toBe('/howto/07-your-day-on-today.mp4');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Your day on Today' })).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Continue to the manifesto' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/manifesto'));
    expect(await screen.findByRole('heading', { level: 1, name: 'The WMT Manifesto' }, { timeout: 5_000 })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Step 6 of 6' })).toBeTruthy();
    expect(onb.completeOnboarding).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: "I've read it, Bismillah" }));
    await waitFor(() => expect(onb.completeOnboarding).toHaveBeenCalledWith(TEST_SPACE.id));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/whatsapp'));
    // WHATSAPP-LAST-STEP: one more page for a newcomer, and Later goes on into the app.
    expect(await screen.findByRole('link', { name: 'Message us on WhatsApp' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Later' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
  });

  it('QA-1a: finishing the welcome steps reads Today\'s day and Tomorrow\'s plan afresh', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/manifesto', { step: 6, focus: [], blockers: [], completed_at: null },
      { ...PROFILE, first_name: 'Amina', gender: 'sister' }, { perSpace: true, at: '2027-01-02T09:00:00Z' });
    const plan = ['my-tomorrow', TEST_SPACE.id, TEST_USER.id];
    view.queryClient.setQueryData(plan, { day: '2027-03-11', tasks: [], first_day: true });
    view.queryClient.setQueryData(['goals', TEST_SPACE.id], []);
    await user.click(await screen.findByRole('button', { name: "I've read it, Bismillah" }, { timeout: 5_000 }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/whatsapp'));
    expect(view.queryClient.getQueryState(plan)?.isInvalidated).toBe(true);
    expect(view.queryClient.getQueryState(['goals', TEST_SPACE.id])?.isInvalidated).toBe(true);
  });

  it('asks for Today while she reads the manifesto, and a late answer never undoes finishing', async () => {
    const user = userEvent.setup();
    let answer: (value: unknown) => void = () => {};
    const rpc = vi.fn((name: string) => (name === 'today_start' ? new Promise((done) => { answer = done; }) : Promise.resolve({ data: null, error: new Error('off') })));
    db.rpc = rpc;
    const view = open('/welcome/manifesto', { step: 6, focus: [], blockers: [], completed_at: null },
      { ...PROFILE, first_name: 'Amina', gender: 'sister' }, { perSpace: true, at: '2027-01-02T09:00:00Z' });
    const done = await screen.findByRole('button', { name: "I've read it, Bismillah" }, { timeout: 5_000 });
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('today_start', { p_space: TEST_SPACE.id, p_slug: null }));
    await user.click(done);
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/whatsapp'));
    await act(async () => answer({ data: { spaces: [], space_id: TEST_SPACE.id, profile: null, location: null, unread: 0, onboarding: { step: 6, completed_at: null } }, error: null }));
    expect(view.router.state.location.pathname).toBe('/welcome/whatsapp');
    expect(view.queryClient.getQueryData<onb.Onboarding>(onb.onboardingKey(TEST_SPACE.id, TEST_USER.id))?.completed_at).toBeTruthy();
  });

  it('MAN-01: a member who has finished joining is never shown the manifesto step again', async () => {
    const view = open('/welcome/manifesto', { step: 6, focus: [], blockers: [], completed_at: '2027-03-10T10:00:00Z' },
      { ...PROFILE, first_name: 'Amina', gender: 'sister' }, { perSpace: true, at: '2027-01-02T09:00:00Z' });
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/you/manifesto'));
    expect(screen.queryByRole('button', { name: "I've read it, Bismillah" })).toBeNull();
    expect(onb.completeOnboarding).not.toHaveBeenCalled();
  });

  it('SATURDAY: opened afresh just after finishing on this page, the manifesto step goes on to Today, not the read-again page', async () => {
    // Safari (rehearsal, #830 25 Dec): the gate saw her as unfinished for a moment after the tap and sent her back here.
    onb.markFinishedHere(TEST_SPACE.id, TEST_USER.id);
    const view = open('/welcome/manifesto', { step: 6, focus: [], blockers: [], completed_at: '2027-03-10T10:00:00Z' },
      { ...PROFILE, first_name: 'Amina', gender: 'sister' }, { perSpace: true, at: '2027-01-02T09:00:00Z' });
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
    expect(onb.completeOnboarding).not.toHaveBeenCalled();
  });

  it('SATURDAY: the mark lasts 15 seconds, then the manifesto step is the read-again page again', () => {
    onb.markFinishedHere('s', 'u', 1_000);
    expect(onb.finishedJustNow('s', 'u', 15_999)).toBe(true);
    expect(onb.finishedJustNow('s', 'u', 16_000)).toBe(false);
    expect(onb.finishedJustNow('s', null, 2_000)).toBe(false);
    expect(onb.finishedJustNow('other', 'u', 2_000)).toBe(false);
  });

  it('MAN-01: the manifesto step waits for the steps before it and the family consent', async () => {
    const early = open('/welcome/manifesto', { step: 3, focus: [], blockers: [], completed_at: null });
    await waitFor(() => expect(early.router.state.location.pathname).toBe('/welcome/3'));
    early.unmount();
    const noConsent = open('/welcome/manifesto', { step: 6, focus: [], blockers: [], completed_at: null }, { ...PROFILE, first_name: 'Amina', gender: 'sister' });
    await waitFor(() => expect(noConsent.router.state.location.pathname).toBe('/welcome/6'));
    expect(await screen.findByRole('heading', { name: 'Your family and your buddy will see your day.' })).toBeTruthy();
  });

  it('suggests 3 to 5 starter actions; salah is built in, so not among them (D-14)', () => {
    expect(starter.suggestPlan([])).toEqual(['quran', 'walk', 'sleep']);
    expect(starter.suggestPlan(['career', 'sleep', 'fitness', 'quran'])).toEqual(['quran', 'walk', 'sleep', 'focus']);
    expect(starter.STARTER_PLAN.map((a) => a.key)).not.toContain('salah');
  });
});

describe('WHATSAPP-LAST-STEP: Message us on WhatsApp, after the manifesto', () => {
  const done = { step: 6, focus: [], blockers: [], completed_at: '2027-03-10T10:00:00Z' };
  const words = (name: string) => `Assalamu alaykum, my WMT username is ${name}. I’ve finished my onboarding. Please add me to the community.`;
  const link = async () => (await screen.findByRole('link', { name: 'Message us on WhatsApp' }, { timeout: 5_000 })).getAttribute('href')!;

  it('opens WhatsApp to WMT’s line with the words written, the name they chose and nothing else about them', async () => {
    open('/welcome/whatsapp', done, { ...PROFILE, first_name: 'Amina', gender: 'sister' });
    const href = await link();
    expect(href).toBe(`https://wa.me/2348060811164?text=${encodeURIComponent(words('Amina'))}`);
    expect(new URL(href).searchParams.get('text')).toBe(words('Amina'));
    // WMT-LINE: the line on Contact, and never Muheez's own phone.
    expect(href.startsWith(`${WHATSAPP}?`)).toBe(true);
    expect(href).not.toContain(MUHEEZ_PHONE);
    expect([...new URL(href).searchParams.keys()]).toEqual(['text']);
    expect(screen.getByRole('link', { name: 'Message us on WhatsApp' }).getAttribute('target')).toBe('_blank');
  });

  it.each(['Nur Al-Huda', 'Zoë', 'Ni’mah', "Ni'mah", 'Abdur Rahman 2'])('writes the name %s as it is', async (name) => {
    open('/welcome/whatsapp', done, { ...PROFILE, first_name: name, gender: 'sister' });
    expect(new URL(await link()).searchParams.get('text')).toBe(words(name));
  });

  it('after a reload it is the same page, and both quiet ways go on into the app', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/whatsapp', done, { ...PROFILE, first_name: 'Amina', gender: 'sister' });
    expect(await screen.findByRole('heading', { name: 'One last thing.' }, { timeout: 5_000 })).toBeTruthy();
    expect(screen.getByText('The message is written for you. Just press send.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save and finish later' })).toBeNull();
    await user.click(screen.getByRole('button', { name: "I've done this" }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
  });

  it('someone who came from the old app never sees it', async () => {
    const view = open('/welcome/whatsapp', { ...done, from_old_app: true }, { ...PROFILE, first_name: 'Amina', gender: 'sister' });
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
    expect(screen.queryByRole('link', { name: 'Message us on WhatsApp' })).toBeNull();
  });

  it('a moved member finishing the manifesto goes straight on, with no WhatsApp page', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/manifesto', { step: 6, focus: [], blockers: [], completed_at: null, from_old_app: true },
      { ...PROFILE, first_name: 'Amina', gender: 'sister' }, { perSpace: true, at: '2027-01-02T09:00:00Z' });
    await user.click(await screen.findByRole('button', { name: "I've read it, Bismillah" }, { timeout: 5_000 }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
  });

  it('someone who hasn’t finished Welcome goes back to their step', async () => {
    const view = open('/welcome/whatsapp', { step: 3, focus: [], blockers: [], completed_at: null }, { ...PROFILE, first_name: 'Amina', gender: 'sister' });
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/3'));
  });
});
