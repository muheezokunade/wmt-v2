import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// SALAH-ALERTS (Reviewer, #830 28 Dec 11:14): where "Salah alerts are on" sits. The card itself is tested in salahAlerts.test.tsx.
vi.mock('./SalahAlertsToday', () => ({ default: () => <p role="status">Salah alerts are on: one at each prayer time, for Lagos.</p> }));

const prayer = (key: string, title: string, done: boolean) =>
  ({ id: key, title, anchor: 'at_time', at_time: null, must: false, goal_id: null, pillar: 'faith', done, builtin: key });
function day(apart: boolean): MyDay {
  return {
    day: '2027-03-10', now: '2027-03-10T12:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
    tasks: [
      prayer('fajr', 'Fajr', true), prayer('dhuhr', 'Dhuhr', false), prayer('asr', 'Asr', false), prayer('maghrib', 'Maghrib', false), prayer('isha', 'Isha', false),
      { id: 't2', title: "Read 2 pages of Qur'an", anchor: 'after_fajr', at_time: null, must: false, goal_id: 'g1', pillar: 'faith', done: false },
    ],
    ...(apart ? { prayers: { due: 5, done: 1, left: ['dhuhr', 'asr', 'maghrib', 'isha'], compulsory: true, own_total: 1, own_done: 0 } } : {}),
    result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
    family: null, has_goals: true, plan_month: null,
  } as unknown as MyDay;
}
const order = (a: Element, b: Element) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;

describe('SALAH-ALERTS: where the line sits on Today', () => {
  it('the prayers apart: straight under the prayers, above "Today\'s actions", and still there with the list folded', async () => {
    const view = renderApp('/today');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), day(true));
    const line = await screen.findByText(/Salah alerts are on/, {}, { timeout: 3000 });
    const list = screen.getByRole('button', { name: /^Today.s actions/ });
    expect(order(line, list), 'the line comes before Today\'s actions').toBeTruthy();
    list.click();
    await waitFor(() => expect(list.getAttribute('aria-expanded')).toBe('false'));
    expect(screen.getByText(/Salah alerts are on/)).toBeTruthy();
  });

  it('no date: inside Today\'s actions, after its heading, as before', async () => {
    const view = renderApp('/today');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), day(false));
    const line = await screen.findByText(/Salah alerts are on/, {}, { timeout: 3000 });
    const list = screen.getByRole('button', { name: /^Today.s actions/ });
    expect(order(list, line), 'the line comes after Today\'s actions').toBeTruthy();
  });
});
