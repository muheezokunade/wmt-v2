import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ButtonLink, EmptyState, GoalRing, Hero, Row, Skeleton, TabHeader, Tabs, LoadError, skyEnd, useThemed, Tag } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { keptPlan } from '../../lib/planDraft';
import { useMotion } from '../../lib/motion';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import {
  actionWhen,
  addStarts,
  daysLeftInMonth,
  goalPercent,
  monthGone,
  monthPercent,
  reviewOpens,
  shortDay,
  goalWindow,
  isoDate,
  monthName,
  monthStart,
  nextMonthStart,
  PILLARS,
  useGoalProgress,
  useGoals,
  usePastMonths,
  startsLine,
  windowSentence,
  type Goal,
  withCommas,
} from '../../lib/goals';
import { CardOffer } from '../../components/CardOffer';
import { CoachOffer } from '../../components/CoachOffer';
import { useShareCard, type CardSource } from '../../components/useShareCard';
import { goalAchievedCard } from '../../lib/shareCard';
import { aboutPrayer, planningYear, useMyShareCards, type MyShareCards } from '../../lib/shareCards';
import { YearGoals } from '../goals/YearGoals';
import s from '../goals/Goals.module.css';
import { useUnreadCount } from '../../lib/inbox';
import { useMyInitials } from '../../lib/you';
import { useWeeklyReview, type WeeklyReview } from '../../lib/weeklyReview';
import { lateFirstMonth, useMyFirstDay } from '../../lib/monthReview';

const VIEWS = [
  { id: '/goals', label: 'This month' },
  { id: '/goals/year', label: 'Year' },
  { id: '/goals/archive', label: 'Archive' },
];

/** Goals tab (07 Part B; canvas Goals): This month, Year, Archive. */
export function Component() {
  const unread = useUnreadCount();
  const myInitials = useMyInitials();
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  // What the last screen saved ("Added. It starts …"), said once: a reload or coming back doesn't repeat it.
  const [said, setSaid] = useState('');
  useEffect(() => {
    const line = (state as { said?: string } | null)?.said;
    if (!line) return;
    setSaid(line);
    navigate(pathname, { replace: true, state: null });
  }, [state, pathname, navigate]);
  const here = pathname.replace(/^\/dev/, '');
  const view = VIEWS.some((v) => v.id === here) ? here : '/goals';
  const space = useSpace();
  const auth = useAuth();
  const today = new Date();
  const month = monthStart(today);
  const goals = useGoals(space.id, auth.user?.id ?? null, month);
  const progress = useGoalProgress(space.id, auth.user?.id ?? null, month);
  const count = goals.data?.length;
  const cards = useMyShareCards(space.id, auth.user?.id);
  const weekly = useWeeklyReview(space.id, auth.user?.id ?? null);
  // N-09: the whole page comes in one go. A share offer or the weekly card coming in later pushed everything under it down.
  const mainLoading = goals.isLoading || progress.isLoading;
  const extrasLoading = Boolean(goals.data?.length) && (weekly.isLoading || Boolean(cards.loading));
  const extrasLate = useLate(!mainLoading && extrasLoading);
  const loading = mainLoading || (extrasLoading && !extrasLate);
  const { share, sheet } = useShareCard();
  const themed = useThemed();

  // G-13: the year Wrapped. UI-03: in Dawn and Dusk a card with a chevron, so it reads as something to tap; Plain and
  // looks-off keep main's link.
  const wrapped = themed ? (
    <div className={s.wrappedRow}>
      <Row title={`Your ${today.getFullYear()} Wrapped`} subline="Your year in WMT" to={`/goals/wrapped/${today.getFullYear()}`} />
    </div>
  ) : (
    <p className={s.empty}>
      <Link to={`/goals/wrapped/${today.getFullYear()}`} className={s.textLink}>
        Your {today.getFullYear()} Wrapped
      </Link>
    </p>
  );

  return (
    <>
      <TabHeader
        title="Goals"
        subline={view === '/goals/year' ? 'Your year' : view === '/goals/archive' ? 'Your past months' : count === undefined ? '\u00a0' : count === 1 ? '1 goal this month' : `${count} goals this month`}
        unread={unread}
        initials={myInitials}
        add={{ label: 'Add a goal', onClick: () => navigate('/goals/new') }}
      />
      <Tabs label="Goal views" tabs={VIEWS} value={view} onChange={(id) => navigate(id)} />
      <div className={s.body}>
        {said && view === '/goals' && <p className={s.said} role="status">{said}</p>}
        {view === '/goals' && (notLoaded(goals) || notLoaded(progress)) && <LoadError what="your goals" reads={[goals, progress]} />}
        {view === '/goals' && !notLoaded(goals) && !notLoaded(progress) && <ThisMonth spaceId={space.id} userId={auth.user?.id ?? null} goals={goals.data} ticks={progress.data} loading={loading} today={today} month={month} weekly={weekly.data} cards={cards} share={share} />}
        {/* Design 2 (Muheez, 22 Dec): the year's goals always show; only their share card waits for the cards switch. */}
        {view === '/goals/year' && (
          <>
            <YearGoals spaceId={space.id} userId={auth.user?.id ?? null} year={planningYear(today)} share={cards.on ? share : undefined} />
            {wrapped}
          </>
        )}
        {view === '/goals/archive' && <Archive spaceId={space.id} userId={auth.user?.id ?? null} before={month} />}
      </div>
      {sheet}
    </>
  );
}

