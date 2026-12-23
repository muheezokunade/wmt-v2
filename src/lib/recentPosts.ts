import { useQuery } from '@tanstack/react-query';
import { communityRpc } from './community';

/** HIDE-ALL: what a member posted in the last 24 hours, and what was hidden together and still is (database: recent_posts). */
export type PostCount = { posts: number; comments: number };
export type RecentPosts = PostCount & { sets: Array<PostCount & { id: string; hidden_at: string }> };

export const recentPostsKey = (spaceId: string, userId: string) => ['recent-posts', spaceId, userId] as const;

export function useRecentPosts(spaceId: string, userId: string) {
  return useQuery({
    queryKey: recentPostsKey(spaceId, userId),
    queryFn: () => communityRpc<RecentPosts>('recent_posts', { p_space: spaceId, p_user: userId }),
  });
}
export const hideRecentPosts = (spaceId: string, userId: string) => communityRpc<void>('hide_recent_posts', { p_space: spaceId, p_user: userId });
export const showRecentPosts = (spaceId: string, userId: string, set: string) => communityRpc<void>('show_recent_posts', { p_space: spaceId, p_user: userId, p_set: set });

const some = (n: number, one: string) => (n === 0 ? null : `${n} ${one}${n === 1 ? '' : 's'}`);
/** "12 posts and 1 comment". */
export const countWords = ({ posts, comments }: PostCount) => [some(posts, 'post'), some(comments, 'comment')].filter(Boolean).join(' and ');
