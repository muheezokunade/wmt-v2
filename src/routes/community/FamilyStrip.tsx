import { Link } from 'react-router-dom';
import { STORY_WORD, Skeleton, StoryCircle, storyStatus } from '../../components/ui';
import { buddyOf, familyTitle, initials, type Family } from '../../lib/families';
import { QUIET_DAYS, type FamilySpaceData } from '../../lib/familySpace';
import { useWide } from './useWide';
import { familyCountWords, NO_ACTIONS_YET, reachedWord } from '../../lib/prayersApartDay';

const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
import s from './FamilyStrip.module.css';

/** Today's status of one member, the same rule on the feed, in the Family tab and on Today: the group's own daily standard. */
// FAMILY-FIRST-TICK (Reviewer, #830 29 Dec 18:10, item 5, and 19:42): 0% means none of their actions ticked yet today, so it
// reads like no % at all, not "Not yet on track" at 05:30. From the prayers' start date the % is their own actions only, and a
// prayer may be ticked, so the words are "no actions ticked yet" there (NO_ACTIONS_YET); before it, "no ticks yet".
export const statusOf = (stat: FamilySpaceData['members'][number] | undefined, me: boolean, standard = 80) =>
  storyStatus({ pct: stat?.pct === 0 ? null : stat?.pct, target: standard, quietDays: me ? 0 : stat?.quiet_days, quietAfter: QUIET_DAYS, paused: Boolean(stat?.paused),
    // FAMILY-MUST: a MUST action still open would miss the day, so it isn't on track.
    mustLeft: me ? 0 : stat?.must_left });

/** How many of the family are on track today. */
export const onTrackCount = (family: Family, live: FamilySpaceData | null | undefined, user: string | null, standard?: number) =>
  family.members.filter((m) => statusOf(live?.members.find((x) => x.user_id === m.userId), m.userId === user, standard) === 'onTrack').length;

/** The top of the feed: the family's day at a glance, and the way into the Family tab. */
export function FamilyStrip({ family, live, loading, user, to, missed, standard, buddyId, apart = false }: {
  family: Family | null | undefined; live: FamilySpaceData | null | undefined; loading: boolean; user: string | null; to: string;
  /** The group's daily standard, in %. */
  standard?: number;
  /** My buddy, when they missed a day and I owe them a voice note. */
  missed?: string | null;
  /** SOLO: my buddy from the one source (useMyBuddy). Left out, the family's own pair says (an older caller). */
  buddyId?: string | null;
  /** SAYS-OTHERWISE 8: the prayers stand apart today, so "reached 80%", never "on track". */
  apart?: boolean;
}) {
  // On a laptop it stands beside the feed, as a list.
  const wide = useWide();
  const ready = family && !loading;
  const faceStatus = (id: string) => (id === missed ? 'missed' : statusOf(live?.members.find((x) => x.user_id === id), id === user, standard));
  // Me, my buddy, then the rest by name: the same order as Today.
  const buddy = buddyId !== undefined ? buddyId : family && user ? buddyOf(family, user)?.userId : null;
  const rank = (id: string) => (id === user ? 0 : id === missed ? 1 : id === buddy ? 2 : 3);
  const faces = family ? [...family.members].sort((a, b) => rank(a.userId) - rank(b.userId) || (a.firstName ?? '').localeCompare(b.firstName ?? '')).slice(0, 5) : [];
  return (
    <section className={wide ? `${s.strip} ${s.card}` : s.strip} aria-label="Your family today" aria-busy={!ready}>
      <div className={s.head}>
        <h2>{family ? familyTitle(family.name) : 'Your family'}{ready && live ? (apart
          // STRIP-DOT (Reviewer, #830 28 Dec 10:06): from the start date, no dot after the name, and the count on its own line
          // at every width; the hidden comma keeps a pause between the two when it's read aloud.
          ? <><span className={s.srOnly}>, </span><span className={s.count}>{familyCountWords(onTrackCount(family, live, user, standard), family.members.length, standard, apart)}</span></>
          : ` · ${familyCountWords(onTrackCount(family, live, user, standard), family.members.length, standard, apart)}`) : ''}</h2>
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
                  <span className={status === 'onTrack' ? s.good : status === 'missed' ? s.bad : undefined}>{capital(status === 'onTrack' && apart ? reachedWord(standard) : status === 'none' && apart ? NO_ACTIONS_YET : STORY_WORD[status])}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : <div className={s.faces}>
        {ready
          ? faces.map((m) => (
              <StoryCircle key={m.userId} size="sm" me={m.userId === user} name={m.userId === user ? 'You' : (m.firstName ?? 'Member')} face={initials(m.firstName)}
                status={faceStatus(m.userId)} to={to} {...(apart ? { onTrackWord: reachedWord(standard) } : {})} />
            ))
          : Array.from({ length: 5 }, (_, i) => (
              <span key={i} className={s.skeleton} aria-hidden="true"><Skeleton className={s.skeletonFace} /><Skeleton className={s.skeletonLine} /></span>
            ))}
      </div>}
    </section>
  );
}
