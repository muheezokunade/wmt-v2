import { Hero, StoryCircle, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { buddyOf, initials, useMyFamily } from '../../lib/families';
import s from './FamilySpace.module.css';

/** The family target: 80% of the week, as a family (07 C8). */
const FAMILY_TARGET = 80;

/**
 * Family space (/community/family; 07 C8, canvas FamilySpace): the week against the 80% family
 * target and all ten members as circles in two rows of five. Day percentages come from the day
 * engine (D-03); until then every member shows "—". The check-in thread, nudges and the
 * quiet-member alert come later (see the D-07 pull request).
 */
export function Component() {
  const space = useSpace();
  const auth = useAuth();
  const family = useMyFamily(space.id, auth.user?.id ?? null);

  if (family.isLoading) {
    return (
      <>
        <SubHeader title="Family" backTo="/community?tab=family" />
        <div aria-busy="true" style={{ minHeight: 200 }} />
      </>
    );
  }

  if (!family.data) {
    return (
      <>
        <SubHeader title="Family" backTo="/community?tab=family" />
        <p className={s.empty}>We'll match you with a buddy family within 24 hours.</p>
      </>
    );
  }

  const me = auth.user?.id ?? '';
  const buddy = buddyOf(family.data, me);
  const others = family.data.members.filter((m) => m.userId !== me);
  const ordered = [...family.data.members.filter((m) => m.userId === me), ...others];
  const count = family.data.members.length;

  return (
    <>
      <SubHeader
        title={`${family.data.name} family`}
        subline={`${count} ${count === 1 ? 'member' : 'members'}${buddy ? ` · your buddy is ${buddy.firstName ?? 'set'}` : ''}`}
        backTo="/community?tab=family"
      />
      <div className={s.body}>
        <div className={s.heroBleed}>
          <Hero label="THIS WEEK" value="0" unit="%" line={`Family target ${FAMILY_TARGET}%`} progress={0} progressLabel="Family this week" />
        </div>
        <ul className={s.circles} aria-label="Family members">
          {ordered.map((m) => {
            const isMe = m.userId === me;
            const name = isMe ? 'You' : (m.firstName ?? 'Member');
            return (
              <li key={m.userId} className={s.person}>
                <StoryCircle name={name} face={initials(m.firstName)} status="quiet" size="sm" />
                <span className={s.pct} aria-label={`${name}: no day counted yet`}>
                  —
                </span>
                {buddy?.userId === m.userId && <span className={s.tag}>Your buddy</span>}
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
