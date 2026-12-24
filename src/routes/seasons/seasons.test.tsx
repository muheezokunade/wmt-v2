import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as seasons from '../../lib/seasons';
import { drawShareCard } from '../../lib/drawShareCard';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/seasons', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/seasons')>();
  return { ...real, setLeaderboardHidden: vi.fn() };
});
vi.mock('../../lib/drawShareCard', () => ({ drawShareCard: vi.fn(() => Promise.resolve(new Blob(['png'], { type: 'image/png' }))) }));
Object.assign(URL, { createObjectURL: () => 'blob:card', revokeObjectURL: () => undefined });
afterEach(() => vi.clearAllMocks());

const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const RUNNING = { id: 's-now', title: 'Ramadan push', rule: 'Every day counts.', starts_on: iso(-20), ends_on: iso(12) };
const ENDED = { id: 's-old', title: 'Autumn season', rule: null, starts_on: iso(-120), ends_on: iso(-30) };
const standings = (over: Partial<seasons.SeasonStandings> = {}): seasons.SeasonStandings => ({
  season: { ...RUNNING, points_on_track: 10, points_finish: 200 },
  days_left: 12,
  families: [
    { id: 'f1', name: 'Ihsan family', avg_points: 140, place: 1, members: 8 },
    { id: 'f2', name: 'Sabr family', avg_points: 90, place: 2, members: 10 },
  ],
  top_members: [
    { name: 'Aisha', points: 190, place: 1, me: false },
    { name: 'A member', points: 170, place: 2, me: false },
    { name: 'Amina', points: 80, place: 3, me: true },
  ],
  me: { points: 80, on_track: 8, finished: false, place: 3, family_place: 1, family_avg: 140 },
  ...over,
});

describe('season helpers (G-02)', () => {
  it('words places, dates and phases', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(seasons.ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st']);
    expect(seasons.seasonDates({ starts_on: '2027-01-01', ends_on: '2027-03-31' })).toBe('1 Jan to 31 Mar 2027');
    expect(seasons.seasonDates({ starts_on: '2026-12-20', ends_on: '2027-01-10' })).toBe('20 Dec 2026 to 10 Jan 2027');
    const x = { starts_on: '2027-01-01', ends_on: '2027-01-31' };
    expect([seasons.seasonPhase(x, '2026-12-31'), seasons.seasonPhase(x, '2027-01-31'), seasons.seasonPhase(x, '2027-02-01')]).toEqual(['coming', 'running', 'ended']);
  });

  it('counts the days left down to "Last day", never "0 days left"', () => {
    expect([12, 1, 0].map(seasons.daysLeft)).toEqual(['12 days left', '1 day left', 'Last day']);
  });

  it('writes big season points with a thousands separator on the share card, like Wrapped (G-11)', () => {
    const me = { ...standings().me!, points: 1240, finished: true };
    expect(seasons.seasonCard(standings({ season: { ...ENDED, points_on_track: 10, points_finish: 200 }, me })).value).toBe('1,240');
    expect(seasons.seasonCard(standings()).value).toBe('80');
  });
});

