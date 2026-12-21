import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as goals from '../../lib/goals';
import * as onb from '../../lib/onboarding';
import { myDayKey, type MyDay } from '../../lib/today';
import * as you from '../../lib/you';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/onboarding', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/onboarding')>();
  return {
    ...real,
    saveOnboarding: vi.fn().mockResolvedValue(undefined),
    saveAboutMe: vi.fn().mockResolvedValue(undefined),
    acceptCovenant: vi.fn().mockResolvedValue('2027-03-10T10:00:00Z'),
    giveFamilyConsent: vi.fn().mockResolvedValue(undefined),
    completeOnboarding: vi.fn().mockResolvedValue('2027-03-10T10:00:00Z'),
  };
});
vi.mock('../../lib/goals', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/goals')>();
  return { ...real, saveGoal: vi.fn().mockResolvedValue('g1'), myGoalTitles: vi.fn().mockResolvedValue([]) };
});
beforeEach(() => window.localStorage.clear());
afterEach(() => vi.clearAllMocks());

const PROFILE: you.Profile = {
  id: TEST_USER.id, first_name: null, gender: null, time_zone: 'Africa/Lagos', adult_confirmed_at: null,
  family_visibility_at: null, deletion_requested_at: null, created_at: '2027-03-10T09:00:00Z',
};

function open(path: string, progress: onb.Onboarding | null, profile: you.Profile = PROFILE, consent: onb.FamilyConsent = { perSpace: true, at: null }) {
  const view = renderApp(path);
  view.queryClient.setQueryData(onb.onboardingKey(TEST_SPACE.id, TEST_USER.id), progress);
  view.queryClient.setQueryData(onb.familyConsentKey(TEST_SPACE.id, TEST_USER.id), consent);
  view.queryClient.setQueryData(you.profileKey(TEST_USER.id), profile);
  view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], null);
  return view;
}

