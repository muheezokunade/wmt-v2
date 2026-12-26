import { useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, FieldHelp, Tag, TextButton } from '../../components/ui';
import { CoachApiContext } from '../../lib/coach';
import { MOST_ACTIONS, planDraft, planNotes, recounted, type CoachPlan, type PlanDraft } from '../../lib/coachPlan';
import { dropGoalDraft, goalDraftKey, keepGoalDraft, keptNewGoal } from '../../lib/goalDrafts';
import { TARGET_TOP, GoalError, actionWhen, draftProblems, goalChange, monthName, shortDay, wholeNumber, withCommas, withOwnId, type Action, type GoalDraft } from '../../lib/goals';
import { useProfile } from '../../lib/you';
import { ActionEditor } from './GoalEditor';
import { useAboveSaveBar } from './useAboveSaveBar';
import g from './Goals.module.css';
import s from './Coach.module.css';

const WHY: Partial<Record<GoalError['reason'], string>> = {
  network: 'No connection, so it isn’t saved yet. Your plan is still here. Try again.',
  not_signed_in: 'Your sign-in has run out. Please sign in again, then try.',
  month_closed: 'That month has ended, so its goals can no longer change.',
  space_paused: 'This group is closed or paused, so nothing can change until it opens again.',
  invalid: 'Something in the goal was refused. Check the target and the actions.',
};

/**
 * COACH: the plan, to change and save. It's an ordinary goal from here on: each action opens in the goal editor's own
 * fields, the target is counted by the app, and it saves with the goal editor's own save. Nothing is saved without the tap.
 */
