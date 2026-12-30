/**
 * GOAL-SIM 3: the share card. They choose every line of it. Faith, money and health are listed but start unticked, whatever
 * area they were put under, and prayers aren't listed at all. It never says how often they keep a goal, or anything about reward.
 */
import type { ShareCard } from '../shareCard';
import { aboutPrayer } from '../shareCards';
import { endWords, totalWords } from './change';
import { unitKind } from './general';
import { totalOf, type Projection } from './projection';
import { wholeDate } from './words';

/** One line they can put on a card. */
export type Shareable = { key: string; title: string; words: string; ticked: boolean; until: string };

/** As many as fit on a card without shrinking the words. */
export const MOST_ON_CARD = 5;

const FAITH = /islam|muslim|allaa?h|\bdeen\b|dhikr|zikr|adhkar|azkar|\bdu'?a|salawat|sadaqah?|zaka[ht]|\bfast(?:s|ed|ing)?\b|sawm|ramadh?an|masjid|mosque|sunnah?|seerah|hadi+th|aqeedah|arabic|umrah|\bhajj|istighf[ae]+r|charity/i;
const MONEY = /money|₦|naira|\bsav(?:e|es|ed|ing|ings)\b|\bdebts?\b|\bloans?\b|invest|budget|salary|income|\bowe|\bpay(?:s|ing|ment|ments)?\b|\bbank|\brent\b|\bbills?\b/i;
const HEALTH = /health|weigh|\bkgs?\b|calorie|\bdiet|medic|\bpills?\b|\bdrugs?\b|doctor|hospital|therap|sleep|smok|vap(?:e|ing)|alcohol|drink|blood|sugar|pressure|diabet|pregnan|fertil|period|anxi|depress|gym|work ?outs?|walk|\bruns?\b|running|exercis|steps/i;

const QURAN = /qur.?an|mushaf|\bjuz|ajza|khatm|\bsura[ht]?s?\b|\bayah?s?\b|\bayat\b|hifz|hizb|tajwee?d|tafs[ei]+r/i;

const titleOf = (p: Projection) => p.goal?.title ?? 'My Qur’an reading';
const wordsOf = (p: Projection) => [titleOf(p), p.unit, ...p.counts.map((c) => c.title)].join(' ');
/** Anything of faith, whatever area it was put under. The page tracker is the Qur'an's. */
const faith = (p: Projection) => !p.goal || p.activity !== 'general' || p.goal.pillar === 'faith' || QURAN.test(wordsOf(p)) || FAITH.test(wordsOf(p));

/** Whether a line starts unticked. When in doubt it does: a tick costs them one tap. */
export function sensitive(p: Projection): boolean {
  return faith(p) || p.goal?.pillar === 'health' || unitKind(p.unit) === 'money' || MONEY.test(wordsOf(p)) || HEALTH.test(wordsOf(p));
}

/** "Walk after Asr" only says when; "Pray after Fajr" is still a prayer once that's taken off. */
const WHEN = /\b(?:after|before|between|around)\s+(?:(?:every|each|my|the|all)\s+)*[\p{L}'’]+(?:\s+and\s+[\p{L}'’]+)?/giu;
const prayer = (p: Projection) => [titleOf(p), p.unit, ...p.counts.map((c) => c.title)].some((title) => aboutPrayer({ title: title.replace(WHEN, ' ') }));

/** What they can put on a card. `worshipHidden`: they asked not to be offered worship cards, so nothing of faith is listed. */
export function shareables(lines: readonly Projection[], worshipHidden: boolean): Shareable[] {
  return lines.filter((p) => totalOf(p) >= 1 && p.projected > 0 && !prayer(p) && !(worshipHidden && faith(p))).map((p) => ({
    key: p.key,
    title: titleOf(p),
    words: `about ${totalWords(totalOf(p), p.unit, p.activity === 'general' && !QURAN.test(wordsOf(p)))}`,
    ticked: !sensitive(p),
    until: p.date,
  }));
}

/** The card, with only the lines they ticked. Null when there are none. */
export function futureCard(chosen: readonly Shareable[], today: string): ShareCard | null {
  const lines = chosen.slice(0, MOST_ON_CARD);
  if (!lines.length) return null;
  return {
    sky: 'sunrise', label: 'IF I KEEP GOING', title: `By ${lines[0]!.until.endsWith('-12-31') ? endWords(lines[0]!.until, today) : wholeDate(lines[0]!.until)}`, titleSize: 104,
    visual: { kind: 'lines', lines: lines.map((l) => `${l.title}: ${l.words}`) },
  };
}
