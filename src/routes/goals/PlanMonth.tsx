import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Hero, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import {
  GoalError,
  confirmMonthPlan,
  isoDate,
  monthName,
  monthStart,
  nextMonthStart,
  shortDay,
  useGoals,
  type PlanDecision,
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
  const thisMonth = monthStart(today);
  const next = nextMonthStart(today);
  const [ny, nm] = next.split('-').map(Number);
  const nextFirst = new Date(ny ?? today.getFullYear(), (nm ?? 1) - 1, 1);
  const tomorrow = isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1));
  const goals = useGoals(space.id, auth.user?.id ?? null, thisMonth, tomorrow);
  const nextGoals = useGoals(space.id, auth.user?.id ?? null, next, next);
  const [choice, setChoice] = useState<Record<string, PlanDecision>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const list = goals.data ?? [];
  const pick = (id: string) => choice[id] ?? 'keep';
  const counts = { keep: 0, change: 0, drop: 0 };
  for (const g of list) counts[pick(g.id)] += 1;
  const isTomorrow = nextFirst.toDateString() === new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).toDateString();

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
          : 'Something went wrong on our side. Please try again.',
      );
      setBusy(false);
    }
  }

  return (
    <>
      <SubHeader
        title={`Plan ${monthName(next)}`}
        subline={isTomorrow ? `Starts tomorrow, ${shortDay(nextFirst)}` : `Starts ${shortDay(nextFirst)}`}
        backTo="/goals"
      />
      <div className={s.body}>
        <div className={s.heroBleed}>
          <Hero label={`${monthName(thisMonth).toUpperCase()} SO FAR`} value="0" unit="%" line="Keep what worked. Change what didn't. Drop what no longer matters." />
        </div>

        <div className={s.sectionHead}>
          <h2>Your {monthName(thisMonth)} goals</h2>
        </div>
        {goals.isLoading && <div aria-busy="true" style={{ minHeight: 120 }} />}
        {!goals.isLoading && list.length === 0 && <p className={s.empty}>No goals this month. Start {monthName(next)} with a new one.</p>}
        {list.map((g) => (
          <div key={g.id} className={s.planGoal}>
            <div className={s.planTitle}>
              <span className={`${s.dot} ${s[g.pillar]}`} aria-hidden="true" />
              <span>{g.title}</span>
            </div>
            <div className={s.choices} role="radiogroup" aria-label={`${g.title}: keep, change or drop`}>
              {CHOICES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={pick(g.id) === c.id}
                  className={s.choice}
                  onClick={() => setChoice({ ...choice, [g.id]: c.id })}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        ))}

        <Link to={`/goals/new?month=${next}`} className={s.addGoal}>
          <span className={s.plus} aria-hidden="true">
            +
          </span>
          <span className={s.goalText}>
            <span className={s.goalTitle}>Add a new goal</span>
            <span className={s.goalSub}>
              {nextGoals.data?.length ? `${nextGoals.data.length} already set for ${monthName(next)}` : 'Pick a pillar and set a target'}
            </span>
          </span>
        </Link>

        {list.length > 0 && (
          <p className={s.summary}>
            {counts.keep} kept · {counts.change} to change · {counts.drop} dropped
          </p>
        )}
        {error && (
          <p className={s.errors} role="alert">
            {error}
          </p>
        )}
        <div className={s.save}>
          <Button block onClick={() => void onConfirm()} disabled={busy || goals.isLoading}>
            {busy ? 'Saving…' : `Confirm ${monthName(next)} plan`}
          </Button>
        </div>
      </div>
    </>
  );
}
