import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { WithCoach } from './CoachPreview';
import { BottomNav, LoadError } from '../../components/ui';
import type { CommunityPost, CommunityWrite } from '../../lib/community';
import { FeedView } from '../feed/Feed';
import { DetailView, ModerationView, NewPostView } from '../feed/Pages';
import { PinnedPost } from '../feed/PinnedPost';
import { WallFilter } from '../feed/WallFilter';
import { CommunityHead } from '../community/CommunityHead';
import { FeedColumns } from '../community/FeedColumns';
import { FamilyStrip } from '../community/FamilyStrip';
import { VoiceNotes } from '../community/VoiceNotes';
import type { Family } from '../../lib/families';
import type { FamilySpaceData } from '../../lib/familySpace';
import { AuthContext } from '../../lib/auth';
import { starredKey, voiceNotesKey, type SpaceVoiceNote } from '../../lib/voiceNotes';
import { PhotoRantsPreview } from './PhotoRantsPreview';
import { LeaderboardPreview } from './LeaderboardPreview';
import { LeaderboardLine } from '../community/LeaderboardLine';
import s from '../feed/Feed.module.css';

const base = '/dev/community';
const DEV_TABS = { feed: base, family: '/dev/family', voices: base + '/voices', seasons: '/dev/seasons' };
const FAMILY: Family = { id: 'f', name: 'Ihsan', pairs: [], members: [['me', 'Aisha'], ['u1', 'Abdullah'], ['u2', 'Yusuf'], ['u3', 'Halimah'], ['u4', 'Zainab']].map(([userId, firstName]) => ({ userId: userId!, firstName: firstName!, gender: null })) };
const LIVE: FamilySpaceData = { id: 'f', name: 'Ihsan', target: 80, week_pct: 74, members: FAMILY.members.map((m, i) => ({ user_id: m.userId, first_name: m.firstName, me: i === 0, buddy: i === 1, pct: [53, 90, 20, 85, null][i] ?? null, quiet_days: i === 4 ? 2 : 0 })) };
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
  belt: 'green', family_name: 'Al-Noor', saved: true, newest_reply: { author: 'Bilal', body: 'Maa shaa Allaah, that’s the push I needed.' },
};
const VOICE_USER = { id: 'me', email: 'member@example.test' };
/** /dev/community/voices: Community → Voice notes. `?as=admin`, `?empty`. STAR-NOTE: `?starred` has her note starred. */
function VoiceNotesPreview() {
  const navigate = useNavigate();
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
    <CommunityHead tab="voices" onTab={(id) => navigate(DEV_TABS[id])} unread={3} initials="A">
      <AuthContext.Provider value={{ status: 'signed-in', user: VOICE_USER }}>
        <div style={{ padding: '16px var(--page-x) 96px' }}><VoiceNotes spaceId="sample" /></div>
      </AuthContext.Provider>
    </CommunityHead>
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
  const qc = useQueryClient();
  const params = new URLSearchParams(window.location.search);
  // HIDE: ?admin may hide things; ?hidden is what the author of a hidden post and comment sees; ?family a reported family message.
  const mine = params.has('hidden');
  const can_hide = params.has('admin');
  const [wall, setWall] = useState('all');
  const write: CommunityWrite = async (action, args) => {
    if (action === 'react_community_post')
      setPost((p) => ({
        ...p,
        reacted: !!args.p_on,
        reaction_count: p.reaction_count + (args.p_on ? 1 : -1),
      }));
    if (action === 'moderate_message' && screen === 'moderation') setHidden(args.p_do !== 'show');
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
    <div data-wmt-app-main="" style={{ maxWidth: 600, margin: '0 auto' }}>
      <div id={params.has('coach') ? 'main' : undefined}>
      {screen === 'photos' ? (
        <PhotoRantsPreview />
      ) : screen === 'leaderboard' ? (
        <LeaderboardPreview />
      ) : screen === 'voices' ? (
        <VoiceNotesPreview />
      ) : screen === 'new' ? (
        // TEN-MINUTES: signed in, as in the app, so an unposted voice rant is kept on the phone under someone.
        <AuthContext.Provider value={{ status: 'signed-in', user: VOICE_USER }}>
          <NewPostView space="sample" canModerate save={write} base={base}
            storeFile={async ({ blob, kind }) => {
              const n = stored.current.push(blob) - 1;
              setMedia([...stored.current]);
              return { id: `${kind}:${n}` };
            }} />
        </AuthContext.Provider>
      ) : screen === 'moderation' ? (
        <ModerationView
          posts={
            hidden
              ? []
              : [
                  ...(params.has('family') ? [{ what: 'family' as const, id: 'fam', family: 'Ihsan', body: 'A made-up message that isn’t kind.', author: 'Yusuf', anonymous: false, reasons: ['It upset me'], newest: '2026-12-21T10:00:00Z', voice: 'v1', seconds: 24 }] : []),
                  {
                    id: post.id,
                    body: post.body,
                    author: 'Sample member',
                    anonymous: true,
                    reasons: ['Possible personal details', 'It says where they work'],
                    newest: '2026-12-20T10:00:00Z',
                  },
                ]
          }
          hidden={hidden || params.has('list') ? [
            { what: 'post', id: post.id, body: post.body, author: null, anonymous: true, family: null, hidden_at: '2026-12-22T10:00:00Z', can_show: true },
            { what: 'comment', id: 'c9', body: 'A made-up comment.', author: 'Tunde', anonymous: false, family: null, hidden_at: '2026-12-21T10:00:00Z', can_show: true },
            { what: 'family', id: 'f9', body: '', author: 'Yusuf', anonymous: false, family: 'Ihsan', hidden_at: '2026-12-20T10:00:00Z', can_show: false },
          ] : []}
          play={async () => undefined}
          write={write}
          base={base}
        />
      ) : screen === 'post' ? (
        <DetailView
          detail={{
            // DELETE-MY-POST: ?own is the member's own post, with a comment of theirs.
            post: { ...post, can_hide, hidden: params.get('hidden') === 'post', me: params.has('own'), family: params.has('family'), ...(params.get('kind') === 'wins' ? { ...named, id: post.id } : {}) },
            replies: [
              {
                id: 'reply',
                parent_id: null,
                author: 'Aisha',
                body: 'What about blocking ten minutes in your calendar?',
              },
              // ANON-COMMENTS: ?sent is the member's own comment without a name; ?kind=wins is a post by name.
              ...(params.has('sent') ? [{ id: 'r6', parent_id: null, author: 'Anonymous', body: 'I pray right after my lunch break. It helped me a lot.', me: true }] : []),
              ...(params.has('own') ? [{ id: 'r5', parent_id: null, author: 'Anonymous', body: 'My own made-up comment, to show Delete.', me: true }] : []),
              ...(mine ? [
                { id: 'r2', parent_id: null, author: 'Yusuf', body: 'A made-up comment that was hidden.', hidden: true, me: true },
                { id: 'r3', parent_id: null, author: null, body: null, hidden: true },
                { id: 'r4', parent_id: 'r3', author: 'Halimah', body: 'My reply to it is still here.' },
              ] : []),
            ],
          }}
          write={write}
          base={base}
          loadMedia={loadMedia}
          initials="A"
        />
      ) : (
        <>
          <CommunityHead tab="feed" onTab={(id) => navigate(DEV_TABS[id])} unread={3} initials="A">
          {/* ?dayfailed: the family's day couldn't be loaded. */}
          <FeedColumns family={<>{new URLSearchParams(window.location.search).has('dayfailed') ? <div className={s.familyFailed}><LoadError what="your family" reads={[]} /></div> : <FamilyStrip family={FAMILY} live={LIVE} loading={false} user="me" to="/dev/family" missed="u2" apart={new URLSearchParams(window.location.search).has('apart')} />}<LeaderboardLine to={base + '/leaderboard'} /></>}
            pinned={<PinnedPost body="Goal-Setting Night, Wed 30 Dec" to={base} />}
            feed={(pinned) => <FeedView
            kind={wall}
            above={<>{pinned}<WallFilter wall={wall} onWall={setWall} /></>}
            me={{ firstName: 'Aisha', initials: 'A' }}
            onCompose={(kind) => navigate(base + '/new' + (kind ? '?kind=' + kind : ''))}
            feed={{
              posts: hidden ? [] : [{ ...post, can_hide, hidden: mine, me: params.has('own') }, { ...named, can_hide }].filter((p) => wall === 'all' || p.kind === wall),
              more: false,
              can_moderate: true,
              prompt: 'What helped you show up today?',
            }}
            write={write}
            page={1}
            onPage={() => {}}
            base={base}
            loadMedia={loadMedia}
          />} />
          </CommunityHead>
        </>
      )}
      </div>
      {params.has('coach') ? <div style={{ position: 'sticky', bottom: 0, zIndex: 10 }}><BottomNav /></div> : <BottomNav />}
      {/* COACH-BUTTON: ?coach=<state> has the coach's button here too. */}
      {params.has('coach') && <AuthContext.Provider value={{ status: 'signed-in', user: VOICE_USER }}><SpaceContext.Provider value={{ id: 'sample', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' }}><WithCoach client={qc} user={VOICE_USER.id}>{null}</WithCoach></SpaceContext.Provider></AuthContext.Provider>}
    </div>
  );
}
