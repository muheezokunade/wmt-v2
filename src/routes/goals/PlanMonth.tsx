import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useMyDay } from '../../lib/today';
import { keepPlan, keptPlan, type PlanDraft } from '../../lib/planDraft';
import { SLOW_AFTER_MS } from '../../lib/slowReads';
import { Button, ButtonLink, Hero, SubHeader, LoadError } from '../../components/ui';
import { CoachOffer } from '../../components/CoachOffer';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import {
  GOAL_TEMPLATES,
  GoalError,
  confirmMonthPlan,
  goalWindow,
  isoDate,
  monthName,
  nothingCarries,
  shortDay,
  tomorrowOf,
  useGoals,
  windowSentence,
  type PlanDecision,
  goalPercent,
  monthPercent,
  useGoalProgress,
} from '../../lib/goals';
import s from './Goals.module.css';

const CHOICES: Array<{ id: PlanDecision; label: string }> = [
  { id: 'keep', label: 'Keep' },
  { id: 'change', label: 'Change' },
  { id: 'drop', label: 'Drop' },
];

/** Plan the month (/goals/plan): Keep, Change or Drop each goal, add new ones (07 C7; canvas PlanMonth). */
export function Component() {
  const navigate = useNavigate();
  // GOAL-SAVED: a goal added from here comes back here, and it's said once.
  const { state } = useLocation();
  const [said] = useState(() => (state as { said?: string } | null)?.said ?? '');
  const queryClient = useQueryClient();
  const space = useSpace();
  const auth = useAuth();
  const today = new Date();
  // The month being planned is the one this window belongs to (DEC-29): next month from noon on
  // the last day, this month until noon on the 1st.
  const win = goalWindow(today);
  const next = win.month;
  const [ny, nm] = next.split('-').map(Number);
  const nextFirst = new Date(ny ?? today.getFullYear(), (nm ?? 1) - 1, 1);
  const thisMonth = isoDate(new Date(nextFirst.getFullYear(), nextFirst.getMonth() - 1, 1));
  const goals = useGoals(space.id, auth.user?.id ?? null, thisMonth);
  const nextGoals = useGoals(space.id, auth.user?.id ?? null, next);
  const [showTemplates, setShowTemplates] = useState(false);
  // PLAN-KEEPS: what they chose stays until they confirm it, so "Add a new goal" and back loses nothing.
  const userId = auth.user?.id ?? null;
  const [written, setWritten] = useState<PlanDraft>(() => keptPlan(userId, space.id, next));
  const plan = written.month === next ? written : keptPlan(userId, space.id, next); // noon on the 1st can pass while it's open
  const choose = (id: string, decision: PlanDecision) => {
    const now = { ...plan, choice: { ...plan.choice, [id]: decision } };
    setWritten(now);
    keepPlan(userId, space.id, now);
  };
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const progress = useGoalProgress(space.id, auth.user?.id ?? null, thisMonth);
  const pct = goals.data && progress.data ? monthPercent(goals.data, progress.data) : null;

  const list = goals.data ?? [];
  // Already confirmed: a goal with no copy in the new month was dropped, and still shows so. Copies the job made at noon
  // (`plan_carried`) aren't a plan yet, so until they confirm, everything starts on Keep.
  const copied = new Set((nextGoals.data ?? []).flatMap((g) => (g.kept_from ? [g.kept_from] : [])));
  const day = useMyDay(space.id, win.open && copied.size ? userId : null);
  const confirmed = plan.confirmed || Boolean(copied.size && day.data && !day.data.plan_carried);
  // An old copy of the new month would show a kept goal as dropped, and an unread day a dropped one as kept. Confirm acts
  // on what's shown, so nothing can be chosen until both are read.
  const reading = !nextGoals.data || nextGoals.isError || nextGoals.fetchStatus !== 'idle' || Boolean(win.open && copied.size && !plan.confirmed && !day.data);
  // No connection, a read that failed, or one that hangs (M-01's 8 seconds): say so, with "Try again", instead of goals
  // with nothing to choose.
  const unread = win.open && reading;
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!unread) return;
    const timer = setTimeout(() => setLate(true), SLOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [unread]);
  const waits = (read: { isError: boolean; fetchStatus: string }) => read.isError || read.fetchStatus === 'paused';
  const stuck = notLoaded(goals) || notLoaded(nextGoals) || nextGoals.isError || (unread && (late || waits(nextGoals) || waits(day)));
  const again = { refetch: () => Promise.all([goals.refetch(), nextGoals.refetch(), copied.size ? day.refetch() : null]) };
  // GOAL-STEPS: a goal with nothing left to carry on can only be set again, as a new one.
  const ended = new Set(list.filter(nothingCarries).map((g) => g.id));
  const pick = (id: string): PlanDecision => ended.has(id) ? 'drop' : plan.choice[id] ?? (confirmed && !copied.has(id) ? 'drop' : 'keep');
  const counts = { keep: 0, change: 0, drop: 0 };
  for (const g of list) if (!ended.has(g.id)) counts[pick(g.id)] += 1;
  const isTomorrow = nextFirst.toDateString() === tomorrowOf(today).toDateString();
  const isToday = nextFirst.toDateString() === today.toDateString();

  async function onConfirm() {
    setBusy(true);
    setError(null);
    try {
      const decisions = list.map((g) => ({ goal_id: g.id, decision: pick(g.id) }));
      const copies = await confirmMonthPlan(space.id, next, decisions);
      keepPlan(userId, space.id, { month: next, choice: {}, confirmed: true });
      await Promise.all([['goals'], ['my-day']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
      const firstChange = list.find((g) => pick(g.id) === 'change');
      const changedId = firstChange ? copies[firstChange.id] : undefined;
      navigate(changedId ? `/goals/${changedId}/edit?month=${next}` : '/goals', { replace: true });
    } catch (err) {
      setError(
        err instanceof GoalError && err.reason === 'network'
          ? 'No connection. Check your internet and try again.'
          : err instanceof GoalError && err.reason === 'edit_window_closed'
            ? windowSentence(goalWindow(new Date()))
            : err instanceof GoalError && err.reason === 'space_paused'
            ? 'This group is closed or paused, so nothing can change until it opens again.'
            : 'Something went wrong on our side. Please try again.',
      );
      setBusy(false);
    }
  }

  return (
    <>
      <SubHeader
        title={`Plan ${monthName(next)}`}
        subline={isToday ? `Started today, ${shortDay(nextFirst)}` : isTomorrow ? `Starts tomorrow, ${shortDay(nextFirst)}` : `Starts ${shortDay(nextFirst)}`}
        backTo="/goals"
      />
      <div className={s.body}>
        <div className={s.heroBleed}>
          <Hero sky label={`${monthName(thisMonth).toUpperCase()} SO FAR`} value={pct === null ? '…' : String(pct)} unit={pct === null ? undefined : '%'} line="Keep what worked. Change what didn't. Drop what no longer matters." />
        </div>

        {said && <p className={s.said} role="status">{said}</p>}
        {!win.open && <p className={s.planNote}>You can change your goals for {monthName(next)} from noon on {shortDay(win.opens)}. You can add a new goal now.</p>}

        <div className={s.sectionHead}>
          <h2>Your {monthName(thisMonth)} goals</h2>
        </div>
        {goals.isLoading && <div aria-busy="true" style={{ minHeight: 120 }} />}
        {stuck && <LoadError what={`your ${monthName(notLoaded(goals) ? thisMonth : next)} goals`} reads={[again]} />}
        {goals.data && list.length === 0 && <p className={s.empty}>No goals in {monthName(thisMonth)}. Start {monthName(next)} with a new one.</p>}
        {list.map((g) => (
          <div key={g.id} className={s.planGoal}>
            <div className={s.planTitle}>
              <span className={`${s.dot} ${s[g.pillar]}`} aria-hidden="true" />
              <span>{g.title}</span>
              {progress.data && <span className={s.planPct}>{goalPercent(progress.data.get(g.id) ?? 0, g.target_value)}%</span>}
            </div>
            {win.open && !reading && ended.has(g.id) && (nextGoals.data?.some((n) => n.title === g.title) ? (
              <p className={s.ended}>You’ve set it for {monthName(next)}.</p>
            ) : (
              <>
                <p className={s.ended}>Its actions end with {monthName(thisMonth)}, so it stops there. You can set it again.</p>
                <ButtonLink variant="secondary" to={`/goals/new?month=${next}&from=plan&again=${g.id}`}>Set it again<span className={s.srOnlyText}>: {g.title}</span></ButtonLink>
              </>
            ))}
            {win.open && !reading && !ended.has(g.id) && <div className={s.choices} role="radiogroup" aria-label={`${g.title}: keep, change or drop`}>
              {CHOICES.map((c) => (
                // A11Y-TARGET: the browser's own radio buttons, so the arrow keys work and each goal is one Tab stop.
                <label key={c.id} className={s.choiceBox}>
                  <input
                    type="radio"
                    name={`plan-${g.id}`}
                    className={s.choiceInput}
                    checked={pick(g.id) === c.id}
                    disabled={!win.open}
                    onChange={() => choose(g.id, c.id)}
                  />
                  <span className={s.choice}>{c.label}</span>
                </label>
              ))}
            </div>}
          </div>
        ))}

        <button type="button" className={`${s.addGoal} ${s.addGoalButton}`} aria-expanded={showTemplates} onClick={() => setShowTemplates((v) => !v)}>
          <span className={s.plus} aria-hidden="true">
            +
          </span>
          <span className={s.goalText}>
            <span className={s.goalTitle}>Add a new goal</span>
            <span className={s.goalSub}>
              {nextGoals.data?.length ? `${nextGoals.data.length} already set for ${monthName(next)}` : 'Start from an example, or write your own'}
            </span>
          </span>
        </button>
        {showTemplates && (
          <div className={s.templates}>
            <CoachOffer month={next} from="plan" />
            {GOAL_TEMPLATES.map((tpl) => (
              <Link key={tpl.key} to={`/goals/new?month=${next}&from=plan&template=${tpl.key}`} className={s.template}>
                <span className={`${s.dot} ${s[tpl.pillar]}`} aria-hidden="true" />
                <span className={s.goalText}>
                  <span className={s.goalTitle}>{tpl.title}</span>
                  <span className={s.goalSub}>
                    {tpl.target_value} {tpl.target_unit} · {tpl.actions.map((a) => a.title).join(', ')}
                  </span>
                </span>
              </Link>
            ))}
            <Link to={`/goals/new?month=${next}&from=plan`} className={s.template}>
              <span className={s.goalText}>
                <span className={s.goalTitle}>Write my own</span>
              </span>
            </Link>
          </div>
        )}

        {win.open && !reading && list.length > 0 && (
          <p className={s.summary}>
            {list.length > ended.size ? `${counts.keep} kept · ${counts.change} to change · ${counts.drop} dropped` : `Nothing carries on into ${monthName(next)}.`}
          </p>
        )}
        {error && (
          <p className={s.errors} role="alert">
            {error}
          </p>
        )}
        {/* With no goals last month there's nothing to keep or drop: a new one is saved on its own page. */}
        {win.open && !(goals.data && list.length === 0) && (
          <div className={s.save}>
            <Button block onClick={() => void onConfirm()} disabled={busy || !goals.data || reading}>
              {busy ? 'Saving…' : `Confirm ${monthName(next)} plan`}
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
