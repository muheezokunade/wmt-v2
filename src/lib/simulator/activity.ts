/** GOAL-SIM 2: which activity an action is, from its words. Reading, memorising, revising, listening and understanding the
 * Qur'an are five different things (quran-assessment.md, section 6); everything else is 'general'. */
import type { SimActivity } from './projection';

const QURAN = /\b(?:al-)?qur.?.?an\b|\bmus-?haf\b|\bjuz\b|\bajza\b|\bkhatm(?:ah)?\b|\bsurah?s?\b|\bayahs?\b|\bayat\b|\btilawah?\b|\bhif[zd]h?\b/i;
/** In this order: "revise what you memorised" is revising. */
const DOING: ReadonlyArray<[SimActivity, RegExp]> = [
  ['quran-revising', /\brevis|\bmuraja|\bmurāja/i],
  ['quran-memorising', /\bmemori[sz]|\bhif[zd]h?\b|\bby heart\b/i],
  ['quran-listening', /\blisten|\bhear\b/i],
  ['quran-understanding', /\btafs[ie]{1,2}r|\bunderstand|\bmeanings?\b|\btranslation|\breflect|\btadabbur/i],
  ['quran-reading', /\bread|\brecit|\btilawah?|\bkhatm|\bpages?\b/i],
];

export function activityOf(action: { title: string }, goal: { title: string; target_unit: string }): SimActivity {
  if (!QURAN.test(`${action.title} ${goal.title} ${goal.target_unit}`)) return 'general';
  for (const words of [action.title, goal.title]) {
    const found = DOING.find(([, re]) => re.test(words));
    if (found) return found[0];
  }
  return 'quran-reading';
}

/** What each is, said beside its number, where the unit alone could be mistaken for another's. */
export const ACTIVITY_WORDS: Record<SimActivity, string> = {
  general: '',
  'quran-reading': 'Reading.',
  'quran-memorising': 'New memorisation, before revision.',
  'quran-revising': 'Revision.',
  'quran-listening': 'Listening.',
  'quran-understanding': 'Study.',
};

/** New memorisation ends with the Mushaf. The most there is in a unit, or undefined when the unit isn't a part of it. */
export function mushafMost(unit: string): number | undefined {
  const u = unit.trim().toLowerCase();
  if (/^pages?$/.test(u)) return 604;
  if (/^(ayahs?|ayat|verses?)$/.test(u)) return 6236;
  if (/^(juz|ajza)$/.test(u)) return 30;
  if (/^surahs?$/.test(u)) return 114;
  return undefined;
}
