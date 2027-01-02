import texts from './adhkaarTexts.json';
import { adhkaarOwnerOnly } from './adhkaarOpen';
import { dayKey } from './dayKey';

/**
 * ADHKAAR (Muheez, 30 Dec 2026): the morning and evening adhkaar, after Salah and everyday du'as, under Grow. Everything is
 * on this phone: the texts come with the app and the place is kept here, so it all works with no connection. Private: it
 * earns nothing, costs nothing, and nobody else can see it. The texts are copied by scripts/adhkaar/copy.mjs, never typed.
 */
export type AdhkaarSet = 'morning' | 'evening' | 'salah' | 'everyday';
export type Dhikr = {
  id: string; title: string; times: number; note: string; source: string;
  /** True only once a person of knowledge has checked it. */
  checked: boolean;
  arabic?: string; latin?: string; meaning?: string;
  /**
   * The ayat it is, or has inside it. Their text comes from our own Qur'an source (adhkaarAyat.ts), never from here: with no
   * `arabic` it's those ayat from start to end; with one, a marker says which words of them stand there.
   */
  ayat?: string[];
};

export const SET_NAME: Record<AdhkaarSet, string> = {
  morning: 'Morning adhkaar', evening: 'Evening adhkaar', salah: 'After Salah', everyday: 'Everyday du’as',
};
export const isSet = (value: unknown): value is AdhkaarSet => typeof value === 'string' && Object.hasOwn(SET_NAME, value);

/** On the live app a member sees only what has been checked; the owner, while it's theirs alone, sees everything. Previews and staging show everything, so it can be checked. */
export const shown = (entries: Dhikr[], live = import.meta.env.VITE_WMT_BUILD === 'production' && !adhkaarOwnerOnly) => (live ? entries.filter((entry) => entry.checked) : entries);
export const entriesOf = (set: AdhkaarSet, live?: boolean): Dhikr[] => shown((texts.sets.find((item) => item.id === set)?.entries ?? []) as Dhikr[], live);

/** A source as members read it. The collection writes "HR. Muslim No. 2691" ("HR." is Indonesian for "narrated by"); "QS." is the ayah itself. "No." stays after a volume and page ("1/413 No. 653"), where it's needed. */
export const shownSource = (source: string) => (source.startsWith('QS.') ? '' : source.replace(/^HR\.? /, '').replace(/(\d )?\bNo\. (?=\d)/g, (all, page: string | undefined) => (page ? all : '')).replace(/([a-z]): (?=\d)/g, '$1 '));

const HOUR = 3_600_000;
/** The day turns at 03:00, so evening adhkaar finished after midnight still belong to that evening. */
export const adhkaarDay = (now: Date) => dayKey(now.getTime() - 3 * HOUR);
/** Which set Grow opens on: the morning's until 15:00, then the evening's, by this phone's clock. */
export function setForNow(now: Date): 'morning' | 'evening' {
  const hour = now.getHours();
  return hour >= 3 && hour < 15 ? 'morning' : 'evening';
}

/**
 * How far a set has got: the entry it's at, how many times each was said, and when it was last touched. `done`: every one was
 * said that day, and it stays so while they're said again, which counts on its own.
 */
export type Place = { day: string; at: string | null; counts: Record<string, number>; touched: number; done?: true };
type Kept = Partial<Record<AdhkaarSet, Place>> & { counter?: number };
const keyFor = (user: string) => `wmt.adhkaar.${user}`;
/** Where the phone won't keep it (private browsing), it's kept for this visit. */
let memory: { user: string; kept: Kept } | undefined;

function read(user: string): Kept {
  if (memory?.user === user) return memory.kept;
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(keyFor(user)) ?? '{}');
    return value && typeof value === 'object' ? value as Kept : {};
  } catch { return {}; }
}

const fresh = (now: Date): Place => ({ day: adhkaarDay(now), at: null, counts: {}, touched: now.getTime() });
export const saidOf = (entry: Dhikr, place: Place) => Math.min(place.counts[entry.id] ?? 0, entry.times);
export const isSaid = (entry: Dhikr, place: Place) => saidOf(entry, place) >= entry.times;
export const saidCount = (entries: Dhikr[], place: Place) => entries.filter((entry) => isSaid(entry, place)).length;
export const isDone = (entries: Dhikr[], place: Place) => entries.length > 0 && saidCount(entries, place) === entries.length;

/** Said to the end today, whether or not they're being said again. */
export const doneToday = (entries: Dhikr[], place: Place) => entries.length > 0 && (place.done === true || isDone(entries, place));

/**
 * Today's place in a set. After Salah is for one Salah: it starts again once it's done, or an hour after it was left. `ended`:
 * as it stood at its end, for the screen that says so.
 */
export function placeIn(user: string, set: AdhkaarSet, now: Date, ended = false): Place {
  const place = read(user)[set];
  if (!place || place.day !== adhkaarDay(now) || typeof place.counts !== 'object' || !place.counts) return fresh(now);
  if (set === 'salah' && (now.getTime() - place.touched > HOUR || (!ended && isDone(entriesOf('salah'), place)))) return fresh(now);
  return place;
}

export const keepPlace = (user: string, set: AdhkaarSet, place: Place) => keep(user, { [set]: place });
/** The plain counter's number: theirs until they start again, whatever the day. */
export function counterAt(user: string): number {
  const count = read(user).counter;
  return Number.isInteger(count) && count! > 0 ? count! : 0;
}
export const keepCounter = (user: string, counter: number) => keep(user, { counter });
function keep(user: string, more: Kept) {
  const kept = { ...read(user), ...more };
  try {
    window.localStorage.setItem(keyFor(user), JSON.stringify(kept));
    memory = undefined;
  } catch { memory = { user, kept }; }
}

/** The entry to open on: where they were, or the first one not said yet. */
export function startAt(entries: Dhikr[], place: Place): number {
  const at = entries.findIndex((entry) => entry.id === place.at);
  if (at >= 0 && !isSaid(entries[at]!, place)) return at;
  return Math.max(0, entries.findIndex((entry) => !isSaid(entry, place)));
}
