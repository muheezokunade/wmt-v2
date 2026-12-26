import { Button, TextButton } from '../../components/ui';
import { dayWhen } from '../../lib/coachPlan';
import type { Action } from '../../lib/goals';
import s from './Coach.module.css';

type Shape = Pick<Action, 'title' | 'schedule' | 'days' | 'anchor' | 'at_time'>;
/**
 * `now`: the month-end window is open, so it saves as they tap. `ask`: any other day, so it's a request an admin decides, and the tap
 * only opens that page. `waiting`: they've already asked about this action, so nothing else is offered for it.
 */
export type ChangeStep = 'now' | 'ask' | 'waiting';

const SOONER: Record<ChangeStep, string> = { now: 'You can change this today', ask: 'Needs an admin’s yes', waiting: 'Waiting for an admin' };

/**
 * COACH-CHANGE: one change to an action they already have, as it is now and as it would be. Not in the app yet, only at
 * /dev/coach/cards: the coach isn't told the names of their actions until Muheez has said yes to that.
 */
export function ChangeCard({ now, after, reason, step, starts, onTake, onLeave }: { now: Shape; after: Shape; reason: string; step: ChangeStep; /** The day it would count from, for `now`. */ starts?: string; onTake: () => void; onLeave: () => void }) {
  const renamed = now.title.trim() !== after.title.trim();
  const moved = dayWhen(now) !== dayWhen(after);
  return (
    <section className={`${s.card} ${s.change}`} aria-label={`Change “${now.title}”: ${SOONER[step]}`}>
      <p className={s.asks} data-step={step}>{SOONER[step]}</p>
      <dl>
        <div><dt>Now</dt><dd><span>{now.title}</span><small>{dayWhen(now)}</small></dd></div>
        <div data-after=""><dt>After</dt><dd><span data-same={renamed ? undefined : ''}>{after.title}</span><small data-same={moved ? undefined : ''}>{dayWhen(after)}</small></dd></div>
      </dl>
      {step !== 'waiting' && <p>{reason}</p>}
      <p className={s.keeps}>{step === 'now' ? `It changes from ${starts ?? 'tomorrow'}. What you’ve ticked stays.` : 'Until an admin says yes, your action stays as it is now. What you’ve ticked stays too.'}</p>
      {step === 'waiting' ? <button type="button" className={s.soft} onClick={onTake}>See your request</button> : (
        <>
          <Button block onClick={onTake}>{step === 'now' ? 'Change it' : 'Write my request'}</Button>
          <p className={s.under}><TextButton className={s.quiet} onClick={onLeave}>Leave it as it is</TextButton></p>
        </>
      )}
    </section>
  );
}
