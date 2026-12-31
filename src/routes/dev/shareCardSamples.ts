import '../quran/quranFont.css';
import { newCanvas, type Backdrop } from '../../lib/cardCanvas';
import {
  beltCard, familyWeekCard, givingCard, goalAchievedCard, inviteCard, khatmCard, manifestoCard, monthCard, perfectDayCard, streakCard,
  wrappedCard, yearGoalsCard, type CardDay, type ShareCard,
} from '../../lib/shareCard';
import type { MyShareCards } from '../../lib/shareCards';
import { seasonCard, type SeasonStandings } from '../../lib/seasons';
import { weeklyStoryCard } from '../../lib/weeklyStoryCard';

/** Made-up members and numbers for /dev/share-cards. No real data, and no real photos. */
export const SAMPLE_PERSON = { name: 'Muheez', meta: 'Falah family · Green belt', initials: 'MU' };
export const LONG_PERSON = { name: 'Oluwadamilola-Abdulrahman Adebayo', meta: 'Brothers of Ihsan and Istiqamah family · Yellow belt', initials: 'OA' };

/** `on` as "1101…": one letter a day from `from`. 1 on track, 2 perfect, 0 missed, - a day off. */
export function sampleDays(from: string, on: string): CardDay[] {
  return [...on].map((c, i) => {
    const d = new Date(`${from}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return { day: d.toISOString().slice(0, 10), status: { 1: 'met', 2: 'perfect', 0: 'missed' }[c] ?? 'leave' };
  });
}
const season = (title: string, points: number, place: number | null) =>
  seasonCard({
    season: { id: 'dev', title, rule: null, starts_on: '2027-02-08', ends_on: '2027-03-09', points_on_track: 10, points_finish: 50 },
    days_left: 0, families: [], top_members: [],
    me: { place, points, on_track: 28, finished: true, family_place: 1, family_avg: 190 },
  } as SeasonStandings, 'Falah');
const year = Array.from({ length: 12 }, (_, m) => sampleDays(`2027-${String(m + 1).padStart(2, '0')}-01`, ['11111100', '1111100', '11111111111111111110', '11110', '11111110', '1111100', '11111110', '111111110', '111100', '1111111110', '1111110', '1100'][m]!)).flat();
const story = { week_start: '2026-12-07', week_end: '2026-12-13', days_on_track: 6, average: 88, best_day: null, prayers_done: 34, prayers_total: 35, family_average: 84, has_family: true, best_moment: null };
const goals = [
  { title: 'Finish the Qur’an twice', pillar: 'faith' as const }, { title: 'Walk 6,000 steps every day', pillar: 'health' as const },
  { title: 'Learn data analysis', pillar: 'learning' as const }, { title: 'Launch my business', pillar: 'work' as const }, { title: 'Memorise Surah Al-Mulk', pillar: 'faith' as const },
];
const longGoal = 'Finish the professional certification course and pass its final examination well';

export type Sample = { id: string; name: string; where: string; card: ShareCard; long?: boolean };
/** The 15 cards, in the design's order (docs/design/share-cards-v2). */
export const SAMPLES: Sample[] = [
  { id: '01-perfect-day', name: 'Perfect day', where: 'Today, after a perfect day', card: perfectDayCard('2027-03-10', 8, { streak: 30, xp: 1840 }) },
  { id: '02-streak', name: 'Streak', where: 'Today, at 7, 30, 100 and 365 days', card: streakCard(30, sampleDays('2026-11-18', '122112112111211211121121112112'), { xp: 1840, best: 41 }) },
  { id: '03-belt', name: 'Belt', where: 'Belt sheet', card: beltCard('Green', { xp: 4000, daysWithWmt: 62 }) },
  { id: '04-month', name: 'Month', where: 'Month review', card: monthCard('2026-09-01', { onTrack: 22, counted: 30, perfect: 4, hit: 3, goals: 4 }, sampleDays('2026-09-01', '111101111101110111101101111000'.slice(0, 30))) },
  { id: '05-wrapped', name: 'Wrapped', where: 'Year Wrapped', card: wrappedCard({ year: 2027, onTrack: 280, counted: 330, bestStreak: 41, perfect: 64, belt: 'Blue' }, year) },
  { id: '06-season', name: 'Season', where: 'Season page, once it has ended', card: season('Ramadan push', 210, 3) },
  { id: '08-your-week', name: 'Your week', where: 'Weekly story', card: weeklyStoryCard(story, sampleDays('2026-12-07', '1210121')) },
  { id: '09-2027-goals', name: 'My 2027 goals', where: 'Goals → Year', card: yearGoalsCard(2027, goals) },
  { id: '10-invite', name: 'Invite', where: 'You, and after a perfect day', card: inviteCard('[CODE]', { streak: 30, belt: 'Green', family: 'Falah' }) },
  { id: '11-khatm', name: 'Khatm complete', where: 'Qur’an, only when tapped', card: khatmCard(47) },
  { id: '12-goal-achieved', name: 'Goal achieved', where: 'A goal at 100%', card: goalAchievedCard({ title: 'Read 60 pages', pillar: 'faith', target: 60, unit: 'pages', month: '2026-12-01' }, { hit: 3, of: 4 }) },
  { id: '13-family-week', name: 'Family week', where: 'Family, from Tuesday', card: familyWeekCard({ title: 'Falah family', pct: 86, target: 80, people: 5, names: ['Muheez', 'Aisha', 'Yusuf', 'Halimah', 'Zainab'] }) },
  { id: '14-giving', name: 'WMT’s giving', where: 'Money → Donations', card: givingCard({ month: '2026-12-01', totalKobo: 24_500_000 }) },
  { id: '15-manifesto', name: 'Manifesto', where: 'Our manifesto', card: manifestoCard() },
];
/** The cases that break a layout: long names, long titles, large figures, one of something. */
export const EDGES: Sample[] = [
  { id: 'perfect-1', name: 'Perfect day, one action', where: 'No streak yet', card: perfectDayCard('2027-03-10', 1) },
  { id: 'perfect-prayers', name: 'Perfect day, the five prayers only', where: 'From the prayers’ start date, with no actions of her own', card: perfectDayCard('2027-03-10', 0, {}, 5) },
  { id: 'perfect-23', name: 'Perfect day, 23 actions', where: 'Three rows, four-figure streak', card: perfectDayCard('2027-09-30', 23, { streak: 1204, xp: 128_450 }) },
  { id: 'streak-7', name: 'Streak, 7 days with a day off', where: 'The day off isn’t counted', card: streakCard(7, sampleDays('2027-03-01', '0111-1112'), { xp: 320 }) },
  { id: 'streak-365', name: 'Streak, 365 days', where: 'Older than the days it can see', card: streakCard(365, sampleDays('2027-03-01', '1111111'), { xp: 36_500 }) },
  { id: 'belt-yellow', name: 'Belt, the longest word', where: 'Yellow', card: beltCard('Yellow', { xp: 1000, daysWithWmt: 1 }) },
  { id: 'belt-black', name: 'Belt, the highest', where: 'No next belt', card: beltCard('Black', { xp: 136_000, daysWithWmt: 1461 }) },
  { id: 'week-leave', name: 'Your week, two days of leave', where: 'Leave isn’t counted or crossed out', card: weeklyStoryCard({ ...story, days_on_track: 4 }, sampleDays('2026-12-07', '12--101')) },
  { id: 'month-31', name: 'Month of 31 days', where: 'One perfect day, no goals', card: monthCard('2026-12-01', { onTrack: 30, counted: 31, perfect: 1, hit: 0, goals: 0 }, sampleDays('2026-12-01', '1111111111111111111111111111120')) },
  { id: 'month-days-off', name: 'Month with days off', where: 'The dots match the days counted', card: monthCard('2027-02-01', { onTrack: 14, counted: 18, perfect: 2, hit: 1, goals: 2 }, sampleDays('2027-02-01', '11--10111-----11201-011201')) },
  { id: 'wrapped-4', name: 'Wrapped, four figures', where: 'A member since the old app', card: wrappedCard({ year: 2030, onTrack: 1204, counted: 1461, bestStreak: 1210, perfect: 1380, belt: 'Yellow' }) },
  { id: 'season-long', name: 'Season, long title', where: 'Five-figure points', card: season('The last ten nights of Ramadan, together as one community', 12_400, 112) },
  { id: 'goals-5-long', name: 'Five long goals', where: 'Every title 80 letters', long: true, card: yearGoalsCard(2027, Array.from({ length: 5 }, (_, i) => ({ title: longGoal, pillar: (['learning', 'faith', 'work', 'health', 'learning'] as const)[i]! }))) },
  { id: 'goals-1', name: 'One goal', where: 'Goals → Year', card: yearGoalsCard(2027, goals.slice(0, 1)) },
  { id: 'invite-long', name: 'Invite, a long code', where: 'Made smaller to fit', card: inviteCard('WMT-ABCDEFGH-12345678-WXYZ', { belt: 'White' }) },
  { id: 'khatm-no-days', name: 'Khatm, days not known', where: 'Started part-way', card: khatmCard(null) },
  { id: 'goal-long', name: 'Goal, long title, five figures', where: 'A goal at 100%', card: goalAchievedCard({ title: longGoal, pillar: 'learning', target: 100_000, unit: 'words', month: '2026-09-01' }, { hit: 1, of: 1 }) },
  { id: 'family-10', name: 'Family of ten', where: 'Long family and first names', long: true, card: familyWeekCard({ title: 'Brothers of Ihsan and Istiqamah family', pct: 100, target: 80, people: 10, names: ['Muheez', 'Oluwadamilola', 'Yusuf', 'Halimah', 'Zainab', 'Al', 'Abdulrahman', 'Maryam', 'Ibrahim', 'Khadijah'] }) },
  { id: 'family-2', name: 'Family of two', where: 'Exactly on target', card: familyWeekCard({ title: 'Himmah family', pct: 80, target: 80, people: 2, names: ['Muheez', 'Aisha'] }) },
  { id: 'giving-large', name: 'Giving, millions', where: 'Money → Donations', card: givingCard({ month: '2026-09-01', totalKobo: 12_849_900_000 }) },
  { id: 'giving-small', name: 'Giving, under ₦10,000', where: 'Money → Donations', card: givingCard({ month: '2026-09-01', totalKobo: 950_000 }) },
];

/** What my_share_cards gives a member with every new card to offer, for the previews' ?cards. */
export const SAMPLE_CARDS: MyShareCards = {
  on: true, worship_hidden: false,
  khatm: { finished_on: '2026-11-28', days: 47 },
  family: { name: 'Ihsan', from: '2026-12-07', to: '2026-12-13', target: 80, pct: 86, people: 5, names: ['Muheez', 'Abdullah', 'Halimah', 'Yusuf', 'Zainab'] },
  giving: { month: '2026-12-01', total_kobo: '24500000', givers: 12 },
};
export const askedForCards = () => new URLSearchParams(window.location.search).has('cards');

/** Pictures drawn here to stand in for a member's photo: one glaring white, one busy, one dark. */
export function samplePhoto(kind: 'bright' | 'busy' | 'dark'): Backdrop {
  const { canvas, ctx } = newCanvas(1600, 1200);
  ctx.fillStyle = { bright: '#ffffff', busy: '#e8c27a', dark: '#14161c' }[kind];
  ctx.fillRect(0, 0, 1600, 1200);
  for (let i = 0; kind !== 'dark' && i < 90; i += 1) {
    ctx.fillStyle = kind === 'bright' ? `rgba(255,${230 + (i % 25)},${200 + (i % 55)},0.5)` : `hsl(${(i * 47) % 360} 80% ${35 + ((i * 13) % 55)}%)`;
    ctx.beginPath();
    ctx.arc((i * 373) % 1600, (i * 211) % 1200, 40 + ((i * 17) % 110), 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas;
}
