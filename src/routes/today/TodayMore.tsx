import { Link } from 'react-router-dom';
import { InstallCard } from '../../app/InstallCard';
import { hadFullWeek, useMyFirstDay, useWeeklyStory } from '../../lib/weeklyStory';
import s from './Today.module.css';

/**
 * The bottom of Today: "Your week is ready", the four round buttons and the install card. Below the first screen, so it
 * loads after Today has painted (Today's size, #27, 23 Dec). The week is asked for only then, as before (TODAY-FAST).
 * TODAY-BACK (Muheez, 24 Dec): the four round buttons are back, as before #789.
 */
export function TodayMore({ spaceId, userId, voiceTo, closed, solo = false }: { spaceId: string; userId: string | undefined; voiceTo: string; closed: boolean;
  /** SOLO: the shortcut opens their buddy's page, so it says Buddy. */ solo?: boolean }) {
  const week = useWeeklyStory(spaceId, userId, true);
  const firstDay = useMyFirstDay(spaceId, userId, Boolean(week.data));
  return (
    <div className={s.more}>
      {/* QA-1e: not before she's had a full week. */}
      {week.data && hadFullWeek(week.data, firstDay.data) && (
        <Link to="/today/week" className={s.weekRow}>
          <span>
            <span className={s.weekTitle}>Your week is ready</span>
            {/* P-04: "0% average" isn't an invitation; an empty week says so here as it does inside (N-19). */}
            {week.data.average === null ? <span className={s.weekSub}>Nothing was tracked</span>
              : week.data.average > 0 && <span className={s.weekSub}>{week.data.average}% average</span>}
          </span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <path d="M9 6l6 6-6 6" />
          </svg>
        </Link>
      )}

      {/* 07 C1 / D-15: the four quick actions (Voice note, Muhasabah, Family, Qur'an). */}
      <nav className={s.quick} aria-label="Quick actions">
        <Link to={voiceTo} className={s.quickItem}>
          <span className={s.quickIcon}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          </span>
          Voice note
        </Link>
        <Link to="/today/close" className={s.quickItem}>
          <span className={s.quickIcon}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 3h11a3 3 0 0 1 3 3v15H8a3 3 0 0 1-3-3zM5 18a3 3 0 0 1 3-3h11M9 7h6" />
            </svg>
          </span>
          <span>Close your day<span className={s.quickSub}>{closed ? 'Done for today' : 'Muhasabah'}</span></span>
        </Link>
        <Link to="/community/family" className={s.quickItem}>
          <span className={s.quickIcon}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M17 11.5a2.5 2.5 0 1 0 0-5M16 14.6c2.8-.3 5 1.3 5.5 4.4" />
            </svg>
          </span>
          {solo ? 'Buddy' : 'Family'}
        </Link>
        <Link to="/grow/quran/read?from=today" className={s.quickItem}>
          <span className={s.quickIcon}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z" />
            </svg>
          </span>
          Qur&apos;an
        </Link>
      </nav>
      <InstallCard />
    </div>
  );
}
