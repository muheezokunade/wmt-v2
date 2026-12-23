import { useQuery } from '@tanstack/react-query';
import { communityRpc } from './community';

/** HIDE-ALL: what a member posted in the last 24 hours, and what was hidden together and still is (database: recent_posts). */
export type RecentPosts = { total: number; sets: Array<{ id: string; hidden_at: string; total: number }> };

export const recentPostsKey = (spaceId: string, userId: string) => ['recent-posts', spaceId, userId] as const;

export function useRecentPosts(spaceId: string, userId: string) {
  return useQuery({
    queryKey: recentPostsKey(spaceId, userId),
    queryFn: () => communityRpc<RecentPosts>('recent_posts', { p_space: spaceId, p_user: userId }),
  });
}
export const hideRecentPosts = (spaceId: string, userId: string) => communityRpc<void>('hide_recent_posts', { p_space: spaceId, p_user: userId });
export const showRecentPosts = (spaceId: string, userId: string, set: string) => communityRpc<void>('show_recent_posts', { p_space: spaceId, p_user: userId, p_set: set });

/** One number for both: how many of each could point to who wrote an anonymous post. */
export const countWords = (total: number) => (total === 1 ? '1 post or comment' : `${total} posts and comments`);
