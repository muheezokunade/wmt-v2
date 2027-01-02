// LEADERBOARD (Muheez, 23 Dec; exact figures and letters, 2 January): a closed day is by exact %, best first; a hidden name is a
// letter to members and a name, marked, to the owner and admins. Today, while it's open, names nobody to members. The page says only
// what it's given, keeps its tab and date in the address, and always shows my place.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PAGE, boardDates, boardKey, type BoardAsk, type BoardRow, type ClosedBoard, type OpenBoard } from '../../lib/leaderboard';
import { leaderboardKey } from '../../lib/seasons';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

const dates = (day = '2027-03-23') => ({ today: '2027-03-23', day, from: day, to: day, standard: 80 });
const closed = (rows: BoardRow[], more: Partial<ClosedBoard> = {}): ClosedBoard => ({
  ...dates('2027-03-22'), open: false, total: rows.length, rows, me: rows.find((r) => r.me) ?? null, ...more,
});
const now = (more: Partial<OpenBoard> = {}): OpenBoard => ({
  ...dates(), open: true, counted: 9, finished: 4, started: 7, dots: null, me: { value: 50, place: 6, next: 100, passes: 2 }, rows: [], total: 0, ...more,
});
const YESTERDAY = closed([
  { place: 1, name: 'Halimah', value: 100 }, { place: 2, letter: 'A', value: 92 }, { place: 3, name: 'Aisha', value: 64, me: true }, { place: 4, name: 'Umar', value: 0 },
]);
function open(path: string, boards: Array<[BoardAsk, OpenBoard | ClosedBoard]>, hidden = false) {
  const view = renderApp(path);
  for (const [ask, data] of boards) view.queryClient.setQueryData(boardKey(TEST_SPACE.id, ask), data);
  view.queryClient.setQueryData(leaderboardKey(TEST_USER.id), hidden);
  return view;
}
const row = (name: string) => screen.getAllByText(name).map((el) => el.closest('li')).find(Boolean)!;
const band = (pct: string) => screen.getByRole('region', { name: pct });

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-03-23T17:30:00Z')); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('today names nobody: my place, what one more tick does, and how many have finished and started', async () => {
  open('/community/leaderboard', [[{ view: 'today', scope: 'day' }, now()]]);
  const today = await screen.findByRole('region', { name: 'Today so far' });
  expect(today.textContent).toContain("You're 6th of 9");
  expect(today.textContent).toContain('50% done today. One more tick takes you to 100%, past 2 people.');
  expect(today.textContent).toContain('4 of 9 have finished');
  expect(today.textContent).toContain('7 have started');
  expect(screen.queryByRole('listitem')).toBeNull();
  expect(screen.queryByRole('img', { name: /Everyone so far/ })).toBeNull();
  expect(screen.getByText('Names show once the day has closed.')).toBeTruthy();
});

it('at 0% there is no place yet, and someone not counted today sees only the group', async () => {
  open('/community/leaderboard', [[{ view: 'today', scope: 'day' }, now({ me: { value: 0, next: 25, passes: 0 } })]]);
  expect(await screen.findByText('Tick your first action to get a place.')).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Today so far' }).textContent).toContain('0% done today. One more tick takes you to 25%.');
});

