import { Link } from 'react-router-dom';
import { ButtonLink } from '../../components/ui';
import { initials } from '../../lib/families';
import { addDays, shortDay } from '../../lib/excused';
import { NO_BUDDY, type Buddy, type BuddyAction } from '../../lib/buddy';
import s from './BuddyCard.module.css';

/** MY-BUDDY: "Your buddy" on Today. The name opens the family; the button is what's due now. */
export function BuddyCard({ buddy, action, standard, today, asked, mustOpen = false }: {
  buddy: Buddy | null; action: BuddyAction | null; standard: number; today: string;
  /** The card at the top already asks for this note (it's overdue), so here only the red words stay. */
  asked: boolean;
  /** FAMILY-MUST: a non-negotiable still open isn't on track, whatever the %. */
  mustOpen?: boolean;
}) {
  const missed = action?.missed;
  const good = !missed && !mustOpen && buddy?.pct != null && buddy.pct >= standard;
  return (
    <section className={s.card} aria-labelledby="buddy-card-title">
      <h2 id="buddy-card-title" className={s.label}>Your buddy</h2>
      {buddy ? (
        <>
          <Link to="/community/family" className={s.who} data-good={good || undefined} data-missed={missed || undefined}>
            <span className={s.face} aria-hidden="true">{initials(buddy.firstName)}</span>
            <span className={s.text}>
              <span className={s.name}>{buddy.firstName}</span>
              <span className={s.status}>{missed ? `Missed ${missed === addDays(today, -1) ? 'yesterday' : shortDay(missed).replace(',', '')}` : buddy.pct === null ? 'No progress to show today' : `${good ? 'On track · ' : ''}${buddy.pct}% today`}</span>
            </span>
          </Link>
          {!asked && action?.text && <p className={s.actionText}>{action.text}</p>}
          {!asked && action && <ButtonLink variant={missed ? 'primary' : 'secondary'} to={action.to}>{action.label}</ButtonLink>}
        </>
      ) : (
        <p className={s.none}>{NO_BUDDY}</p>
      )}
    </section>
  );
}
