// LEADERBOARD (Muheez, 23 Dec): the page says only what it's given, keeps its tab and date in the address, and always shows my place.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PAGE, boardDates, boardKey, type Board, type BoardAsk } from '../../lib/leaderboard';
import { leaderboardKey } from '../../lib/seasons';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

const board = (rows: Board['rows'], more: Partial<Board> = {}): Board => ({
  today: '2026-12-23', day: '2026-12-23', from: '2026-12-23', to: '2026-12-23', standard: 80, total: rows.length, any: rows.some((r) => r.value), rows, me: rows.find((r) => r.me) ?? null, ...more,
});
const DAY = board([
  { place: 1, name: 'Halimah', value: 100, finished: '05:30' }, { place: 2, value: 100, finished: '17:24' },
  { place: 3, name: 'Aisha', value: 62, me: true }, { name: 'Umar', value: 0 }, { name: 'Bilal' },
]);
function open(path: string, boards: Array<[BoardAsk, Board]>, hidden = false) {
  const view = renderApp(path);
  for (const [ask, data] of boards) view.queryClient.setQueryData(boardKey(TEST_SPACE.id, ask), data);
  view.queryClient.setQueryData(leaderboardKey(TEST_USER.id), hidden);
  return view;
}
const row = (name: string) => within(screen.getAllByRole('list').at(-1)!).getByText(name).closest('li')!;

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-23T17:30:00Z')); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('names everyone, with their percentage, their finish and a medal for the first three', async () => {
  open('/community/leaderboard', [[{ view: 'today', scope: 'day' }, DAY]]);
  expect((await screen.findByText('Halimah')).closest('li')!.textContent).toContain('Finished at 5:30am');
  expect(row('Halimah').querySelector('[data-medal="1"]')).toBeTruthy();
  expect(row('A member').textContent).toContain('Finished at 5:24pm');
  expect(row('You').textContent).toContain('62%');
  expect(row('Umar').textContent).toContain('0%');
  expect(row('Umar').querySelector('[data-medal]')).toBeNull();
});

it('someone with no number is named, and nothing says why', async () => {
  open('/community/leaderboard', [[{ view: 'today', scope: 'day' }, DAY]]);
  await screen.findByText('Bilal');
  expect(row('Bilal').textContent).toBe('BIBilal–No number');
  expect(document.body.textContent).not.toMatch(/leave|pause|excused/i);
});

it('the tab, the period and the date stay in the address; Defaulters has neither, and says only who', async () => {
  const late = board([{ name: 'Yusuf' }], { any: false });
  const { router } = open('/community/leaderboard', [[{ view: 'today', scope: 'day' }, DAY], [{ view: 'misses', scope: 'week', day: '2026-12-22' }, board([{ place: 1, name: 'Umar', value: 3 }, { place: 2, name: 'Bilal', value: 1 }])],
    [{ view: 'defaulters', scope: 'week', day: '2026-12-22' }, late]]);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('tab', { name: 'Misses' }));
  await user.click(screen.getByRole('radio', { name: 'Week' }));
  await user.click(screen.getByRole('button', { name: 'Yesterday' }));
  expect(router.state.location.search).toBe('?tab=misses&by=week&day=2026-12-22');
  await waitFor(() => expect(row('Umar').textContent).toContain('3 days'));
  expect(row('Bilal').textContent).toContain('1 day');
  expect(screen.getByText('The 7 days to yesterday')).toBeTruthy();
  await user.click(screen.getByRole('tab', { name: 'Defaulters' }));
  await waitFor(() => expect(row('Yusuf').textContent).toBe('YUYusuf'));
  expect(screen.queryByRole('radiogroup', { name: 'Period' })).toBeNull();
  expect(screen.queryByRole('group', { name: 'Date' })).toBeNull();
});

it('my place is pinned while my own line is out of view, and says who sees my name', async () => {
  let tell: (on: boolean) => void = () => undefined;
  vi.stubGlobal('IntersectionObserver', class { constructor(run: (e: Array<{ isIntersecting: boolean }>) => void) { tell = (on) => run([{ isIntersecting: on }]); } observe() {} disconnect() {} });
  open('/community/leaderboard', [[{ view: 'today', scope: 'day' }, DAY]], true);
  await screen.findByText('Halimah');
  expect(screen.queryByRole('group', { name: 'Your place' })).toBeNull();
  await waitFor(() => { tell(false); expect(screen.getByRole('group', { name: 'Your place' })).toBeTruthy(); });
  const mine = screen.getByRole('group', { name: 'Your place' });
  expect(within(mine).getByText('62%')).toBeTruthy();
  expect(within(mine).getByText('Others see “A member”')).toBeTruthy();
});

it('my place is pinned when I’m not among the names shown, and Show more is there for the rest', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const rows = Array.from({ length: PAGE }, (_, i) => ({ place: i + 1, name: `Member ${i + 1}`, value: 100 }));
  open('/community/leaderboard', [[{ view: 'today', scope: 'day' }, board(rows, { total: 80, me: { place: 71, name: 'Aisha', value: 40, me: true } })]]);
  expect((await screen.findByRole('group', { name: 'Your place' })).textContent).toContain('71');
  expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy();
});

it.each([
  ['', { view: 'today', scope: 'day' }, 'No ticks yet today. The first one goes to the top.'],
  ['?tab=streak', { view: 'streak', scope: 'day' }, 'No streaks yet. A day on track starts one.'],
  ['?tab=misses', { view: 'misses', scope: 'day' }, 'Today isn’t over yet. Missed days show here once it closes.'],
  ['?tab=defaulters', { view: 'defaulters', scope: 'day' }, 'Nobody has anything overdue. Alhamdulillah.'],
] as Array<[string, BoardAsk, string]>)('with nobody yet, %s says so', async (search, ask, words) => {
  open('/community/leaderboard' + search, [[ask, board([], { any: false })]]);
  expect(await screen.findByText(words)).toBeTruthy();
});

it('a made-up or later date in the address is today', async () => {
  open('/community/leaderboard?day=2031-01-01&tab=nothing&by=year', [[{ view: 'today', scope: 'day' }, DAY]]);
  expect(await screen.findByText('Halimah')).toBeTruthy();
});

it('says which dates it shows', () => {
  const say = (view: BoardAsk['view'], scope: BoardAsk['scope'], day: string) => boardDates({ view, scope }, day, '2026-12-23');
  expect([say('today', 'day', '2026-12-23'), say('today', 'day', '2026-12-22'), say('today', 'day', '2026-12-20'), say('misses', 'week', '2026-12-20'), say('today', 'month', '2026-11-20'), say('streak', 'month', '2026-12-22')])
    .toEqual(['Today', 'Yesterday', 'Sun 20 Dec', 'The 7 days to Sun 20 Dec', 'November 2026', 'Yesterday']);
});

it('Community opens it', async () => {
  open('/community', []);
  expect((await screen.findByRole('link', { name: /Leaderboard/ })).getAttribute('href')).toBe('/community/leaderboard');
});
