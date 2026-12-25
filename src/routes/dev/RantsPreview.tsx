import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { CommunityReply, CommunityWrite } from '../../lib/community';
import type { FeedPost } from '../../lib/postMeta';
import { CommunityHead } from '../community/CommunityHead';
import { DetailView } from '../feed/Pages';
import { RantsView } from '../feed/Rants';
import { drawPhoto } from './PhotoRantsPreview';

/** RANTS-PAGE, made-up people and words only. */
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const rant = (id: string, extra: Partial<FeedPost>): FeedPost => ({
  id, kind: 'rant', author: null, anonymous: true, family: false, created_at: ago(52), body: '', me: false, followed: false,
  reaction_count: 0, reacted: false, reply_count: 0, share_count: 0, ...extra,
});
const RANTS: FeedPost[] = [
  rant('r1', { body: 'I missed Asr at work today because a meeting ran over. How do you make time for salah on a busy day?', reaction_count: 18, reacted: true, reply_count: 4, share_count: 2, created_at: ago(52) }),
  rant('r2', { author: 'Yusuf', anonymous: false, body: 'Third night of waking up for Tahajjud and I keep falling asleep after two rakat. Any tips?', attachment: 'post_image', images: 1, image_sizes: [{ w: 1200, h: 700 }], reaction_count: 6, reply_count: 1, created_at: ago(180) }),
  rant('r3', { body: 'Family keeps asking why I stopped going out on Fridays. I just want to keep my evenings for Qur’an.', created_at: ago(60 * 26) }),
  rant('r4', { body: 'Tall photo, held at 4:5 before it loads.', attachment: 'post_image', images: 2, image_sizes: [{ w: 600, h: 1300 }, { w: 800, h: 1000 }], reaction_count: 1, created_at: ago(60 * 24 * 4) }),
];
const REPLIES: CommunityReply[] = [
  { id: 'c1', author: 'Halimah', body: 'Block the time in your calendar like a meeting. Nobody argues with a meeting.', created_at: ago(40), like_count: 5, liked: true } as CommunityReply,
  { id: 'c2', author: 'Anonymous', body: 'JazakAllahu khayran, I’ll try that tomorrow.', parent_id: 'c1', created_at: ago(30), like_count: 0 } as CommunityReply,
  { id: 'c3', author: 'Aisha', body: 'Keep a small prayer mat in your bag. It made a difference for me.', created_at: ago(2), like_count: 1, me: true } as CommunityReply,
  { id: 'c4', author: 'Bilal', body: 'Same thing happened to me last week.', created_at: ago(60 * 24 * 2), like_count: 0 } as CommunityReply,
];

/** /dev/community/rants (the Rants tab) and /dev/community/rant (a rant's own page). ?empty for no rants. */
export function RantsPreview({ screen }: { screen: 'rants' | 'rant' }) {
  const navigate = useNavigate();
  const params = new URLSearchParams(window.location.search);
  const [posts, setPosts] = useState(params.has('empty') ? [] : RANTS);
  const [replies, setReplies] = useState(REPLIES);
  // Each sample photo is drawn in the size its post says it has.
  const load = (post: string, n: number) => drawPhoto(post, n, RANTS.find((p) => p.id === post)?.image_sizes?.[n]);
  const write: CommunityWrite = async (action, args) => {
    if (action === 'react_community_post')
      setPosts((all) => all.map((p) => p.id !== args.p_post ? p : { ...p, reacted: Boolean(args.p_on), reaction_count: p.reaction_count + (args.p_on ? 1 : -1) }));
    if (action === 'like_community_reply')
      setReplies((all) => all.map((r) => r.id !== args.p_reply ? r : { ...r, liked: Boolean(args.p_like), like_count: (r.like_count ?? 0) + (args.p_like ? 1 : -1) }));
  };
  if (screen === 'rant') return <DetailView base="/dev/community/rants" write={write} initials="A" loadMedia={load} detail={{ post: posts[0] ?? RANTS[0]!, replies }} />;
  return (
    <CommunityHead tab="rants" onTab={(id) => navigate(id === 'rants' ? '/dev/community/rants' : id === 'feed' ? '/dev/community' : `/dev/${id === 'voices' ? 'community/voices' : id}`)} unread={3} initials="A">
      <div style={{ padding: '16px var(--page-x) 96px' }}>
        <RantsView feed={{ posts, more: false, can_moderate: false, prompt: '' }} write={write} page={1} onPage={() => undefined} loadMedia={load} />
      </div>
    </CommunityHead>
  );
}
