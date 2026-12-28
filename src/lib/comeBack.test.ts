import { describe, expect, it } from 'vitest';
import { comeBackDots, comeBackSmall, comeBackWords } from './comeBack';

const waiting = (kept: number, kept_days: string[], yesterday = kept === 0) =>
  ({ state: 'waiting' as const, missed: '2027-01-13', waiting: 12, kept, kept_days, yesterday, start: null });

describe('COME-BACK: the card\'s words', () => {
  it('the day after a miss: what they kept, and the way back', () => {
    const w = comeBackWords(waiting(0, []), '2027-01-14');
    expect(w?.title).toBe('Yesterday was missed. Today is yours.');
    expect(w?.text).toBe('You kept 12 of your last 13 days. Keep the next 3 and your 12-day streak comes back.');
    expect(w?.rule).toBe('A good day: your five prayers and 80% of your actions.');
    expect(w?.dots?.map((d) => `${d.kind}:${d.label}`)).toEqual(['today:Today', 'ahead:Fri', 'ahead:Sat']);
  });
  it('a day that didn\'t count came between: it doesn\'t say yesterday was missed, or why it waited', () => {
    const w = comeBackWords(waiting(0, [], false), '2027-01-16');
    expect(w?.title).toBe('Your 12-day streak is waiting.');
    expect(JSON.stringify(w)).not.toMatch(/pause|leave|excused|free/i);
  });
  it('one and two good days done: only the days that count, by their own weekday', () => {
    expect(comeBackWords(waiting(1, ['2027-01-14']), '2027-01-15')?.title).toBe('One good day done. Two to go.');
    // A pause on the 15th: the row shows the 14th and the 16th, and never names the 15th.
    const two = comeBackWords(waiting(2, ['2027-01-14', '2027-01-16']), '2027-01-17');
    expect(two?.title).toBe('Two good days done. One to go.');
    expect(two?.text).toBe('Your 12-day streak is waiting.');
    expect(two?.dots?.map((d) => `${d.kind}:${d.label}`)).toEqual(['kept:Thu', 'kept:Sat', 'today:Today']);
  });
  it('back, ended, and a miss with no offer', () => {
    expect(comeBackWords({ state: 'back', missed: '2027-01-13', streak: 15 }, '2027-01-17')?.title).toBe('Your streak is back: 15 days');
    expect(comeBackWords({ state: 'ended', missed: '2027-01-13', ended: 12, best: 20 }, '2027-01-14')?.text).toBe('The 12-day one has ended. Your longest is still 20 days.');
    expect(comeBackWords({ state: 'ended', missed: '2027-01-13', ended: 12, best: 12 }, '2027-01-14')?.text).toBe('The 12-day one has ended. It\'s still your longest.');
    const plain = comeBackWords({ state: 'missed', missed: '2027-01-13', start: null }, '2027-01-14');
    expect(plain?.title).toBe('Yesterday was missed. Today is yours.');
    expect(plain?.dots).toBeNull();
    expect(JSON.stringify(plain)).not.toMatch(/streak comes back/);
  });
  it('the Space\'s own standard', () => {
    expect(comeBackWords(waiting(0, []), '2027-01-14', 70)?.rule).toBe('A good day: your five prayers and 70% of your actions.');
  });
  it('nothing to say: no card', () => {
    expect(comeBackWords(null, '2027-01-14')).toBeNull();
    expect(comeBackWords(undefined, '2027-01-14')).toBeNull();
  });
  it('the small card\'s one line', () => {
    expect(comeBackSmall(waiting(1, ['2027-01-14']))).toBe('Day 2 of 3 · your 12-day streak is waiting');
    expect(comeBackSmall({ state: 'back', missed: '2027-01-13', streak: 15 })).toBeNull();
  });
  it('the dots ahead are a forecast from today', () => {
    expect(comeBackDots([], '2027-01-31').map((d) => d.label)).toEqual(['Today', 'Mon', 'Tue']);
  });
});
