// MY-PROGRESS: a MADE-UP member and month in the function's shape, for building the pages before the numbers exist and for the
// preview. It follows docs/design/my-progress/sample.mjs (the approved drawing's data), with the same seed, so the pages can
// be checked against the drawing. Nothing here is anyone's real data.
import type { MyProgressRows, ProgressAct, ProgressDay, ProgressGoal } from './types';

export type SampleKind = 'month' | 'first' | 'hard' | 'part' | 'three' | 'long';

/** `apart`: the group's start date is 1 January 2027, as #977 sends it: a day's % is her own actions and last month isn't
 *  compared (prev_counted empty). */
export function sampleProgress(kind: SampleKind = 'month', apart = false): MyProgressRows {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const Y = 2027, M = 1, N = kind === 'part' ? 12 : 31;
  const wd = (d: number) => (new Date(Date.UTC(Y, M - 1, d)).getUTCDay() + 6) % 7;
  const prayers: Array<[string, number]> = [['Fajr', 5.7], ['Dhuhr', 13.2], ['Asr', 16.4], ['Maghrib', 18.9], ['Isha', 20.3]];
  const goals: Array<ProgressGoal & { at: number; miss: number }> = [
    { id: 'q', title: 'Read 2 pages of Qur’an', area: 'faith', on: [0, 1, 2, 3, 4, 5, 6], at: 6.3, miss: .06, before: [78, 86], per: 2, unit: 'pages' },
    { id: 'w', title: 'Walk 6,000 steps', area: 'health', on: [0, 1, 2, 3, 4, 5, 6], at: 7.6, miss: .1, before: [74, 81], per: null, unit: null },
    { id: 'c', title: kind === 'long' ? 'Thirty minutes of my online bookkeeping course, then write up my notes for the study group' : '30 minutes of my course', area: 'learning', on: [0, 1, 2, 3, 4], at: 12.2, miss: .08, before: [70, 76], per: null, unit: null },
    { id: 'p', title: 'No phone after 10pm', area: 'faith', on: [0, 1, 2, 3, 4, 5, 6], at: 22.2, miss: .1, before: [66, 71], per: null, unit: null },
    { id: 's', title: 'Strength training', area: 'health', on: [0, 2, 5], at: 17.6, miss: .42, before: [77, 69], per: null, unit: null },
  ];
  const missed = kind === 'hard' ? new Set([2, 3, 5, 8, 9, 12, 15, 16, 19, 22, 23, 26, 27, 29, 30, 31])
    : new Set([8, 15, 22, 12, 27]);
  const away = new Set([19, 20]);
  const days: ProgressDay[] = [];
  for (let d = 1; d <= N; d++) {
    // ?three: joined on 29 January, so three days counted.
    if (kind === 'three' && d < 29) { days.push({ d, wd: wd(d), status: 'before', pct: null, acts: [] }); continue; }
    if (away.has(d)) { days.push({ d, wd: wd(d), status: 'out', pct: null, acts: [] }); continue; }
    const bad = missed.has(d), late = bad ? 3.4 : 0;
    const acts: ProgressAct[] = prayers.map(([k, at], i) => ({
      k, prayer: true, must: true,
      done: !(bad && (i === 0 || (d === 15 && i === 2) || (d === 27 && i === 1))), at: at + rnd() * .7 + (bad ? .9 : 0),
    }));
    for (const g of goals) if (g.on.includes(wd(d))) {
      acts.push({ k: g.id, prayer: false, must: false, done: rnd() > (bad ? .55 : g.miss), at: Math.min(22.8, g.at + rnd() * 1.4 + late) });
    }
    // A day that counted has every MUST and 80% or more.
    if (!bad) for (const a of acts) {
      if (acts.filter((x) => x.done).length / acts.length >= .8) break;
      if (!a.done && a.k !== 's') a.done = true;
    }
    for (const a of acts) if (!a.done) a.at = null;
    const own = apart ? acts.filter((a) => !a.prayer) : acts;
    const n = own.filter((a) => a.done).length, pct = Math.round(n / (own.length || 1) * 100);
    days.push({ d, wd: wd(d), pct, status: bad ? 'missed' : pct === 100 ? 'perfect' : 'met', acts });
  }
  const first = kind === 'first' || kind === 'three';
  return {
    month: '2027-01-01', first_month: first, name: 'Maryam', joined: first ? '2027-01-01' : '2026-08-01', days,
    goals: goals.map((g): ProgressGoal => ({ id: g.id, title: g.title, area: g.area, on: g.on, per: g.per, unit: g.unit, before: first ? [null, null] : g.before })),
    prayers: prayers.map((p) => p[0]),
    months: first ? [] : [['2026-08-01', 58], ['2026-09-01', 63], ['2026-10-01', 71], ['2026-11-01', 70], ['2026-12-01', 78]],
    prev_counted: first || apart ? null : 21,
    apart_from: apart ? '2027-01-01' : null,
    since: first ? { counted: 24, best: 7, pages: 54 } : { counted: 113, best: 14, pages: 291 },
    belts: first ? [['White', '2027-01-01']] : [['White', '2026-08-01'], ['Yellow', '2026-10-01'], ['Green', '2027-01-01']],
    review: { worked: 'Reading straight after Fajr, before I touch my phone.', change: 'Pack my gym bag on Thursday night.' },
    quran: Array.from({ length: N }, (_, i) => (away.has(i + 1) || (kind === 'three' && i < 28) ? 0 : 2)),
    khatm_page: 380,
  };
}
