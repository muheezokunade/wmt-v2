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
};
export function excusedMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error ?? '');
  const key = Object.keys(MESSAGES).find((k) => text.includes(k));
  return key ? MESSAGES[key]! : "That didn't save. Please try again.";
}

export async function startExcused(backOn: string): Promise<void> {
  const { error } = await supabase().rpc('start_excused', { p_back_on: backOn });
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
