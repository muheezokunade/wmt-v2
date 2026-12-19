import type { QueryClient } from '@tanstack/react-query';
import { adminFriendsKey, myFriendsKey, type AdminFriends, type MyFriends } from '../../lib/friends';

/**
 * INVITE-1: made-up invites for /dev/you/invite and /dev/you/invites-admin. Sample names only.
 * ?zero: no friends yet; ?off: the Space has invites off; ?nocode: her code isn't made yet (the page would make it).
 */
export function seedInvites(qc: QueryClient, spaceId: string, userId: string, params: URLSearchParams) {
  const mine: MyFriends = {
    on: !params.has('off'),
    code: params.has('nocode') ? null : 'K7MQ2RXA',
    reward: 50,
    friends: params.has('zero') ? [] : [
      { first_name: 'Sample Amina', status: 'paid', joined_at: '2026-12-02T09:00:00Z', rewarded_at: '2026-12-12T10:00:00Z' },
      { first_name: 'Sample Tunde', status: 'joined', joined_at: '2026-12-15T09:00:00Z', rewarded_at: null },
      { first_name: 'Sample Kemi', status: 'refunded', joined_at: '2026-11-20T09:00:00Z', rewarded_at: '2026-11-30T10:00:00Z' },
    ],
  };
  qc.setQueryData(myFriendsKey(spaceId, userId), mine);
  const admin: AdminFriends = {
    reward: 50,
    invites: params.has('zero') ? [] : [
      { id: 'i1', inviter: 'Sample Muheez', friend: 'Sample Amina', status: 'paid', joined_at: '2026-12-02T09:00:00Z', rewarded_at: '2026-12-12T10:00:00Z', refunded_at: null, coins: 50 },
      { id: 'i2', inviter: 'Sample Muheez', friend: 'Sample Tunde', status: 'joined', joined_at: '2026-12-15T09:00:00Z', rewarded_at: null, refunded_at: null, coins: 0 },
      { id: 'i3', inviter: 'Sample Sana', friend: 'Sample Kemi', status: 'refunded', joined_at: '2026-11-20T09:00:00Z', rewarded_at: '2026-11-30T10:00:00Z', refunded_at: '2026-12-01T10:00:00Z', coins: 0 },
    ],
    registrations: params.has('zero') ? [] : [
      { first_name: 'Sample Bola', season: '2027', created_at: '2026-12-18T09:00:00Z', inviter: 'Sample Muheez' },
    ],
  };
  qc.setQueryData(adminFriendsKey(spaceId), admin);
}
