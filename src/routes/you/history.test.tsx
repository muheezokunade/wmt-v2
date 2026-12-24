// FINISH-YOU: History and insights, and the coins she earned and spent. The query keys are written out here (not
// imported) so this file runs on main too and fails there on what's missing.
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/supabase')>();
  return { ...real, supabase: () => ({ rpc, from: () => ({ select: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }) }) };
});
afterEach(() => rpc.mockReset());
function answers(shop: unknown = { open: false }) {
  rpc.mockImplementation((name: string) => Promise.resolve({
    data: name === 'my_day' ? { stats: { xp: 120, coins: 9, streak: 3, best_streak: 5 }, week: { on_track: 0, closed: 0 }, tasks: [] }
      : name === 'coin_shop' ? shop : null,
    error: null,
  }));
}

const row = (day: string, status: string) => ({ day, status, pct: status === 'perfect' ? 100 : 50 });
// 1 to 14 Dec 2026 (Tue 1st): on track except two Fridays missed; 6 Dec free; 9 Dec reopened with "I slept off".
const DAYS = [
  row('2026-12-01', 'perfect'), row('2026-12-02', 'met'), row('2026-12-03', 'met'), row('2026-12-04', 'missed'),
  row('2026-12-05', 'met'), row('2026-12-06', 'free'), row('2026-12-07', 'met'), row('2026-12-08', 'perfect'),
  row('2026-12-09', 'met'), row('2026-12-10', 'met'), row('2026-12-11', 'missed'), row('2026-12-12', 'met'),
  row('2026-12-13', 'leave'), row('2026-12-14', 'met'),
];
const coin = (amount: number, key: string, day: string | null, reason = 'Day met', created_at = `${day ?? '2026-11-20'}T23:00:00Z`) => ({ amount, key, day, reason, created_at });
const COINS = [
  coin(4, 'legacy:old-1', '2026-11-20', 'Old app: perfect week bonus'),
  coin(2, 'legacy:old-2', '2026-11-19', 'Old app: '),
  coin(3, 'day:2026-12-01', '2026-12-01'), coin(1, 'day:2026-12-02', '2026-12-02'),
  coin(2, 'day:2026-12-02:c1', '2026-12-02'), // a late tick made 2 Dec perfect: one line of +3
  coin(-10, 'bail:item-1', '2026-12-04'), coin(1, 'buddy:sana:2026-12-05', '2026-12-05'),
];
const XP = [coin(20, 'day:2026-12-01', '2026-12-01'), coin(10, 'day:2026-12-02', '2026-12-02'), coin(100, 'legacy:x', '2026-11-20')];

