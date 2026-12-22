import type { Certificate } from './certificates';

/**
 * G-18: medals. One for each certificate she already has (G-06): nothing new is awarded or stored here. The belts
 * and streaks she hasn't reached show as outlines, with what they take. Behind VITE_MEDALS, off.
 */
export const medalsEnabled = import.meta.env.VITE_MEDALS === 'true';

export type MedalShape = 'round' | 'hexagon' | 'star' | 'scallop' | 'square' | 'flower';
export type MedalEmblem = 'belt' | 'number' | 'sunrise' | 'book' | 'quran' | 'sprig';
export type Metal = 'gold' | 'silver' | 'bronze' | 'graphite';
/** How it looks. Two medals with the same design share one drawing of the front. */
export type MedalDesign = { shape: MedalShape; emblem: MedalEmblem; metal: Metal; enamel: string; figure: string; caption: string };
export type Medal = {
  /** Its certificate's id, or the belt or streak it's for when it isn't hers yet. */
  id: string;
  title: string; design: MedalDesign;
  /** Null until it's hers. */
  earned: { on: string; code: string; detail: string | null } | null;
  /** What it takes. */
  how: string;
};

const BELTS: Array<[name: string, xp: number, metal: Metal, enamel: string]> = [
  ['Yellow', 1000, 'bronze', '#f0c22e'], ['Green', 4000, 'silver', '#2f7a45'], ['Blue', 9000, 'silver', '#2456a3'], ['Brown', 18000, 'gold', '#5a3018'], ['Black', 36000, 'gold', '#15171c'],
];
const STREAKS: Array<[days: number, metal: Metal, enamel: string]> = [[30, 'bronze', '#0f6e62'], [100, 'silver', '#0f6e62'], [365, 'gold', '#0f6e62']];

const number = (n: number) => n.toLocaleString('en-GB');
const belt = ([, xp, metal, enamel]: (typeof BELTS)[number]): MedalDesign => ({ shape: 'round', emblem: 'belt', metal, enamel, figure: number(xp), caption: 'XP' });
const streak = ([days, metal, enamel]: (typeof STREAKS)[number]): MedalDesign => ({ shape: 'hexagon', emblem: 'number', metal, enamel, figure: String(days), caption: 'DAYS' });

function designOf(c: Certificate): MedalDesign {
  if (c.kind === 'belt') {
    const found = BELTS.find(([name]) => c.title.toLowerCase().startsWith(name.toLowerCase()));
    if (found) return belt(found);
  }
  if (c.kind === 'streak') {
    const found = STREAKS.find(([days]) => new RegExp(`\\b${days}\\b`).test(c.title));
    if (found) return streak(found);
  }
  return {
    belt: { shape: 'round', emblem: 'belt', metal: 'silver', enamel: '#5c5e62', figure: '', caption: 'BELT' },
    streak: { shape: 'hexagon', emblem: 'number', metal: 'silver', enamel: '#0f6e62', figure: /\d+/.exec(c.title)?.[0] ?? '', caption: 'DAYS' },
    season: { shape: 'scallop', emblem: 'sunrise', metal: 'gold', enamel: '#c65a1e', figure: '', caption: 'SEASON' },
    course: { shape: 'square', emblem: 'book', metal: 'silver', enamel: '#2c4f86', figure: '', caption: 'COURSE' },
    quran: { shape: 'star', emblem: 'quran', metal: 'gold', enamel: '#0b5a50', figure: '', caption: 'QUR’AN' },
    service: { shape: 'flower', emblem: 'sprig', metal: 'bronze', enamel: '#3e7d3a', figure: '', caption: 'SERVICE' },
  }[c.kind] as MedalDesign;
}

/** Hers, newest first (a withdrawn certificate is no medal), then the belts and streaks still ahead, nearest first. */
export function medalCase(certificates: Certificate[]): { earned: Medal[]; ahead: Medal[] } {
  const valid = certificates.filter((c) => !c.revoked_at).sort((a, b) => Date.parse(b.issued_at) - Date.parse(a.issued_at));
  const earned = valid.map((c): Medal => ({
    id: c.id, title: c.title, design: designOf(c), earned: { on: c.issued_at, code: c.code, detail: c.detail }, how: c.detail ?? '',
  }));
  const has = (design: MedalDesign) => earned.some((m) => m.design.emblem === design.emblem && m.design.figure === design.figure);
  const ahead: Medal[] = [
    ...BELTS.map((b): Medal => ({ id: b[0].toLowerCase(), title: `${b[0]} belt`, design: belt(b), earned: null, how: `Reach ${number(b[1])} XP` })),
    ...STREAKS.map((x): Medal => ({ id: `streak-${x[0]}`, title: `${x[0]} days in a row`, design: streak(x), earned: null, how: 'Keep every day on track' })),
  ].filter((m) => !has(m.design));
  return { earned, ahead };
}

/** How far off a medal still ahead is, once there's something to count from; null means show what it takes. */
export function medalLeft(medal: Medal, stats: { xp: number; streak: number } | undefined): string | null {
  if (!stats || medal.earned) return null;
  const goal = Number(medal.design.figure.replace(/,/g, ''));
  const [now, unit] = medal.design.emblem === 'belt' ? [stats.xp, 'XP'] : [stats.streak, goal - stats.streak === 1 ? 'day' : 'days'];
  return now > 0 && now < goal ? `${(goal - now).toLocaleString('en-GB')} ${unit} to go` : null;
}

/**
 * N-87, N-104: what's left for a medal still ahead, in the same words on Medals and on Medals and certificates.
 * Belts: "995 XP to go" once there's XP, else what it takes ("Reach 1,000 XP"). Streaks: "12 of 30 days in a row".
 */
export function medalProgress(medal: Medal, stats: { xp: number; streak: number } | undefined): string {
  const goal = Number(medal.design.figure.replace(/,/g, ''));
  if (medal.design.emblem !== 'number' || !goal) return medalLeft(medal, stats) ?? medal.how;
  return `${Math.min(stats?.streak ?? 0, goal).toLocaleString('en-GB')} of ${goal.toLocaleString('en-GB')} days in a row`;
}

export const medalDay = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