it('from 20 people, the group as dots with no names, said in words for a screen reader', async () => {
  const dots = [...Array(6).fill(0), ...Array(4).fill(48), ...Array(10).fill(100)] as number[];
  open('/community/leaderboard', [[{ view: 'today', scope: 'day' }, now({ counted: 20, dots, me: null })]]);
  const picture = await screen.findByRole('img', { name: 'Everyone so far: 6 at 0%, 4 at 50%, 10 at 100%.' });
  expect(picture.querySelectorAll('i')).toHaveLength(20);
  expect(screen.queryByText(/You’re|You're/)).toBeNull();
});

it('many people: each dot is a few, and it says so', async () => {
  const dots = Array(45).fill(100) as number[];
  open('/community/leaderboard', [[{ view: 'today', scope: 'day' }, now({ counted: 45, dots })]]);
  expect(await screen.findByText('Each dot is up to 5 people.')).toBeTruthy();
  expect(screen.getByRole('img', { name: /Everyone so far/ }).querySelectorAll('i')).toHaveLength(9);
});

const lines = (name = 'Results') => within(screen.getByRole('list', { name })).getAllByRole('listitem').map((li) => li.textContent);

it('a closed day is by exact %, best first, and a hidden name is a letter', async () => {
  open('/community/leaderboard?day=2027-03-22', [[{ view: 'today', scope: 'day', day: '2027-03-22' }, YESTERDAY]]);
  await screen.findByText('Halimah');
  expect(lines()).toEqual(['11stHAHalimah100%', '22ndAMember A92%', '33rdAIYou64%', '44thUMUmar0%']);
  expect(document.body.textContent).not.toMatch(/Hidden from members|You see every name/);
});

it('the owner and admins see every name, and which ones members don’t see', async () => {
  const rows = [{ place: 1, name: 'Yusuf', value: 92, hidden: true }, { place: 2, name: 'Aisha', letter: 'B', value: 64, hidden: true, me: true }];
  open('/community/leaderboard?day=2027-03-22', [[{ view: 'today', scope: 'day', day: '2027-03-22' }, closed(rows, { admin: true })]]);
  await screen.findByText('Yusuf');
  expect(row('Yusuf').textContent).toBe('11stYUYusufHidden from members92%');
  expect(row('You').textContent).toBe('22ndAIYouMembers see “Member B”64%');
  expect(screen.getByText('You see every name. Members see a letter, like “Member A”, for anyone who hides theirs.')).toBeTruthy();
});

it('today, the owner and admins also see who, under what everyone sees', async () => {
  open('/community/leaderboard', [[{ view: 'today', scope: 'day' }, now({ admin: true, total: 2, rows: [{ place: 1, name: 'Yusuf', value: 75, hidden: true }, { place: 2, name: 'Aisha', value: 50, me: true }] })]]);
  const list = await screen.findByRole('region', { name: 'Everyone today' });
  expect(list.textContent).toContain('Only your group\'s owner and admins see these names.');
  expect(lines('Everyone today')).toEqual(['11stYUYusufHidden from members75%', '22ndAIYou50%']);
  expect(screen.getByRole('region', { name: 'Today so far' }).textContent).not.toMatch(/Yusuf|Names show/);
});

it('when the figures are in steps of 10%, they are bands with no place', async () => {
  open('/community/leaderboard?by=week', [[{ view: 'today', scope: 'week' }, closed([{ name: 'Halimah', value: 80 }, { name: 'Aisha', value: 80, me: true }, { letter: 'A', value: 30 }], { steps: true })]]);
  expect(await screen.findByText('The average of the days that have closed, in steps of 10%.')).toBeTruthy();
  expect(within(band('80%')).getByText('2 people')).toBeTruthy();
  expect(within(band('80%')).getByText('You')).toBeTruthy();
  expect(within(band('30%')).getByText('Member A')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/1st|2nd/);
});

it('the week is the average of the days that have closed', async () => {
  open('/community/leaderboard?by=week', [[{ view: 'today', scope: 'week' }, closed([{ place: 1, name: 'Aisha', value: 87, me: true }])]]);
  expect(await screen.findByText('The average of the days that have closed.')).toBeTruthy();
  expect(row('You').textContent).toContain('87%');
});

it('starts on 2 January: nothing before it can be picked, and a date before it in the address is today', async () => {
  const early = { today: '2027-01-02', day: '2027-01-02', from: '2027-01-02', to: '2027-01-02' };
  vi.setSystemTime(new Date('2027-01-02T17:30:00Z'));
  open('/community/leaderboard?day=2027-01-01', [[{ view: 'today', scope: 'day' }, now(early)], [{ view: 'today', scope: 'week' }, closed([], early)], [{ view: 'today', scope: 'month' }, closed([], early)]]);
  const user = userEvent.setup();
  expect(await screen.findByRole('region', { name: 'Today so far' })).toBeTruthy();
  expect(screen.getByText('The leaderboard starts from Sat 2 Jan.')).toBeTruthy();
  const chips = () => within(screen.getByRole('group', { name: 'Date' })).getAllByRole('button').map((b) => b.textContent);
  expect(chips()).toEqual(['Today']);
  expect(screen.queryByLabelText('Pick a date')).toBeNull();
  await user.click(screen.getByRole('radio', { name: 'Week' }));
  expect(chips()).toEqual(['This week']);
  expect(await screen.findByText('No day has closed here yet. Percentages show after the first one.')).toBeTruthy();
  await user.click(screen.getByRole('radio', { name: 'Month' }));
  expect(chips()).toEqual(['This month']);
});

it('the day after, there is a yesterday; the next day, a date to pick, from the 2nd', async () => {
  vi.setSystemTime(new Date('2027-01-04T17:30:00Z'));
  open('/community/leaderboard', [[{ view: 'today', scope: 'day' }, now({ today: '2027-01-04', day: '2027-01-04' })]]);
  expect(await screen.findByRole('button', { name: 'Yesterday' })).toBeTruthy();
  expect((screen.getByLabelText('Pick a date') as HTMLInputElement).min).toBe('2027-01-02');
});

it('the tab, the period and the date stay in the address; Defaulters has neither, and says only who', async () => {
  const late = closed([{ name: 'Yusuf' }]);
  const { router } = open('/community/leaderboard', [[{ view: 'today', scope: 'day' }, now()], [{ view: 'misses', scope: 'week', day: '2027-03-16' }, closed([{ place: 1, name: 'Umar', value: 3 }, { place: 2, name: 'Bilal', value: 1 }])],
    [{ view: 'defaulters', scope: 'week', day: '2027-03-16' }, late]]);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('tab', { name: 'Misses' }));
  await user.click(screen.getByRole('radio', { name: 'Week' }));
  await user.click(screen.getByRole('button', { name: 'Last week' }));
  expect(router.state.location.search).toBe('?tab=misses&by=week&day=2027-03-16');
  await waitFor(() => expect(row('Umar').textContent).toContain('3 days'));
  expect(row('Bilal').textContent).toContain('1 day');
  expect(screen.getByText('The 7 days to Tue 16 Mar')).toBeTruthy();
  await user.click(screen.getByRole('tab', { name: 'Defaulters' }));
  await waitFor(() => expect(row('Yusuf').textContent).toBe('YUYusuf'));
  expect(screen.queryByRole('radiogroup', { name: 'Period' })).toBeNull();
  expect(screen.queryByRole('group', { name: 'Date' })).toBeNull();
});

it('my place is pinned while my own line is out of view, and says who sees my name', async () => {
  let tell: (on: boolean) => void = () => undefined;
  vi.stubGlobal('IntersectionObserver', class { constructor(run: (e: Array<{ isIntersecting: boolean }>) => void) { tell = (on) => run([{ isIntersecting: on }]); } observe() {} disconnect() {} });
  open('/community/leaderboard?tab=streak', [[{ view: 'streak', scope: 'day' }, closed([{ place: 1, name: 'Cala', value: 32 }, { place: 2, name: 'Aisha', letter: 'C', hidden: true, value: 2, me: true }])]], true);
  await screen.findByText('Cala');
  expect(screen.queryByRole('group', { name: 'Your place' })).toBeNull();
  await waitFor(() => { tell(false); expect(screen.getByRole('group', { name: 'Your place' })).toBeTruthy(); });
  const mine = screen.getByRole('group', { name: 'Your place' });
  expect(mine.textContent).toContain('2 days');
  expect(within(mine).getByText('Members see “Member C”')).toBeTruthy();
});

it('my line is pinned when I’m not among the names shown, and Show more is there for the rest', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const rows = Array.from({ length: PAGE }, (_, i) => ({ name: `Member ${i + 1}`, value: 100 }));
  open('/community/leaderboard?day=2027-03-22', [[{ view: 'today', scope: 'day', day: '2027-03-22' }, closed(rows, { total: 80, me: { place: 71, name: 'Aisha', value: 41, me: true } })]]);
  const pinned = await screen.findByRole('group', { name: 'Your place' });
  expect(pinned.textContent).toContain('You');
  expect(within(pinned).getByText('41%')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy();
});

it.each([
  ['', { view: 'today', scope: 'day' }, now({ counted: 0, finished: 0, started: 0, me: null }), 'Nobody is counted today yet.'],
  ['?tab=streak', { view: 'streak', scope: 'day' }, closed([]), 'No streaks yet. A day on track starts one.'],
  ['?tab=misses', { view: 'misses', scope: 'day' }, closed([]), 'Today isn’t over yet. Missed days show here once it closes.'],
  ['?tab=defaulters', { view: 'defaulters', scope: 'day' }, closed([]), 'Nobody has anything overdue. Alhamdulillah.'],
] as Array<[string, BoardAsk, OpenBoard | ClosedBoard, string]>)('with nobody yet, %s says so', async (search, ask, data, words) => {
  open('/community/leaderboard' + search, [[ask, data]]);
  expect(await screen.findByText(words)).toBeTruthy();
});

it('a made-up or later date in the address is today', async () => {
  open('/community/leaderboard?day=2031-01-01&tab=nothing&by=year', [[{ view: 'today', scope: 'day' }, now()]]);
  expect(await screen.findByRole('region', { name: 'Today so far' })).toBeTruthy();
});

it('says which dates it shows', () => {
  const say = (view: BoardAsk['view'], scope: BoardAsk['scope'], day: string) => boardDates({ view, scope }, day, '2027-03-23');
  expect([say('today', 'day', '2027-03-23'), say('today', 'day', '2027-03-22'), say('today', 'day', '2027-03-20'), say('misses', 'week', '2027-03-20'), say('today', 'month', '2027-02-20'), say('streak', 'month', '2027-03-23')])
    .toEqual(['Today', 'Yesterday', 'Sat 20 Mar', 'The 7 days to Sat 20 Mar', 'February 2027', 'Right now']);
});

it('Community opens it', async () => {
  open('/community', []);
  expect((await screen.findByRole('link', { name: /Leaderboard/ })).getAttribute('href')).toBe('/community/leaderboard');
});

it('the first tab is Results; a week or a month has its own chips and no day picker', async () => {
  const { router } = open('/community/leaderboard?by=month', [[{ view: 'today', scope: 'month' }, closed([{ place: 1, name: 'Aisha', value: 80, me: true }])],
    [{ view: 'today', scope: 'month', day: '2027-02-28' }, closed([{ place: 1, name: 'Aisha', value: 71, me: true }])]]);
  const user = userEvent.setup();
  expect(await screen.findByRole('tab', { name: 'Results' })).toBeTruthy();
  expect(screen.queryByRole('tab', { name: 'Today' })).toBeNull();
  const dates = screen.getByRole('group', { name: 'Date' });
  expect(within(dates).getAllByRole('button').map((b) => b.textContent)).toEqual(['This month', 'Last month']);
  expect(screen.queryByLabelText('Pick a date')).toBeNull();
  await user.click(within(dates).getByRole('button', { name: 'Last month' }));
  expect(router.state.location.search).toBe('?by=month&day=2027-02-28');
  expect(await screen.findByText('February 2027')).toBeTruthy();
  await waitFor(() => expect(row('You').textContent).toContain('71%'));
  await user.click(screen.getByRole('radio', { name: 'Week' }));
  expect(within(screen.getByRole('group', { name: 'Date' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['This week', 'Last week']);
  expect(router.state.location.search).toBe('?by=week');
});
