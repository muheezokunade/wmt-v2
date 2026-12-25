import { supabase } from './supabase';
import type { Anchor } from './goals';

/**
 * PLACE-ACTIONS (Reviewer, 19 Dec): "When do you usually do this?". The time of day of one of her own actions,
 * set from Today or the goal page. It only orders Today (and times reminders), so it applies from today and never
 * changes what counts (database: set_action_time). No guessing from names: she picks, and "Any time" is a choice.
 */

/** The quick choices, in the day's order (the card's chips); the sheet adds "At a time". */
export const TIME_CHIPS: Array<{ id: Exclude<Anchor, 'at_time'>; label: string }> = [
  { id: 'after_fajr', label: 'After Fajr' },
  { id: 'morning', label: 'Morning' },
  { id: 'after_zuhr', label: 'After Dhuhr' },
  { id: 'after_asr', label: 'After Asr' },
  { id: 'after_maghrib', label: 'After Maghrib' },
  { id: 'after_isha', label: 'After Isha' },
  { id: 'evening', label: 'Evening' },
  { id: 'any_time', label: 'Any time' },
];

export class ActionTimeError extends Error {}

export async function setActionTime(taskId: string, anchor: Anchor, atTime: string | null = null): Promise<void> {
  if (anchor === 'at_time' && !atTime) throw new ActionTimeError('Pick a time.');
  const { error } = await supabase().rpc('set_action_time', {
    p_task: taskId,
    p_anchor: anchor,
    p_at_time: anchor === 'at_time' ? atTime : null,
  });
  if (error) throw new ActionTimeError(error.code === 'P0002' ? 'This action has changed. Pull to refresh.' : "Couldn't save. Try again.");
}

/** The "Place your actions" card: for 3 or more any-time actions; gone once saved, or after a second "Not now". */
export const PLACE_MIN = 3;
type PlaceState = { saved?: boolean; dismissed?: number; day?: string };
const placeKey = (userId: string) => `wmt.place-actions.${userId}`;

export function readPlaceState(userId: string): PlaceState {
  try {
    return (JSON.parse(window.localStorage.getItem(placeKey(userId)) ?? 'null') as PlaceState | null) ?? {};
  } catch {
    return {};
  }
}
function writePlaceState(userId: string, state: PlaceState) {
  try {
    window.localStorage.setItem(placeKey(userId), JSON.stringify(state));
  } catch {
    // Storage blocked: it lasts until the page reloads.
  }
}

export function showPlaceCard(state: PlaceState, day: string, anyTimeCount: number): boolean {
  return anyTimeCount >= PLACE_MIN && !state.saved && (state.dismissed ?? 0) < 2 && state.day !== day;
}

/** "Not now": hidden for the rest of today; the second time, for good. */
export function dismissPlaceCard(userId: string, day: string): PlaceState {
  const before = readPlaceState(userId);
  const next = { ...before, dismissed: (before.dismissed ?? 0) + 1, day };
  writePlaceState(userId, next);
  return next;
}

export function savePlaceCard(userId: string): PlaceState {
  const next = { ...readPlaceState(userId), saved: true };
  writePlaceState(userId, next);
  return next;
}

/**
 * EXCUSED-ANYTIME (Reviewer, #830 25 Dec 18:57): a sister sets "Skip on excused days" on one of her own actions at any
 * time, from today. Days already closed never change, and nobody else can tell (database: set_action_excused).
 */
export async function setActionExcused(taskId: string, on: boolean): Promise<'today' | 'tomorrow'> {
  const { data, error } = await supabase().rpc('set_action_excused', { p_task: taskId, p_on: on });
  if (error) {
    throw new ActionTimeError(error.message?.includes('excused_ends_today')
      ? 'This action ends today, and today has closed, so there is no day left to change.'
      : error.code === 'P0002' ? 'This action has changed. Pull to refresh.' : "Couldn't save. Try again.");
  }
  // It returns the first day it counts: tomorrow once today has closed (after the lock, before midnight).
  const today = new Date().toLocaleDateString('en-CA');
  return typeof data === 'string' && data > today ? 'tomorrow' : 'today';
}