describe('First 10 days (D-11)', () => {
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
    expect(await screen.findByText('Welcome to the new WMT.')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Step 1 of 3' })).toBeTruthy();
    // The name is filled from the profile by an effect after the page first draws (Welcome.tsx), so wait
    // for it: read at once, it was '' under CI's load (main and #625, 20 Dec).
    await waitFor(() => expect((screen.getByLabelText('What should I call you?') as HTMLInputElement).value).toBe('Amina'));
    expect((screen.getByRole('radio', { name: 'Sister' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('checkbox', { name: /18 or over/ }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/5'));
    expect(onb.saveOnboarding).toHaveBeenCalledWith(TEST_SPACE.id, 5);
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
    await user.type(await screen.findByLabelText('What should I call you?'), 'Amina');
    await user.click(screen.getByRole('radio', { name: 'Sister' }));
    expect(screen.getByText(/Your buddy will always be a sister too\. WMT is for members aged 18 and over\./)).toBeTruthy();
    const next = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    await user.click(screen.getByLabelText("I'm 18 or over."));
    await user.click(next);
    await waitFor(() => expect(onb.saveAboutMe).toHaveBeenCalledWith(TEST_USER.id, 'Amina', 'sister', true));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/2'));
  });

  it('step 4: a starter plan from what you chose; actions start tomorrow', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/4', { step: 4, focus: ['fitness', 'quran'], blockers: [], completed_at: null });
    expect(await screen.findByText('3 chosen. Nice.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Walk for 20 minutes/ }).getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Looks good' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledTimes(3));
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 7);
    expect(vi.mocked(goals.saveGoal).mock.calls[0]?.[1].month).toBe(`${tomorrow}-01`);
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/5'));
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
    expect(onb.STARTER_PLAN.find((p) => p.key === 'focus')?.goal.actions[0]?.schedule).toBe('weekdays');
  });

  it('step 4 pressed again (after going back) saves no goal twice (audit, 6 Dec)', async () => {
    const user = userEvent.setup();
    vi.mocked(goals.myGoalTitles).mockResolvedValueOnce(['Walk every day']);
    open('/welcome/4', { step: 5, focus: ['fitness', 'quran'], blockers: [], completed_at: null });
    await user.click(await screen.findByRole('button', { name: 'Looks good' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledTimes(2));
    expect(vi.mocked(goals.saveGoal).mock.calls.map((call) => call[1].title)).not.toContain('Walk every day');
  });

  it('step 5: the covenant needs the box ticked', async () => {
    const user = userEvent.setup();
    open('/welcome/5', { step: 5, focus: [], blockers: [], completed_at: null });
    const commit = (await screen.findByRole('button', { name: "I commit, bi'idhnillah" })) as HTMLButtonElement;
    expect(commit.disabled).toBe(true);
    await user.click(screen.getByLabelText("I've read the commitment and accept the WMT rules."));
    await user.click(commit);
    await waitFor(() => expect(onb.acceptCovenant).toHaveBeenCalledWith(TEST_SPACE.id));
  });

  it('A-02: consent given in another Space still asks here, and is given for this Space', async () => {
    const user = userEvent.setup();
    open('/welcome/6', { step: 6, focus: [], blockers: [], completed_at: null },
      { ...PROFILE, first_name: 'Amina', gender: 'sister', family_visibility_at: '2027-01-02T09:00:00Z' });
    expect(await screen.findByRole('heading', { name: 'Your family will see your day.' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'I agree' }));
    await waitFor(() => expect(onb.giveFamilyConsent).toHaveBeenCalledWith(TEST_SPACE.id));
  });

  it('A-02: consent already given in this Space goes straight to the family', async () => {
    open('/welcome/6', { step: 6, focus: [], blockers: [], completed_at: null },
      { ...PROFILE, first_name: 'Amina', gender: 'sister' }, { perSpace: true, at: '2027-01-02T09:00:00Z' });
    expect(await screen.findByRole('heading', { name: 'One final connection.' })).toBeTruthy();
  });

  it('step 6: a separate consent first, then the family, then the manifesto, then done (MAN-01)', async () => {
    const user = userEvent.setup();
    const view = open('/welcome/6', { step: 6, focus: [], blockers: [], completed_at: null }, { ...PROFILE, first_name: 'Amina', gender: 'sister' });
    expect(await screen.findByRole('heading', { name: 'Your family will see your day.' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'I agree' }));
    await waitFor(() => expect(onb.giveFamilyConsent).toHaveBeenCalledWith(TEST_SPACE.id));
    expect(await screen.findByRole('heading', { name: 'One final connection.' })).toBeTruthy();
    // QA-1f: what happens next, and the short video on Today.
    const next = screen.getByRole('region', { name: 'WHAT HAPPENS NEXT' });
    expect(next.textContent).toContain('Tomorrow at Fajr: your first day starts. Nothing is counted against you today.');
    expect(next.textContent).toContain('Within 24 hours: we match you with a Buddy Family.');
    await user.click(screen.getByRole('button', { name: 'Watch: your day on Today (48s)' }));
    expect((await screen.findByRole('dialog', { name: 'Your day on Today' })).querySelector('video')?.getAttribute('src')).toBe('/howto/02-today.mp4');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Your day on Today' })).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/manifesto'));
    expect(await screen.findByRole('heading', { level: 1, name: 'The WMT Manifesto' }, { timeout: 5_000 })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Step 6 of 6' })).toBeTruthy();
    expect(onb.completeOnboarding).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: "I've read it, Bismillah" }));
    await waitFor(() => expect(onb.completeOnboarding).toHaveBeenCalledWith(TEST_SPACE.id));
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
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
    expect(view.queryClient.getQueryState(plan)?.isInvalidated).toBe(true);
    expect(view.queryClient.getQueryState(['goals', TEST_SPACE.id])?.isInvalidated).toBe(true);
  });

  it('MAN-01: a member who has finished joining is never shown the manifesto step again', async () => {
    const view = open('/welcome/manifesto', { step: 6, focus: [], blockers: [], completed_at: '2027-03-10T10:00:00Z' },
      { ...PROFILE, first_name: 'Amina', gender: 'sister' }, { perSpace: true, at: '2027-01-02T09:00:00Z' });
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/you/manifesto'));
    expect(screen.queryByRole('button', { name: "I've read it, Bismillah" })).toBeNull();
    expect(onb.completeOnboarding).not.toHaveBeenCalled();
  });

  it('MAN-01: the manifesto step waits for the steps before it and the family consent', async () => {
    const early = open('/welcome/manifesto', { step: 3, focus: [], blockers: [], completed_at: null });
    await waitFor(() => expect(early.router.state.location.pathname).toBe('/welcome/3'));
    early.unmount();
    const noConsent = open('/welcome/manifesto', { step: 6, focus: [], blockers: [], completed_at: null }, { ...PROFILE, first_name: 'Amina', gender: 'sister' });
    await waitFor(() => expect(noConsent.router.state.location.pathname).toBe('/welcome/6'));
    expect(await screen.findByRole('heading', { name: 'Your family will see your day.' })).toBeTruthy();
  });

  it('suggests 3 to 5 starter actions; salah is built in, so not among them (D-14)', () => {
    expect(onb.suggestPlan([])).toEqual(['quran', 'walk', 'sleep']);
    expect(onb.suggestPlan(['career', 'sleep', 'fitness', 'quran'])).toEqual(['quran', 'walk', 'sleep', 'focus']);
    expect(onb.STARTER_PLAN.map((a) => a.key)).not.toContain('salah');
  });
});
