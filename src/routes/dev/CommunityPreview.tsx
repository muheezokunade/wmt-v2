import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BottomNav, TabHeader } from '../../components/ui';
import type { CommunityPost, CommunityWrite } from '../../lib/community';
import { FeedView } from '../feed/Feed';
import { DetailView, ModerationView, NewPostView } from '../feed/Pages';
import { PhotoRantsPreview } from './PhotoRantsPreview';

const base = '/dev/community';
const sample: CommunityPost = {
  id: 'sample',
  kind: 'rant',
  author: null,
  anonymous: true,
  family: false,
  created_at: '2026-12-03T12:00:00Z',
  body: 'I missed Asr at work today. How do you make time for salah on a busy day?',
  me: false,
  followed: false,
  reaction_count: 18,
  reacted: false,
  reply_count: 1,
};
export function Component() {
  const { screen } = useParams();
  const navigate = useNavigate();
  const [post, setPost] = useState(sample);
  const [media, setMedia] = useState<Blob[]>([]);
  const loadMedia = async (_post: string, n: number) => {
    const blob = media[n];
    if (!blob) throw new Error('No sample attachment');
    return blob;
  };
  const stored = useRef<Blob[]>([]);
  const [hidden, setHidden] = useState(false);
  const write: CommunityWrite = async (action, args) => {
    if (action === 'react_community_post')
      setPost((p) => ({
        ...p,
        reacted: !!args.p_on,
        reaction_count: p.reaction_count + (args.p_on ? 1 : -1),
      }));
    if (action === 'moderate_community_post') setHidden(true);
    if (action === 'create_community_post')
      setPost((p) => ({
        ...p,
        id: String(args.p_id),
        body: String(args.p_body),
        attachment: typeof args.p_file === 'string'
          ? (args.p_file.split(':')[0] as CommunityPost['attachment'])
          : null,
        images: typeof args.p_file === 'string' && args.p_file.startsWith('post_image') ? 1 : 0,
        me: true,
      }));
    if (action === 'add_community_post_images')
      setPost((p) => ({ ...p, images: (p.images ?? 0) + (args.p_files as string[]).length }));
  };
  return (
    <div style={{ maxWidth: screen === 'photos' ? 600 : 850, margin: '0 auto' }}>
      {screen === 'photos' ? (
        <PhotoRantsPreview />
      ) : screen === 'new' ? (
        <NewPostView space="sample" canModerate save={write} base={base}
          storeFile={async ({ blob, kind }) => {
            const n = stored.current.push(blob) - 1;
            setMedia([...stored.current]);
            return { id: `${kind}:${n}` };
          }} />
      ) : screen === 'moderation' ? (
        <ModerationView
          posts={
            hidden
              ? []
              : [
                  {
                    id: post.id,
                    body: post.body,
                    author: 'Sample member',
                    anonymous: true,
                    reasons: ['Possible personal details'],
                  },
                ]
          }
          write={write}
          base={base}
        />
      ) : screen === 'post' ? (
        <DetailView
          detail={{
            post,
            replies: [
              {
                id: 'reply',
                parent_id: null,
                author: 'Aisha',
                body: 'What about blocking ten minutes in your calendar?',
              },
            ],
          }}
          write={write}
          base={base}
          loadMedia={loadMedia}
        />
      ) : (
        <>
          <TabHeader
            title="Community"
            unread={0}
            add={{ label: 'New post', onClick: () => navigate(base + '/new') }}
          />
          <FeedView
            kind="rant"
            feed={{
              posts: hidden ? [] : [post],
              more: false,
              can_moderate: true,
              prompt: 'What helped you show up today?',
            }}
            write={write}
            page={1}
            onPage={() => {}}
            base={base}
            loadMedia={loadMedia}
          />
        </>
      )}
      <BottomNav />
    </div>
  );
}
