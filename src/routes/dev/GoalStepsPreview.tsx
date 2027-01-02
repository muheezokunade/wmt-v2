import { useCallback, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { dayKey } from '../../lib/dayKey';
import { newGoalMonth } from '../../lib/goals';
import { blankSteps, exampleSteps, newAction, stepsSpan, type StepsDraft } from '../../lib/goalSteps';
import { GoalSteps } from '../goals/GoalSteps';

/** Two added, and one only begun. */
function begun(month: string): StepsDraft {
  const draft = exampleSteps(month);
  const actions = draft.actions.slice(0, 2);
  return { ...draft, actions, half: [newAction({ title: 'Ask three people to try it', after: actions[1]!.key })] };
}

/**
 * GOAL-STEPS: /dev/goals/steps, the three steps with made-up data. Nothing is saved.
 * ?example is filled in; ?sister shows "Skip on excused days"; ?at=2027-01-27 is another day to be setting it on;
 * ?kept as if they'd come back to one half written; ?half with an action begun and not finished; ?arrived as if their last
 * goal was saved without them being told; ?fail for a save that doesn't work.
 */
export function Component() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [set] = useState(() => {
    const at = params.get('at');
    const now = at ? new Date(`${at}T12:00:00Z`) : new Date();
    const month = at ? `${dayKey(now.getTime() + 86_400_000, 'Africa/Lagos').slice(0, 7)}-01` : newGoalMonth('Africa/Lagos');
    const example = params.has('example') || params.has('kept');
    return { start: params.has('example') ? exampleSteps(month) : blankSteps(month), kept: params.has('half') ? begun(month) : example && params.has('kept') ? exampleSteps(month) : null, span: stepsSpan(month, 'Africa/Lagos', now) };
  });
  const leave = useCallback(() => navigate('/dev/goals'), [navigate]);
  const save = async (_draft: StepsDraft) => {
    void _draft;
    await new Promise((done) => window.setTimeout(done, 300));
    if (params.has('fail')) throw new Error('No connection. Check your internet and try again.');
  };
  return <GoalSteps {...set} arrived={params.has('arrived')} sister={params.has('sister')} onKeep={() => undefined} onSave={save} onLeave={leave} />;
}
