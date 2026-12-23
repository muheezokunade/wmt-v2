import { Link } from 'react-router-dom';
import { InstallCard } from '../../app/InstallCard';
import { hadFullWeek, useMyFirstDay, useWeeklyStory } from '../../lib/weeklyStory';
import s from './Today.module.css';

/**
 * The bottom of Today: "Your week is ready" and the install card. Below the first screen, so it loads after Today has
 * painted (Today's size, #27, 23 Dec). The week is asked for only then, as before (TODAY-FAST).
 */
export function TodayMore({ spaceId, userId }: { spaceId: string; userId: string | undefined }) {
  const week = useWeeklyStory(spaceId, userId, true);
  const firstDay = useMyFirstDay(spaceId, userId, Boolean(week.data));
  return (
    <div className={s.more}>
      {/* QA-1e: not before she's had a full week. */}
      {week.data && hadFullWeek(week.data, firstDay.data) && (
        <Link to="/today/week" className={`${s.box} ${s.weekRow}`}>
          <span className={s.planTitle}>
            Your week is ready
            {/* P-04: "0% average" isn't an invitation; an empty week says so here as it does inside (N-19). */}
            {week.data.average === null ? <span className={s.sub}>Nothing was tracked</span>
              : week.data.average > 0 && <span className={s.sub}>{week.data.average}% average</span>}
          </span>
          <svg className={s.chev} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 6l6 6-6 6" />
          </svg>
        </Link>
      )}
      <InstallCard />
    </div>
  );
}