/** The goals themselves don't wait longer than this for what is only shown beside them. */
const EXTRAS_MS = 1000;

function useLate(waiting: boolean): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = window.setTimeout(() => setLate(true), EXTRAS_MS);
    return () => window.clearTimeout(timer);
  }, [waiting]);
  return late;
}

function ThisMonth({
  spaceId,
  userId,
  goals,
  ticks,
  loading,
  today,
  month,
  weekly,
  cards,
  share,
}: {
  spaceId: string;
  userId: string | null;
  goals: Goal[] | undefined;
  ticks: Map<string, number> | undefined;
  loading: boolean;
  today: Date;
  month: string;
  weekly: WeeklyReview | undefined;
  cards: MyShareCards;
  share: (card: CardSource) => void;
}) {
  const left = daysLeftInMonth(today);
  const win = goalWindow(today);
  const themed = useThemed();
  const motion = useMotion();
  const name = monthName(month).toUpperCase();
  // On the last day from noon: is the new month planned, or carried on, already? On the 1st, with no goals yet: did last
  // month have any to bring?
  const onThe1st = win.open && win.month === month;
  const nextGoals = useGoals(spaceId, userId, win.month, win.open && !onThe1st);
  // START-DAY (Reviewer, #830 28 Dec 16:22): in the month's last 7 days, goals already saved for next month show in their own
  // small part until it begins, so one saved for the 1st never seems lost.
  const upcoming = nextMonthStart(today);
  const upcomingGoals = useGoals(spaceId, userId, upcoming, left < 7);
  const coming = left < 7 && upcomingGoals.data?.length ? upcomingGoals.data : null;
  // With this month's goals the sentence about changing them is already said below them; with none, the part says it.
  const comingPart = coming && <ComingMonth goals={coming} month={upcoming} today={today} withWindow={!goals?.length} />;
  const lastMonth = isoDate(new Date(today.getFullYear(), today.getMonth() - 1, 1));
  const lastGoals = useGoals(spaceId, userId, lastMonth, onThe1st && !loading && !goals?.length);
  const planned = win.open && (onThe1st || keptPlan(userId, spaceId, win.month).confirmed || nextGoals.data?.some((g) => g.kept_from));
  // FIRST-MONTH: a month they joined after the 25th of has no "month gone" bar and no review. Until it's known, neither shows,
  // so a newcomer never sees them come and go; for everyone else they appear a moment later.
  const firstDay = useMyFirstDay(spaceId, userId ?? undefined);
  const usual = firstDay.isSuccess ? !lateFirstMonth(month, firstDay.data, isoDate(today)) : !firstDay.isLoading;

  // UI-MOTION: with the motion switch on, the loading space looks like the goals it becomes.
  if (loading) return motion ? <GoalsSkeleton /> : <div aria-busy="true" style={{ minHeight: 200, marginTop: 16 }} />;

  if (!goals?.length) {
    if (lastGoals.isLoading) return <div aria-busy="true" style={{ minHeight: 200, marginTop: 16 }} />;
    const planning = onThe1st && lastGoals.data?.length !== 0;
    return (
      <div data-sky-end="" ref={skyEnd} >
        {/* TEN-DAYS: on the 1st, last month's goals can still be kept until noon. That comes first. */}
        {planning ? <p className={s.empty}>You can still bring last month&apos;s goals into {monthName(month)}. Keep, change or drop them by noon today.</p> : <p className={s.empty}>Your month starts with one goal.</p>}
        {planning && <ButtonLink to="/goals/plan" block>Plan {monthName(month)}</ButtonLink>}
        <div style={planning ? { marginTop: 10 } : undefined}>
          <ButtonLink to="/goals/new" block variant={planning ? 'secondary' : undefined}>
            Add a goal
          </ButtonLink>
        </div>
        {comingPart}
        <CoachOffer />
      </div>
    );
  }

  const pcts = goals.map((g) => goalPercent(ticks?.get(g.id) ?? 0, g.target_value));
  const monthPct = monthPercent(goals, ticks ?? new Map());

  return (
    <>
      <div data-sky-end="" ref={skyEnd} className={s.heroBleed}>
        <Hero
          label={`${name} · ${left === 0 ? 'LAST DAY' : left === 1 ? '1 DAY LEFT' : `${left} DAYS LEFT`}`}
          value={String(monthPct)}
          unit="%"
          line={usual ? <>of the way to this month&apos;s targets<br />{monthGone(today)}% of the month gone</> : <>of the way to this month&apos;s targets</>}
          progress={themed && usual ? monthPct : undefined}
          mark={usual ? monthGone(today) : undefined}
          progressLabel="This month's targets"
          large
        >
          {win.open && (
            <ButtonLink to="/goals/plan" block className={s.heroButton}>
              {/* Confirmed, or carried on already: there's nothing left to plan, only to change. */}
              {planned ? `See my ${monthName(win.month)} plan` : `Plan ${monthName(win.month)}`}
            </ButtonLink>
          )}
        </Hero>
      </div>
      <div>
        {goals.map((goal) => (
          <GoalItem key={goal.id} goal={goal} ticks={ticks?.get(goal.id) ?? 0}
            // CARD-02: a goal she has reached in full. Faith goals follow the worship switch, and none about prayer.
            onShare={cards.on && !(cards.worship_hidden && goal.pillar === 'faith') && !aboutPrayer(goal) ? () => share(goalAchievedCard(
              { title: goal.title, pillar: goal.pillar, target: goal.target_value, unit: goal.target_unit, month },
              { hit: pcts.filter((p) => p === 100).length, of: goals.length },
            )) : undefined} />
        ))}
      </div>
      {comingPart}
      {/* UI audit finding 37: the rings already show progress; one short line about when goals can change. */}
      {!win.open && <p className={s.windowLine}>{windowSentence(win, addStarts(today, month) !== null)}</p>}
      {/* G-WR: the weekly review card, when the Space has it on (the designs' "Weekly review · Sunday"). */}
      <WeeklyCard review={weekly} />
      {/* G-13, N-38: the month review, a card once it can be saved (the month's last 3 days) and one quiet line before. */}
      {!usual ? null : left > 2 ? <p className={s.windowLine}>Your {monthName(month)} review opens {shortDay(reviewOpens(today))}.</p> : <MonthCard month={month} />}
      {/* A new goal starts the next day, so on the month's last day it's for next month (Claude 5's review). */}
      <Link to={left === 0 ? `/goals/new?month=${nextMonthStart(today)}` : '/goals/new'} className={`${s.lookOnly} ${s.addGoal}`}>
        {/* START-DAY: in the last 7 days New goal asks which month, so the button doesn't name one. */}
        {left >= 1 && left < 7 ? '+ Add a goal' : `+ Add a goal for ${monthName(left === 0 ? nextMonthStart(today) : month)}`}
      </Link>
      <CoachOffer />
    </>
  );
}

