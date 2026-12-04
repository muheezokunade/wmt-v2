import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from './auth';
import { supabase } from './supabase';
import type { PostKind } from '../components/ui';

export type CommunityAttachment = 'post_voice_note' | 'post_image';
export type CommunityKind = PostKind | 'announcement';
export type CommunityPost = {
  id: string;
  kind: CommunityKind;
  author: string | null;
  body: string;
  anonymous: boolean;
  repost?: boolean;
  attachment?: CommunityAttachment | null;
  family: boolean;
  created_at: string;
  me: boolean;
  followed: boolean;
  reaction_count: number;
  reacted: boolean;
  reply_count: number;
};
export type CommunityReply = {
  id: string;
  parent_id: string | null;
  author: string;
  body: string;
};
export type CommunityFeed = {
  posts: CommunityPost[];
  more: boolean;
  can_moderate: boolean;
  prompt: string;
};
export type PostDetail = { post: CommunityPost; replies: CommunityReply[] };
export type ReviewPost = {
  id: string;
  body: string;
  author: string;
  anonymous: boolean;
  reasons: string[];
  attachment?: CommunityAttachment | null;
};
export type CommunityWrite = (
  action: string,
  args: Record<string, unknown>,
) => Promise<void>;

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
    if (action === 'react_community_post')
      void client.invalidateQueries({ queryKey: ['my-day'] });
  };
}
