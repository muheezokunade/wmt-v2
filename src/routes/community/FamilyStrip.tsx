import { Link } from 'react-router-dom';
import { Skeleton, StoryCircle, storyStatus } from '../../components/ui';
import { buddyOf, familyTitle, initials, type Family } from '../../lib/families';
import { QUIET_DAYS, type FamilySpaceData } from '../../lib/familySpace';
import s from './FamilyStrip.module.css';

/** Today's status of one member, the same rule on the feed, in the Family tab and on Today: the group's own daily standard. */
export const statusOf = (stat: FamilySpaceData['members'][number] | undefined, me: boolean, standard = 80) =>
  storyStatus({ pct: stat?.pct, target: standard, quietDays: me ? 0 : stat?.quiet_days, quietAfter: QUIET_DAYS, paused: Boolean(stat?.paused),
    // FAMILY-MUST: a MUST action still open would miss the day, so it isn't on track.
    mustLeft: me ? 0 : stat?.must_left });

/** How many of the family are on track today. */
export const onTrackCount = (family: Family, live: FamilySpaceData | null | undefined, user: string | null, standard?: number) =>
  family.members.filter((m) => statusOf(live?.members.find((x) => x.user_id === m.userId), m.userId === user, standard) === 'onTrack').length;

/** The top of the feed: the family's day at a glance, and the way into the Family tab. */
export function FamilyStrip({ family, live, loading, user, to, missed, standard }: {
  family: Family | null | undefined; live: FamilySpaceData | null | undefined; loading: boolean; user: string | null; to: string;
  /** The group's daily standard, in %. */
  standard?: number;
  /** My buddy, when they missed a day and I owe them a voice note. */
  missed?: string | null;
}) {
  const ready = family && !loading;
  // Me, my buddy, then the rest by name: the same order as Today.
  const buddy = family && user ? buddyOf(family, user)?.userId : null;
  const rank = (id: string) => (id === user ? 0 : id === missed ? 1 : id === buddy ? 2 : 3);
  const faces = family ? [...family.members].sort((a, b) => rank(a.userId) - rank(b.userId) || (a.firstName ?? '').localeCompare(b.firstName ?? '')).slice(0, 5) : [];
  return (
    <section className={s.strip} aria-label="Your family today" aria-busy={!ready}>
      <div className={s.head}>
        <h2>{family ? familyTitle(family.name) : 'Your family'}{ready && live ? ` · ${onTrackCount(family, live, user, standard)} of ${family.members.length} on track` : ''}</h2>
        <Link to={to}>Open family</Link>
      </div>
      <div className={s.faces}>
        {ready
          ? faces.map((m) => (
              <StoryCircle key={m.userId} size="sm" me={m.userId === user} name={m.userId === user ? 'You' : (m.firstName ?? 'Member')} face={initials(m.firstName)}
                status={m.userId === missed ? 'missed' : statusOf(live?.members.find((x) => x.user_id === m.userId), m.userId === user, standard)} to={to} />
            ))
          : Array.from({ length: 5 }, (_, i) => (
              <span key={i} className={s.skeleton} aria-hidden="true"><Skeleton className={s.skeletonFace} /><Skeleton className={s.skeletonLine} /></span>
            ))}
      </div>
    </section>
  );
}
