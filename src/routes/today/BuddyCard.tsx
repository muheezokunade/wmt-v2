import { Link } from 'react-router-dom';
import { ButtonLink } from '../../components/ui';
import { initials } from '../../lib/families';
import { NO_BUDDY, buddyProgress, buddyTone, type Buddy, type BuddyAction } from '../../lib/buddy';
import s from './BuddyCard.module.css';


/** MY-BUDDY: "Your buddy" on Today. The name opens the family; the action is what's due now. */
export function BuddyCard({ buddy, action }: { buddy: Buddy | null; action: BuddyAction | null }) {
  return (
    <section className={s.card} aria-labelledby="buddy-card-title">
      <h2 id="buddy-card-title" className={s.label}>Your buddy</h2>
      {buddy ? (
        <>
          <Link to="/community/family" className={s.who}>
            <span className={s.face} aria-hidden="true">{initials(buddy.firstName)}</span>
            <span className={s.text}>
              <span className={s.name}>{buddy.firstName}</span>
              <span className={s.sub}>{buddy.familyName}</span>
            </span>
            <span className={s.score} data-tone={buddyTone(buddy.pct)} data-testid="buddy-score">
              <span className={s.pct} aria-hidden="true">{buddy.pct === null ? '–' : `${buddy.pct}%`}</span>
              <span className={s.today} aria-hidden="true">today</span>
              <span className={s.hidden}>{buddyProgress(buddy.pct)}</span>
            </span>
          </Link>
          {action && (
            <div className={s.action}>
              <p className={s.actionText}>{action.text}</p>
              <ButtonLink variant="secondary" to={action.to}>{action.label}</ButtonLink>
            </div>
          )}
        </>
      ) : (
        <p className={s.none}>{NO_BUDDY}</p>
      )}
    </section>
  );
}
