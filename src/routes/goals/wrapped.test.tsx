import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { drawShareCard } from '../../lib/drawShareCard';
import { wrapYear } from '../../lib/wrapDay';
import { wrapExtrasKey, type WrapExtras } from '../../lib/yearWrap';
import { onboardingKey } from '../../lib/onboardingState';
import { profileKey } from '../../lib/you';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/drawShareCard', () => ({ drawShareCard: vi.fn(() => Promise.resolve(new Blob(['png'], { type: 'image/png' }))) }));
Object.assign(URL, { createObjectURL: () => 'blob:card', revokeObjectURL: () => undefined });

const NONE = Array.from({ length: 12 }, () => 0);
const FULL = { year: 2026, days_on_track: 280, days_counted: 330, perfect_days: 64, best_streak: 41, xp: 12400, belts: ['yellow', 'green', 'blue'], goals_set: 30, goals_hit: 21 };
const EXTRAS: WrapExtras = { ticks: 1984, top: { title: 'Walk 8,000 steps', times: 212 }, months: [19, 22, 17, 24, 26, 21, 25, 28, 23, 26, 25, 24], comebacks: 14 };

/** The page with the member's own reads already in. */
function open(wrapped: object, extras: WrapExtras, { joined = '2026-03-02T09:00:00Z', family = null as object | null, moved = false } = {}) {
  const view = renderApp('/goals/wrapped/2026');
  view.queryClient.setQueryData(['wrapped', TEST_SPACE.id, TEST_USER.id, 2026], wrapped);
  view.queryClient.setQueryData(wrapExtrasKey(TEST_SPACE.id, TEST_USER.id, 2026), extras);
  view.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Umar', gender: 'brother', time_zone: 'Africa/Lagos', family_visibility_at: null, deletion_requested_at: null, created_at: joined });
  view.queryClient.setQueryData(onboardingKey(TEST_SPACE.id, TEST_USER.id), { step: 6, focus: [], blockers: [], completed_at: '2026-12-31T09:00:00Z', from_old_app: moved });
  view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], family);
  return view;
}

