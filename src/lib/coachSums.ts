/**
 * GOAL-SIM 3: what the coach may be told of the simulator. Only the engine's own numbers, from the member's own rows
 * (goal_snapshots), as lines made here. The coach may explain them and never change one: `changesSums` refuses a reply that does.
 * No goal of prayer or money goes, nor anything about days that didn't count. (No app imports: the Worker is built from this too.)
 */
import { cleaned, distressed } from './coachText';
import { endWords, totalWords, type Snapshot } from './simulator/change';
import { unitKind } from './simulator/general';
import { isPrayerTitle } from './simulator/simulable';

/** The words they agree to, with private.coach_settings.sums_version. */
export const SUMS_VERSION = '2026-12-30';
export const MOST_SUMS = 6;
export const SUMS_LABEL = 'WMT\'s own sums, from the simulator. They are estimates:';

const date = (day: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
const AMOUNTS_WE_NEVER_GIVE = /^(?:kgs?|kilos?|lbs?|pounds?|calories|kcal|₦|naira|n|ngn|\$|£|€)$/i;

/** What the lines are made of: a snapshot without the pace, as the database answers (my_coach_sums). */
export type Sum = Pick<Snapshot, 'goal' | 'day' | 'until' | 'recorded' | 'projected' | 'activity' | 'unit' | 'basis'>;
export type Sums = { today: string; sums: Array<Sum & { title: string }> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The database's answer, read once for the app and the Worker. Anything we don't know is left out. */
export function readSums(raw: unknown): Sums {
  const answer = (raw ?? {}) as { today?: unknown; rows?: unknown };
  const sums = (Array.isArray(answer.rows) ? answer.rows : []).flatMap((one) => {
    const r = (one ?? {}) as Record<string, unknown>;
    const [recorded, projected] = [Number(r.recorded), Number(r.projected)];
    const words = [r.goal, r.title, r.day, r.until, r.unit, r.activity].every((v) => typeof v === 'string');
    if (!words || !DAY.test(r.day as string) || !DAY.test(r.until as string) || !Number.isFinite(recorded) || !Number.isFinite(projected) || (r.basis !== 'own' && r.basis !== 'plan')) return [];
    return [{ goal: r.goal as string, title: r.title as string, day: r.day as string, until: r.until as string, recorded, projected, unit: r.unit as string, activity: r.activity as string, basis: r.basis as 'own' | 'plan' }];
  });
  return { today: typeof answer.today === 'string' && DAY.test(answer.today) ? answer.today : '9999-12-31', sums };
}

/** One line for each goal that has a sum. `today` is the member's. The app shows the first MOST_SUMS of the goals they ticked. */
export function sumLines(sums: readonly Sum[], goals: ReadonlyArray<{ id: string; title: string }>, today: string): string[] {
  return goals.flatMap(({ id, title: named }) => {
    const s = sums.find((x) => x.goal === id);
    const total = s ? s.recorded + s.projected : 0;
    const title = named.normalize('NFC').replace(/\s+/g, ' ').replace(/"/g, '\'').trim();
    if (!s || total < 1 || s.until <= today || isPrayerTitle(title) || unitKind(s.unit) === 'money' || AMOUNTS_WE_NEVER_GIVE.test(s.unit.trim())) return [];
    // As for past goals: anything private in the member's own words, or a sign of distress, gives no line at all.
    if (!title || cleaned(`${title}, ${s.unit}`).text !== `${title}, ${s.unit}` || distressed(title)) return [];
    const kept = s.basis === 'own' ? 'At the pace so far' : 'At the planned pace';
    return [`"${title}": about ${totalWords(total, s.unit, s.activity === 'general')} by ${endWords(s.until, today)}. ${kept}, worked out in your app on ${date(s.day)}.`];
  });
}

/** What the coach may be told: the lines of the goals they ticked. */
export const linesOf = ({ today, sums }: Sums, ticked: readonly string[]): string[] =>
  sumLines(sums, sums.filter((s) => ticked.includes(s.goal)).map((s) => ({ id: s.goal, title: s.title })), today);

const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
const WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100, thousand: 1000 };
/** Every "9 books" or "nine books": the number and the word after it, without its s. */
const pairs = (text: string): string[] => [...text.toLowerCase().matchAll(new RegExp(`(${NUMBER.source}|\\b(?:${Object.keys(WORDS).join('|')})\\b)\\s+([\\p{L}'’]+)`, 'giu'))]
  .map((m) => `${WORDS[m[1]!] ?? Number(m[1]!.replace(/,/g, ''))} ${m[2]!.replace(/s$/, '')}`);
/** A sum said as something sure, or as falling short. */
const SURE = /\b(?:you(?:['’]ll| will)|guarantee[ds]?|definitely|certainly|for sure|promise[ds]?)\b/i;
const THERE = /\b(?:reach|finish|get there|complete|achieve|by the end|by then|end up|on course)\b/i;
const SHORT = /\b(?:behind|fall(?:ing)? short|fell short|off track|catch up|not enough|too (?:slow|little))\b/i;

/**
 * Why a reply can't be shown beside sums, or null when it can. A number of the sums' own units must be exactly one of the sums,
 * or one the member typed: "10 books" when the sum said 9 is refused, and so is 9 of another goal's unit.
 */
export function changesSums(said: string, lines: readonly string[], typed: string): 'sum' | 'promise' | 'behind' | null {
  if (!lines.length) return null;
  const allowed = new Set([...lines.flatMap(pairs), ...pairs(typed)]);
  const units = new Set(lines.flatMap(pairs).map((p) => p.split(' ')[1]!));
  if (pairs(said).some((p) => units.has(p.split(' ')[1]!) && !allowed.has(p))) return 'sum';
  if (SHORT.test(said)) return 'behind';
  // "You'll see it on Today" promises nothing. Beside a number, or getting somewhere, it does.
  return said.split(/(?<=[.!?])\s+/).some((one) => SURE.test(one) && (pairs(one).length > 0 || THERE.test(one))) ? 'promise' : null;
}
