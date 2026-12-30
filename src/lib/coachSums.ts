/**
 * GOAL-SIM 3: what the coach may be told of the simulator. Only the engine's own numbers, from the member's own rows
 * (goal_snapshots), as lines made here. The coach may explain them and never change one: `changesSums` refuses a reply that does.
 * No goal of prayer or money goes, nor anything about days that didn't count. (No app imports: the Worker is built from this too.)
 */
import { endWords, totalWords, type Snapshot } from './simulator/change';
import { unitKind } from './simulator/general';
import { isPrayerTitle } from './simulator/simulable';

export const MOST_SUMS = 6;
export const SUMS_LABEL = 'WMT\'s own sums, from the simulator. They are estimates. You may explain them. Never change, round, add up or add to them, and never promise them:';

const date = (day: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
const AMOUNTS_WE_NEVER_GIVE = /^(?:kgs?|kilos?|lbs?|pounds?|calories|kcal|₦|naira|n|ngn|\$|£|€)$/i;

/** One line for each goal they ticked that has a snapshot. `today` is the member's. */
export function sumLines(snapshots: readonly Snapshot[], goals: ReadonlyArray<{ id: string; title: string }>, today: string): string[] {
  return goals.flatMap(({ id, title }) => {
    const s = snapshots.find((x) => x.goal === id);
    const total = s ? s.recorded + s.projected : 0;
    if (!s || total < 1 || s.until <= today || isPrayerTitle(title) || unitKind(s.unit) === 'money' || AMOUNTS_WE_NEVER_GIVE.test(s.unit.trim())) return [];
    const kept = s.basis === 'own' ? 'At their own pace' : 'At their plan';
    return [`"${title.replace(/\s+/g, ' ').replace(/"/g, '\'').trim()}": about ${totalWords(total, s.unit, s.activity === 'general')} by ${endWords(s.until, today)}. ${kept}, worked out in your app on ${date(s.day)}.`];
  }).slice(0, MOST_SUMS);
}

const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
const WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100, thousand: 1000 };
/** Every "9 books" or "nine books": the number and the word after it, without its s. */
const pairs = (text: string): string[] => [...text.toLowerCase().matchAll(new RegExp(`(${NUMBER.source}|\\b(?:${Object.keys(WORDS).join('|')})\\b)\\s+([\\p{L}'’]+)`, 'giu'))]
  .map((m) => `${WORDS[m[1]!] ?? Number(m[1]!.replace(/,/g, ''))} ${m[2]!.replace(/s$/, '')}`);
/** A sum said as something sure, or as falling short. */
const SURE = /\b(?:you(?:['’]ll| will)|guarantee[ds]?|definitely|certainly|for sure|promise[ds]?)\b/i;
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
  return SURE.test(said) ? 'promise' : null;
}
