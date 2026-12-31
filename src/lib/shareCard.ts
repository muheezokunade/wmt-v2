import { BELTS } from './beltDefinitions';
import type { Sky } from './cardCanvas';
import type { Pillar } from './goals';

/**
 * CARD-02 (Muheez, 17 Dec; docs/design/share-cards-v2): share cards, 1080 by 1920. The member's own photo, or the
 * app's sky, under a dark scrim; her name, family and belt top left and the logo top right; then a big figure, a
 * line, a picture of it (the week, the month, the belts) and up to three figures, from the bottom up. Drawn on the
 * phone and shared through its share sheet, or saved on a computer. The photo is never stored or sent by the app.
 *
 * What a card may say (Muheez): nothing about prayers; no other member's full name, coins, misses or donations.
 */
/** A day off (leave, a free day, a pardon, a pause) is neither on track nor missed, and never looks like a miss. */
export type WeekDay = { letter: string; day: 'on' | 'missed' | 'off' };
export type CardVisual =
  | { kind: 'ticks'; count: number }
  | { kind: 'week'; days: WeekDay[] }
  | { kind: 'belts'; reached: number }
  | { kind: 'dots'; on: boolean[] }
  | { kind: 'bars'; values: { letter: string; pct: number }[] }
  | { kind: 'progress'; pct: number }
  | { kind: 'people'; names: string[] }
  | { kind: 'goals'; goals: { title: string; pillar: Pillar }[] }
  | { kind: 'code'; label: string; code: string }
  | { kind: 'lines'; lines: string[] };

export type ShareCard = {
  sky: Sky;
  /** CAPS label, e.g. "PERFECT DAY". */
  label: string;
  /** The big figure, e.g. "100", "22" or "Green". */
  value?: string;
  /** Next to the figure, e.g. "%" or "/30". */
  unit?: string;
  /** Words in place of the figure, e.g. "Bismillah." */
  title?: string;
  titleSize?: number;
  /** Arabic in place of the figure (khatm). */
  arabic?: string;
  /** The bold line under it. */
  line?: string;
  /** A quieter line after that. */
  sub?: string;
  visual?: CardVisual;
  /** Up to three figures under a rule. */
  stats?: { value: string; label: string }[];
  /** A community card has no one member's name on it. */
  community?: boolean;
  /** Khatm, ayat and Faith goals: hidden by "Don't offer me worship share cards". */
  worship?: boolean;
};

const n = (x: number) => x.toLocaleString('en-GB');
const dateIn = (options: Intl.DateTimeFormatOptions) => (day: string) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
const shortDay = dateIn({ weekday: 'short' });
const dayMonth = dateIn({ day: 'numeric', month: 'long' });
const stats = (...items: (false | null | undefined | 0 | '' | { value: string; label: string })[]) => items.filter(Boolean) as { value: string; label: string }[];
const plural = (count: number, one: string, many = `${one}s`) => (count === 1 ? one : many);

/** A day as the cards need it: the member's own result. */
export type CardDay = { day: string; status: string };
export const onTrack = (status: string) => status === 'perfect' || status === 'met';

/** `prayers`: SAYS-OTHERWISE 6, from the prayers' start date a perfect day with no actions of her own is all five prayers. */
export function perfectDayCard(day: string, done: number, me: { streak?: number; xp?: number } = {}, prayers = 0): ShareCard {
  const onlyPrayers = done === 0 && prayers > 0;
  return {
    sky: 'day', label: 'PERFECT DAY', value: '100', unit: '%',
    line: onlyPrayers ? `All ${prayers === 5 ? 'five' : prayers} prayers done. Alhamdulillah.` : `${done === 1 ? 'My action is' : `All ${done} actions`} done. Alhamdulillah.`,
    visual: { kind: 'ticks', count: onlyPrayers ? prayers : done },
    stats: stats(me.streak ? { value: n(me.streak), label: 'day streak' } : null, me.xp ? { value: n(me.xp), label: 'XP' } : null,
      { value: shortDay(day), label: dayMonth(day) }),
  };
}

/** Her last seven tracked days, oldest first, and the day the streak began. Days off don't break it or count. */
export function streakRun(days: CardDay[], streak: number): { since: string | null; week: WeekDay[]; perfect: number } {
  const newest = [...days].sort((a, b) => (a.day < b.day ? 1 : -1));
  const run: CardDay[] = [];
  for (const d of newest) {
    if (run.length === streak || d.status === 'missed') break;
    if (onTrack(d.status)) run.push(d);
  }
  return {
    since: run.length === streak ? run[run.length - 1]?.day ?? null : null,
    week: run.slice(0, 7).reverse().map((d) => ({ letter: shortDay(d.day)[0]!, day: 'on' as const })),
    perfect: run.filter((d) => d.status === 'perfect').length,
  };
}
export function streakCard(streak: number, days: CardDay[] = [], me: { xp?: number; best?: number } = {}): ShareCard {
  const run = streakRun(days, streak);
  return {
    sky: 'dusk', label: 'DAY STREAK', value: n(streak),
    line: run.since ? `On track every day since ${dayMonth(run.since)}.` : 'On track every day, in a row.',
    ...(run.week.length >= 7 ? { visual: { kind: 'week' as const, days: run.week } } : {}),
    stats: stats(run.since && run.perfect > 0 && { value: n(run.perfect), label: `perfect ${plural(run.perfect, 'day')}` },
      me.best && me.best > streak && { value: n(me.best), label: 'longest run' }, me.xp && { value: n(me.xp), label: 'XP' }),
  };
}

