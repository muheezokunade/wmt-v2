import { notLoaded } from '../../lib/loaded';
import { lazy, Suspense, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LoadError, ScreenSkeleton } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useSpaceRules } from '../../lib/onboarding';
import { useAuth } from '../../lib/auth';
import { communitySession, useCommunityWrite, useFeed } from '../../lib/community';
import { useUnreadCount } from '../../lib/inbox';
import { useMyInitials, useProfile } from '../../lib/you';
import { buddyOf, useMyFamily } from '../../lib/families';
import { buddyAction, owedNote } from '../../lib/buddy';
import { useMyBuddy } from '../../lib/myBuddy';
import { BuddyRow } from '../community/BuddyRow';
import { useMyMissItems } from '../../lib/missed';
import { useFamilySpace } from '../../lib/familySpace';
import { FeedView } from '../feed/Feed';
import { WallFilter } from '../feed/WallFilter';
import { PinnedPost } from '../feed/PinnedPost';
import { CommunityHead, type CommunityTab } from '../community/CommunityHead';
import { FeedColumns } from '../community/FeedColumns';
import { FamilyStrip } from '../community/FamilyStrip';
import { apartOn, usePrayersApartFrom } from '../../lib/prayersApartDay';
import { isoDate } from '../../lib/goals';
import { LeaderboardLine } from '../community/LeaderboardLine';
import s from '../feed/Feed.module.css';

const FamilyPanel = lazy(() => import('../community/FamilySpace').then((m) => ({ default: m.FamilyPanel })));
const VoiceNotes = lazy(() => import('../community/VoiceNotes').then((m) => ({ default: m.VoiceNotes })));
const SeasonsTab = lazy(() => import('../seasons/SeasonsTab').then((m) => ({ default: m.SeasonsTab })));

const FAMILY = '/community?tab=family';
const TABS = ['family', 'voices', 'seasons'];
/** Under Feed. Announcements have no filter of their own: the pinned one opens them. Old links keep working. */
const WALLS = ['all', 'rant', 'dua', 'wins', 'deeds', 'announcement'];

export function Component() {
  const unread = useUnreadCount();
  const myInitials = useMyInitials();
  const { id: space } = useSpace();
  const user = useAuth().user?.id ?? null;
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab') ?? '';
  const tab = (TABS.includes(asked) ? asked : 'feed') as CommunityTab;
  const show = (id: string) => setParams({ tab: id }, { replace: true });
  const solo = Boolean(useMyBuddy(space, user).data?.solo);
  return (
    <CommunityHead tab={tab} onTab={(id) => show(id === 'feed' ? 'all' : id)} unread={unread} initials={myInitials} solo={solo}>
      {tab === 'feed' ? <Feed key={asked} wall={WALLS.includes(asked) ? asked : 'all'} onWall={show} /> : (
        <Suspense fallback={<div className={s.body}><ScreenSkeleton label="Loading" hero={false} rows={4} /></div>}>
          {tab === 'family' ? <FamilyPanel />
            : tab === 'voices' ? <div className={`${s.body} ${s.voices}`}><VoiceNotes spaceId={space} /></div>
              : <div className={s.season}><SeasonsTab spaceId={space} userId={user} /></div>}
        </Suspense>
      )}
    </CommunityHead>
  );
}

function Feed({ wall, onWall }: { wall: string; onWall: (wall: string) => void }) {
  const { id: space } = useSpace();
  const standard = useSpaceRules(space).data?.standard;
  const apart = apartOn(usePrayersApartFrom(space).data, isoDate(new Date()));   // SAYS-OTHERWISE 8
  const user = useAuth().user?.id ?? null;
  const firstName = useProfile(user).data?.first_name ?? null;
  const myInitials = useMyInitials();
  const family = useMyFamily(space, user);
  const live = useFamilySpace(space, user);
  // SOLO: "my buddy" from the one source, so a buddy in another family, or a solo pair, owes and is owed here too.
  const mine = useMyBuddy(space, user);
  const buddy = mine.data?.buddy ?? null;
  // Until my_buddy answers (or on a database before it), the family's own pair, as before.
  const buddyId = mine.data ? buddy?.userId ?? null : family.data && user ? buddyOf(family.data, user)?.userId ?? null : null;
  const owed = useMyMissItems(space, user, Boolean(family.data || buddy));
  const missed = owedNote(owed.data ?? [], buddyId)?.member_id ?? null;
  // No answer about the day isn't "no ticks yet": say it couldn't be loaded.
  const familyFailed = notLoaded(family) || Boolean(family.data && !live.data && !live.isLoading);
  const navigate = useNavigate();
  const [session] = useState(communitySession);
  const [page, setPage] = useState(1);
  const feed = useFeed(space, wall, page, session, true);
  const news = useFeed(space, 'announcement', 1, session, wall !== 'announcement').data?.posts.find((p) => !p.hidden);
  const write = useCommunityWrite();
  return (
    <FeedColumns
      family={<>{familyFailed ? <div className={s.familyFailed}><LoadError what="your family" reads={[family, live]} /></div> : family.isLoading || family.data
        ? <FamilyStrip family={family.data} live={live.data} loading={family.isLoading || live.isLoading} user={user} to={FAMILY} missed={missed} standard={standard} buddyId={buddyId} apart={apart} />
        : mine.data?.solo
          // SOLO: no family, so the buddy card stands where the family would, with any voice note owed.
          ? <BuddyRow buddy={buddy} standard={standard ?? 80}
              action={buddy ? buddyAction(buddy, owed.data ?? [], null, Intl.DateTimeFormat().resolvedOptions().timeZone) : null} />
          : <div className={s.noFamily} />}<LeaderboardLine to="/community/leaderboard" /></>}
      pinned={news && wall !== 'announcement' && <PinnedPost body={news.body} to="/community?tab=announcement" />}
      feed={(pinned) => <FeedView
        kind={wall}
        me={{ firstName, initials: myInitials }}
        onCompose={(kind) => navigate('/community/new' + (kind ? '?kind=' + kind : ''))}
        above={
          <>
            {pinned}
            <WallFilter wall={wall} onWall={onWall} />
            {wall === 'announcement' && <h2 className={s.wallTitle}>Announcements</h2>}
          </>
        }
        feed={feed.data}
        waiting={notLoaded(feed) ? <LoadError what="the posts" reads={[feed]} /> : <ScreenSkeleton label="Loading posts" hero={false} rows={4} />}
        write={write}
        page={page}
        onPage={setPage}
      />}
    />
  );
}
