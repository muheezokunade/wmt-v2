import { describe, expect, it } from 'vitest';
import { apartOn, everyPrayerLine, prayerName, prayersLeftWords } from './prayersApartDay';
import { compulsoryForm, whyMissed, type MissedDay } from './undoMissed';
import { missedLine } from './today';
import { whyLine, type MissedDayPage } from './missedDay';

describe('PRAYERS-APART: the words', () => {
  it('names a prayer, with Jumu’ah on a Friday', () => {
    expect(prayerName('asr', '2027-01-01')).toBe('Asr');
    expect(prayerName('dhuhr', '2027-01-01')).toBe('Jumu’ah (or Dhuhr)'); // a Friday
    expect(prayerName('dhuhr', '2027-01-02')).toBe('Dhuhr');
  });
  it('says which were left, in the day’s order', () => {
    expect(prayersLeftWords(['asr'], '2027-01-02')).toBe('Asr wasn’t');
    expect(prayersLeftWords(['isha', 'asr'], '2027-01-02')).toBe('Asr and Isha weren’t');
    expect(prayersLeftWords(['isha', 'fajr', 'dhuhr'], '2027-01-01')).toBe('Fajr, Jumu’ah (or Dhuhr) and Isha weren’t');
  });
  it('goes by a day’s own date', () => {
    expect(apartOn(null, '2027-01-05')).toBe(false);
    expect(apartOn('2027-01-01', '2026-12-31')).toBe(false);
    expect(apartOn('2027-01-01', '2027-01-01')).toBe(true);
  });
  it('words the switch that has gone', () => {
    expect(everyPrayerLine('2027-01-01', '2026-12-31')).toBe('Every prayer is a must from 1 January.');
    expect(everyPrayerLine('2027-01-01', '2027-01-01')).toBe('Every prayer is a must.');
  });
  it('Today’s closed line for a prayer left', () => {
    expect(missedLine({ pct: 100, reason: 'prayer' }, 80, prayersLeftWords(['asr'], '2027-01-02'))).toBe('Asr wasn’t ticked: a missed day.');
  });
});

describe('PRAYERS-APART: what an admin reads', () => {
  const day = (over: Partial<MissedDay>): MissedDay => ({ day: '2027-01-02', pct: 100, reason: 'must', blocked: false, must_missed: true, pardon_open: false, own: false, member: { id: 'm', first_name: 'A' }, ...over });
  it('a MUST from the start date reads as compulsory, with no %', () => {
    expect(compulsoryForm(day({}), '2027-01-01')).toMatchObject({ reason: 'compulsory', pct: null, must_missed: null });
    expect(whyMissed(compulsoryForm(day({}), '2027-01-01'))).toBe('A compulsory action was left undone.');
  });
  it('before the date, with no date, under 80% or overdue: as it was', () => {
    expect(compulsoryForm(day({ day: '2026-12-31' }), '2027-01-01').reason).toBe('must');
    expect(compulsoryForm(day({}), null).reason).toBe('must');
    expect(compulsoryForm(day({ reason: 'under', must_missed: false, pct: 60 }), '2027-01-01').pct).toBe(60);
    expect(compulsoryForm(day({ blocked: true, reason: 'overdue' }), '2027-01-01').reason).toBe('overdue');
  });
});

describe('PRAYERS-APART: the missed-day page', () => {
  const page = (over: Partial<MissedDayPage>): MissedDayPage => ({ day: '2027-01-02', own: true, status: 'missed', reason: 'prayer', done: 3, total: 3, pct: 100, standard_pct: 80,
    lock_at: '2027-01-02T22:00:00Z', time_zone: 'Africa/Lagos', tasks: [], overdue: [], prayers: { due: 5, done: 4, left: ['asr'], compulsory: true }, ...over });
  it('says which prayer, to the member', () => {
    expect(whyLine(page({}))).toBe('Asr wasn’t ticked, so this day is missed.');
  });
  it('one line for anyone else', () => {
    expect(whyLine(page({ own: false, reason: 'compulsory', prayers: undefined }))).toBe('A compulsory action was left undone.');
  });
});
