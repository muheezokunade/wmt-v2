import { ButtonLink } from '../../components/ui';
import { initials } from '../../lib/families';
import { NO_BUDDY, type Buddy, type BuddyAction } from '../../lib/buddy';
import s from './BuddyRow.module.css';

/**
 * SOLO: the buddy in Community, for a buddy outside the family (another family, or a solo pair): the same words as Today's
 * card, its own small file, so Today's first download doesn't take a shared one (Today keeps today/BuddyCard.tsx).
 */
export function BuddyRow({ buddy, action, standard }: { buddy: Buddy | null; action: BuddyAction | null; standard: number }) {
  const missed = action?.missed;
  return (
    <section className={s.card} aria-labelledby="buddy-row-title">
      <h2 id="buddy-row-title" className={s.label}>Your buddy</h2>
      {buddy ? (
        <>
          <div className={s.who}>
            <span className={s.face} aria-hidden="true">{initials(buddy.firstName)}</span>
            <span className={s.name}>{buddy.firstName}</span>
            <span className={s.status} data-tone={missed ? 'low' : buddy.pct !== null && buddy.pct >= standard ? 'good' : undefined}>
              {missed ? 'Missed a day' : buddy.pct === null ? 'No progress yet' : `${buddy.pct}% today`}
            </span>
          </div>
          {action && (
            <div className={s.action}>
              <p className={s.actionText}>{action.text || 'See how their day is going.'}</p>
              <ButtonLink variant="secondary" to={action.to}>{action.label === 'Check in' ? 'Check on them' : action.label}</ButtonLink>
            </div>
          )}
        </>
      ) : <p className={s.none}>{NO_BUDDY}</p>}
    </section>
  );
}
