import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/**
 * EXCUSED-2 (Muheez's decisions, #27, 20 Dec): a sister's excused days, kept on her account with the
 * day she expects to be back. Her "Excused-days actions" are set aside on those days (the server's
 * day engine skips them); the five built-in prayers show as "Remember Allaah".
 */
export type ExcusedState = { ends_on: string } | null;

export const EXCUSED_DEFAULT_DAYS = 7;
export const EXCUSED_MAX_DAYS = 15;
/** The old per-phone switch (Dec-38). Moved to the account on her first open, then removed. */
export const LEGACY_EXCUSED_KEY = 'wmt.excused-days';

export const EXCUSED_HELP =
  "On your excused days, this action is set aside: it won't count for or against your day, and a MUST won't be a MUST. Use it for actions you don't do on those days, like a prayer you set yourself or reading from the Mushaf.";

/** "2027-03-10" plus n days. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The back date's bounds and default, from her day: tomorrow to 15 days ahead, 7 by default. */
export function backDateRange(today: string) {
  return { min: addDays(today, 1), max: addDays(today, EXCUSED_MAX_DAYS), initial: addDays(today, EXCUSED_DEFAULT_DAYS) };
}

/** "Sat 27 Dec". */
export function shortDay(day: string): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(`${day}T00:00:00Z`));
}

const MESSAGES: Record<string, string> = {
  sisters_only: 'Excused days are for sisters.',
  bad_back_date: `Choose a day from tomorrow to ${EXCUSED_MAX_DAYS} days ahead.`,
  already_excused: 'Your excused days are already on.',
  not_excused: 'Your excused days have already ended.',
  not_reopenable: 'These days can no longer be put back.',
  no_longer_choice: 'The longer choice isn’t available now.',
};
/** `lastDay`: the latest day the calendar offered, for "Choose a day up to …" (LONGER-EXCUSED). */
export function excusedMessage(error: unknown, lastDay?: string): string {
  const text = error instanceof Error ? error.message : String(error ?? '');
  const key = Object.keys(MESSAGES).find((k) => text.includes(k));
  if (key === 'bad_back_date' && lastDay) return `Choose a day up to ${shortDay(lastDay)}.`;
  return key ? MESSAGES[key]! : "That didn't save. Please try again.";
}

/**
 * LONGER-EXCUSED (Reviewer, #830 27 Dec c665): what her own excused-days row needs. `longest` is the longer choice's most
 * days, or null when Muheez hasn't set one (then there's no longer choice and no number anywhere). `current` is a period
 * running today, with the latest day it can be extended to; `reopen`, a period that ran out in the last 7 days and can be
 * put back once. Only she gets any of it.
 */
export type ExcusedOptions = {
  longest: number | null;
  current: { starts_on: string; ends_on: string; long: boolean; latest: string } | null;
  /** latest can be today or earlier: then only the longer choice (from starts_on) can still put them back. */
  reopen: { ended_on: string; latest: string; starts_on?: string; long?: boolean } | null;
} | null;
export const excusedOptionsKey = (userId: string | null) => ['excused-options', userId ?? 'none'] as const;
/** Null on a database without it (before 20270222998900): the row is then exactly as before. */
export function useExcusedOptions(userId: string | null, on = true) {
  return useQuery({
    queryKey: excusedOptionsKey(userId),
    enabled: Boolean(userId) && on,
    queryFn: async (): Promise<ExcusedOptions> => {
      const { data, error } = await supabase().rpc('my_excused_options');
      if (error) return null;
      return (data as ExcusedOptions) ?? null;
    },
  });
}

/** `long`: the longer choice (only when `longest` is set). */
export async function startExcused(backOn: string, long = false): Promise<void> {
  const { error } = await supabase().rpc('start_excused', long ? { p_back_on: backOn, p_long: true } : { p_back_on: backOn });
  if (error) throw new Error(error.message);
}

/** LONGER-EXCUSED: a later day she expects to be back, while they run; from the short choice, the longer one too. */
export async function extendExcused(backOn: string, long = false): Promise<void> {
  const { error } = await supabase().rpc('extend_excused', long ? { p_back_on: backOn, p_long: true } : { p_back_on: backOn });
  if (error) throw new Error(error.message);
}

/** LONGER-EXCUSED: they ran out and she hadn't finished: once, the end put back over the days since. */
export async function reopenExcused(backOn: string, long = false): Promise<void> {
  const { error } = await supabase().rpc('reopen_excused', long ? { p_back_on: backOn, p_long: true } : { p_back_on: backOn });
  if (error) throw new Error(error.message);
}

/** LONGER-EXCUSED: "They've finished": the put-back box closes for good. */
export async function declineReopenExcused(): Promise<void> {
  const { error } = await supabase().rpc('decline_reopen_excused');
  if (error) throw new Error(error.message);
}

export async function endExcused(): Promise<void> {
  const { error } = await supabase().rpc('end_excused');
  if (error) throw new Error(error.message);
}

/** Whether the old per-phone switch was on. */
export function readLegacyExcused(): boolean {
  try {
    return window.localStorage.getItem(LEGACY_EXCUSED_KEY) === '1';
  } catch {
    return false;
  }
}
export function clearLegacyExcused(): void {
  try {
    window.localStorage.removeItem(LEGACY_EXCUSED_KEY);
  } catch {
    // Storage blocked: nothing to move.
  }
}
