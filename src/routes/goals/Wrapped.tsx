import { useParams } from 'react-router-dom';
import { Button, Hero, ScreenSkeleton, SubHeader, LoadError } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { useShareCard } from '../../components/useShareCard';
import { myDays } from '../../lib/cardData';
import { wrappedCard } from '../../lib/shareCard';
import { count, onTrackMeans } from '../../lib/monthReview';
import { useMustRule } from '../../lib/today';
import { useWrapped } from '../../lib/wrapped';
import s from './Goals.module.css';

const n = (x: number) => x.toLocaleString('en-GB');

/** G-13 (part 2): your year in a few numbers (07 C14), and its share card (G-11). */
export function Component() {
  const { year: param } = useParams();
  const year = Number(param) || new Date().getFullYear();
  const space = useSpace();
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const query = useWrapped(space.id, userId, year);
  const w = query.data;
  const mustRule = useMustRule(space.id).data ?? true;
  const { share, sheet } = useShareCard();

  return (
    <>
      <SubHeader title={`${year} Wrapped`} subline="Your year in WMT" backTo="/goals/year" />
      <div className={s.body}>
        {notLoaded(query) ? (
          <LoadError what={`your ${year} Wrapped`} reads={[query]} />
        ) : !w ? (
          <ScreenSkeleton label="Loading your year" rows={3} />
        ) : w.days_counted === 0 ? (
          <p className={s.empty}>{year < new Date().getFullYear() ? `No days counted in ${year}.` : `Your ${year} Wrapped fills in as you go.`}</p>
        ) : (
          <>
            <div className={s.heroBleed}>
              <Hero label={`${year} · YOUR YEAR`} value={n(w.days_on_track)} line={<><span className={s.recapOf}>of {count(w.days_counted, 'day')} on track</span>{onTrackMeans(mustRule)}</>} large />
            </div>
            <ul className={s.wrapped}>
              <li>
                <span className={s.wrappedValue}>{n(w.best_streak)}</span> {w.best_streak === 1 ? 'day' : 'days'}, your longest run on track
              </li>
              <li>
                <span className={s.wrappedValue}>{n(w.perfect_days)}</span> perfect {w.perfect_days === 1 ? 'day' : 'days'}
              </li>
              <li>
                <span className={s.wrappedValue}>{n(w.xp)}</span> XP earned
              </li>
              <li>
                <span className={s.wrappedValue}>{w.goals_hit}</span> of {count(w.goals_set, 'goal')} hit
              </li>
              {w.belts.length > 0 && (
                <li>
                  <span className={s.wrappedValue}>{w.belts.map((b) => b[0]!.toUpperCase() + b.slice(1)).join(', ')}</span>{' '}
                  {w.belts.length === 1 ? 'belt' : 'belts'} reached
                </li>
              )}
            </ul>
            <div className={s.reviewActions}>
              <Button
                block
                variant="secondary"
                onClick={() =>
                  share(async () => {
                    const belt = w.belts[w.belts.length - 1];
                    return wrappedCard({ year, onTrack: w.days_on_track, counted: w.days_counted, bestStreak: w.best_streak, perfect: w.perfect_days,
                      ...(belt ? { belt: belt[0]!.toUpperCase() + belt.slice(1) } : {}) }, await myDays(space.id, userId, `${year}-01-01`, `${year}-12-31`));
                  })
                }
              >
                Share my year
              </Button>
            </div>
          </>
        )}
      </div>
      {sheet}
    </>
  );
}
