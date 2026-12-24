// SHOW-REWARDS: one You row for medals and certificates; the page shows every belt and streak still to earn.
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { certificatesKey, type Certificate } from '../../lib/certificates';
import { TEST_USER, renderApp } from '../../test/renderApp';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/supabase')>();
  return { ...real, supabase: () => ({ rpc, from: () => ({ select: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }) }) };
});
afterEach(() => rpc.mockReset());
function day(stats: { xp: number; coins: number; streak: number }) {
  rpc.mockImplementation((name: string) => Promise.resolve({ data: name === 'my_day' ? { stats: { ...stats, best_streak: stats.streak }, week: { on_track: 0, closed: 0 }, tasks: [] } : null, error: null }));
}
const yellow: Certificate = { id: 'c1', kind: 'belt', title: 'Yellow belt', detail: null, code: 'WMT-AAAA-AA', issued_at: '2027-03-10T12:00:00Z', revoked_at: null };
const ahead = () => within(screen.getByRole('region', { name: 'Still to earn' })).getAllByRole('listitem').map((li) => li.lastElementChild?.textContent);

describe('SHOW-REWARDS: Medals and certificates', () => {
  it('You has one row for both, and the Coins row opens the balance', async () => {
    day({ xp: 0, coins: 0, streak: 0 });
    renderApp('/you');
    const row = await screen.findByRole('link', { name: /Medals and certificates/ });
    expect(row.getAttribute('href')).toBe('/you/certificates');
    expect(screen.queryByRole('link', { name: /^Certificates/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Medals For belts/ })).toBeNull();
    expect((await screen.findByRole('link', { name: /^Coins/ })).getAttribute('href')).toBe('/you/shop');
    // QA-1d: nothing on You is tagged "soon"; what isn't built yet isn't shown. FINISH-YOU built History and insights.
    expect(screen.queryByText(/^soon$/i)).toBeNull();
    expect(screen.queryByText('Invite a friend')).toBeNull();
  });

  it('0 XP: every belt and streak still to earn, with what it takes; the medal case link only when medals are on', async () => {
    day({ xp: 0, coins: 0, streak: 0 });
    const view = renderApp('/you/certificates');
    view.queryClient.setQueryData(certificatesKey(TEST_USER.id), []);
    expect(await screen.findByRole('heading', { level: 1, name: 'Medals and certificates' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Still to earn' })).toBeTruthy();
    expect(ahead()).toEqual([
      'Yellow beltReach 1,000 XP', 'Green beltReach 4,000 XP', 'Blue beltReach 9,000 XP', 'Brown beltReach 18,000 XP', 'Black beltReach 36,000 XP',
      '30 days in a row0 of 30 days in a row', '100 days in a row0 of 100 days in a row', '365 days in a row0 of 365 days in a row',
    ]);
    // Every row has its medal: the art where there is one, the drawing for the rest.
    for (const li of within(screen.getByRole('region', { name: 'Still to earn' })).getAllByRole('listitem')) expect(li.querySelector('[data-testid="medal-art"], svg')).not.toBeNull();
    // VITE_MEDALS isn't set in tests, so the case itself stays off.
    expect(screen.queryByRole('link', { name: /See every medal/ })).toBeNull();
    // The first certificate, locked, is still there (finding 34).
    expect(screen.getByRole('progressbar', { name: 'XP toward the Yellow belt' })).toBeTruthy();
  });

  it('with a Yellow belt and 1,500 XP: that one is earned, the rest say how far', async () => {
    day({ xp: 1500, coins: 4, streak: 12 });
    const view = renderApp('/you/certificates');
    view.queryClient.setQueryData(certificatesKey(TEST_USER.id), [yellow]);
    expect(await screen.findByRole('link', { name: /Yellow belt/ })).toBeTruthy();
    await screen.findByText(/2,500 XP to go/);
    expect(ahead()[0]).toBe('Green belt2,500 XP to go');
    expect(ahead()).toHaveLength(7);
    expect(ahead()).toContain('30 days in a row12 of 30 days in a row');
  });
});