export function beltCard(belt: string, me: { xp?: number; daysWithWmt?: number } = {}): ShareCard {
  const reached = BELTS.findIndex((b) => b.name === belt);
  const next = BELTS[reached + 1];
  return {
    sky: 'sunrise', label: 'NEW BELT', title: belt, titleSize: 280, line: `I reached the ${belt} belt.`,
    visual: { kind: 'belts', reached },
    stats: stats(me.xp && { value: n(me.xp), label: 'XP' },
      next ? { value: n(next.xp), label: `XP for ${next.name}` } : { value: 'Highest', label: 'belt there is' },
      me.daysWithWmt && { value: n(me.daysWithWmt), label: `${plural(me.daysWithWmt, 'day')} with WMT` }),
  };
}

const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
/** The most days on track in a row. `days` are oldest first, with the days off left out: they don't break a run. */
export function longestRun(days: CardDay[]): number {
  let best = 0;
  let run = 0;
  for (const d of days) { run = onTrack(d.status) ? run + 1 : 0; best = Math.max(best, run); }
  return best;
}
/** G-13: a month, after its review. `days` are her results in it, for the dots: a day off has none. */
export function monthCard(month: string, r: { onTrack: number; counted: number; perfect: number; hit: number; goals: number }, days: CardDay[] = []): ShareCard {
  const counted = days.filter((d) => onTrack(d.status) || d.status === 'missed').sort((a, b) => (a.day < b.day ? -1 : 1));
  const known = counted.length > 0 && counted.length === r.counted;
  // When she was on track every day it's the big figure again.
  const run = known ? longestRun(counted) : 0;
  return {
    sky: 'day', label: new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${month.slice(0, 7)}-01T12:00:00Z`)).toUpperCase(),
    value: n(r.onTrack), unit: `/${n(r.counted)}`, line: `${plural(r.onTrack, 'day')} on track.`,
    ...(known ? { visual: { kind: 'dots' as const, on: counted.map((d) => onTrack(d.status)) } } : {}),
    stats: stats({ value: n(r.perfect), label: `perfect ${plural(r.perfect, 'day')}` }, r.goals > 0 && { value: `${r.hit} of ${r.goals}`, label: 'goals hit' },
      run > 0 && run < r.onTrack && { value: n(run), label: 'longest run' }),
  };
}

/** G-13: the year's Wrap. YEAR-WRAP (31 Dec): the days kept, with no "out of": it's what they did. */
export function wrappedCard(w: { year: number; onTrack: number; bestStreak: number; perfect: number; belt?: string }, days: CardDay[] = []): ShareCard {
  // Each month against their own strongest one, not against its days: other people see this card, and it says nothing of misses.
  const kept = Array.from({ length: 12 }, (_, i) => days.filter((d) => Number(d.day.slice(0, 4)) === w.year && Number(d.day.slice(5, 7)) === i + 1 && onTrack(d.status)).length);
  const months = kept.map((k, i) => ({ letter: 'JFMAMJJASOND'[i]!, pct: percent(k, Math.max(...kept)) }));
  return {
    sky: 'dusk', label: `MY ${w.year} WRAP`, value: n(w.onTrack), line: `${plural(w.onTrack, 'day')} on track.`,
    ...(months.some((m) => m.pct > 0) ? { visual: { kind: 'bars' as const, values: months } } : {}),
    stats: stats(w.bestStreak > 0 && { value: n(w.bestStreak), label: 'longest run' }, w.perfect > 0 && { value: n(w.perfect), label: `perfect ${plural(w.perfect, 'day')}` }, w.belt && { value: w.belt, label: 'belt' }),
  };
}

/** YEAR-WRAP: for someone who joined as the year was ending, with no days yet. */
export function startedCard(year: number): ShareCard {
  return { sky: 'dusk', label: `MY ${year} WRAP`, title: 'I started.', titleSize: 150, line: 'I didn’t wait for January.' };
}

export const PILLAR: Record<Pillar, { name: string; colour: string }> = {
  faith: { name: 'FAITH', colour: '#2fbf9f' },
  health: { name: 'HEALTH', colour: '#7fd17a' },
  learning: { name: 'LEARNING', colour: '#7fb2ee' },
  work: { name: 'WORK', colour: '#c49be0' },
};

/** Goals for the year, from Goal-Setting Night: up to five. */
export function yearGoalsCard(year: number, goals: { title: string; pillar: Pillar }[]): ShareCard {
  return { sky: 'sunrise', label: `MY ${year} GOALS`, title: 'Bismillah.', titleSize: 150, line: 'Hold me to it.', visual: { kind: 'goals', goals: goals.slice(0, 5) } };
}

export function inviteCard(code: string, me: { streak?: number; belt?: string; family?: string } = {}): ShareCard {
  return {
    sky: 'sunrise', label: 'JOIN ME ON WMT', title: 'Move with me.', titleSize: 138, sub: 'A faith-centred accountability community for Muslims.',
    visual: { kind: 'code', label: 'MY INVITE CODE', code },
    stats: stats(me.streak && { value: n(me.streak), label: 'day streak' }, me.belt && { value: me.belt, label: 'belt' }, me.family && { value: me.family, label: 'family' }),
  };
}

/** Shown only when she taps Share. `days` is how long it took, when her log has the whole of it. */
export function khatmCard(days?: number | null): ShareCard {
  return {
    sky: 'sunrise', worship: true, label: 'KHATM COMPLETE', arabic: 'ٱلْحَمْدُ لِلَّهِ', line: 'Alhamdulillah, I finished the Qur’an.',
    visual: { kind: 'progress', pct: 100 },
    stats: stats({ value: '604', label: 'pages' }, { value: '30', label: 'juz' }, days && { value: n(days), label: plural(days, 'day') }),
  };
}

export function goalAchievedCard(g: { title: string; pillar: Pillar; target: number; unit: string; month: string }, done: { hit: number; of: number }): ShareCard {
  const monthName = dateIn({ month: 'long' })(`${g.month.slice(0, 7)}-01`);
  return {
    sky: 'day', worship: g.pillar === 'faith', label: `GOAL ACHIEVED · ${PILLAR[g.pillar].name}`, value: n(g.target), unit: `/${n(g.target)}`,
    line: `${g.title.replace(/[.!?]+$/, '')}. Goal done for ${monthName}.`,
    visual: { kind: 'progress', pct: 100 },
    stats: stats({ value: '100%', label: 'of target' }, { value: dateIn({ month: 'short' })(`${g.month.slice(0, 7)}-01`), label: g.month.slice(0, 4) },
      done.of > 1 && { value: `${done.hit} of ${done.of}`, label: 'goals done' }),
  };
}

/** Last week, only at the target or above. First names only; nobody's own result is shown, so every ring is the same. */
export function familyWeekCard(f: { title: string; pct: number; target: number; people: number; names: string[] }): ShareCard {
  return {
    sky: 'day', label: `${f.title.toUpperCase()} · LAST WEEK`, value: n(f.pct), unit: '%',
    line: f.pct > f.target ? `Our family beat our ${f.target}% target.` : `Our family hit our ${f.target}% target.`,
    visual: { kind: 'people', names: f.names },
    stats: stats({ value: `${f.target}%`, label: 'target' }, { value: n(f.people), label: 'of us' }),
  };
}

/** "₦245k", "₦1.2m", "₦5,000": short enough to be the big figure, and never rounded up. */
export function shortNaira(kobo: number): string {
  const x = Math.floor(kobo / 100);
  const cut = (by: number, letter: string) => `₦${(Math.floor((x / by) * 10) / 10).toLocaleString('en-GB')}${letter}`;
  if (x >= 1_000_000) return cut(1_000_000, 'm');
  return x >= 10_000 ? cut(1000, 'k') : `₦${n(x)}`;
}
/** The whole community's total, never one member's. Where the money goes is Muheez's wording (#27). */
export function givingCard(g: { month: string; totalKobo: number }): ShareCard {
  const month = dateIn({ month: 'long' })(`${g.month.slice(0, 7)}-01`);
  return { sky: 'dusk', community: true, label: `GIVING · ${month.toUpperCase()}`, value: shortNaira(g.totalKobo), line: `given to charity by WMT members in ${month}.` };
}

export const MANIFESTO_LINES = [
  'We name the reason, then we move anyway.',
  'We measure what we did, not what we meant to do.',
  'When we miss, we own it. Not the excuse.',
  'We show each other mercy and still hold the standard.',
  'We choose progress over perfection.',
];
export function manifestoCard(): ShareCard {
  return { sky: 'dusk', community: true, label: 'THE WMT MANIFESTO', title: 'We move tomorrow, but we act today.', titleSize: 112, visual: { kind: 'lines', lines: MANIFESTO_LINES } };
}


/** Whether this device's share sheet takes pictures. Where it doesn't, as on most computers, the card is saved. */
export function canShareImages(): boolean {
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  return typeof nav.share === 'function' && Boolean(nav.canShare?.({ files: [new File([''], 'wmt-card.png', { type: 'image/png' })] }));
}

/**
 * Shares a PNG through the phone's share sheet when it can share images, else saves it. Nothing is
 * uploaded. Returns what happened; closing the sheet is 'cancelled'.
 */
export async function shareImage(blob: Blob, name: string, text: string): Promise<'shared' | 'saved' | 'cancelled'> {
  const file = new File([blob], name, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], text });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
      throw err;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'saved';
}
