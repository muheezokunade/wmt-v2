import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ButtonLink, GoalRing, Hero, TabHeader, Tabs } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import {
  actionWhen,
  daysLeftInMonth,
  goalPercent,
  goalWindow,
  monthName,
  monthStart,
  useGoalProgress,
  useGoals,
  usePastMonths,
  windowSentence,
  type Goal,
} from '../../lib/goals';
import s from '../goals/Goals.module.css';
import { useUnreadCount } from '../../lib/inbox';
import { useMyInitials } from '../../lib/you';

const VIEWS = [
  { id: '/goals', label: 'This month' },
  { id: '/goals/year', label: 'Year' },
  { id: '/goals/archive', label: 'Archive' },
];

/** Goals tab (07 Part B; canvas Goals): This month, Year, Archive. */
export function Component() {
  const unread = useUnreadCount();
  const myInitials = useMyInitials();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const view = VIEWS.some((v) => v.id === pathname) ? pathname : '/goals';
  const space = useSpace();
  const auth = useAuth();
  const today = new Date();
  const month = monthStart(today);
  const goals = useGoals(space.id, auth.user?.id ?? null, month);
  const progress = useGoalProgress(space.id, auth.user?.id ?? null, month);
  const count = goals.data?.length ?? 0;

  return (
    <>
      <TabHeader
        title="Goals"
        subline={count === 1 ? '1 goal this month' : `${count} goals this month`}
        unread={unread}
        initials={myInitials}
        add={{ label: 'Add a goal', onClick: () => navigate('/goals/new') }}
      />
      <Tabs label="Goal views" tabs={VIEWS} value={view} onChange={(id) => navigate(id)} />
      <div className={s.body}>
        {view === '/goals' && <ThisMonth goals={goals.data} ticks={progress.data} loading={goals.isLoading} today={today} month={month} />}
        {view === '/goals/year' && (
          <>
            <p className={s.empty}>Your year goals come from Goal-Setting Night. Each month's goals feed them.</p>
            {/* G-13: the year Wrapped. */}
            <p className={s.empty}>
              <Link to={`/goals/wrapped/${today.getFullYear()}`} className={s.textLink}>
                Your {today.getFullYear()} Wrapped
              </Link>
            </p>
          </>
        )}
        {view === '/goals/archive' && <Archive spaceId={space.id} userId={auth.user?.id ?? null} before={month} />}
      </div>
    </>
  );
}

function ThisMonth({
  goals,
  ticks,
  loading,
  today,
  month,
}: {
  goals: Goal[] | undefined;
  ticks: Map<string, number> | undefined;
  loading: boolean;
  today: Date;
  month: string;
}) {
  const left = daysLeftInMonth(today);
  const win = goalWindow(today);
  const name = monthName(month).toUpperCase();

  if (loading) return <div aria-busy="true" style={{ minHeight: 200 }} />;

  if (!goals?.length) {
    return (
      <>
        <p className={s.empty}>Your month starts with one goal.</p>
        <ButtonLink to="/goals/new" block>
          Add a goal
        </ButtonLink>
        {win.open && win.month === month && (
          <div style={{ marginTop: 10 }}>
            <ButtonLink to="/goals/plan" block variant="secondary">
              Plan {monthName(month)}
            </ButtonLink>
          </div>
        )}
      </>
    );
  }

  // The month: the average of its goals' percentages, each capped at 100.
  const pcts = goals.map((g) => goalPercent(ticks?.get(g.id) ?? 0, g.target_value));
  const monthPct = Math.floor(pcts.reduce((n, p) => n + p, 0) / pcts.length);

  return (
    <>
      <div className={s.heroBleed}>
        <Hero
          label={`${name} · ${left === 0 ? 'LAST DAY' : left === 1 ? '1 DAY LEFT' : `${left} DAYS LEFT`}`}
          value={String(monthPct)}
          unit="%"
          line="of this month's targets reached"
          large
        >
          {win.open && (
            <ButtonLink to="/goals/plan" block className={s.heroButton}>
              Plan {monthName(win.month)}
            </ButtonLink>
          )}
        </Hero>
      </div>
      <div>
        {goals.map((goal) => (
          <GoalItem key={goal.id} goal={goal} ticks={ticks?.get(goal.id) ?? 0} />
        ))}
      </div>
      <p className={s.empty}>Each tick adds its action&apos;s amount toward the goal&apos;s target (1 unless you set it), as soon as you tick it.</p>
      {!win.open && <p className={s.empty}>{windowSentence(win)}</p>}
      {/* G-13: the month review, open from the last 3 days. */}
      <p className={s.empty}>
        <Link to={`/goals/review/${month}`} className={s.textLink}>
          Review {monthName(month)}
        </Link>
      </p>
    </>
  );
}

function GoalItem({ goal, ticks }: { goal: Goal; ticks: number }) {
  const [open, setOpen] = useState(false);
  return (
    <article className={s.goal}>
      <button type="button" className={s.goalHead} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <GoalRing percent={goalPercent(ticks, goal.target_value)} pillar={goal.pillar} label={goal.title} />
        <span className={s.goalText}>
          <span className={s.goalTitle}>{goal.title}</span>
          <span className={s.goalSub}>
            {ticks} of {goal.target_value} {goal.target_unit}
          </span>
        </span>
      </button>
      {open && (
        <div className={s.actions}>
          {goal.actions.map((action) => (
            <div key={action.id} className={s.actionLine}>
              <span>{action.title}</span>
              {action.must && <span className={s.must}>MUST</span>}
              <span className={s.when}>{actionWhen(action)}</span>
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

function Archive({ spaceId, userId, before }: { spaceId: string; userId: string | null; before: string }) {
  const months = usePastMonths(spaceId, userId, before);
  if (months.isLoading) return <div aria-busy="true" style={{ minHeight: 200 }} />;
  if (!months.data?.length) return <p className={s.empty}>Past months show here once a month has ended.</p>;
  return (
    <div>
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
