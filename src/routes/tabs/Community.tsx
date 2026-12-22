import { notLoaded } from '../../lib/loaded';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LoadError, ButtonLink, ScreenSkeleton, Skeleton, StoryCircle, storyStatus, TabHeader, Tabs, skyEnd, useThemed } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { communitySession, useCommunityWrite, useFeed } from '../../lib/community';
import { useUnreadCount } from '../../lib/inbox';
import { useMyInitials, useProfile } from '../../lib/you';
import { initials, useMyFamily } from '../../lib/families';
import { QUIET_DAYS, useFamilySpace } from '../../lib/familySpace';
import { FeedView } from '../feed/Feed';
import { VoiceNotes } from '../community/VoiceNotes';
import { SeasonsTab } from '../seasons/SeasonsTab';
import s from '../feed/Feed.module.css';

// RANT-LINKEDIN (#27, 20 Dec): All first, then the four walls as filter pills; the other sections stay on the row.
const sections = [
  { id: 'all', label: 'All' },
  { id: 'rant', label: 'Rants' },
  { id: 'dua', label: "Du'a" },
  { id: 'wins', label: 'Wins' },
  { id: 'deeds', label: 'Good deeds' },
  { id: 'seasons', label: 'Seasons' },
  { id: 'family', label: 'Family' },
  { id: 'voices', label: 'Voice notes' },
  { id: 'announcement', label: 'Announcements' },
];

export function Component() {
  const unread = useUnreadCount();
  const myInitials = useMyInitials();
  const firstName = useProfile(useAuth().user?.id ?? null).data?.first_name ?? null;
  const { id: space } = useSpace();
  const user = useAuth().user?.id ?? null;
  const family = useMyFamily(space, user);
  const live = useFamilySpace(space, user);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const themed = useThemed();
  const [session] = useState(communitySession);
  const [page, setPage] = useState(1);
  const tab = sections.find((t) => t.id === params.get('tab'))?.id ?? 'all';
  const active = tab !== 'family' && tab !== 'seasons' && tab !== 'voices';
  const feed = useFeed(space, tab, page, session, active);
  const write = useCommunityWrite();
  return (
    <>
      <TabHeader
        title="Community"
        subline="Your family and all of WMT"
        unread={unread}
        initials={myInitials}
        add={{
          label: 'New post',
          onClick: () => navigate('/community/new' + (['rant', 'dua', 'wins', 'deeds', 'announcement'].includes(tab) ? '?kind=' + tab : '')),
        }}
      />
      {/* UI audit finding 16: the story row keeps its 104px while it loads, so the tabs don't jump. */}
      {(family.isLoading || family.data) && (
        <div className={s.body}>
          <div data-sky-end="" ref={skyEnd} className={s.families} aria-busy={family.isLoading || live.isLoading}>
            {family.data && !live.isLoading
              ? family.data.members.slice(0, 5).map((member) => {
                  const stat = live.data?.members.find((m) => m.user_id === member.userId);
                  return (
                    <StoryCircle
                      key={member.userId}
                      size="sm"
                      me={member.userId === user}
                      name={member.userId === user ? 'You' : (member.firstName ?? 'Member')}
                      face={initials(member.firstName)}
                      status={storyStatus({ pct: stat?.pct, target: 80, quietDays: member.userId === user ? 0 : stat?.quiet_days, quietAfter: QUIET_DAYS })}
                      to="/community/family"
                    />
                  );
                })
              : Array.from({ length: 5 }, (_, i) => (
                  <span key={i} className={s.storySkeleton} aria-hidden="true">
                    <Skeleton className={s.storySkeletonFace} />
                    <Skeleton className={s.storySkeletonLine} />
                  </span>
                ))}
          </div>
        </div>
      )}
      {/* Not in a family yet: the sky still ends above the tabs, so nothing sits on the skyline. */}
      {themed && !family.isLoading && !family.data && <div data-sky-end="" ref={skyEnd} className={s.noFamily} />}
      <Tabs
        label="Community sections"
        variant="pills"
        tabs={sections}
        value={tab}
        onChange={(id) => {
          setPage(1);
          setParams({ tab: id }, { replace: true });
        }}
      />
      {active ? (
        feed.data ? (
          <FeedView
            kind={tab}
            me={{ firstName, initials: myInitials }}
            onCompose={(kind) => navigate('/community/new' + (kind ? '?kind=' + kind : ''))}
            savedTo="/community/saved"
            feed={feed.data}
            write={write}
            page={page}
            onPage={setPage}
          />
        ) : (
          <div className={s.body}>
            {notLoaded(feed) ? <LoadError what="the posts" reads={[feed]} /> : <ScreenSkeleton label="Loading posts" hero={false} rows={4} />}
          </div>
        )
      ) : (
        <div className={s.body}>
          {tab === 'family' ? (
            <ButtonLink to="/community/family" block>
              Open your family
            </ButtonLink>
          ) : tab === 'voices' ? (
            <VoiceNotes spaceId={space} />
          ) : (
            <SeasonsTab spaceId={space} userId={user} />
          )}
        </div>
      )}
    </>
  );
}
