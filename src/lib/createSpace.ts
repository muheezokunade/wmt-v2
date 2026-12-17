import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/**
 * MT-01: a member starts their own Space. The database makes the whole thing in one go (create_space), or nothing.
 * Behind the platform flag `create_space`, off.
 */
export type SpaceRules = {
  daily_standard_pct: number;
  lock_time: string;
  miss_reflection_note: boolean;
  miss_buddy_note: boolean;
  /** Null: no donation for a missed day. */
  miss_pledge_kobo: number | null;
  leave_credits_per_month: number;
};
export type NewSpace = { name: string; rules: SpaceRules; fee_kobo: number; trial_days: number; invite_uses: number };
export type MadeSpace = { space_id: string; slug: string; code: string; charging: 'off' | 'waiting' };

/** WMT's own rules, as a start (07 C1, C5, C6). */
export const STARTING_RULES: SpaceRules = {
  daily_standard_pct: 80, lock_time: '23:00', miss_reflection_note: true, miss_buddy_note: true, miss_pledge_kobo: null, leave_credits_per_month: 1,
};
export const STANDARDS = [60, 70, 80, 90, 100];
export const PLEDGES = [100_000, 200_000, 500_000];
export const TRIALS = [0, 7, 10, 14, 30];
export const LOCK_TIMES = [['21:00', '9pm'], ['22:00', '10pm'], ['23:00', '11pm'], ['00:00', 'Midnight']] as const;

export const createSpaceFlagKey = ['create-space-open'] as const;
/** Whether members can start Spaces at all. Asked once a visit. */
export function useCanCreateSpace(enabled: boolean) {
  return useQuery({
    queryKey: createSpaceFlagKey, enabled, staleTime: Infinity,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase().rpc('feature_enabled', { p_key: 'create_space', p_space: null });
      if (error) throw error;
      return data === true;
    },
  });
}

export async function createSpace(space: NewSpace): Promise<MadeSpace> {
  const { data, error } = await supabase().rpc('create_space', {
    p_name: space.name, p_rules: space.rules, p_fee_kobo: space.fee_kobo, p_trial_days: space.fee_kobo ? space.trial_days : 0, p_invite_uses: space.invite_uses,
  });
  if (error) throw error;
  return data as MadeSpace;
}

const MESSAGES: Record<string, string> = {
  feature_paused: 'New Spaces are closed at the moment. Nothing was made.',
  bad_name: 'The name has to be 3 to 60 letters.',
  name_taken: 'That name is too close to We Move Tomorrow’s. Try another.',
  bad_rules: 'One of the rules isn’t allowed. Go back and check them.',
  bad_price: 'The price has to be ₦100 or more.',
  too_many_spaces: 'You already run 3 Spaces, which is the most one person can have.',
};
export function createSpaceMessage(error: unknown): string {
  const text = typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';
  const key = Object.keys(MESSAGES).find((k) => text.includes(k));
  return key ? MESSAGES[key]! : 'We couldn’t make your Space. Check your connection and try again. Nothing was made.';
}

export const inviteUrl = (code: string) => `${window.location.origin}/invite/${code}`;
