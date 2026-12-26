import { useQuery } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from './supabase';

/**
 * SALAH-ALERTS (Muheez's decisions on #830; Reviewer, 25 Dec 19:26 and 20:26): an alert at each salah, sent by the notify
 * Worker from times worked out on our side (20270222990000_salah_alerts.sql). On for whoever gets notifications, off in
 * one tap: the member's own notification_settings row, topic 'salah' (a missing row means on). Everything waits behind
 * the platform flag `salah_alerts` until Muheez turns it on.
 */
export const SALAH_TOPIC = 'salah';

export const salahFlagKey = (spaceId: string) => ['feature', 'salah_alerts', spaceId] as const;

/** Whether salah alerts are on for this Space (the flag). Off, the card and the switch don't show. */
export function useSalahAlertsFlag(spaceId: string | null | undefined) {
  return useQuery({
    queryKey: salahFlagKey(spaceId ?? 'none'),
    enabled: Boolean(spaceId) && isSupabaseConfigured,
    staleTime: 10 * 60 * 1000,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase().rpc('feature_enabled', { p_key: 'salah_alerts', p_space: spaceId });
      if (error) throw error;
      return data === true;
    },
  });
}

/** This phone's notifications, as the card needs them. */
export type PushNow = 'on' | 'off' | 'blocked' | 'other';
export function pushNow(state: string | null | undefined): PushNow {
  return state === 'on' || state === 'off' || state === 'blocked' ? state : 'other';
}

const LINE = 'wmt.salah-alerts-line.v1';

/**
 * "Salah alerts are on" shows on the first day only (Reviewer, 25 Dec 19:26): the day it was first shown is kept on this
 * phone, and on any later day it isn't shown again.
 */
export function firstDayLine(today: string, storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()): boolean {
  if (!storage) return true;
  try {
    const first = storage.getItem(LINE);
    if (!first) {
      storage.setItem(LINE, today);
      return true;
    }
    return first === today;
  } catch {
    return true;
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