describe('YEAR-WRAP: the year, one moment to a slide', () => {
  const kicker = () => screen.getByRole('heading', { level: 1 }).textContent;
  /** Every slide's words, from the first to the last. */
  async function read(user: ReturnType<typeof userEvent.setup>) {
    const seen = [];
    await screen.findByRole('button', { name: 'Start' });
    for (let next: HTMLElement | null = screen.getByRole('button', { name: 'Start' }); next; next = screen.queryByRole('button', { name: 'Next' })) {
      seen.push(kicker());
      await user.click(next);
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    }
    return [...seen, kicker()];
  }

  it('says what they did, ends with the year ahead, and never says how many days were missed', async () => {
    const user = userEvent.setup();
    const { container } = open(FULL, EXTRAS, { family: { id: 'f', name: 'Family Falah', members: [{ userId: TEST_USER.id, firstName: 'Umar' }, { userId: 'h', firstName: 'Hamzah' }, { userId: 'b', firstName: 'Bilal' }], pairs: [{ id: 's', a: TEST_USER.id, b: 'h', kind: 'support' }, { id: 'p', a: 'b', b: TEST_USER.id, kind: 'buddy' }] } });
    expect(await screen.findByText('Umar, this was your year.')).toBeTruthy();
    expect(await read(user)).toEqual(['Your 2026 in WMT', 'The small things', 'You kept coming back to', 'You kept your word', 'Your strongest month', 'Your longest run', 'You came back', 'You finished what you started', 'Your belt', 'You didn’t do it alone', 'And now']);
    for (const [slide, words] of [['Slide 2: The small things', '1,984'], ['Slide 3: You kept coming back to', 'Walk 8,000 steps'], ['Slide 4: You kept your word', '280'], ['Slide 5: Your strongest month', 'August'],
      ['Slide 6: Your longest run', '41'], ['Slide 7: You came back', 'You got back up.'], ['Slide 8: You finished what you started', '21'], ['Slide 9: Your belt', 'Blue'], ['Slide 10: You didn’t do it alone', 'And Bilal, your buddy.']] as const) {
      await user.click(screen.getByRole('button', { name: slide }));
      expect(screen.getByText(words)).toBeTruthy();
      expect(container.textContent).not.toMatch(/330|\b50\b|\b14\b/);
    }
  });

  it('has no slide for a number of nothing, and counts one of anything as one', async () => {
    const user = userEvent.setup();
    open({ ...FULL, days_on_track: 1, days_counted: 2, perfect_days: 0, best_streak: 1, belts: [], goals_hit: 1 }, { ticks: 1, top: null, months: [...NONE.slice(1), 1], comebacks: 1 });
    expect(await read(user)).toEqual(['Your 2026 in WMT', 'The small things', 'You kept your word', 'You came back', 'You finished what you started', 'And now']);
    for (const [slide, line] of [[/^Slide 2/, 'thing ticked, one at a time.'], [/^Slide 3/, 'day on track.'], [/^Slide 5/, 'goal hit.']] as const) {
      await user.click(screen.getByRole('button', { name: slide }));
      expect(screen.getByText(line)).toBeTruthy();
    }
  });

  it('someone who joined as the year was ending has one too, and its own card', async () => {
    const user = userEvent.setup();
    open({ ...FULL, days_on_track: 0, days_counted: 0, perfect_days: 0, best_streak: 0, belts: [], goals_hit: 0 }, { ticks: 0, top: null, months: NONE, comebacks: 0 }, { joined: '2026-12-31T20:00:00Z', family: { id: 'f', name: 'Falah', members: [{ userId: TEST_USER.id, firstName: 'Umar' }], pairs: [] } });
    expect(await read(user)).toEqual(['Your 2026 in WMT', 'Your first move', 'You won’t do it alone', 'And now']);
    await user.click(screen.getByRole('button', { name: 'Share my year' }));
    await waitFor(() => expect(drawShareCard).toHaveBeenCalledWith(expect.objectContaining({ label: 'MY 2026 WRAP', title: 'I started.' }), expect.anything()));
  });

  it('someone here for months with nothing to count isn’t told they didn’t wait for January, and has nothing to share', async () => {
    const user = userEvent.setup();
    const { container } = open({ ...FULL, days_on_track: 0, days_counted: 200, perfect_days: 0, best_streak: 0, belts: [], goals_hit: 0 }, { ticks: 0, top: null, months: NONE, comebacks: 0 });
    expect(await screen.findByText('Umar, you’re still here.')).toBeTruthy();
    expect(await read(user)).toEqual(['Your 2026 in WMT', 'And now']);
    expect(container.textContent).not.toMatch(/January|200/);
    expect(screen.queryByRole('button', { name: 'Share my year' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Done' })).toBeTruthy();
  });

  it('a member moved from the old app in December isn’t taken for someone new', async () => {
    const user = userEvent.setup();
    open({ ...FULL, days_on_track: 0, days_counted: 0, belts: [], goals_hit: 0 }, { ticks: 0, top: null, months: NONE, comebacks: 0 }, { joined: '2026-12-20T09:00:00Z', moved: true });
    expect(await screen.findByText('Umar, you’re still here.')).toBeTruthy();
    expect(await read(user)).toEqual(['Your 2026 in WMT', 'And now']);
    expect(screen.queryByRole('button', { name: 'Share my year' })).toBeNull();
  });

  it('someone who joined after the year has none', async () => {
    open({ ...FULL, days_on_track: 0, days_counted: 0 }, { ticks: 0, top: null, months: NONE, comebacks: 0 }, { joined: '2027-01-03T09:00:00Z' });
    expect(await screen.findByText('No days counted in 2026.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  });

  it('shares the year as a card (CARD-02), without the days it’s out of', async () => {
    const user = userEvent.setup();
    open(FULL, EXTRAS);
    await user.click(await screen.findByRole('button', { name: /And now$/ }));
    await user.click(screen.getByRole('button', { name: 'Share my year' }));
    await waitFor(() => expect(drawShareCard).toHaveBeenCalledWith(expect.objectContaining({
      label: 'MY 2026 WRAP', value: '280', line: 'days on track.',
      stats: [{ value: '41', label: 'longest run' }, { value: '64', label: 'perfect days' }, { value: 'Blue', label: 'belt' }],
    }), expect.anything()));
    expect(vi.mocked(drawShareCard).mock.lastCall![0]).not.toHaveProperty('unit');
  });

  it('UI-03b: Goals, Year opens the Wrapped from a row with a chevron in Dawn and Dusk, so it reads as something to tap', async () => {
    document.documentElement.dataset.look = 'dawn';
    try {
      renderApp('/goals/year');
      const year = wrapYear(new Date());
      const link = await screen.findByRole('link', { name: new RegExp(`Your ${year} Wrap`) });
      expect(link.getAttribute('href')).toBe(`/goals/wrapped/${year}`);
      expect(link.textContent).toContain('Your year in WMT');
      expect(link.querySelector('svg'), 'a chevron').not.toBeNull();
    } finally {
      delete document.documentElement.dataset.look;
    }
  });

  it('in January the row opens the year that just ended, and isn’t there for someone who joined in the new one', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-05T09:00:00Z') });
    try {
      const row = () => screen.queryByRole('link', { name: /Your 2026 Wrap/ });
      const { queryClient } = renderApp('/goals/year');
      await waitFor(() => expect(row()).not.toBeNull());
      act(() => { queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Umar', created_at: '2027-01-03T09:00:00Z' }); });
      await waitFor(() => expect(row()).toBeNull());
    } finally { vi.useRealTimers(); }
  });
});
