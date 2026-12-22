import { supabase } from './supabase';

/** JOIN-SWITCH: whether WMT 2027 takes sign-ups. Only WMT's owner may change it, and the database checks and logs it. */
const SEASON = '2027';
export const signUpsKey = ['sign-ups-open', SEASON] as const;

export async function fetchSignUpsOpen(): Promise<boolean> {
  const { data, error } = await supabase().rpc('season_open', { p_season: SEASON });
  if (error) throw error;
  return data === true;
}
export async function setSignUpsOpen(open: boolean): Promise<boolean> {
  const { data, error } = await supabase().rpc('set_season_open', { p_season: SEASON, p_open: open });
  if (error) throw error;
  return data === true;
}
export function signUpsMessage(error: unknown): string {
  const text = typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';
  if (text.includes('not_allowed')) return 'Only WMT’s owner can do this, after the second sign-in step. Nothing was changed.';
  if (text.includes('season_unavailable')) return 'WMT is paused, or another group already has this season open. Nothing was changed.';
  return 'That didn’t go through. Check your connection and try again.';
}
