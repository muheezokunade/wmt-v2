import { describe, expect, it } from 'vitest';
import { previewClock, taraweehNight } from './todayPreviewClock';

const NOON_10_DEC = Date.parse('2026-12-10T11:00:00Z');

describe('/dev/today date and clock (D-19)', () => {
  it('Taraweeh nights match private.taraweeh_night: from the eve of 1 Ramadan to the eve of the last day', () => {
    expect(taraweehNight('2027-02-06')).toBe(false);
    expect(taraweehNight('2027-02-07')).toBe(true);
    expect(taraweehNight('2027-03-07')).toBe(true);
    expect(taraweehNight('2027-03-08')).toBe(false);
    expect(taraweehNight('2030-12-25')).toBe(true);
    expect(taraweehNight('2026-12-11')).toBe(false);
  });

  it('with no date it is today, now', () => {
    expect(previewClock('', NOON_10_DEC)).toEqual({ day: '2026-12-10', now: NOON_10_DEC, ramadan: false });
  });

  it('a Friday date shows that Friday at noon in Lagos', () => {
    expect(previewClock('?date=2026-12-11', NOON_10_DEC)).toEqual({ day: '2026-12-11', now: Date.parse('2026-12-11T11:00:00Z'), ramadan: false });
  });

  it('a Ramadan night is after Isha (21:30 Lagos) unless ?at says otherwise', () => {
    expect(previewClock('?date=2027-02-20', NOON_10_DEC)).toEqual({ day: '2027-02-20', now: Date.parse('2027-02-20T20:30:00Z'), ramadan: true });
    expect(previewClock('?date=2027-02-20&at=13:05', NOON_10_DEC).now).toBe(Date.parse('2027-02-20T12:05:00Z'));
  });

  it('ignores a date or time it cannot read', () => {
    expect(previewClock('?date=2027-13-45&at=25:00', NOON_10_DEC).day).toBe('2026-12-10');
    expect(previewClock('?date=2027-13-45&at=25:00', NOON_10_DEC).now).toBe(NOON_10_DEC);
  });
});