/** START-DAY: next month's goals, saved already, before the month begins: what they are, and when they can change. */
function ComingMonth({ goals, month, today, withWindow }: { goals: Goal[]; month: string; today: Date; withWindow: boolean }) {
  const first = new Date(`${month}T12:00:00`);
  const win = goalWindow(today);
  return (
    <section className={s.coming} aria-labelledby="coming-month">
      <h2 id="coming-month" className={s.comingTitle}>{monthName(month)} · starts {shortDay(first)}</h2>
      <ul className={s.comingList}>
        {goals.map((g) => (
          <li key={g.id}>
            {/* START-DAY (Reviewer #830 28 Dec 17:09): each opens, locked until noon on the last day, then free to change. */}
            <Link to={`/goals/${g.id}/edit?month=${month}`} className={s.comingRow}>
              <span className={`${s.legendDot} ${s[`dot_${g.pillar}`]}`} aria-hidden="true" />
              <span className={s.comingName}>{g.title}</span>
              <span className={`${s.lookOnly} ${s.chevron}`} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      {withWindow && !win.open && <p className={s.windowLine}>{windowSentence(win)}</p>}
    </section>
  );
}

function MonthCard({ month }: { month: string }) {
  return (
    <div className={s.reviewCard}>
      <p className={`${s.lookOnly} ${s.reviewEyebrow}`}>Month review</p>
      <p className={`${s.lookOnly} ${s.reviewText}`}>Look back at {monthName(month)} and choose what carries on.</p>
      <p className={s.empty}>
        <Link to={`/goals/review/${month}`} className={s.textLink}>
          Review {monthName(month)}
        </Link>
      </p>
    </div>
  );
}

/** G-WR: "Weekly review · Sunday". Open: start it (or see it, once saved). Closed: the week so far. */
function WeeklyCard({ review: r }: { review: WeeklyReview | undefined }) {
  if (!r?.enabled) return null;
  const planned = r.goals.reduce((n, g) => n + g.planned, 0);
  const done = r.goals.reduce((n, g) => n + g.done, 0);
  const text = !r.open
    ? planned
      ? `This week so far: ${done} of ${planned} days on your goals. Your review opens on Sunday.`
      : 'Your review opens on Sunday.'
    : r.review
      ? 'Done for this week. You can change it until Monday’s lock.'
      : 'Two minutes on your week, and your aims for next week.';
  return (
    <div className={`${s.reviewCard} ${s.weekCard}`}>
      <p className={s.reviewEyebrow}>Weekly review · Sunday</p>
      <p className={s.reviewText}>{text}</p>
      {r.open && (
        <p className={s.empty}>
          <Link to="/goals/week" className={s.textLink}>
            {r.review ? 'See my review' : 'Start my review'}
          </Link>
        </p>
      )}
    </div>
  );
}

function GoalItem({ goal, ticks, onShare }: { goal: Goal; ticks: number; onShare?: (() => void) | undefined }) {
  const [open, setOpen] = useState(false);
  return (
    <article className={s.goal}>
      <button type="button" className={s.goalHead} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <GoalRing percent={goalPercent(ticks, goal.target_value)} pillar={goal.pillar} label={goal.title} />
        <span className={s.goalText}>
          <span className={s.goalTitle}>{goal.title}</span>
          <span className={s.goalSub}>
            <span className={s.lookOnly}><span className={`${s.legendDot} ${s[`dot_${goal.pillar}`]}`} aria-hidden="true" />{PILLARS.find((p) => p.id === goal.pillar)?.label} · </span>
            <span>{withCommas(ticks)} of {withCommas(goal.target_value)} {goal.target_unit}</span>
          </span>
        </span>
        <span className={`${s.lookOnly} ${s.chevron}`} aria-hidden="true" />
      </button>
      {onShare && goalPercent(ticks, goal.target_value) === 100 && (
        <CardOffer text="Goal reached, alhamdulillah." label={`Share “${goal.title}”`} onShare={onShare} />
      )}
      {open && (
        <div className={s.actions}>
          {/* CHANGE-REQUEST: a deleted last action leaves the goal with none; it asks her to add one. */}
          {goal.actions.length === 0 && <p className={s.when}>This goal has no actions. Add one to keep working on it.</p>}
          {goal.actions.map((action) => (
            <div key={action.id} className={s.actionLine}>
              <span>{action.title}</span>
              {action.must && <Tag kind="must" />}
              <span className={s.when}>{actionWhen(action)}{startsLine(action, new Date())}</span>
            </div>
          ))}
          <Link to={`/goals/${goal.id}/edit`} className={s.textLink}>
            Edit goal
          </Link>
        </div>
      )}
    </article>
  );
}

/** UI-MOTION: the Goals loading outline: a ring and two lines per goal, in the list's own spacing. */
function GoalsSkeleton() {
  return (
    <div aria-busy="true" role="status" className={s.goalsSkeleton}>
      <span className={s.srOnlyText}>Loading your goals</span>
      {[0, 1, 2].map((i) => (
        <div key={i} className={s.goalSkeleton}>
          <Skeleton className={s.goalSkeletonRing} />
          <span className={s.goalSkeletonLines}>
            <Skeleton width={`${62 - i * 9}%`} height={14} />
            <Skeleton width={`${40 + i * 6}%`} height={12} />
          </span>
        </div>
      ))}
    </div>
  );
}

function Archive({ spaceId, userId, before }: { spaceId: string; userId: string | null; before: string }) {
  const months = usePastMonths(spaceId, userId, before);
  const motion = useMotion();
  if (months.isLoading) return motion ? <GoalsSkeleton /> : <div aria-busy="true" style={{ minHeight: 200 }} />;
  if (notLoaded(months)) return <LoadError what="your past months" reads={[months]} />;
  if (!months.data?.length) {
    // N-05: a drawing, the sentence, and somewhere to go.
    return (
      <div data-sky-end="" ref={skyEnd}>
        <EmptyState art="season" action={<ButtonLink to="/goals" variant="secondary">See this month&apos;s goals</ButtonLink>}>
          Past months show here once a month has ended.
        </EmptyState>
      </div>
    );
  }
  return (
    <div>
      {/* The sky is the page's, so all three tabs carry it; here it's a strip above the list. */}
      <div data-sky-end="" ref={skyEnd} />
      {months.data.map((m) => (
        <div key={m.month} className={s.goal} style={{ padding: '18px 0' }}>
          <span className={s.goalTitle}>
            {monthName(m.month)} {m.month.slice(0, 4)}
          </span>
          <span className={s.goalSub}>{m.goals === 1 ? '1 goal' : `${m.goals} goals`}</span>
        </div>
      ))}
    </div>
  );
}
