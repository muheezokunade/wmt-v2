import { openLine, openingStarts, useGoalOpening } from '../../lib/goalOpening';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ButtonLink, EmptyState, GoalRing, Hero, Row, Skeleton, TabHeader, Tabs, LoadError, skyEnd, useThemed, Tag } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { wrapYear } from '../../lib/wrapDay';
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
  nothingCarries,
  PILLARS,
  useGoalProgress,
  useGoals,
  usePastMonths,
  startDay,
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
import { useMyInitials, useProfile } from '../../lib/you';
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
  // YEAR-WRAP: not in January for someone who joined in the new year: they have no Wrap of the one before.
  const joined = useProfile(auth.user?.id ?? null).data?.created_at;
  const wrapped = joined && new Date(joined).getFullYear() > wrapYear(today) ? null : themed ? (
    <div className={s.wrappedRow}>
      <Row title={`Your ${wrapYear(today)} Wrap`} subline="Your year in WMT" to={`/goals/wrapped/${wrapYear(today)}`} />
    </div>
  ) : (
    <p className={s.empty}>
      <Link to={`/goals/wrapped/${wrapYear(today)}`} className={s.textLink}>
        Your {wrapYear(today)} Wrap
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
  // GOAL-WINDOW-OWNER: open in the middle of the month, for them.
  const opening = useGoalOpening(spaceId, userId).data;
  const opened = win.open ? null : openingStarts(opening, today, month);
  const themed = useThemed();
  const motion = useMotion();
  const name = monthName(month).toUpperCase();
  // On the last day from noon: is the new month planned, or carried on, already? On the 1st, with no goals yet: did last
  // month have any to bring?
  const onThe1st = win.open && win.month === month;
  // GOAL-SAVED: on the month's last day a new goal is for the next one, so that month's goals show too, all day.
  const nextGoals = useGoals(spaceId, userId, nextMonthStart(today), left === 0);
  const ahead = left === 0 && <NextMonth goals={nextGoals.data} failed={notLoaded(nextGoals)} again={nextGoals} month={nextMonthStart(today)} today={today} />;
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
    // GOAL-SAVED: nothing this month, and next month's are set already.
    if (left === 0 && nextGoals.isLoading) return <div aria-busy="true" style={{ minHeight: 200, marginTop: 16 }} />;
    if (left === 0 && nextGoals.data?.length) {
      return (
        <div data-sky-end="" ref={skyEnd}>
          {ahead}
          <div style={{ marginTop: 16 }}><ButtonLink to="/goals/new" block variant="secondary">Add another goal</ButtonLink></div>
          <CoachOffer />
        </div>
      );
    }
    return (
      <div data-sky-end="" ref={skyEnd} >
        {/* TEN-DAYS: on the 1st, last month's goals can still be kept until noon. That comes first. */}
        {planning && lastGoals.data?.every(nothingCarries) ? <p className={s.empty}>Last month’s goals have ended. You can set one again until noon today.</p> : planning ? <p className={s.empty}>You can still bring last month&apos;s goals into {monthName(month)}. Keep, change or drop them by noon today.</p> : <p className={s.empty}>Your month starts with one goal.</p>}
        {planning && <ButtonLink to="/goals/plan" block>Plan {monthName(month)}</ButtonLink>}
        <div style={planning ? { marginTop: 10 } : undefined}>
          <ButtonLink to="/goals/new" block variant={planning ? 'secondary' : undefined}>
            Add a goal
          </ButtonLink>
        </div>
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
      {opening && opened && <p className={`${s.planNote} ${s.openNote}`}>{openLine(opening, opened, today)}</p>}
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
      {ahead}
      {/* UI audit finding 37: the rings already show progress; one short line about when goals can change. */}
      {!win.open && !opened && <p className={s.windowLine}>{windowSentence(win, addStarts(today, month) !== null)}</p>}
      {/* G-WR: the weekly review card, when the Space has it on (the designs' "Weekly review · Sunday"). */}
      <WeeklyCard review={weekly} />
      {/* G-13, N-38: the month review, a card once it can be saved (the month's last 3 days) and one quiet line before. */}
      {!usual ? null : left > 2 ? <p className={s.windowLine}>Your {monthName(month)} review opens {shortDay(reviewOpens(today))}.</p> : <MonthCard month={month} />}
      {/* A new goal starts the next day, so on the month's last day it's for next month (Claude 5's review). */}
      <Link to={left === 0 ? `/goals/new?month=${nextMonthStart(today)}` : '/goals/new'} className={`${s.lookOnly} ${s.addGoal}`}>
        + Add a goal for {monthName(left === 0 ? nextMonthStart(today) : month)}
      </Link>
      <CoachOffer />
    </>
  );
}

/** GOAL-SAVED: on the month's last day, the goals already saved for the next one, so nobody wonders or adds them twice. */
function NextMonth({ goals, failed, again, month, today }: { goals: Goal[] | undefined; failed: boolean; again: { refetch: () => unknown }; month: string; today: Date }) {
  if (failed) return <LoadError what={`your ${monthName(month)} goals`} reads={[again]} />;
  if (!goals?.length) return null;
  return (
    <section aria-labelledby="next-month-goals">
      <div className={s.sectionHead}><h2 id="next-month-goals">Your {monthName(month)} goals</h2></div>
      <p className={s.nextMonthLine}>Saved. {goals.length === 1 ? 'It starts' : 'They start'} {startDay(new Date(`${month}T12:00:00`), today)}.</p>
      {goals.map((goal) => <GoalItem key={goal.id} goal={goal} ticks={0} />)}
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
          <Link to={`/goals/${goal.id}/edit${goal.month > isoDate(new Date()) ? `?month=${goal.month}` : ''}`} className={s.textLink}>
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
