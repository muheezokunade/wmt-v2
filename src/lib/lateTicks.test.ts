import { describe, expect, it } from 'vitest';
import { lateLine, lateThisWeek } from './lateTicks';

// SYNC-LATER part B: the card on Missed days and the line on its page.
const row = (arrived: string, more = {}) => ({
  day: '2027-03-10', ticks: 4, made_from: '2027-03-10T18:10:00Z', made_to: '2027-03-10T20:40:00Z', arrived, status: 'met',
  member: { id: 'y', first_name: 'Yusuf' }, ...more,
});

describe('late ticks for admins', () => {
  it('counts the lines that arrived in the last 7 days', () => {
    const now = Date.parse('2027-03-20T12:00:00Z');
    expect(lateThisWeek([row('2027-03-19T08:00:00Z'), row('2027-03-14T08:00:00Z'), row('2027-03-01T08:00:00Z')], now)).toBe(2);
  });

  it('says how many, when they were made and arrived, and whether the day counts', () => {
    expect(lateLine(row('2027-03-12T08:00:00Z'))).toMatch(/^4 ticks · made .+–.+ · arrived .+ · the day counts$/);
    expect(lateLine(row('2027-03-12T08:00:00Z', { ticks: 1, made_to: '2027-03-10T18:10:00Z', status: 'missed' }))).toMatch(/^1 tick · made [^–]+ · arrived .+ · still missed$/);
  });
});
