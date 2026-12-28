import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARD, STATUS, contrast, luminance, photoFit, scrimFor } from './cardCanvas';
import { cardPerson, addDays, daysBetween, lastOfMonth } from './cardData';
import {
  MANIFESTO_LINES, beltCard, canShareImages, familyWeekCard, givingCard, goalAchievedCard, inviteCard, khatmCard, manifestoCard, monthCard, perfectDayCard,
  shareImage, shortNaira, streakCard, streakRun, wrappedCard, yearGoalsCard, type CardDay, type ShareCard, type WeekDay,
} from './shareCard';
import { weeklyStoryCard } from './weeklyStoryCard';

afterEach(() => vi.restoreAllMocks());
const png = new Blob(['png'], { type: 'image/png' });
const days = (from: string, on: string): CardDay[] => [...on].map((c, i) => ({ day: addDays(from, i), status: { 1: 'met', 2: 'perfect', 0: 'missed' }[c] ?? 'leave' }));

describe('share cards (CARD-02)', () => {
  it('words the cards members share today plainly', () => {
    expect(perfectDayCard('2027-03-10', 8, { streak: 30, xp: 1840 })).toMatchObject({ label: 'PERFECT DAY', value: '100', unit: '%', line: 'All 8 actions done. Alhamdulillah.',
      visual: { kind: 'ticks', count: 8 }, stats: [{ value: '30', label: 'day streak' }, { value: '1,840', label: 'XP' }, { value: 'Wed', label: '10 March' }] });
    expect(perfectDayCard('2027-03-10', 1)).toMatchObject({ line: 'My action is done. Alhamdulillah.', stats: [{ value: 'Wed' }] });
    expect(beltCard('Green', { xp: 4000, daysWithWmt: 1 })).toMatchObject({ title: 'Green', line: 'I reached the Green belt.', visual: { kind: 'belts', reached: 2 },
      stats: [{ value: '4,000', label: 'XP' }, { value: '9,000', label: 'XP for Blue' }, { value: '1', label: 'day with WMT' }] });
    expect(beltCard('Black').stats).toEqual([{ value: 'Highest', label: 'belt there is' }]);
  });

  it('starts a streak on its first day: days off neither break it nor count', () => {
    // 1 March missed, then 3 on track, a leave day, 3 more.
    const run = days('2027-03-01', '0112-121');
    expect(streakRun(run, 6)).toMatchObject({ since: '2027-03-02', perfect: 2 });
    expect(streakCard(6, run, { xp: 300, best: 6 })).toMatchObject({ value: '6', line: 'On track every day since 2 March.', stats: [{ value: '2', label: 'perfect days' }, { value: '300', label: 'XP' }] });
    expect(streakCard(6, run).visual).toBeUndefined(); // six circles wouldn't be a week
  });
  it('COME-BACK: a streak that came back runs over its missed day; one that didn\'t never reaches it', () => {
    // 12 on track from 1 March, a miss on the 13th, 3 more: the streak came back as 15, from 1 March.
    const back = days('2027-03-01', '111111111111' + '0' + '111');
    expect(streakRun(back, 15)).toMatchObject({ since: '2027-03-01' });
    // The same days with a streak of 3 (it didn't come back): from the 14th, the miss never reached.
    expect(streakRun(back, 3)).toMatchObject({ since: '2027-03-14' });
  });
  it('doesn’t guess when the days it can see don’t reach the start', () => {
    expect(streakCard(365, days('2027-03-01', '1111111'), { best: 400 })).toMatchObject({ line: 'On track every day, in a row.', visual: { kind: 'week' }, stats: [{ value: '400', label: 'longest run' }] });
  });

  it('shows a month’s dots only when they say the same as its figure', () => {
    const r = { onTrack: 2, counted: 3, perfect: 1, hit: 1, goals: 2 };
    expect(monthCard('2027-02-01', r, days('2027-02-01', '1-02'))).toMatchObject({ label: 'FEBRUARY', value: '2', unit: '/3', line: 'days on track.',
      visual: { kind: 'dots', on: [true, false, true] }, stats: [{ value: '1', label: 'perfect day' }, { value: '1 of 2', label: 'goals hit' }, { value: '1', label: 'longest run' }] });
    // The longest run in place of a percentage that said the figure again; a day off doesn't break it.
    expect(monthCard('2027-02-01', { ...r, onTrack: 4, counted: 6 }, days('2027-02-01', '1-01-120')).stats?.at(-1)).toEqual({ value: '3', label: 'longest run' });
    // On track every day: the run is the figure, so it isn't said twice.
    expect(monthCard('2027-02-01', { ...r, counted: 2 }, days('2027-02-01', '11')).stats?.some((x) => x.label === 'longest run')).toBe(false);
    expect(monthCard('2027-02-01', r, days('2027-02-01', '11')).visual).toBeUndefined();
    expect(monthCard('2027-02-01', { ...r, goals: 0 }).stats).toEqual([{ value: '1', label: 'perfect day' }]); // no goals, and no days to find a run in
  });
  it('wraps a year month by month, from that year’s days only', () => {
    const card = wrappedCard({ year: 2027, onTrack: 3, counted: 4, bestStreak: 2, perfect: 1, belt: 'Blue' }, [...days('2027-01-30', '1012'), ...days('2026-03-01', '1111')]);
    expect(card.visual).toMatchObject({ kind: 'bars' });
    expect((card.visual as { values: { pct: number }[] }).values.map((m) => m.pct)).toEqual([50, 100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
  it('puts the week’s circles on the story card, and nothing about prayers', () => {
    const story = { week_start: '2026-12-07', week_end: '2026-12-13', days_on_track: 6, average: 88, best_day: null, prayers_done: 34, prayers_total: 35, family_average: 84, has_family: true, best_moment: 'Private gratitude.' };
    const card = weeklyStoryCard(story, days('2026-12-07', '1210121'));
    expect(card).toMatchObject({ label: 'MY WEEK · 7 TO 13 DEC', value: '6', unit: '/7' });
    expect((card.visual as { days: WeekDay[] }).days.map((d) => (d.day === 'on' ? d.letter : '-')).join('')).toBe('MTW-FSS');
    expect(JSON.stringify(card)).not.toMatch(/pray|34|35|gratitude/i);
    expect(weeklyStoryCard(story, days('2026-12-07', '11'))).not.toHaveProperty('visual');
  });
  it('never makes a day off look like a miss: not counted, and not crossed out', () => {
    const story = { week_start: '2026-12-07', week_end: '2026-12-13', days_on_track: 5, average: 90, best_day: null, prayers_done: 0, prayers_total: 0, family_average: null, has_family: false, best_moment: null };
    const marks = (card: ShareCard) => (card.visual as { days: WeekDay[] }).days.map((d) => d.day);
    const onLeave = weeklyStoryCard(story, days('2026-12-07', '11--111'));
    expect(onLeave).toMatchObject({ value: '5', unit: '/5', line: 'days on track.' });
    expect(marks(onLeave)).toEqual(['on', 'on', 'off', 'off', 'on', 'on', 'on']);
    for (const status of ['leave', 'free', 'paused', 'pardoned', 'no_tasks']) {
      const week = days('2026-12-07', '1111101').map((d, i) => (i === 3 ? { ...d, status } : d));
      const card = weeklyStoryCard(story, week);
      expect(card.unit, status).toBe('/6');
      expect(marks(card), status).toEqual(['on', 'on', 'on', 'off', 'on', 'missed', 'on']);
    }
    // Her results can't be read: the figure alone, and no "of 7" that would count her leave against her.
    expect(weeklyStoryCard(story)).toMatchObject({ value: '5', line: 'days on track this week.' });
    expect(weeklyStoryCard(story)).not.toHaveProperty('unit');
  });

  it('keeps the year’s goals to five', () => {
    const card = yearGoalsCard(2027, Array.from({ length: 7 }, (_, i) => ({ title: `Goal ${i}`, pillar: 'work' as const })));
    expect(card).toMatchObject({ label: 'MY 2027 GOALS', title: 'Bismillah.', line: 'Hold me to it.' });
    expect((card.visual as { goals: unknown[] }).goals).toHaveLength(5);
  });
  it('marks worship cards, so they can be switched off: khatm and Faith goals', () => {
    const goal = { title: 'Read 60 pages.', target: 60, unit: 'pages', month: '2026-12-01' };
    expect(khatmCard(47)).toMatchObject({ worship: true, stats: [{ value: '604' }, { value: '30' }, { value: '47', label: 'days' }] });
    expect(khatmCard().stats).toHaveLength(2);
    expect(goalAchievedCard({ ...goal, pillar: 'faith' }, { hit: 3, of: 4 })).toMatchObject({ worship: true, label: 'GOAL ACHIEVED · FAITH', line: 'Read 60 pages. Goal done for December.' });
    expect(goalAchievedCard({ ...goal, pillar: 'work' }, { hit: 1, of: 1 })).toMatchObject({ worship: false, stats: [{ value: '100%' }, { value: 'Dec', label: '2026' }] });
    for (const card of [perfectDayCard('2027-03-10', 8), streakCard(7), beltCard('Green'), yearGoalsCard(2027, []), inviteCard('X'), manifestoCard()]) expect(card.worship).toBeFalsy();
  });
  it('shows a family’s first names and nobody’s own result', () => {
    const card = familyWeekCard({ title: 'Falah family', pct: 86, target: 80, people: 2, names: ['Muheez', 'Aisha'] });
    expect(card).toMatchObject({ label: 'FALAH FAMILY · LAST WEEK', value: '86', line: 'Our family beat our 80% target.', visual: { kind: 'people', names: ['Muheez', 'Aisha'] } });
    expect(familyWeekCard({ title: 'Falah family', pct: 80, target: 80, people: 2, names: [] }).line).toBe('Our family hit our 80% target.');
  });
  it('shows giving as one community total, never rounded up', () => {
    expect(givingCard({ month: '2026-12-01', totalKobo: 24_599_999 })).toMatchObject({ community: true, value: '₦245.9k' });
    expect([950_000, 1_000_000, 99_999_999, 100_000_000, 12_849_900_000].map(shortNaira)).toEqual(['₦9,500', '₦10k', '₦999.9k', '₦1m', '₦128.4m']);
    expect(givingCard({ month: '2026-12-01', totalKobo: 1 }).stats).toBeUndefined();
  });
  it('has the manifesto’s five lines', () => expect(manifestoCard()).toMatchObject({ community: true, visual: { kind: 'lines', lines: MANIFESTO_LINES } }));
});

describe('WhatsApp status (N-54, N-56)', () => {
  it('keeps the first 220 and last 250 of the 1,920 clear of words', () => expect(STATUS).toEqual({ top: 220, bottom: 250 }));
  it('says each figure once', () => {
    for (const card of [monthCard('2027-02-01', { onTrack: 22, counted: 30, perfect: 1, hit: 1, goals: 2 }), wrappedCard({ year: 2027, onTrack: 280, counted: 330, bestStreak: 2, perfect: 1 })]) {
      expect(card.line).toBe('days on track.');
      expect(card.unit).toMatch(/^\/3[03]0?$/);
    }
  });
});

describe('the name on a card, and the days behind it', () => {
  it('leaves out what isn’t known', () => {
    expect(cardPerson(' Muheez ', 'Falah family', 'Green')).toEqual({ name: 'Muheez', initials: 'MU', meta: 'Falah family · Green belt' });
    expect(cardPerson('Muheez', null, 'White')).toEqual({ name: 'Muheez', initials: 'MU', meta: 'White belt' });
    expect(cardPerson('Muheez', null, null)).toEqual({ name: 'Muheez', initials: 'MU' });
    expect(cardPerson('  ', 'Falah family', 'White')).toBeNull();
  });
  it('counts days across months and leap years', () => {
    expect([lastOfMonth('2028-02-01'), lastOfMonth('2026-12-01'), addDays('2028-02-28', 2), daysBetween('2027-12-31', '2028-01-01')]).toEqual(['2028-02-29', '2026-12-31', '2028-03-01', 1]);
  });
});

describe('the scrim', () => {
  const teal = [47, 191, 159];
  it('is dark enough for the words over any colour, and no darker than it has to be', () => {
    for (const photo of [[255, 255, 255], [255, 230, 120], [120, 190, 255], [30, 30, 30]]) {
      const alpha = scrimFor(photo, teal, 4.5, 0);
      const under = photo.map((c, i) => c * (1 - alpha) + CARD.scrim[i]! * alpha);
      expect(contrast(luminance(teal), luminance(under)), `${photo}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(scrimFor([10, 10, 20], teal, 4.5, 0)).toBe(0);
    expect(scrimFor([10, 10, 20], teal, 4.5, 0.82)).toBe(0.82);
  });
});

describe('her photo', () => {
  it('is cut and shrunk to what a card needs, whatever the camera', () => {
    // A 48-megapixel iPhone photo, both ways up; a panorama; a screenshot; a small old photo.
    for (const [w, h] of [[8064, 6048], [6048, 8064], [16_000, 3000], [1290, 2796], [640, 480]] as const) {
      const fit = photoFit(w, h);
      expect(fit.w * fit.h * 4, `${w}x${h}`).toBeLessThanOrEqual(1536 * 1920 * 4);
      expect(fit.sx + fit.sw).toBeLessThanOrEqual(w);
      expect(fit.sy + fit.sh).toBeLessThanOrEqual(h);
      expect(Math.abs(fit.w / fit.h - fit.sw / fit.sh), 'not stretched').toBeLessThan(0.01);
      // Enough to fill the card without enlarging it, when the photo has that much.
      if (w >= 1080 && h >= 1920) expect([fit.w >= 1080, fit.h >= 1920]).toEqual([true, true]);
    }
    expect(photoFit(640, 480)).toMatchObject({ w: 384, h: 480 });
    expect(photoFit(1, 1)).toMatchObject({ w: 1, h: 1 });
  });
});

describe('sharing the picture', () => {
  it('opens the share sheet with the image where the phone can share files (WhatsApp status)', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { share, canShare: () => true });
    expect(canShareImages()).toBe(true);
    expect(await shareImage(png, 'wmt-card.png', 'We Move Tomorrow')).toBe('shared');
    expect((share.mock.calls[0]![0] as { files: File[] }).files[0]!.name).toBe('wmt-card.png');
  });
  it('closing the sheet is not an error', async () => {
    Object.assign(navigator, { share: vi.fn().mockRejectedValue(new DOMException('closed', 'AbortError')), canShare: () => true });
    expect(await shareImage(png, 'wmt-card.png', 'x')).toBe('cancelled');
  });
  it('saves the image where sharing files isn\'t possible (a computer)', async () => {
    Object.assign(navigator, { share: undefined, canShare: undefined });
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:card'), revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    expect(canShareImages()).toBe(false);
    expect(await shareImage(png, 'wmt-card.png', 'x')).toBe('saved');
    expect(click).toHaveBeenCalled();
  });
});
