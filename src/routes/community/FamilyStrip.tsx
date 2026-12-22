import { Link } from 'react-router-dom';
import { STORY_WORD, Skeleton, StoryCircle, storyStatus } from '../../components/ui';
import { familyTitle, initials, type Family } from '../../lib/families';
import { QUIET_DAYS, type FamilySpaceData } from '../../lib/familySpace';
import { useWide } from './useWide';
import s from './FamilyStrip.module.css';

/** Today's status of one member, the same rule on the feed and in the Family tab. */
export const statusOf = (stat: FamilySpaceData['members'][number] | undefined, me: boolean) =>
  storyStatus({ pct: stat?.pct, target: 80, quietDays: me ? 0 : stat?.quiet_days, quietAfter: QUIET_DAYS, paused: Boolean(stat?.paused) });

/** How many of the family are on track today. */
export const onTrackCount = (family: Family, live: FamilySpaceData | null | undefined, user: string | null) =>
  family.members.filter((m) => statusOf(live?.members.find((x) => x.user_id === m.userId), m.userId === user) === 'onTrack').length;

/** The top of the feed: the family's day at a glance, and the way into the Family tab. */
export function FamilyStrip({ family, live, loading, user, to, missed }: {
  family: Family | null | undefined; live: FamilySpaceData | null | undefined; loading: boolean; user: string | null; to: string;
  /** My buddy, when they missed a day and I owe them a voice note. */
  missed?: string | null;
}) {
  // On a laptop it stands beside the feed, as a list.
  const wide = useWide();
  const ready = family && !loading;
  const faceStatus = (id: string) => (id === missed ? 'missed' : statusOf(live?.members.find((x) => x.user_id === id), id === user));
  const rank = (id: string) => (id === user ? 0 : id === missed ? 1 : 2);
  const faces = family ? [...family.members].sort((a, b) => rank(a.userId) - rank(b.userId)).slice(0, 5) : [];
  return (
    <section className={wide ? `${s.strip} ${s.card}` : s.strip} aria-label="Your family today" aria-busy={!ready}>
      <div className={s.head}>
        <h2>{family ? familyTitle(family.name) : 'Your family'}{ready && live ? ` · ${onTrackCount(family, live, user)} of ${family.members.length} on track` : ''}</h2>
        <Link to={to}>Open family</Link>
      </div>
      {wide && ready ? (
        <ul className={s.list}>
          {faces.map((m) => {
            const status = faceStatus(m.userId);
            return (
              <li key={m.userId}>
                <Link to={to}>
                  <span aria-hidden="true"><StoryCircle name="" face={initials(m.firstName)} status={status} size="xs" showName={false} me={m.userId === user} /></span>
                  <strong>{m.userId === user ? 'You' : (m.firstName ?? 'Member')}</strong>{' '}
                  <span className={status === 'onTrack' ? s.good : status === 'missed' ? s.bad : undefined}>{STORY_WORD[status][0]!.toUpperCase() + STORY_WORD[status].slice(1)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : <div className={s.faces}>
        {ready
          ? faces.map((m) => (
              <StoryCircle key={m.userId} size="sm" me={m.userId === user} name={m.userId === user ? 'You' : (m.firstName ?? 'Member')} face={initials(m.firstName)}
                status={faceStatus(m.userId)} to={to} />
            ))
          : Array.from({ length: 5 }, (_, i) => (
              <span key={i} className={s.skeleton} aria-hidden="true"><Skeleton className={s.skeletonFace} /><Skeleton className={s.skeletonLine} /></span>
            ))}
      </div>}
    </section>
  );
}
