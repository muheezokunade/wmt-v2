import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/**
 * INVITE-1: Invite a friend. Her link is /join/2027?friend=CODE. The app keeps a code it lands with for 30 days
 * (localStorage survives the Google redirect and an email-code sign-in in another tab) and passes it to join_space at
 * her first join. The database decides everything else: who counts as the inviter, and the coins, which come from the
 * payments path when the friend's first membership payment succeeds.
 */

export { FRIEND_CODE, clearFriendCode, keepFriendCode, normalizeFriendCode, readFriendCode } from './friendCode';

/** Her link to share. */
export const friendLink = (code: string, origin = window.location.origin) => `${origin}/join/2027?friend=${code}`;

export type FriendStatus = 'joined' | 'paid' | 'refunded';
export type MyFriends = {
  on: boolean;
  code: string | null;
  reward: number;
  friends: Array<{ first_name: string; status: FriendStatus; joined_at: string; rewarded_at: string | null }>;
};

export const myFriendsKey = (spaceId: string, userId: string) => ['my-friends', spaceId, userId] as const;

export function useMyFriends(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: myFriendsKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase().rpc('my_friend_invites', { p_space: spaceId });
      if (error) throw new Error(error.message);
      return data as MyFriends;
    },
  });
}

/** Makes her code on first ask; the same one after that. */
export async function makeFriendCode(spaceId: string): Promise<string> {
  const { data, error } = await supabase().rpc('my_friend_link', { p_space: spaceId });
  if (error) throw new Error(error.message);
  return data as string;
}

export type AdminFriends = {
  reward: number;
  invites: Array<{ id: string; inviter: string; friend: string; status: FriendStatus; joined_at: string; rewarded_at: string | null;
    refunded_at: string | null; coins: number }>;
  registrations: Array<{ first_name: string; season: string; created_at: string; inviter: string }>;
};

export const adminFriendsKey = (spaceId: string) => ['admin-friends', spaceId] as const;

export function useAdminFriends(spaceId: string, enabled = true) {
  return useQuery({
    queryKey: adminFriendsKey(spaceId),
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase().rpc('admin_friend_invites', { p_space: spaceId });
      if (error) throw new Error(error.message);
      return data as AdminFriends;
    },
  });
}

export const FRIEND_STATUS: Record<FriendStatus, string> = {
  joined: 'Joined, in their trial',
  paid: 'Paid',
  refunded: 'Refunded',
};
