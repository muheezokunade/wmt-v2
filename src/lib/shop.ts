import { useQuery } from '@tanstack/react-query';
import { loadPeople } from './people';
import { supabase } from './supabase';
import { BELTS } from './beltDefinitions';
import { TOO_LONG } from './longWords';

/**
 * G-05: the coin shop. Members spend coins they've earned; the owner and admins manage the rewards and answer
 * each request. Every rule is checked again in the database (redeem_reward); this only says why a button is off.
 * The whole thing is behind the platform flag `coin_shop`, off until Muheez opens it.
 */
export type RedemptionStatus = 'requested' | 'approved' | 'handed_over' | 'declined' | 'cancelled';
export type Reward = { id: string; name: string; description: string; coins: number; min_rank: number; stock: number; options: string[]; physical: boolean };
export type Redemption = {
  id: string; reward_name: string; coins: number; option: string | null; delivery: string | null; status: RedemptionStatus; note: string | null; requested_at: string;
};
export type OpenShop = {
  open: true; coins: number; rank: number; overdue: boolean; used_this_month: boolean; next_month: string; rewards: Reward[]; mine: Redemption[];
};
export type Shop = OpenShop | { open: false };

export const shopKey = (spaceId: string, userId: string) => ['coin-shop', spaceId, userId] as const;

export function useShop(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: shopKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: async (): Promise<Shop> => {
      const { data, error } = await supabase().rpc('coin_shop', { p_space: spaceId });
      if (error) throw error;
      return data as Shop;
    },
  });
}

export const count = (n: number) => n.toLocaleString('en-GB');
export const coinsText = (n: number) => `${count(n)} ${n === 1 ? 'coin' : 'coins'}`;

/**
 * SHOW-REWARDS: how coins are earned, as the day engine pays them (close_day: 1 for a met day, 3 for a perfect
 * one; 1 to her buddy when she has a perfect day). coinRules.test.ts reads the newest migrations to keep these true.
 */
export const COIN_RULES: ReadonlyArray<{ what: string; coins: number }> = [
  { what: 'A day on track', coins: 1 },
  { what: 'A perfect day', coins: 3 },
  { what: 'Your buddy has a perfect day', coins: 1 },
];

/** N-84: where the group has invites on, a friend's first payment pays her (private.friend_reward(), 50). */
export const INVITE_RULE = { what: 'A friend you invite joins and pays', coins: 50 } as const;
export const beltName = (rank: number) => BELTS[rank]?.name ?? 'White';

/** Why she can't have this one now, in her words; null when she can. The database's order, so both say the same. */
export function outOfReach(shop: OpenShop, reward: Reward): string | null {
  if (reward.stock < 1) return 'Sold out';
  if (reward.min_rank > shop.rank) return `Needs the ${beltName(reward.min_rank)} belt`;
  if (shop.coins < reward.coins) return `${coinsText(reward.coins - shop.coins)} to go`;
  // Said once at the top of the screen, not on every reward.
  if (shop.overdue || shop.used_this_month) return 'Not now';
  return null;
}

async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw error;
  return data as T;
}

export const redeem = (reward: Reward, option: string | null, delivery: string | null) =>
  call<string>('redeem_reward', { p_reward: reward.id, p_coins: reward.coins, p_option: option, p_delivery: delivery });
export const cancelRedemption = (id: string) => call<void>('cancel_redemption', { p_redemption: id });

// The owner and admins ------------------------------------------------------------------------------------------

export type AdminReward = Reward & { shown: boolean };
export type AdminRedemption = Redemption & { user_id: string; first_name: string | null };
export type AdminShop = { open: boolean; rewards: AdminReward[]; requests: AdminRedemption[] };

export const adminShopKey = (spaceId: string) => ['admin-shop', spaceId] as const;
export const shopFlagKey = (spaceId: string) => ['coin-shop-flag', spaceId] as const;

