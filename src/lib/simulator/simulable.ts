/**
 * GOAL-SIM: what may be simulated, and what may be saved back. The five prayers are never simulated (Reviewer #830 c790,
 * rule 1): not the built-in actions, and not an action that is one of them, by its title (isPrayerTitle).
 */

/** An action as the simulator sees it. `builtin` is the built-in prayer's name, when it is one. */
export type SimAction = { title: string; builtin?: string | null };

/**
 * GOAL-SIM (Claude 4's read, 2; Reviewer 13:44 and 14:18): an action of the member's own that is one of the five prayers,
 * however it's worded, so a prayer never looks like an amount to raise or lower. When in doubt it's a prayer: a missing
 * simulator line costs nothing.
 *   * A prayer's name (with the coach's Yoruba and Hausa spellings, workers/coach/src/check.ts on #1035), unless it only says
 *     when something else is done ("Read 2 pages after Fajr"). "at" and "by" don't excuse a title that begins with pray.
 *   * A name straight after Al-, Surah, Surat or Suratul is the surah ("Read Surah Al-Asr"); "Salatul Asr" is the prayer.
 *   * Salah, solah, salat, salawat, namaz, "prayer" or "pray", unless a voluntary prayer is named (tahajjud, witr, duha,
 *     sunnah…) or the word only says when ("Dhikr after salah", "Read 1 page after every salah").
 * Accents and curly quotes are taken off first, as the coach does. The coach's rule is narrower on purpose, so it isn't
 * shared: a test checks that every title the coach catches is caught here too.
 */
const NAME = "(?:fajr|fajar|subhi?|subuh|asuba|dhuhr|dhur|duhr|zuhri?|zuhur|dhuhur|thuhr|zohr|zohar|azahar|asri?|asar|la'?asar|maghrib|maghreb|magh?riba?|magariba|isha'?[ai]?|ishai|esha|jumu'?ah|jum'?ah|jumm?ah|juma)";
const PRAYER_NAME = new RegExp(`\\b${NAME}\\b`, 'g');
const PRAYER_WORD = /\b(?:salahs?|salaat|salats?|salawat|salawaat|solah|solat|swalat|sallah|salla[rh]?|namaz|namaaz|prayers?|pray(?:s|ing|ed)?|irun|kirun)\b/g;
const VOLUNTARY = /\b(?:tahajjud|qiyam|qiyaam|qiyamul|witr|wit[ir]|duha|dhuha|sunnah|sunna|sunan|nafl|nafila|nawafil|voluntary|optional|taraweeh|tarawih|istikhara|istikhaarah|istikharah|ishraq|awwabin|rawatib|tahiyyat|janazah?|eid)\b/;
const FARD = /\b(?:fard|fardh|obligatory|compulsory)\b/;
// Reviewer 14:53: "after every salah", "before each prayer", "after every fard salah" only say when.
const WHEN = /\b(?:after|before|following|until|till|between|near|around|from|since|close to)\s+(?:(?:every|each|all|the|my|your|any|five|5|daily|fard|fardh|obligatory)\s+)*$/;
const AT_BY = /\b(?:at|by)\s+(?:the\s+)?$/;
const SURAH = /(?:\bal-?\s*'?|\bsurah\s+|\bsurat\s+|\bsuratul\s+|\bsurat[- ]ul\s+)$/;
const plainText = (title: string) => title.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘`ʿʾ]/g, "'").replace(/\s+/g, ' ').trim();

export function isPrayerTitle(title: string): boolean {
  const text = plainText(title);
  if (VOLUNTARY.test(text) && !FARD.test(text)) return false;
  const praying = /^(?:pray|salah|salat|solah|perform|observe|offer)\b/.test(text);
  // "Five times", as the coach reads it: the whole title, with or without a word for doing it.
  if (/^(?:(?:pray|ki ?run|ki irun|yi salla[rh]?|yi|perform|observe|offer|say|do|keep|keep up|complete|tick|don't miss|do not miss|never miss) )?(?:(?:all|the|my) )*(?:five|5) times\b/.test(text)) return true;
  for (const m of text.matchAll(PRAYER_WORD)) {
    if (!WHEN.test(text.slice(0, m.index))) return true;
  }
  for (const m of text.matchAll(PRAYER_NAME)) {
    const before = text.slice(0, m.index);
    if (SURAH.test(before)) continue;
    if (WHEN.test(before)) continue;
    // "between Maghrib and Isha": the second name only says when, as the first does.
    if (/\band\s+$/.test(before) && /\bbetween\b/.test(before)) continue;
    if (AT_BY.test(before) && !praying) continue;
    return true;
  }
  return false;
}

export function simulable(action: SimAction, isPrayer: (title: string) => boolean = isPrayerTitle): boolean {
  return !action.builtin && !isPrayer(action.title);
}

/** An action's amount is saved as a whole number from 1 to 1,000,000 (`tasks.amount`; AMOUNT_TOP in goals.ts, kept the same by a test). */
export const AMOUNT_MIN = 1;
export const AMOUNT_MAX = 1_000_000;

/**
 * The nearest amount that can be saved, for "Apply to my goal". `exact` is false when it had to change (a half, or more
 * than 1,000,000), so the screen can say so plainly.
 */
export function savableAmount(amount: number): { amount: number; exact: boolean } {
  const near = Math.min(AMOUNT_MAX, Math.max(AMOUNT_MIN, Math.round(Number.isFinite(amount) ? amount : AMOUNT_MIN)));
  return { amount: near, exact: near === amount };
}

/**
 * What "Apply to my goal" leads to (Reviewer #830 01:02, point 1). A new goal or a new action saves as it does now.
 * Changing an action that's already running is a save only while the goal can be changed (the month-end window);
 * otherwise it's a request to an admin, and the simulator says so before they tap. The simulator itself writes nothing.
 */
export function applyLeadsTo(change: { existingAction: boolean; canChangeGoal: boolean }): 'save' | 'request' {
  return change.existingAction && !change.canChangeGoal ? 'request' : 'save';
}
