import { useParams } from 'react-router-dom';
import { useState } from 'react';
import { Button, Hero, ScreenSkeleton, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { shareCard, wrappedCard } from '../../lib/shareCard';
import { useWrapped } from '../../lib/wrapped';
import s from './Goals.module.css';

const n = (x: number) => x.toLocaleString('en-GB');

/** G-13 (part 2): your year in a few numbers (07 C14), and its share card (G-11). */
export function Component() {
  const { year: param } = useParams();
  const year = Number(param) || new Date().getFullYear();
  const space = useSpace();
  const auth = useAuth();
  const w = useWrapped(space.id, auth.user?.id ?? null, year).data;
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <>
      <SubHeader title={`${year} Wrapped`} subline="Your year in WMT" backTo="/goals/year" />
      <div className={s.body}>
        {!w ? (
          <ScreenSkeleton label="Loading your year" rows={3} />
        ) : (
          <>
            <div className={s.heroBleed}>
              <Hero label={`${year} · YOUR YEAR`} value={n(w.days_on_track)} unit={` of ${n(w.days_counted)} days`} line="on track" large />
            </div>
            <ul className={s.wrapped}>
              <li>
                <span className={s.wrappedValue}>{n(w.best_streak)}</span> days, your longest run on track
              </li>
              <li>
                <span className={s.wrappedValue}>{n(w.perfect_days)}</span> perfect days
              </li>
              <li>
                <span className={s.wrappedValue}>{n(w.xp)}</span> XP earned
              </li>
              <li>
                <span className={s.wrappedValue}>{w.goals_hit}</span> of {w.goals_set} goals hit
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
                  void shareCard(wrappedCard(year, w.days_on_track, w.days_counted, w.best_streak, w.perfect_days)).catch(() =>
                    setNotice("We couldn't make the card on this phone. Try again later."),
                  )
                }
              >
                Share my year
              </Button>
            </div>
            {notice && (
              <p className={s.empty} role="alert">
                {notice}
              </p>
            )}
          </>
        )}
      </div>
    </>
  );
}
