import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, TextButton } from '../../components/ui';
import { CoachApiContext } from '../../lib/coach';
import { newActionProblems, planDraft, type CoachPlan, type PlanDraft } from '../../lib/coachPlan';
import { dropGoalDraft, goalDraftKey, keepGoalDraft, keptNewGoal } from '../../lib/goalDrafts';
import { GoalError, addStarts, goalChange, goalWindow, shortDay, useGoals, type Goal, type GoalDraft } from '../../lib/goals';
import { useProfile } from '../../lib/you';
import { PlanSteps } from './CoachPlan';
import { Bubble, Sky } from './CoachParts';
import g from './Goals.module.css';
import s from './Coach.module.css';

const WHY: Partial<Record<GoalError['reason'], string>> = {
  network: 'No connection, so nothing is added yet. Your actions are still here. Try again.',
  not_signed_in: 'Your sign-in has run out. Please sign in again, then try.',
  month_closed: 'That month has ended, so its goals can no longer change.',
  goal_not_found: 'This goal is no longer there. It may have been dropped.',
  no_days_left: 'This month has no days left. Add it when you plan next month.',
  already_there: 'One of these is already on this goal. Change its name, or remove it here.',
  space_paused: 'This group is closed or paused, so nothing can change until it opens again.',
  invalid: 'Something in an action was refused. Check each one.',
};

/**
 * COACH-CHANGE: what the coach suggests for a goal they already have, to change and add. They're added the same way as by hand on the
 * goal's page: from tomorrow, and nothing the goal already has is touched.
 */
export function CoachNewActions({ plan, say, changed, goal, userId, spaceId, sessionId, turn, canTalk, onTalk, onDrop, dropLabel = 'Throw it away', onAdded, report }: {
  plan: CoachPlan; say: string; changed: boolean; goal: Goal; userId: string; spaceId: string; sessionId: string; turn: number;
  canTalk: boolean; onTalk: () => void; onDrop: () => void; dropLabel?: string; onAdded: (count: number, from: Date) => void; report?: ReactNode;
}) {
  const api = useContext(CoachApiContext);
  const queryClient = useQueryClient();
  const goals = useGoals(spaceId, userId, goal.month);
  const sister = useProfile(userId).data?.gender === 'sister';
  const keepAs = goalDraftKey(userId, spaceId, `coach:${sessionId}:${turn}`);
  const [draft, setDraft] = useState<PlanDraft>(() => (keptNewGoal(keepAs, goal.month) as PlanDraft | null) ?? planDraft(plan, goal.month));
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  const now = new Date();
  const from = addStarts(now, goal.month);
  const locked = !goalChange(now, goal.month, { id: goal.id }).allowed;
  const has = goal.actions.map((a) => a.title);

  async function add() {
    const found = newActionProblems(draft.actions, has);
    setProblems(found);
    if (found.length || !from) return;
    setBusy(true);
    const added = async () => {
      dropGoalDraft(keepAs);
      await api.finish(sessionId, true).catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: ['goals'] });
      onAdded(draft.actions.length, from);
    };
    try {
      await api.add(goal.id, draft.actions);
      await added();
    } catch (error) {
      let reason = error instanceof GoalError ? error.reason : null;
      // They went through the first time and the answer was lost: every one of them is on the goal now.
      if (reason === 'already_there') {
        const read = await goals.refetch();
        if (read.isError) reason = null;
        const there = read.data?.find((x) => x.id === goal.id)?.actions.map((a) => a.title.trim().toLowerCase()) ?? [];
        if (draft.actions.every((a) => there.includes(a.title.trim().toLowerCase()))) return added();
      }
      setProblems([(reason && WHY[reason]) || 'We couldn’t add them just now. Your actions are still here. Try again.']);
      setBusy(false);
    }
  }

  const one = draft.actions.length === 1;
  return (
    <div className={`${g.body} ${s.stack}`}>
      <Sky headingRef={heading} title={goal.title}><p>{one ? 'A new action for this goal.' : 'New actions for this goal.'} What it already has stays as it is.</p></Sky>
      {changed && say && <Bubble><p>{say}</p></Bubble>}

      <h3 className={s.label}>{one ? 'New action' : 'New actions'}</h3>
      <div className={s.card}>
        {draft.actions.length === 0 && <p className={s.note}>Add at least one action.</p>}
        <PlanSteps actions={draft.actions} unit={goal.target_unit.trim()} sister={sister} stuckUntil={locked ? shortDay(goalWindow(now).opens) : undefined}
          onChange={(actions) => { const next = { ...draft, actions }; setProblems([]); setDraft(next); keepGoalDraft(keepAs, next as GoalDraft); }} />
      </div>
      {from && draft.actions.length > 0 && <p className={s.note}>{one ? 'It starts' : 'They start'} on {shortDay(from)}. Your target stays the same.</p>}

      {problems.length > 0 && <div className={g.errors} role="alert"><ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
      {!from && <p className={g.errors} role="alert">{WHY.no_days_left}</p>}
      <Button block disabled={busy || !from} progress={busy ? 'busy' : undefined} onClick={() => void add()}>{busy ? 'Adding…' : 'Add to this goal'}</Button>
      {canTalk && <button type="button" className={s.soft} onClick={onTalk}>Ask the coach to change it</button>}
      <p className={s.note}>Tap anything to change it. {one ? 'It isn’t a MUST unless you make it one.' : 'None of these is a MUST unless you make it one.'}</p>
      <p className={s.under}><TextButton className={s.quiet} onClick={() => { dropGoalDraft(keepAs); onDrop(); }}>{dropLabel}</TextButton></p>
      {report}
    </div>
  );
}
