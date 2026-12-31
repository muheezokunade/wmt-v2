import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ScreenSkeleton, SubHeader, LoadError } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { useShareCard } from '../../components/useShareCard';
import { BELTS } from '../../lib/beltDefinitions';
import { myDays } from '../../lib/cardData';
import { buddyOf, familyTitle, useMyFamily } from '../../lib/families';
import { isoDate } from '../../lib/goals';
import { useOnboarding } from '../../lib/onboardingState';
import { startedCard, wrappedCard } from '../../lib/shareCard';
import { useProfile } from '../../lib/you';
import { useWrapExtras, type WrapExtras } from '../../lib/yearWrap';
import { useWrapped, type Wrapped } from '../../lib/wrapped';
import s from './Goals.module.css';
import w from './YearWrap.module.css';

const n = (x: number) => x.toLocaleString('en-GB');
const belt = (name: string) => name[0]!.toUpperCase() + name.slice(1);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** `big` is a number and `words` is anything else: one or the other. */
type Slide = { label: string; big?: string; words?: string; mark?: string; line?: string; detail?: string; months?: number[] };
type Me = { name: string | null; family: string | null; buddy: string | null; /** Joined as the year was ending. */ late: boolean; /** The year isn't over: its last day isn't in yet. */ open: boolean };

/**
 * YEAR-WRAP (Muheez, 31 Dec): one moment to a slide. Only what they did: a number of nothing gets no slide, and a missed
 * day is only ever said as the day they came back.
 */
function slides(year: number, y: Wrapped, x: WrapExtras | undefined, me: Me): Slide[] {
  const top = y.belts[y.belts.length - 1];
  const best = x ? Math.max(...x.months) : 0;
  const month = x ? x.months.indexOf(best) : -1;
  const hello: Slide = { label: `Your ${year} in WMT`, words: me.name ? `${me.name}, this was your year.` : 'This was your year.', line: 'Before you move, look back.',
    ...(me.open ? { detail: 'Today joins in once it closes.' } : {}) };
  const nothingYet = !y.days_on_track && !x?.ticks;
  const together = nothingYet && me.late ? 'You won’t do it alone' : 'You didn’t do it alone';
  const people: Slide[] = me.family ? [{ label: together, words: me.family, line: me.buddy ? `And ${me.buddy}, your buddy.` : 'Your people in WMT.' }]
    : me.buddy ? [{ label: together, words: me.buddy, line: 'Your buddy in WMT.' }] : [];
  const bye: Slide = { label: 'And now', words: `${year + 1}.`, line: 'May Allaah accept what you did, and put barakah in what’s next.' };
  if (nothingYet && me.late) {
    return [
      { ...hello, words: me.name ? `${me.name}, you’re here.` : 'You’re here.', line: `And ${year} wasn’t even over.`, detail: undefined },
      { label: 'Your first move', words: 'Some people wait for January.', line: 'You didn’t.' },
      ...people,
      bye,
    ];
  }
  // Here for longer, with nothing to count: no number, no reason asked, and never "you didn't wait for January".
  if (nothingYet) return [{ ...hello, words: me.name ? `${me.name}, you’re still here.` : 'You’re still here.', line: `Whatever ${year} held, you stayed.`, detail: undefined }, ...people, bye];
  return [
    hello,
    ...(x?.ticks ? [{ label: 'The small things', big: n(x.ticks), line: `${x.ticks === 1 ? 'thing' : 'things'} ticked, one at a time.`, detail: 'Nobody clapped for most of them. You did them anyway.' }] : []),
    ...(x?.top ? [{ label: 'You kept coming back to', words: x.top.title, line: `${n(x.top.times)} times this year.` }] : []),
    ...(y.days_on_track ? [{ label: 'You kept your word', big: n(y.days_on_track), line: `${y.days_on_track === 1 ? 'day' : 'days'} on track.`,
      ...(y.perfect_days ? { detail: `On ${n(y.perfect_days)} of them, you did everything.` } : {}) }] : []),
    ...(x && best >= 3 ? [{ label: 'Your strongest month', words: MONTHS[month]!, line: `${best} days on track.`, ...(x.months.filter(Boolean).length > 1 ? { months: x.months } : {}) }] : []),
    ...(y.best_streak > 1 ? [{ label: 'Your longest run', big: n(y.best_streak), line: 'days on track in a row.' }] : []),
    // Never how many times: that would be a count of misses.
    ...(x?.comebacks ? [{ label: 'You came back', words: 'You got back up.', line: 'You missed some days, then showed up again.', detail: 'You don’t have to be perfect here. You have to come back.' }] : []),
    ...(y.goals_hit ? [{ label: 'You finished what you started', big: n(y.goals_hit), line: `${y.goals_hit === 1 ? 'goal' : 'goals'} hit.` }] : []),
    ...(top ? [{ label: 'Your belt', words: belt(top), mark: top, line: 'You earned it.', ...(y.belts.length > 1 ? { detail: `This year: ${y.belts.map(belt).join(', ')}.` } : {}) }] : []),
    ...people,
    bye,
  ];
}

