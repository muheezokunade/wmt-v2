import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from './auth';
import { supabase } from './supabase';
import type { PostKind } from '../components/ui';

/** HIDE: what an owner, admin or moderator can take down, and what they do with it (moderate_message). */
export type HideWhat = 'post' | 'comment' | 'family';
export type HideDo = 'hide' | 'show' | 'keep';

export type CommunityAttachment = 'community_voice_note' | 'post_image';
export type CommunityKind = PostKind | 'announcement';
export type CommunityPost = {
  id: string;
  kind: CommunityKind;
  author: string | null;
  body: string;
  anonymous: boolean;
  repost?: boolean;
  attachment?: CommunityAttachment | null;
  /** Dec-54: how many photos the post has (0 to 4). */
  images?: number;
  family: boolean;
  created_at: string;
  me: boolean;
  followed: boolean;
  reaction_count: number;
  reacted: boolean;
  reply_count: number;
  /** HIDE: only whoever wrote it still gets a hidden post. */
  hidden?: boolean;
  can_hide?: boolean;
  /** RANTS-PAGE: shares that went through, once per member. Missing before its update. */
  share_count?: number;
  /** RANTS-PAGE: each photo's size at upload, for its frame before it loads. Missing for older photos (they use 4:5). */
  image_sizes?: Array<{ w: number; h: number }>;
};
export type CommunityReply = {
  id: string;
  parent_id: string | null;
  /** No name or words: hidden, and kept in place because someone replied to it. */
  author: string | null;
  body: string | null;
  hidden?: boolean;
  me?: boolean;
  /** RANTS-PAGE: when it was sent, its likes, and whether the reader liked it. Missing before its update. */
  created_at?: string;
  like_count?: number;
  liked?: boolean;
};
export type CommunityFeed = {
  posts: CommunityPost[];
  more: boolean;
  can_moderate: boolean;
  prompt: string;
};
export type PostDetail = { post: CommunityPost; replies: CommunityReply[] };
export type ReviewPost = {
  /** A message in a family's private chat, or a post. */
  what?: 'post' | 'family';
  family?: string | null;
  voice?: string | null;
  seconds?: number | null;
  id: string;
  body: string;
  author: string;
  author_id?: string;
  anonymous: boolean;
  reasons: string[];
  /** When it was last reported. */
  newest?: string;
  attachment?: CommunityAttachment | null;
  images?: number;
};
export type HiddenMessage = { what: HideWhat; id: string; body: string; /** Null when it was posted anonymously. */ author: string | null; anonymous: boolean; family: string | null; hidden_at: string; can_show: boolean };
export type CommunityWrite = (
  action: string,
  args: Record<string, unknown>,
) => Promise<void>;

/** Keep the server-selected prompt through route changes in the same browser tab. */
export function communitySession() {
  const newSession = crypto.randomUUID();
  const key = 'wmt.community-session';
  try {
    const current = window.sessionStorage.getItem(key);
    if (current) return current;
    window.sessionStorage.setItem(key, newSession);
  } catch {
    // A tab with storage disabled still gets a prompt.
  }
  return newSession;
}

/** HOURLY-LIMIT: 20 posts, 60 comments and 60 family messages in an hour for each member (database: private.hourly_limit). */
export const TOO_MANY = 'That’s a lot in one hour. Try again a little later.';
export const tooMany = (error: unknown) => error instanceof Error && error.message === 'too_many';

export async function communityRpc<T>(
  name: string,
  args: Record<string, unknown>,
) {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export function useFeed(
  space: string,
  kind: string,
  page: number,
  session: string,
  enabled: boolean,
) {
  const user = useAuth().user?.id;
  return useQuery({
    queryKey: ['community', space, user, kind, page, session],
    enabled: !!user && enabled,
    queryFn: () =>
      communityRpc<CommunityFeed>('community_feed', {
        p_space: space,
        p_kind: kind,
        p_page: page,
        p_session: session,
      }),
  });
}
export function useCommunityWrite(): CommunityWrite {
  const client = useQueryClient();
  return async (action, args) => {
    await communityRpc(action, args);
    await client.invalidateQueries({ queryKey: ['community'] });
    if (action === 'moderate_message') void client.invalidateQueries({ queryKey: ['admin-counts'] });
    // DELETE-MY-POST: the notifications that opened it are gone too.
    if (action === 'delete_my_community_post') void client.invalidateQueries({ queryKey: ['inbox'] });
    if (action === 'react_community_post')
      void client.invalidateQueries({ queryKey: ['my-day'] });
  };
}

/** Re-encode even small photos so the posted image does not include camera/location metadata. */
export async function encodePostPhoto(file: File): Promise<Blob> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('unsupported_photo');
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('photo_unavailable');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const photo = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    if (!photo) throw new Error('photo_unavailable');
    return photo;
  } finally {
    bitmap.close();
  }
}