export function CoachPlanEditor({ plan, say, month, userId, spaceId, sessionId, turn, already, canTalk, onTalk, onDrop, onSaved }: {
  plan: CoachPlan; say: string; month: string; userId: string; spaceId: string; sessionId: string; turn: number;
  already: string[]; canTalk: boolean; onTalk: () => void; onDrop: () => void; onSaved: () => void;
}) {
  const api = useContext(CoachApiContext);
  const queryClient = useQueryClient();
  const sister = useProfile(userId).data?.gender === 'sister';
  const keepAs = goalDraftKey(userId, spaceId, `coach:${sessionId}:${turn}`);
  // KEEP-GOAL: what they changed is here when they come back to it.
  const [draft, setDraft] = useState<PlanDraft>(() => (keptNewGoal(keepAs, month) as PlanDraft | null) ?? planDraft(plan, month));
  const [open, setOpen] = useState<number | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  const bar = useAboveSaveBar(form);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  const update = (next: PlanDraft) => {
    setProblems([]);
    setDraft(next);
    keepGoalDraft(keepAs, next as GoalDraft);
  };
  const setActions = (actions: PlanDraft['actions']) => update(recounted({ ...draft, actions }));
  const { starts } = goalChange(new Date(), month, undefined);
  const notes = planNotes(draft, already);

  async function save() {
    const found = draftProblems(draft);
    setProblems(found);
    if (found.length) return;
    setBusy(true);
    // OWN-IDS: the same goal however many times it's sent.
    const own = withOwnId(draft as GoalDraft) as PlanDraft;
    setDraft(own);
    keepGoalDraft(keepAs, own as GoalDraft);
    try {
      await api.save(spaceId, own as GoalDraft);
      dropGoalDraft(keepAs);
      await api.finish(sessionId, true).catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: ['goals'] });
      onSaved();
    } catch (error) {
      setProblems([(error instanceof GoalError && WHY[error.reason]) || 'We couldn’t save it just now. Your plan is still here. Try again.']);
      setBusy(false);
    }
  }

  return (
    <>
      <div ref={form} className={`${g.body} ${g.editorBody}`}>
        <h2 ref={heading} tabIndex={-1} className={s.lead}>{say}</h2>
        <p className={s.text}>These are only suggestions. Tap an action to change it.</p>

        <label className={g.capsLabel} htmlFor="coach-goal">Your goal</label>
        <input id="coach-goal" className={g.input} value={draft.title} maxLength={120} onChange={(e) => update({ ...draft, title: e.target.value })} />

        <label className={g.capsLabel} htmlFor="coach-why">Why it matters</label>
        <p className={g.help}>{plan.why && draft.why === plan.why ? 'In your own words, from this chat. Change it or clear it.' : 'What would reaching this goal mean to you?'}</p>
        <textarea id="coach-why" className={`${g.input} ${s.why}`} rows={2} maxLength={500} value={draft.why ?? ''} placeholder="You can leave this empty."
          onChange={(e) => update({ ...draft, why: e.target.value })} />

        <span className={g.capsLabel}>Daily actions</span>
        <div className={g.actionsCard}>
          {draft.actions.length === 0 && <div className={g.actionsEmpty}><p>Add at least one action.</p></div>}
          {draft.actions.map((action, index) => (open === index ? (
            <ActionEditor key={index} action={action} focus unit={draft.target_unit.trim()} sister={sister}
              onChange={(patch: Partial<Action>) => setActions(draft.actions.map((a, i) => (i === index ? { ...a, ...patch } : a)))}
              onDone={() => setOpen(null)}
              onRemove={() => { setActions(draft.actions.filter((_, i) => i !== index)); setOpen(null); }} />
          ) : (
            <div key={index} className={g.actionRowWrap}>
              <button type="button" className={`${g.actionRow} ${s.planRow}`} onClick={() => setOpen(index)}>
                <span>
                  <span className={g.actionName}>{action.title || 'New action'}</span>
                  <span className={g.when}>{actionWhen(action)}</span>
                  {action.reason && <span className={s.reason}>{action.reason}</span>}
                </span>
                {action.must ? <Tag kind="must" /> : <span className={s.change}>Change</span>}
              </button>
            </div>
          )))}
        </div>
        {draft.actions.length < MOST_ACTIONS && (
          <button type="button" className={g.addAction} onClick={() => {
            setOpen(draft.actions.length);
            setActions([...draft.actions, { title: '', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false, amount: 1 }]);
          }}>Add an action</button>
        )}
        {notes.map((note) => <p key={note} className={g.planNote}>{note}</p>)}

        <FieldHelp label={<label className={g.capsLabel} htmlFor="coach-target">Target for {monthName(month)}</label>}
          help="The app counts the days your actions fall on this month. Each one you tick moves you towards it. Your days are judged on your actions, not on this number." />
        <div className={s.target}>
          <input id="coach-target" className={g.input} inputMode="numeric" autoComplete="off" maxLength={15} value={draft.target_value ? withCommas(draft.target_value) : ''}
            onChange={(e) => update({ ...draft, ownTarget: true, target_value: Math.min(TARGET_TOP, wholeNumber(e.target.value)) })} />
          <input aria-label="What you’re counting" className={g.input} maxLength={40} value={draft.target_unit} onChange={(e) => update({ ...draft, target_unit: e.target.value })} />
        </div>
        <p className={g.example}>{draft.ownTarget ? 'Your own target.' : 'The app counted this from the days your actions fall on.'}</p>

        <div className={g.windowCard}><p>It starts on {shortDay(starts)}. None of these is a MUST unless you make it one.</p></div>
        <div className={s.planFoot}>
          {canTalk && <TextButton onClick={onTalk}>Ask the coach to change it</TextButton>}
          <TextButton onClick={() => { dropGoalDraft(keepAs); onDrop(); }}>Throw it away</TextButton>
        </div>
      </div>
      <div ref={bar} className={g.saveBar} data-save-bar="">
        {problems.length > 0 && <div className={g.errors} role="alert"><ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
        <Button block disabled={busy} progress={busy ? 'busy' : undefined} onClick={() => void save()}>{busy ? 'Saving…' : `Save to ${monthName(month)}`}</Button>
      </div>
    </>
  );
}
