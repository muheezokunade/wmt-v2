import { useQuery } from '@tanstack/react-query';
import { PRAYERS_COMPULSORY } from './prayersApart';
import { isSupabaseConfigured, supabase } from './supabase';

/**
 * PRAYERS-APART (20270222997500): the five prayers stand apart from a start date, space_settings.prayers_apart_from.
 * The server decides each day (my_day.prayers, missed_day_page.prayers); this is only what the screens need to word it:
 * the prayers' names, and the date itself for the few lines that go by a day's date (the prayer MUST switch, Slept off,
 * the grace page). With no date set, nothing here changes a screen.
 */
export const PRAYER_KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
export type PrayerName = (typeof PRAYER_KEYS)[number];
export const isPrayerKey = (key: string | null | undefined): key is PrayerName => PRAYER_KEYS.includes(key as PrayerName);

const isFridayOn = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay() === 5;

/** "Asr"; on a Friday "Jumu'ah (or Dhuhr)", as the last call says it. */
export function prayerName(key: string, day: string): string {
  if (key === 'dhuhr' && isFridayOn(day)) return 'Jumu’ah (or Dhuhr)';
  return key.charAt(0).toUpperCase() + key.slice(1);
}

/** "Asr wasn’t", "Asr and Isha weren’t", "Fajr, Asr and Isha weren’t". */
export function prayersLeftWords(keys: readonly string[], day: string): string {
  const names = [...keys].sort((a, b) => PRAYER_KEYS.indexOf(a as PrayerName) - PRAYER_KEYS.indexOf(b as PrayerName)).map((k) => prayerName(k, day));
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? '';
  return `${list} ${names.length > 1 ? 'weren’t' : 'wasn’t'}`;
}

/** Whether the rule applies to a day, by that day's date. */
export const apartOn = (from: string | null | undefined, day: string): boolean => Boolean(from && day >= from);

/** SOLAH-WORDS (Muheez, 2 January): what ticking a prayer is for, while leaving one doesn't make the day missed. */
export const PRAYERS_FOR_YOU = 'Tick each prayer after you pray it. Ticking is there for you: it isn’t part of your 80%, and leaving one unticked doesn’t make the day missed.';
/** "Every prayer is a must from 1 January." before the date, "Every prayer is a must." from it, while they're compulsory. */
export function everyPrayerLine(from: string, today: string, compulsory: boolean): string {
  if (!compulsory) return PRAYERS_FOR_YOU;
  if (today >= from) return 'Every prayer is a must.';
  const on = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${from}T12:00:00Z`));
  return `Every prayer is a must from ${on}.`;
}

/**
 * SAYS-OTHERWISE 8 (Reviewer, #830 27 Dec 21:28): from the start date nobody else is told that a prayer is still open, so
 * a family member at the standard has "reached 80%", never "on track", until the day closes.
 */
export const reachedWord = (standard = 80) => `reached ${standard}%`;
export function familyCountWords(n: number, total: number, standard: number | undefined, apart: boolean): string {
  return apart ? `${n} of ${total} ${n === 1 ? 'has' : 'have'} ${reachedWord(standard)}` : `${n} of ${total} on track`;
}

/** SAYS-OTHERWISE 3: "5 prayers and 3 actions", "5 prayers", "1 prayer and 1 action"; with no prayers, "3 actions" as before. */
export function prayersAndActions(prayers: number, actions: number): string {
  if (prayers === 0) return `${actions} ${actions === 1 ? 'action' : 'actions'}`;
  const p = `${prayers} ${prayers === 1 ? 'prayer' : 'prayers'}`;
  return actions > 0 ? `${p} and ${actions} ${actions === 1 ? 'action' : 'actions'}` : p;
}

/** SAYS-OTHERWISE, the How-to page from the start date: the videos were made before the prayers stood apart. */
export function howToApartLine(from: string, compulsory: boolean): string {
  const on = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${from}T12:00:00Z`));
  return compulsory ? `Since ${on}, your five prayers stand on their own: tick all five, and your 80% is your own actions. These videos were made before that.`
    : `Since ${on}, your five prayers stand on their own: tick each one after you pray it. Your 80% is your own actions, and leaving a prayer unticked doesn’t make the day missed. These videos were made before that.`;
}

export const prayersApartKey = (spaceId: string) => ['prayers-apart-from', spaceId] as const;

/** The Space's start date, or null (none set, or a database without the update: then nothing changes). */
export function usePrayersApartFrom(spaceId: string) {
  return useQuery({
    queryKey: prayersApartKey(spaceId),
    staleTime: 10 * 60_000,
    enabled: isSupabaseConfigured && /^[0-9a-f-]{36}$/i.test(spaceId),
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase().from('space_settings').select('prayers_apart_from').eq('space_id', spaceId).maybeSingle();
      if (error) return null;
      return (data as { prayers_apart_from: string | null } | null)?.prayers_apart_from ?? null;
    },
  });
}

/** SOLAH-WORDS: whether a prayer left unticked makes the day missed (space_settings.prayers_compulsory). Until it's read, or if it
 *  can't be, the public pages' own answer. */
export function usePrayersCompulsory(spaceId: string): boolean {
  return useQuery({
    queryKey: ['prayers-compulsory', spaceId],
    staleTime: 10 * 60_000,
    enabled: isSupabaseConfigured && /^[0-9a-f-]{36}$/i.test(spaceId),
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase().from('space_settings').select('prayers_compulsory').eq('space_id', spaceId).maybeSingle();
      return error ? PRAYERS_COMPULSORY : ((data as { prayers_compulsory: boolean | null } | null)?.prayers_compulsory ?? PRAYERS_COMPULSORY);
    },
  }).data ?? PRAYERS_COMPULSORY;
}

/**
 * FAMILY-FIRST-TICK (Reviewer, #830 29 Dec 19:42): from the prayers' start date a family member's % is their own actions only,
 * and a prayer may be ticked, so 0% or no % reads "no actions ticked yet", never "no ticks yet". Nothing says whether a prayer was.
 */
export const NO_ACTIONS_YET = 'no actions ticked yet';
