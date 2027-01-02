import { onTrackMeans, onTrackOnly, perfectMeans } from './monthReview';
import { perfectDayCard } from './shareCard';
import { buddyToday } from './youFacts';
import { describe, expect, it } from 'vitest';
import { apartOn, everyPrayerLine, familyCountWords, howToApartLine, prayerName, prayersAndActions, prayersLeftWords, reachedWord } from './prayersApartDay';
import { compulsoryForm, whyMissed, type MissedDay } from './undoMissed';
import { prayersStay } from './pauseRequests';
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
    expect(everyPrayerLine('2027-01-01', '2026-12-31', true)).toBe('Every prayer is a must from 1 January.');
    expect(everyPrayerLine('2027-01-01', '2027-01-01', true)).toBe('Every prayer is a must.');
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
  it('ADMIN-DAY-WORDS: the member’s own MUST by its name, to the owner and admins', () => {
    const admin = (musts?: string[]) => whyLine(page({ own: false, reason: 'compulsory', prayers: undefined, musts }));
    expect(admin(['Read the Quran'])).toBe('Left undone: Read the Quran (MUST)');
    expect(admin(['Read the Quran', 'Gym'])).toBe('Left undone: Read the Quran (MUST) and Gym (MUST)');
    expect(admin(['Read the Quran', 'Gym', 'Call my parents'])).toBe('Left undone: Read the Quran (MUST), Gym (MUST) and Call my parents (MUST)');
    expect(admin([])).toBe('A compulsory action was left undone.');
  });
});

describe('SAYS-OTHERWISE (Reviewer, #830 27 Dec 21:28): words true from the start date', () => {
  it('3: the morning plan counts prayers apart', () => {
    expect(prayersAndActions(5, 3)).toBe('5 prayers and 3 actions');
    expect(prayersAndActions(5, 0)).toBe('5 prayers');
    expect(prayersAndActions(1, 1)).toBe('1 prayer and 1 action');
    expect(prayersAndActions(0, 3)).toBe('3 actions');
  });
  it('4 and 5: on track and perfect', () => {
    expect(onTrackMeans(true)).toBe('On track: you did enough of your actions that day, and every MUST. Perfect: you did them all.');
    expect(onTrackMeans(true, true)).toBe('On track: all five prayers, enough of your own actions, and every MUST done. Perfect: all five prayers and every action.');
    expect(onTrackMeans(true, true, true)).toBe('On track: all five prayers (none on excused days), enough of your own actions, and every MUST done. Perfect: everything due that day.');
    expect(onTrackOnly(false, true)).toBe('On track: all five prayers, enough of your own actions.');
    expect(perfectMeans(false)).toBe('Perfect: you did all of your actions that day.');
    expect(perfectMeans(true)).toBe('Perfect: everything due that day.');
  });
  it('6: a perfect day of prayers only is the five prayers', () => {
    expect(perfectDayCard('2027-01-04', 0, {}, 5).line).toBe('All five prayers done. Alhamdulillah.');
    expect(perfectDayCard('2027-01-04', 3, {}, 0).line).toBe('All 3 actions done. Alhamdulillah.');
  });
  it('7: the buddy is never "on track" before the close', () => {
    expect(buddyToday(100)).toBe('on track today');
    expect(buddyToday(100, true)).toBe('100% today');
  });
  it('8: the family has "reached 80%"', () => {
    expect(familyCountWords(3, 5, 80, false)).toBe('3 of 5 on track');
    expect(familyCountWords(3, 5, 80, true)).toBe('3 of 5 have reached 80%');
    expect(familyCountWords(1, 5, 80, true)).toBe('1 of 5 has reached 80%');
    expect(familyCountWords(0, 5, 80, true)).toBe('0 of 5 have reached 80%');
    expect(reachedWord(80)).toBe('reached 80%');
  });
  it('the How-to line', () => {
    expect(howToApartLine('2027-01-01', true)).toBe('Since 1 January, your five prayers stand on their own: tick all five, and your 80% is your own actions. These videos were made before that.');
  });
});

// SOLAH-WORDS (Muheez, via the Reviewer, 2 January): with space_settings.prayers_compulsory off.
describe('SOLAH-WORDS: a prayer left unticked doesn’t make the day missed', () => {
  it('Settings, How-to and the month review say so', () => {
    expect(everyPrayerLine('2027-01-01', '2027-01-03', false)).toBe('Tick each prayer after you pray it. Ticking is there for you: it isn’t part of your 80%, and leaving one unticked doesn’t make the day missed.');
    expect(howToApartLine('2027-01-01', false)).toContain('leaving a prayer unticked doesn’t make the day missed');
    expect(onTrackMeans(true, true, false, false)).toBe('On track: enough of your own actions, and every MUST done. Perfect: every action done.');
    expect(onTrackMeans(false, true, true, false)).toBe('On track: enough of your own actions. Perfect: everything due that day.');
    expect([prayersStay(false, 'Your'), prayersStay(false, 'Their'), prayersStay(true, 'Your')]).toEqual(['Your five daily prayers stay on your list.', 'Their five daily prayers stay on their list.', 'The five daily prayers still count.']);
  });
});
