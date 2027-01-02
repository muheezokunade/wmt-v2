import { Link } from 'react-router-dom';
import { ButtonLink } from '../../components/ui/Button';
import { initials } from '../../lib/families';
import { addDays, shortDay } from '../../lib/excused';
import { NO_BUDDY, type Buddy, type BuddyAction } from '../../lib/buddy';
import { mustLeftWords } from '../../lib/today';
import s from './BuddyCard.module.css';

/** MY-BUDDY: "Your buddy" on Today. The name opens the family; the button is what's due now. */
export function BuddyCard({ buddy, action, standard, today, asked, apart = false }: {
  /** SAYS-OTHERWISE 7: from the prayers' start date, never "on track" before the close (a prayer may be open). */
  apart?: boolean;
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
          {/* TODAY-BACK (Reviewer, 24 Dec): the old row in full: the family name under the name, no ring, the % on the right
              coloured by today's % alone. Kept since: "Missed Wed 23 Dec" and the MUST words in red where the family name sits. */}
          <Link to="/community/family" className={s.who}>
            <span className={s.face} aria-hidden="true">{initials(buddy.firstName)}</span>
            <span className={s.text}>
              <span className={s.name}>{buddy.firstName}</span>
              {missed || mustLeft
                ? <span className={`${s.sub} ${s.subMissed}`}>{missed ? `Missed ${missed === addDays(today, -1) ? 'yesterday' : shortDay(missed).replace(',', '')}` : mustLeft}</span>
                : <span className={s.sub}>{buddy.familyName}</span>}
            </span>
            {/* M-14: on the day after a miss the % isn't green, whatever it is: the red words say the day. */}
            <span className={s.score} data-tone={buddy.pct === null ? 'none' : buddy.pct >= standard && !missed ? 'good' : buddy.pct < 50 ? 'low' : undefined}>
              <span className={s.pct} aria-hidden="true">{buddy.pct === null ? '–' : `${buddy.pct}%`}</span>
              <span className={s.today} aria-hidden="true">today</span>
              <span className={s.hidden}>{buddy.pct === null ? 'No progress to show today' : `${buddy.pct}% today${good && !apart ? ', on track' : ''}`}</span>
            </span>
          </Link>
          {!asked && action && (
            <div className={s.action}>
              <p className={s.actionText}>{action.text || 'See how their day is going.'}</p>
              <ButtonLink variant="secondary" to={action.to}>{action.label === 'Check in' ? 'Check on them' : action.label}</ButtonLink>
            </div>
          )}
        </>
      ) : (
        <p className={s.none}>{NO_BUDDY}</p>
      )}
    </section>
  );
}
