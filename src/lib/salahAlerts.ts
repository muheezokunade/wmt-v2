import { useQuery } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from './supabase';

/**
 * SALAH-ALERTS (Muheez's decisions on #830; Reviewer, 25 Dec 19:26 and 20:26): an alert at each salah, sent by the notify
 * Worker from times worked out on our side (20270222997800_salah_alerts.sql). On for whoever gets notifications, off in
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
