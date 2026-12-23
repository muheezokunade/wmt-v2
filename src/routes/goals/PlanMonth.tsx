import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Hero, SubHeader, LoadError } from '../../components/ui';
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
  const [choice, setChoice] = useState<Record<string, PlanDecision>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const progress = useGoalProgress(space.id, auth.user?.id ?? null, thisMonth);
  const pct = goals.data && progress.data ? monthPercent(goals.data, progress.data) : null;

  const list = goals.data ?? [];
  const pick = (id: string) => choice[id] ?? 'keep';
  const counts = { keep: 0, change: 0, drop: 0 };
  for (const g of list) counts[pick(g.id)] += 1;
  const isTomorrow = nextFirst.toDateString() === tomorrowOf(today).toDateString();
  const isToday = nextFirst.toDateString() === today.toDateString();

  async function onConfirm() {
    setBusy(true);
    setError(null);
    try {
      const decisions = list.map((g) => ({ goal_id: g.id, decision: pick(g.id) }));
      const copied = await confirmMonthPlan(space.id, next, decisions);
      await queryClient.invalidateQueries({ queryKey: ['goals'] });
      const firstChange = list.find((g) => pick(g.id) === 'change');
      const changedId = firstChange ? copied[firstChange.id] : undefined;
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

        {!win.open && <p className={s.planNote}>You can change your goals for {monthName(next)} from noon on {shortDay(win.opens)}. You can add a new goal now.</p>}

        <div className={s.sectionHead}>
          <h2>Your {monthName(thisMonth)} goals</h2>
        </div>
        {goals.isLoading && <div aria-busy="true" style={{ minHeight: 120 }} />}
        {notLoaded(goals) && <LoadError what={`your ${monthName(thisMonth)} goals`} reads={[goals]} />}
        {goals.data && list.length === 0 && <p className={s.empty}>No goals this month. Start {monthName(next)} with a new one.</p>}
        {list.map((g) => (
          <div key={g.id} className={s.planGoal}>
            <div className={s.planTitle}>
              <span className={`${s.dot} ${s[g.pillar]}`} aria-hidden="true" />
              <span>{g.title}</span>
              {progress.data && <span className={s.planPct}>{goalPercent(progress.data.get(g.id) ?? 0, g.target_value)}%</span>}
            </div>
            {win.open && <div className={s.choices} role="radiogroup" aria-label={`${g.title}: keep, change or drop`}>
              {CHOICES.map((c) => (
                // A11Y-TARGET: the browser's own radio buttons, so the arrow keys work and each goal is one Tab stop.
                <label key={c.id} className={s.choiceBox}>
                  <input
                    type="radio"
                    name={`plan-${g.id}`}
                    className={s.choiceInput}
                    checked={pick(g.id) === c.id}
                    disabled={!win.open}
                    onChange={() => setChoice({ ...choice, [g.id]: c.id })}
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
            {GOAL_TEMPLATES.map((tpl) => (
              <Link key={tpl.key} to={`/goals/new?month=${next}&template=${tpl.key}`} className={s.template}>
                <span className={`${s.dot} ${s[tpl.pillar]}`} aria-hidden="true" />
                <span className={s.goalText}>
                  <span className={s.goalTitle}>{tpl.title}</span>
                  <span className={s.goalSub}>
                    {tpl.target_value} {tpl.target_unit} · {tpl.actions.map((a) => a.title).join(', ')}
                  </span>
                </span>
              </Link>
            ))}
            <Link to={`/goals/new?month=${next}`} className={s.template}>
              <span className={s.goalText}>
                <span className={s.goalTitle}>Write my own</span>
              </span>
            </Link>
          </div>
        )}

        {win.open && list.length > 0 && (
          <p className={s.summary}>
            {counts.keep} kept · {counts.change} to change · {counts.drop} dropped
          </p>
        )}
        {error && (
          <p className={s.errors} role="alert">
            {error}
          </p>
        )}
        {win.open && (
          <div className={s.save}>
            <Button block onClick={() => void onConfirm()} disabled={busy || !goals.data}>
              {busy ? 'Saving…' : `Confirm ${monthName(next)} plan`}
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
