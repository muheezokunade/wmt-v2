import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BottomNav, TabHeader, skyEnd } from '../../components/ui';
import type { CommunityPost, CommunityWrite } from '../../lib/community';
import { FeedView } from '../feed/Feed';
import { DetailView, ModerationView, NewPostView } from '../feed/Pages';
import { VoiceNotes } from '../community/VoiceNotes';
import { AuthContext } from '../../lib/auth';
import { starredKey, voiceNotesKey, type SpaceVoiceNote } from '../../lib/voiceNotes';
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
/** RANT-LINKEDIN: a named win with a belt, a family and a newest reply, under the anonymous rant. */
const named: CommunityPost & { belt: string; family_name: string; saved: boolean; newest_reply: { author: string; body: string } } = {
  id: 'sample-win', kind: 'wins', author: 'Yusuf', anonymous: false, family: false, created_at: '2026-12-03T09:00:00Z',
  body: 'Alhamdulillah, I finished reading the Seerah this morning. Thirty days, a few pages after Fajr every day. Small actions add up.',
  me: false, followed: false, reaction_count: 12, reacted: true, reply_count: 6,
  belt: 'green', family_name: 'Al-Noor', saved: true, newest_reply: { author: 'Bilal', body: 'MashaAllah, that’s the push I needed.' },
};
const VOICE_USER = { id: 'me', email: 'member@example.test' };
/** /dev/community/voices: Community → Voice notes. `?as=admin`, `?empty`. STAR-NOTE: `?starred` has her note starred. */
function VoiceNotesPreview() {
  const qc = useQueryClient();
  const params = new URLSearchParams(window.location.search);
  const note = (id: string, name: string, kind: SpaceVoiceNote['kind'], seconds: number, recorded_at: string, for_name: string | null = null, mine = false): SpaceVoiceNote =>
    ({ id, name, kind, seconds, recorded_at, for_name, mine });
  const notes = params.has('empty') ? [] : [
    note('n1', 'Halimah', 'reflection_note', 312, '2026-12-16T07:40:00Z'),
    note('n2', 'Muheez', 'buddy_note', 125, '2026-12-16T07:05:00Z', 'Halimah', params.get('as') !== 'admin'),
    note('n3', 'Abdulrahman-Oluwaseun Ajibola', 'reflection_note', 300, '2026-12-14T06:20:00Z'),
    note('n4', 'Aisha', 'buddy_note', 131, '2026-12-12T08:15:00Z', 'Abdulrahman-Oluwaseun Ajibola'),
  ];
  qc.setQueryDefaults(voiceNotesKey('sample'), { staleTime: Infinity });
  if (!qc.getQueryData(voiceNotesKey('sample'))) {
    qc.setQueryData(voiceNotesKey('sample'), { pages: [{ notes, more: false, can_remove: params.get('as') === 'admin' }], pageParams: [null] });
  }
  qc.setQueryDefaults(starredKey('sample', VOICE_USER.id), { staleTime: Infinity });
  if (!qc.getQueryData(starredKey('sample', VOICE_USER.id))) qc.setQueryData(starredKey('sample', VOICE_USER.id), params.has('starred') ? ['n2'] : []);
  return (
    <>
      <TabHeader title="Community" subline="Your family and all of WMT" unread={0} />
      <AuthContext.Provider value={{ status: 'signed-in', user: VOICE_USER }}>
        <div style={{ padding: '16px var(--page-x) 96px' }}><VoiceNotes spaceId="sample" /></div>
      </AuthContext.Provider>
    </>
  );
}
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
      ) : screen === 'voices' ? (
        <VoiceNotesPreview />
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
          initials="A"
        />
      ) : (
        <>
          <TabHeader
            title="Community"
            unread={0}
            add={{ label: 'New post', onClick: () => navigate(base + '/new') }}
          />
          {/* N-48: the sky ends above the start-a-post card, as it does on the real screen. */}
          <div data-sky-end="" ref={skyEnd} style={{ height: 24 }} />
          <FeedView
            kind="rant"
            me={{ firstName: 'Aisha', initials: 'A' }}
            onCompose={(kind) => navigate(base + '/new' + (kind ? '?kind=' + kind : ''))}
            savedTo="/community/saved"
            feed={{
              posts: hidden ? [] : [post, named],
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