/** Whether the team has opened the coin shop: the admin page and its links show only then. */
export function useShopFlag(spaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: shopFlagKey(spaceId), enabled, staleTime: 5 * 60_000,
    queryFn: async (): Promise<boolean> => (await call<boolean>('feature_enabled', { p_key: 'coin_shop', p_space: spaceId })) === true,
  });
}

/** Waiting and approved requests, then the last 50 that are over; every reward, cheapest first. */
export function useAdminShop(spaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: adminShopKey(spaceId), enabled, refetchInterval: 60_000,
    queryFn: async (): Promise<Omit<AdminShop, 'open'>> => {
      const db = supabase();
      const columns = 'id, reward_name, coins, option, delivery, status, note, requested_at, user_id';
      const [rewards, live, over] = await Promise.all([
        db.from('shop_rewards').select('id, name, description, coins, min_rank, stock, options, physical, shown').eq('space_id', spaceId).order('coins').order('name'),
        db.from('shop_redemptions').select(columns).eq('space_id', spaceId).in('status', ['requested', 'approved']).order('requested_at'),
        db.from('shop_redemptions').select(columns).eq('space_id', spaceId).in('status', ['handed_over', 'declined', 'cancelled']).order('requested_at', { ascending: false }).limit(50),
      ]);
      const failed = rewards.error ?? live.error ?? over.error;
      if (failed) throw failed;
      const rows = [...(live.data ?? []), ...(over.data ?? [])] as unknown as Array<Redemption & { user_id: string }>;
      const people = await loadPeople(rows.map((r) => r.user_id));
      return { rewards: (rewards.data ?? []) as AdminReward[], requests: rows.map((r) => ({ ...r, first_name: people.get(r.user_id)?.first_name ?? null })) };
    },
  });
}

export const decideRedemption = (id: string, action: 'approve' | 'decline' | 'handed_over', note = '') =>
  call<RedemptionStatus>('decide_redemption', { p_redemption: id, p_action: action, p_note: note.trim() || null });

/** `was` is the reward as the form opened it (null for a new one): a save over stock that has moved since is refused. */
export const saveReward = (spaceId: string, was: AdminReward | null, next: Omit<AdminReward, 'id'>) =>
  call<string>('save_shop_reward', {
    p_space: spaceId, p_id: was?.id ?? null, p_name: next.name, p_description: next.description, p_coins: next.coins, p_min_rank: next.min_rank,
    p_stock: next.stock, p_stock_was: was?.stock ?? null, p_options: next.options, p_physical: next.physical, p_shown: next.shown,
  });

const MESSAGES: Record<string, string> = {
  feature_paused: 'The shop is closed at the moment. Nothing was taken.',
  price_changed: 'The price changed while you were looking. Check the new one and try again.',
  sold_out: 'The last one has just gone. Your coins are still yours.',
  option_required: 'Choose one first.',
  delivery_required: 'Say how we can get it to you.',
  delivery_too_long: 'Keep it under 300 characters.',
  belt_needed: 'You need a higher belt for this one.',
  something_overdue: 'Something you owe is overdue. Do that first, then come back.',
  one_a_month: 'You’ve already redeemed a reward this month.',
  not_enough_coins: 'You don’t have enough coins for this one yet.',
  already_answered: 'This has already been answered.',
  not_approved: 'Approve it first.',
  your_own: 'Someone else has to answer your own request.',
  note_required: 'Say why, so they know.',
  note_too_long: TOO_LONG,
  stock_changed: 'Someone redeemed one while this was open. Close it and open it again to see what’s left.',
  option_too_long: 'Keep each choice under 30 characters.',
  not_found: 'That isn’t in the shop any more.',
  not_allowed: 'Only the owner and admins can do this.',
};

export function shopMessage(error: unknown): string {
  const text = typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : String(error ?? '');
  const key = Object.keys(MESSAGES).find((k) => text.includes(k));
  return key ? MESSAGES[key]! : 'That didn’t go through. Check your connection and try again.';
}