describe('Community → Seasons (G-02 slice 2)', () => {
  it('says when there is no season yet', async () => {
    const view = renderApp('/community?tab=seasons');
    view.queryClient.setQueryData(seasons.seasonsKey(TEST_SPACE.id), []);
    expect(await screen.findByText(/No season is running yet/)).toBeTruthy();
  });

  it('lists the running season first with my points and place, then the others', async () => {
    const view = renderApp('/community?tab=seasons');
    view.queryClient.setQueryData(seasons.seasonsKey(TEST_SPACE.id), [RUNNING, ENDED]);
    view.queryClient.setQueryData(seasons.standingsKey(RUNNING.id), standings());
    const now = within(await screen.findByRole('region', { name: 'Ramadan push' }));
    expect(now.getByRole('heading').textContent).toBe('Ramadan push · 12 days left');
    expect(now.getByText('3', { exact: false, selector: 'p > span' }).textContent).toBe('3rd');
    expect(now.getByText('80 points')).toBeTruthy();
    expect(now.getByText(/91 more to pass the next member/)).toBeTruthy(); // that member hid their name
    expect(now.getByRole('link', { name: 'See the whole table' }).getAttribute('href')).toBe('/community/seasons/s-now');
    expect(within(screen.getByRole('region', { name: 'Past seasons' })).getByRole('link').textContent).toContain('Autumn season');
  });

  it('says "Last day" on the last day, on the tab and on the season page', async () => {
    const LAST = { ...RUNNING, ends_on: seasons.todayIn() };
    const last = standings({ season: { ...LAST, points_on_track: 10, points_finish: 200 }, days_left: 0 });
    const view = renderApp('/community?tab=seasons');
    view.queryClient.setQueryData(seasons.seasonsKey(TEST_SPACE.id), [LAST]);
    view.queryClient.setQueryData(seasons.standingsKey(LAST.id), last);
    expect((await screen.findByRole('heading', { name: /Ramadan push/ })).textContent).toBe('Ramadan push · Last day');
    await act(() => view.router.navigate('/community/seasons/s-now'));
    expect(await screen.findByText(/ · Last day$/)).toBeTruthy();
    expect(screen.queryByText(/0 days left/)).toBeNull();
  });

  it('COMMUNITY-LOOK: the table shows the top three, then the member where they stand', async () => {
    const top = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map((name, i) => ({ name: name + 'min', points: 200 - i * 10, place: i + 1, me: i === 6 }));
    const view = renderApp('/community?tab=seasons');
    const show = (over: Partial<seasons.SeasonStandings>) => act(() => { view.queryClient.setQueryData(seasons.standingsKey(RUNNING.id), standings(over)); });
    view.queryClient.setQueryData(seasons.seasonsKey(TEST_SPACE.id), [RUNNING]);
    show({ top_members: top, me: { ...standings().me!, points: 140, place: 7 } });
    const rows = () => within(screen.getByRole('region', { name: 'The table' })).getAllByRole('listitem').map((li) => li.querySelectorAll('span')[2]?.textContent);
    await screen.findByRole('region', { name: 'The table' });
    expect(rows()).toEqual(['Amin', 'Bmin', 'Cmin', 'Fmin', 'You', 'Hmin']);
    show({ top_members: top.map((m) => ({ ...m, me: false })), me: { ...standings().me!, points: 40, place: 12 } });
    await waitFor(() => expect(rows()).toEqual(['Amin', 'Bmin', 'Cmin', 'You']));
    show({ top_members: [], me: null });
    expect(await screen.findByText('Your first day on track adds 10 points.')).toBeTruthy();
    expect(screen.getByText('No points yet. Each day on track adds 10.')).toBeTruthy();
  });
});

describe('A season (G-02 slice 2)', () => {
  it('shows my points, how points work, families and members (me as You), and nobody at zero', async () => {
    const view = renderApp('/community/seasons/s-now');
    view.queryClient.setQueryData(seasons.standingsKey('s-now'), standings());
    view.queryClient.setQueryData(seasons.leaderboardKey(TEST_USER.id), false);
    expect(await screen.findByRole('heading', { name: 'Ramadan push' })).toBeTruthy();
    expect(screen.getByText('3rd in WMT · your family is 1st')).toBeTruthy();
    expect(screen.getByText(/10 points for each day on track\. Finish on track on 80% of the season.s days for 200 more\./)).toBeTruthy();
    expect(screen.getByText('1st · Ihsan family')).toBeTruthy();
    expect(screen.getByText('3rd · You')).toBeTruthy();
    expect(screen.getByText('2nd · A member')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Share my season' })).toBeNull();
  });

  it('tells me my place when I am outside the top 10', async () => {
    const view = renderApp('/community/seasons/s-now');
    view.queryClient.setQueryData(seasons.standingsKey('s-now'), standings({
      top_members: [{ name: 'Aisha', points: 190, place: 1, me: false }],
      me: { points: 20, on_track: 2, finished: false, place: 23, family_place: null, family_avg: null },
    }));
    expect(await screen.findByText('You’re 23rd with 20 points.'.replace('’', "'"))).toBeTruthy();
  });

  it('hides my name on request', async () => {
    const user = userEvent.setup();
    vi.mocked(seasons.setLeaderboardHidden).mockResolvedValue();
    const view = renderApp('/community/seasons/s-now');
    view.queryClient.setQueryData(seasons.standingsKey('s-now'), standings());
    view.queryClient.setQueryData(seasons.leaderboardKey(TEST_USER.id), false);
    const toggle = await screen.findByRole('switch', { name: 'Show my name on leaderboards' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await user.click(toggle);
    await waitFor(() => expect(seasons.setLeaderboardHidden).toHaveBeenCalledWith(TEST_USER.id, true));
  });

  it('lets a finisher share the ended season as a card', async () => {
    const user = userEvent.setup();
    const view = renderApp('/community/seasons/s-old');
    view.queryClient.setQueryData(seasons.standingsKey('s-old'), standings({
      season: { ...ENDED, points_on_track: 10, points_finish: 200 },
      days_left: 0,
      me: { points: 910, on_track: 71, finished: true, place: 2, family_place: 1, family_avg: 700 },
    }));
    expect(await screen.findByText('You finished the season on track.')).toBeTruthy();
    expect(screen.getByText('YOUR FINAL POINTS')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Share my season' }));
    await waitFor(() => expect(drawShareCard).toHaveBeenCalledWith(expect.objectContaining({ label: 'AUTUMN SEASON · COMPLETE', value: '910', unit: 'pts', line: '2nd in all of WMT.' }), expect.anything()));
  });
});
