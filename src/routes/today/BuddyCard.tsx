import { Link } from 'react-router-dom';
import { ButtonLink } from '../../components/ui';
import { initials } from '../../lib/families';
import { addDays, shortDay } from '../../lib/excused';
import { NO_BUDDY, type Buddy, type BuddyAction } from '../../lib/buddy';
import { mustLeftWords } from '../../lib/today';
import s from './BuddyCard.module.css';

/** MY-BUDDY: "Your buddy" on Today. The name opens the family; the button is what's due now. */
export function BuddyCard({ buddy, action, standard, today, asked }: {
  buddy: Buddy | null; action: BuddyAction | null; standard: number; today: string;
  /** The card at the top already asks for this note (it's overdue), so here only the red words stay. */
  asked: boolean;
}) {
  const missed = action?.missed;
  // FAMILY-MUST: one MUST action still open misses the day, so it isn't on track.
  const mustLeft = missed ? null : mustLeftWords(buddy?.mustLeft);
  const good = !missed && !mustLeft && buddy?.pct != null && buddy.pct >= standard;
  return (
    <section className={s.card} aria-labelledby="buddy-card-title">
      <h2 id="buddy-card-title" className={s.label}>Your buddy</h2>
      {buddy ? (
        <>
          <Link to="/community/family" className={s.who} data-good={good || undefined} data-missed={missed || mustLeft || undefined}>
            <span className={s.face} aria-hidden="true">{initials(buddy.firstName)}</span>
            <span className={s.text}>
              <span className={s.name}>{buddy.firstName}</span>
              {/* TODAY-BACK: the old row (family name under, % on the right), with the words since: missed, MUST left, on track. */}
              <span className={s.status}>{missed ? `Missed ${missed === addDays(today, -1) ? 'yesterday' : shortDay(missed).replace(',', '')}` : mustLeft ?? (good ? 'On track' : buddy.familyName)}</span>
            </span>
            <span className={s.score} data-tone={missed || mustLeft ? 'low' : good ? 'good' : buddy.pct === null ? 'none' : buddy.pct < 50 ? 'low' : undefined}>
              <span className={s.pct} aria-hidden="true">{buddy.pct === null ? '–' : `${buddy.pct}%`}</span>
              <span className={s.today} aria-hidden="true">today</span>
              <span className={s.hidden}>{buddy.pct === null ? 'No progress to show today' : `${buddy.pct}% today`}</span>
            </span>
          </Link>
          {!asked && action && (
            <div className={s.action}>
              {action.text && <p className={s.actionText}>{action.text}</p>}
              <ButtonLink variant={missed ? 'primary' : 'secondary'} to={action.to}>{action.label}</ButtonLink>
            </div>
          )}
        </>
      ) : (
        <p className={s.none}>{NO_BUDDY}</p>
      )}
    </section>
  );
}