describe('FINISH-YOU: History and insights', () => {
  it('FINISH-YOU: You has a History and insights row that opens /you/history', async () => {
    answers();
    renderApp('/you');
    const link = await screen.findByRole('link', { name: /^History and insights/ });
    expect(link.getAttribute('href')).toBe('/you/history');
    // Invite a friend isn't built yet, so it stays hidden (QA-1d), and nothing says "soon".
    expect(screen.queryByText('Invite a friend')).toBeNull();
    expect(screen.queryByText(/^soon$/i)).toBeNull();
  });

  it('FINISH-YOU: every day since she joined: on-track share, streaks, weekdays, months and a calendar', async () => {
    answers();
    const view = renderApp('/you/history');
    view.queryClient.setQueryData(['my-history', TEST_SPACE.id, TEST_USER.id],
      { days: DAYS, sleptOff: ['2026-12-09'], xp: XP, coins: COINS, streak: 2, bestStreak: 6 });
    expect(await screen.findByRole('heading', { level: 1, name: 'History and insights' })).toBeTruthy();
    // 10 on track of 12 counted (free and leave don't count); the slept-off day counts as what it closed as.
    const hero = screen.getByRole('region', { name: 'ON TRACK' });
    expect(hero.textContent).toContain('83%');
    // M-46: the hero says these are the days counted.
    expect(hero.textContent).toContain('10 of 12 days counted, since 1 December 2026');
    const fact = (name: string) => screen.getByText(name).nextElementSibling?.textContent;
    // N-83: numbers alone, the unit in the label.
    expect(fact('Current streak (days)')).toBe('2');
    expect(fact('Best streak (days)')).toBe('6');
    expect(fact('Perfect days')).toBe('2');
    expect(fact('Missed days')).toBe('2');
    expect(fact('Hardest weekday')).toBe('Friday');
    expect(fact('Best weekday')).toBeTruthy();
    // XP and coins by month, newest first; old-app coins count in their own month.
    const months = within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => r.textContent);
    expect(months).toEqual(['December 202630+7−10', 'November 2026100+60']);
    // The calendar: each day says what it was.
    const dec = screen.getByRole('list', { name: 'December 2026' });
    expect(within(dec).getByRole('listitem', { name: '1 December 2026: On track' })).toBeTruthy();
    expect(within(dec).getByRole('listitem', { name: '4 December 2026: Missed' })).toBeTruthy();
    expect(within(dec).getByRole('listitem', { name: '6 December 2026: Free day' })).toBeTruthy();
    expect(within(dec).getByRole('listitem', { name: '9 December 2026: Slept off' })).toBeTruthy();
    expect(within(dec).getByRole('listitem', { name: '13 December 2026: Leave' })).toBeTruthy();
    expect(within(dec).getByRole('listitem', { name: '20 December 2026: no day closed' })).toBeTruthy();
  });

  it('M-46: past days with no closed day say "Not counted", and today is ringed', async () => {
    answers();
    const view = renderApp('/you/history');
    view.queryClient.setQueryData(['my-history', TEST_SPACE.id, TEST_USER.id],
      { days: [row('2026-12-01', 'met'), row('2026-12-03', 'missed')], sleptOff: [], xp: [], coins: [], streak: 0, bestStreak: 1 });
    view.queryClient.setQueryData(['my-day', TEST_SPACE.id, TEST_USER.id], { day: '2026-12-05', stats: { xp: 0, coins: 0, streak: 0, best_streak: 1 }, week: { on_track: 0, closed: 0 }, tasks: [] });
    const dec = await screen.findByRole('list', { name: 'December 2026' });
    expect(screen.getByRole('region', { name: 'ON TRACK' }).textContent).toContain('1 of 2 days counted, since 1 December 2026');
    expect(within(dec).getByRole('listitem', { name: '2 December 2026: not counted' })).toBeTruthy();
    // Yesterday, with nothing closed yet (days close in a run after midnight), isn't "Not counted".
    expect(within(dec).getByRole('listitem', { name: '4 December 2026: not closed yet' }).getAttribute('data-mark')).toBe('closing');
    const today = within(dec).getByRole('listitem', { name: '5 December 2026: today, still open' });
    expect(today.getAttribute('aria-current')).toBe('date');
    expect(within(dec).getByRole('listitem', { name: '6 December 2026: no day closed' })).toBeTruthy();
    const legend = within(screen.getByRole('list', { name: 'What the colours mean' })).getAllByRole('listitem').map((li) => li.textContent);
    expect(legend).toEqual(['On track', 'Missed', 'Free day', 'Leave', 'Slept off', 'Not counted', 'Today']);
  });

  it('FINISH-YOU: three months show first, and the rest on a tap', async () => {
    const user = userEvent.setup();
    answers();
    const view = renderApp('/you/history');
    const days = ['2026-08-03', '2026-09-03', '2026-10-03', '2026-11-03', '2026-12-03'].map((d) => row(d, 'met'));
    view.queryClient.setQueryData(['my-history', TEST_SPACE.id, TEST_USER.id], { days, sleptOff: [], xp: [], coins: [], streak: 0, bestStreak: 0 });
    expect(await screen.findByRole('list', { name: 'December 2026' })).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'September 2026' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show 2 earlier months' }));
    expect(screen.getByRole('list', { name: 'August 2026' })).toBeTruthy();
    // The button has gone: the focus goes on to the first month it brought, not back to the top of the page.
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'September 2026' }));
  });

  it('FINISH-YOU: before her first day closes, it says when history starts', async () => {
    answers();
    const view = renderApp('/you/history');
    view.queryClient.setQueryData(['my-history', TEST_SPACE.id, TEST_USER.id], { days: [], sleptOff: [], xp: [], coins: [], streak: 0, bestStreak: 0 });
    expect(await screen.findByText(/starts once your first day closes/)).toBeTruthy();
  });
});

describe('FINISH-YOU: Coins, earned and spent', () => {
  it('FINISH-YOU: the coins page lists what she earned and spent, newest first, with a correction as one line', async () => {
    answers({ open: false });
    const view = renderApp('/you/shop');
    view.queryClient.setQueryData(['my-coin-history', TEST_SPACE.id, TEST_USER.id], COINS);
    const section = await screen.findByRole('region', { name: 'Earned and spent' });
    const lines = within(section).getAllByRole('listitem').map((li) => li.textContent);
    expect(lines).toEqual([
      'Your buddy’s perfect day5 December 2026+1',
      'Paid with coins for a missed day4 December 2026−10',
      'A perfect day2 December 2026+3',
      'A perfect day1 December 2026+3',
      'Perfect week bonus20 November 2026+4',
    ]);
    // N-101: five first, then the rest on a tap.
    await userEvent.setup().click(within(section).getByRole('button', { name: 'Show more' }));
    expect(within(section).getAllByRole('listitem').map((li) => li.textContent).at(-1)).toBe('Coins from your history19 November 2026+2');
    // TIDY-LABELS: no member sees "old app" here.
    expect(section.textContent).not.toMatch(/old app/i);
    // N-101: how to earn comes first, above what she earned.
    const earn = screen.getByRole('region', { name: 'How you earn coins' });
    expect(earn.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
