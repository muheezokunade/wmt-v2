import { useQuery } from '@tanstack/react-query';
import type { MySpace, SpaceStatus } from './spaces';
import { supabase } from './supabase';

/** MT-05: the platform console (/admin/platform), for WMT's owner. Behind the flag `platform_console`, off; the database checks who asks. */
export type PlatformSpace = {
  id: string; name: string; slug: string; status: SpaceStatus; created_at: string; paused_at: string | null; is_wmt: boolean;
  owner: { first_name: string | null; email: string } | null;
  members: number; active_week: number; paying: number;
  /** Here before it had a price, and still choosing; and how long that lasts. */
  deciding: number; notice_days: number | null;
  charging: 'allowed' | 'waiting' | 'off'; fee_kobo: number | null; asked_fee_kobo: number | null; asked_trial_days: number | null;
  /** The Space's plan with the platform (MT-04), once that's in. */
  plan: string | null;
  last: { action: string; reason: string; at: string } | null;
};

/** N-129: a stored plan code in words: "exempt" is "No charge (WMT’s own)", "starter · trialing" is "Starter plan, on trial". */
const PLAN_STATE: Record<string, string> = { trialing: 'on trial', active: 'paid up', past_due: 'payment late', canceled: 'cancelled', cancelled: 'cancelled' };
export function planWords(plan: string): string {
  const [name = '', state] = plan.split('·').map((x) => x.trim());
  if (name === 'exempt') return 'No charge (WMT’s own)';
  const named = `${name.charAt(0).toUpperCase()}${name.slice(1).replace(/_/g, ' ')} plan`;
  return state ? `${named}, ${PLAN_STATE[state] ?? state.replace(/_/g, ' ')}` : named;
}
export const platformKey
 = ['platform-spaces'] as const;
export const platformFlagKey = ['platform-console-open'] as const;
export const runsWmt = (space: Pick<MySpace, 'slug' | 'role'>) => space.slug === 'wmt' && space.role === 'owner';

export function usePlatformConsoleOpen(space: Pick<MySpace, 'slug' | 'role'>) {
  return useQuery({
    queryKey: platformFlagKey, enabled: runsWmt(space), staleTime: Infinity,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase().rpc('feature_enabled', { p_key: 'platform_console', p_space: null });
      if (error) throw error;
      return data === true;
    },
  });
}
async function call(name: string, args?: Record<string, unknown>): Promise<PlatformSpace[]> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw error;
  return data as PlatformSpace[];
}
export const usePlatformSpaces = (enabled: boolean) => useQuery({ queryKey: platformKey, enabled, queryFn: () => call('platform_spaces') });

/** Why WMT paused a Space. The database tells its owner only. */
export function useWhyPaused(space: string, isOwner: boolean) {
  return useQuery({
    queryKey: ['why-paused', space], enabled: isOwner,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase().rpc('why_paused', { p_space: space });
      if (error) throw error;
      return data as string | null;
    },
  });
}

export type PlatformAction = 'pause' | 'open' | 'allow' | 'refuse';
export function act(action: PlatformAction, space: string, reason: string): Promise<PlatformSpace[]> {
  const args = { p_space: space, p_reason: reason.trim() };
  if (action === 'pause') return call('platform_pause_space', args);
  if (action === 'open') return call('platform_open_space', args);
  return call('platform_charging', { ...args, p_allow: action === 'allow' });
}

const MESSAGES: Record<string, string> = {
  feature_paused: 'The console is switched off. Nothing was changed.',
  not_allowed: 'Only WMT’s owner can do this, after the second sign-in step. Nothing was changed.',
  reason_needed: 'Add a reason of 3 to 300 letters.',
  not_open: 'It’s already paused.',
  not_paused: 'It’s already open.',
  nothing_asked: 'This has already been answered.',
  has_paying_members: 'Members have paid there, so its price can’t be taken away. Pause the group instead.',
};
export function platformMessage(error: unknown): string {
  const text = typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';
  const key = Object.keys(MESSAGES).find((k) => text.includes(k));
  return key ? MESSAGES[key]! : 'That didn’t go through. Check your connection and try again.';
}
