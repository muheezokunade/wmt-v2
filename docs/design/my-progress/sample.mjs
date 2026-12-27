// MADE-UP member and month. A real report fills the same shape from: day_results, task_days (with ticked_at), goals, member_stats, month_recap's review.
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const Y = 2027, M = 1, N = 31;
const wd = (d) => (new Date(Date.UTC(Y, M - 1, d)).getUTCDay() + 6) % 7; // 0 = Monday
const prayers = [['Fajr', 5.7], ['Dhuhr', 13.2], ['Asr', 16.4], ['Maghrib', 18.9], ['Isha', 20.3]];
const goals = [
  { id: 'q', title: 'Read 2 pages of Qur’an', on: [0,1,2,3,4,5,6], at: 6.3, miss: .06, before: [78, 86], per: 2, unit: 'pages' },
  { id: 'w', title: 'Walk 6,000 steps', on: [0,1,2,3,4,5,6], at: 7.6, miss: .1, before: [74, 81] },
  { id: 'c', title: '30 minutes of my course', on: [0,1,2,3,4], at: 12.2, miss: .08, before: [70, 76] },
  { id: 'p', title: 'No phone after 10pm', on: [0,1,2,3,4,5,6], at: 22.2, miss: .1, before: [66, 71] },
  { id: 's', title: 'Strength training', on: [0,2,5], at: 17.6, miss: .42, before: [77, 69] },
];
const missed = new Set([8, 15, 22, 12, 27]), away = new Set([19, 20]);
const days = [];
for (let d = 1; d <= N; d++) {
  if (away.has(d)) { days.push({ d, wd: wd(d), status: 'out', acts: [] }); continue; }
  const bad = missed.has(d), late = bad ? 3.4 : 0;
  const acts = prayers.map(([k, at], i) => ({ k, prayer: true, done: !(bad && (i === 0 || (d === 15 && i === 2) || (d === 27 && i === 1))), at: at + rnd() * .7 + (bad ? .9 : 0) }));
  for (const g of goals) if (g.on.includes(wd(d))) acts.push({ k: g.id, done: rnd() > (bad ? .55 : g.miss), at: Math.min(22.8, g.at + rnd() * 1.4 + late) });
  // a day that counted has every MUST and 80% or more
  if (!bad) for (const a of acts) { const n = acts.filter((x) => x.done).length; if (n / acts.length >= .8) break; if (!a.done && a.k !== 's') a.done = true; }
  const n = acts.filter((a) => a.done).length, pct = Math.round(n / acts.length * 100);
  days.push({ d, wd: wd(d), pct, status: bad ? 'missed' : pct === 100 ? 'perfect' : 'met', acts });
}
export default { name: 'Maryam', month: 'January', year: 2027, next: 'February', prev: 'December', firstWd: wd(1), days, goals, prayers: prayers.map((p) => p[0]),
  months: [['Aug', 58], ['Sep', 63], ['Oct', 71], ['Nov', 70], ['Dec', 78]], joined: 'August 2026', prevCounted: 21,
  since: { counted: 113, best: 14, pages: 291 }, belts: [['White', 'August'], ['Yellow', 'October'], ['Green', 'January']],
  review: { worked: 'Reading straight after Fajr, before I touch my phone.', change: 'Pack my gym bag on Thursday night.' },
  coach: 'Your Fridays start late, and it’s hard to catch up from there. Try moving one Friday action to Thursday evening. Keep reading your 2 pages straight after Fajr: it’s your strongest habit.' };
