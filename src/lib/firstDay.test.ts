import { describe, expect, it } from 'vitest';
import { laterFirstDay, practiseLine } from './firstDay';
import { needsYou } from './adminPages';

describe('NEWCOMERS: the first counted day', () => {
  it('names the day only while it is more than a day away', () => {
    expect(laterFirstDay('2027-01-01', '2026-12-26')).toBe('Friday 1 January');
    expect(laterFirstDay('2027-01-01', '2026-12-30')).toBe('Friday 1 January');
    expect(laterFirstDay('2027-01-01', '2026-12-31')).toBeNull(); // tomorrow: the usual words
    expect(laterFirstDay('2027-01-01', '2027-01-02')).toBeNull();
    expect(laterFirstDay(null, '2026-12-26')).toBeNull();
  });
  it('says what practice means', () => {
    expect(practiseLine('Friday 1 January')).toBe('Your first day is Friday 1 January. Until then, practise: nothing is counted.');
  });
  it('Admin home says how many haven’t finished setting up, opening Members on them', () => {
    const counts = { reports: 0, missed: 0, extensions: null, pauses: 0, changes: 0, problems: 0, shop: null, noFamily: 0, noBuddy: 0, notSetUp: 2 };
    const row = needsYou(counts, { admin: true, owner: false, shop: false, wmt: true } as never).rows.find((r) => r.to === '/admin/members?show=setup');
    expect(row).toEqual({ to: '/admin/members?show=setup', label: 'Haven’t finished setting up', count: 2 });
    const before = { ...counts, notSetUp: undefined };
    expect(needsYou(before, { admin: true, owner: false, shop: false, wmt: true } as never).rows.some((r) => r.to === '/admin/members?show=setup')).toBe(false);
  });
});
