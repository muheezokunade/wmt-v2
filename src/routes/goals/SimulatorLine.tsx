import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { GoalDraft } from '../../lib/goals';
import { todayFor } from '../../lib/simulator/core';
import { projectGoal } from '../../lib/simulator/goal';
import { simulable } from '../../lib/simulator/simulable';
import { editorLine } from '../../lib/simulator/words';
import sim from './Simulator.module.css';

/**
 * GOAL-SIM: the goal editor's one line (Reviewer #830 c790, rule 8; 01:02, point 4), under the actions so it moves no
 * field they're typing in. Worked out from the amounts, days and unit only, not the names, and gone when there's nothing
 * true to say. Tapping it opens the simulator.
 */
export function SimulatorLine({ draft, timeZone }: { draft: GoalDraft; timeZone: string | null | undefined }) {
  // The titles too: an action that is one of the five prayers is never simulated (isPrayerTitle).
  const key = JSON.stringify([draft.target_unit, draft.actions.map((a) => [a.title, a.amount ?? null, a.schedule, a.days])]);
  const line = useMemo(() => {
    const goal = { target_unit: draft.target_unit, actions: draft.actions.map((a) => ({ title: a.title, schedule: a.schedule, days: a.days, amount: a.amount ?? null })) };
    const daily = draft.actions.filter((a) => (a.amount ?? 0) > 0 && simulable({ title: a.title })).every((a) => a.schedule === 'daily');
    return editorLine(projectGoal(goal, 0.8, { start: todayFor(Date.now(), timeZone), period: { kind: 'calendar', unit: 'year', count: 1 } }), 0.8, daily);
    // Only the titles, amounts, days and unit change it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, timeZone]);
  if (!line) return null;
  const first = draft.actions.find((a) => (a.amount ?? 0) > 0 && simulable({ title: a.title }));
  const to = draft.id ? `/goals/simulate?goal=${draft.id}`
    : `/goals/simulate?amount=${first?.amount ?? 1}&unit=${encodeURIComponent(draft.target_unit)}&schedule=${first?.schedule ?? 'daily'}`;
  return (
    <Link to={to} className={sim.simLink}>
      {line} <strong>Explore</strong>
    </Link>
  );
}
