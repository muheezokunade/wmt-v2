import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, ButtonLink, ScreenSkeleton, SubHeader, LoadError } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { useShareCard } from '../../components/useShareCard';
import { myDays } from '../../lib/cardData';
import { wrappedCard } from '../../lib/shareCard';
import { count, onTrackOnly, perfectMeans } from '../../lib/monthReview';
import { apartOn, usePrayersApartFrom } from '../../lib/prayersApartDay';
import { useProfile } from '../../lib/you';
import { useMustRule } from '../../lib/today';
import { useWrapped, type Wrapped } from '../../lib/wrapped';
import story from '../story/Story.module.css';
import s from './Goals.module.css';

const n = (x: number) => x.toLocaleString('en-GB');
const belt = (name: string) => name[0]!.toUpperCase() + name.slice(1);

type Slide = { label: string; value: string; line: string; detail?: string };

/** One number to a slide, ending on the belt. A run, perfect days or XP of nothing gets no slide. */
function slides(w: Wrapped, mustRule: boolean, apart = false, sister = false): Slide[] {
  const top = w.belts[w.belts.length - 1];
  return [
    { label: 'Your year', value: n(w.days_on_track), line: `of ${count(w.days_counted, 'day')} on track`, detail: onTrackOnly(mustRule, apart, sister) },
    ...(w.best_streak ? [{ label: 'Your longest run', value: n(w.best_streak), line: `${w.best_streak === 1 ? 'day' : 'days'} on track in a row` }] : []),
    ...(w.perfect_days ? [{ label: 'Your perfect days', value: n(w.perfect_days), line: `perfect ${w.perfect_days === 1 ? 'day' : 'days'}`, detail: perfectMeans(apart) }] : []),
    ...(w.goals_set ? [{ label: 'Your goals', value: n(w.goals_hit), line: `of ${count(w.goals_set, 'goal')} hit` }] : []),
    ...(w.xp ? [{ label: 'Your XP', value: n(w.xp), line: 'XP earned' }] : []),
    ...(top ? [{ label: w.belts.length === 1 ? 'Your belt' : 'Your belts', value: belt(top), line: 'belt reached',
      ...(w.belts.length > 1 ? { detail: `This year: ${w.belts.map(belt).join(', ')}.` } : {}) }] : []),
  ];
}

function Slides({ year, all, onShare }: { year: number; all: Slide[]; onShare: () => void }) {
  const [at, setAt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const now = Math.min(at, all.length - 1);
  const slide = all[now]!;
  const last = now === all.length - 1;
  useEffect(() => { heading.current?.focus(); }, [now]);

  return (
    <section className={story.screen} aria-label={`${year} Wrapped`}>
      <div className={story.frame}>
        <header>
          <nav className={story.progress} style={{ gridTemplateColumns: `repeat(${all.length}, minmax(0, 1fr))` }} aria-label="Wrapped slides">
            {all.map(({ label }, i) => (
              <button key={label} type="button" style={{ minHeight: 44 }} data-filled={i <= now} aria-label={`Slide ${i + 1}: ${label}`} aria-current={i === now ? 'step' : undefined} onClick={() => setAt(i)} />
            ))}
          </nav>
          <div className={story.top}>
            <strong>{year} Wrapped</strong>
            <ButtonLink variant="soft" to="/goals/year" aria-label="Close Wrapped">×</ButtonLink>
          </div>
        </header>
        <div className={story.content}>
          <h1 tabIndex={-1} ref={heading} className={story.kicker}>{now + 1} of {all.length} · {slide.label}</h1>
          <p className={story.stat}><strong>{slide.value}</strong></p>
          <p className={story.headline}>{slide.line}</p>
          {slide.detail && <p className={story.detail}>{slide.detail}</p>}
        </div>
        <footer>
          <div className={story.actions}>
            {last ? <ButtonLink variant="secondary" to="/goals/year">Done</ButtonLink>
              : <Button variant="secondary" disabled={now === 0} onClick={() => setAt(now - 1)}>Previous</Button>}
            {last ? <Button onClick={onShare}>Share my year</Button> : <Button onClick={() => setAt(now + 1)}>Next</Button>}
          </div>
        </footer>
      </div>
    </section>
  );
}

/** G-13 (part 2): your year (07 C14), one number to a slide (M-11), and its share card (G-11). */
export function Component() {
  const { year: param } = useParams();
  const year = Number(param) || new Date().getFullYear();
  const space = useSpace();
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const query = useWrapped(space.id, userId, year);
  const w = query.data;
  const mustRule = useMustRule(space.id).data ?? true;
  // SAYS-OTHERWISE 4 and 5: a whole year under the prayers' rule gets its words.
  const apart = apartOn(usePrayersApartFrom(space.id).data, `${year}-01-01`);
  const sister = useProfile(userId).data?.gender === 'sister';
  const { share, sheet } = useShareCard();

  if (w && w.days_counted > 0) {
    const top = w.belts[w.belts.length - 1];
    return (
      <>
        <Slides year={year} all={slides(w, mustRule, apart, sister)} onShare={() => share(async () =>
          wrappedCard({ year, onTrack: w.days_on_track, counted: w.days_counted, bestStreak: w.best_streak, perfect: w.perfect_days,
            ...(top ? { belt: belt(top) } : {}) }, await myDays(space.id, userId, `${year}-01-01`, `${year}-12-31`)))} />
        {sheet}
      </>
    );
  }
  return (
    <>
      <SubHeader title={`${year} Wrapped`} subline="Your year in WMT" backTo="/goals/year" />
      <div className={s.body}>
        {notLoaded(query) ? (
          <LoadError what={`your ${year} Wrapped`} reads={[query]} />
        ) : !w ? (
          <ScreenSkeleton label="Loading your year" rows={3} />
        ) : (
          <p className={s.empty}>{year < new Date().getFullYear() ? `No days counted in ${year}.` : `Your ${year} Wrapped fills in as you go.`}</p>
        )}
      </div>
    </>
  );
}
