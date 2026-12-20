import type { CommunityPost } from './community';

/** RANT-LINKEDIN: the card's extra lines (migration 20270221840000). Older servers leave them out. */
export type FeedPost = CommunityPost & {
  family_name?: string | null;
  belt?: string | null;
  saved?: boolean;
  newest_reply?: { author: string; body: string } | null;
};

/** How long ago, short ("1h"); older than a day, the date. */
export function postedAt(iso: string, now = Date.now()) {
  const at = new Date(iso);
  const minutes = Math.max(0, Math.floor((now - at.getTime()) / 60_000));
  const hours = Math.floor(minutes / 60);
  if (minutes < 1) return 'now';
  if (hours < 1) return `${minutes}m`;
  if (hours < 24) return `${hours}h`;
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(at);
}

const BELT_NAMES: Record<string, string> = {
  white: 'White belt', yellow: 'Yellow belt', green: 'Green belt', blue: 'Blue belt', brown: 'Brown belt', black: 'Black belt',
};

/** "<belt> · <family> · <time>". An anonymous post shows its time only: a family is small enough to give the author away. */
export function postMeta(post: FeedPost, now = Date.now()) {
  const named = Boolean(post.author) && !post.anonymous;
  return [
    post.repost && 'Reposted',
    post.family && 'Family only',
    named && post.belt && BELT_NAMES[post.belt],
    named && post.family_name,
    postedAt(post.created_at, now),
  ].filter(Boolean).join(' · ');
}