function Slides({ year, all, onShare }: { year: number; all: Slide[]; onShare: (() => void) | null }) {
  const [at, setAt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const now = Math.min(at, all.length - 1);
  const slide = all[now]!;
  const last = now === all.length - 1;
  useEffect(() => { heading.current?.focus(); }, [now]);
  const colour = BELTS.find((b) => b.name.toLowerCase() === slide.mark)?.color;
  const most = Math.max(1, ...(slide.months ?? []));

  return (
    <section className={w.screen} aria-label={`${year} Wrap`}>
      <div className={w.sky} style={{ '--dawn': all.length > 1 ? now / (all.length - 1) : 1 } as CSSProperties} aria-hidden="true" />
      <div className={w.frame}>
        <header>
          <nav className={w.progress} aria-label="Wrap slides">
            {all.map(({ label }, i) => (
              <button key={label} type="button" data-filled={i <= now} aria-label={`Slide ${i + 1}: ${label}`} aria-current={i === now ? 'step' : undefined} onClick={() => setAt(i)} />
            ))}
          </nav>
          <div className={w.top}>
            <strong>{year} Wrap</strong>
            <Link to="/today" className={w.close} aria-label="Close Wrap">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </Link>
          </div>
        </header>
        <div className={w.content} key={now}>
          <h1 tabIndex={-1} ref={heading} className={w.kicker}>{slide.label}</h1>
          {slide.big && <p className={w.big}>{slide.big}</p>}
          {slide.words && <p className={`${w.words} ${slide.words.length > 24 ? w.long : ''}`}>{colour && <span className={w.belt} style={{ background: colour }} aria-hidden="true" />}{slide.words}</p>}
          {slide.line && <p className={w.line}>{slide.line}</p>}
          {slide.detail && <p className={w.detail}>{slide.detail}</p>}
          {slide.months && (
            <ol className={w.months} aria-label="Days on track each month">
              {slide.months.map((days, i) => (
                <li key={MONTHS[i]} data-best={days === most} aria-label={`${MONTHS[i]}: ${days}`}>
                  <span className={w.bar} style={{ height: `${Math.round((days / most) * 110)}px` }} />
                  <span aria-hidden="true">{MONTHS[i]![0]}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <footer className={w.actions}>
          {last ? <Link className={w.button} to="/today">Done</Link>
            : now > 0 && <button type="button" className={w.button} onClick={() => setAt(now - 1)}>Previous</button>}
          {last ? onShare && <button type="button" className={`${w.button} ${w.main}`} onClick={onShare}>Share my year</button>
            : <button type="button" className={`${w.button} ${w.main}`} onClick={() => setAt(now + 1)}>{now ? 'Next' : 'Start'}</button>}
        </footer>
      </div>
    </section>
  );
}

/** G-13 (part 2): your year (07 C14), and its share card (G-11). */
export function Component() {
  const { year: param } = useParams();
  const year = Number(param) || new Date().getFullYear();
  const space = useSpace();
  const userId = useAuth().user?.id ?? null;
  const query = useWrapped(space.id, userId, year);
  const extras = useWrapExtras(space.id, userId, year);
  const profile = useProfile(userId);
  const family = useMyFamily(space.id, userId);
  const onboarding = useOnboarding(space.id, userId);
  const { share, sheet } = useShareCard();
  const y = query.data;

  const page = (children: ReactNode) => (
    <>
      <SubHeader title={`${year} Wrap`} subline="Your year in WMT" backTo="/goals/year" />
      <div className={s.body}>{children}</div>
    </>
  );
  if (notLoaded(query)) return page(<LoadError what={`your ${year} Wrap`} reads={[query]} />);
  // Everything together, so a slide never appears halfway through. If only the extra reads can't come, the year still opens.
  if (!y || extras.isLoading || profile.isLoading || family.isLoading) return page(<ScreenSkeleton label="Loading your year" rows={3} />);

  const joined = profile.data?.created_at;
  const hereThen = joined ? isoDate(new Date(joined)) <= `${year}-12-31` : false;
  if (!y.days_counted && !extras.data?.ticks && !hereThen) return page(<p className={s.empty}>No days counted in {year}.</p>);

  // A member moved from the old app has a December account here, however long they've been in WMT. Not known yet: not late.
  const late = hereThen && joined !== undefined && isoDate(new Date(joined)) >= `${year}-12-01` && onboarding.data?.from_old_app === false;
  const buddy = family.data && userId ? buddyOf(family.data, userId)?.firstName ?? null : null;
  const top = y.belts[y.belts.length - 1];
  const me: Me = { name: profile.data?.first_name ?? null, family: family.data ? familyTitle(family.data.name) : null, buddy, late, open: isoDate(new Date()) <= `${year}-12-31` };
  return (
    <>
      <Slides year={year} all={slides(year, y, extras.data, me)} onShare={y.days_on_track || late ? () => share(async () => (y.days_on_track
        ? wrappedCard({ year, onTrack: y.days_on_track, bestStreak: y.best_streak, perfect: y.perfect_days, ...(top ? { belt: belt(top) } : {}) },
          await myDays(space.id, userId, `${year}-01-01`, `${year}-12-31`))
        : startedCard(year))) : null} />
      {sheet}
    </>
  );
}
