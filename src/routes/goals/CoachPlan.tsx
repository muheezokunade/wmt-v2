import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Sheet, Tag, TextButton } from '../../components/ui';
import { ChevronIcon, PlusIcon } from '../../components/ui/icons';
import { CoachApiContext, type RamadanDays } from '../../lib/coach';
import { MOST_ACTIONS, dayWhen, inDayOrder, planDraft, planNotes, recounted, type CoachPlan, type PlanAction, type PlanDraft } from '../../lib/coachPlan';
import { dropGoalDraft, goalDraftKey, keepGoalDraft, keptNewGoal } from '../../lib/goalDrafts';
import { TARGET_TOP, GoalError, draftProblems, goalChange, monthName, shortDay, wholeNumber, withCommas, withOwnId, type Action, type GoalDraft } from '../../lib/goals';
import { useProfile } from '../../lib/you';
import { ActionEditor } from './GoalEditor';
import { Bubble, CoachIcon, Sky, partIcon } from './CoachParts';
import { Crescent, RamadanDates } from './CoachRamadan';
import g from './Goals.module.css';
import s from './Coach.module.css';

const WHY: Partial<Record<GoalError['reason'], string>> = {
  network: 'No connection, so it isn’t saved yet. Your plan is still here. Try again.',
  not_signed_in: 'Your sign-in has run out. Please sign in again, then try.',
  month_closed: 'That month has ended, so its goals can no longer change.',
  space_paused: 'This group is closed or paused, so nothing can change until it opens again.',
  invalid: 'Something in the goal was refused. Check the target and the actions.',
};

/** The plan's actions, each opening in the goal editor's own fields, and a way to add one. */
export function PlanSteps({ actions, unit, sister, stuckUntil, onChange }: { actions: PlanAction[]; unit: string; sister: boolean; stuckUntil?: string | undefined; onChange: (actions: PlanAction[]) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <>
      <ol className={s.steps}>
        {actions.map((action, index) => (open === index ? (
          <li key={index} className={s.editing}>
            <ActionEditor action={action} focus unit={unit} sister={sister} stuckUntil={stuckUntil}
              onChange={(patch: Partial<Action>) => onChange(actions.map((a, i) => (i === index ? { ...a, ...patch } : a)))}
              onDone={() => { onChange(inDayOrder(actions)); setOpen(null); }}
              onRemove={() => { onChange(actions.filter((_, i) => i !== index)); setOpen(null); }} />
          </li>
        ) : (
          <li key={index} className={s.step}>
            <span className={s.icon}><CoachIcon name={partIcon(action)} /></span>
            <button type="button" className={s.stepRow} onClick={() => setOpen(index)}>
              <span>
                <span className={s.when}>{dayWhen(action)}</span>
                <span className={s.stepName}>{action.title || 'New action'}{action.must && <> <Tag kind="must" /></>}</span>
                {action.reason && <span className={s.reason}>{action.reason}</span>}
              </span>
              <ChevronIcon size={18} />
            </button>
          </li>
        )))}
      </ol>
      {actions.length < MOST_ACTIONS && (
        <button type="button" className={s.soft} onClick={() => {
          setOpen(actions.length);
          onChange([...actions, { title: '', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false, amount: 1 }]);
        }}><PlusIcon size={22} />Add an action</button>
      )}
    </>
  );
}

/**
 * COACH: the plan, to change and save. It's an ordinary goal from here on: each action opens in the goal editor's own
 * fields, the target is counted by the app, and it saves with the goal editor's own save. Nothing is saved without the tap.
 */
export function CoachPlanEditor({ plan, say, changed, month, userId, spaceId, sessionId, turn, already, ramadan, canTalk, onTalk, onDrop, onSaved, report }: {
  plan: CoachPlan; say: string; /** Not the first plan in this chat, so what the coach says about the change is shown. */ changed: boolean; month: string; userId: string; spaceId: string; sessionId: string; turn: number;
  already: string[]; /** COACH-RAMADAN: the plan's own days. */ ramadan?: RamadanDays; canTalk: boolean; onTalk: () => void; onDrop: () => void; onSaved: () => void; /** COACH-REPORT, when it's offered. */ report?: ReactNode;
}) {
  const api = useContext(CoachApiContext);
  const queryClient = useQueryClient();
  const sister = useProfile(userId).data?.gender === 'sister';
  const keepAs = goalDraftKey(userId, spaceId, `coach:${sessionId}:${turn}`);
  // KEEP-GOAL: what they changed is here when they come back to it.
  const [draft, setDraft] = useState<PlanDraft>(() => (keptNewGoal(keepAs, month) as PlanDraft | null) ?? planDraft(plan, month, new Date(), ramadan));
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // What they had when they tapped Save: their goals come back with this one in them before the next screen does.
  const [had, setHad] = useState<string[] | null>(null);
  const [sheet, setSheet] = useState<'goal' | 'target' | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  const update = (next: PlanDraft) => {
    setProblems([]);
    setDraft(next);
    keepGoalDraft(keepAs, next as GoalDraft);
  };
  const setActions = (actions: PlanDraft['actions']) => update(recounted({ ...draft, actions }, new Date(), ramadan));
  const { starts } = goalChange(new Date(), month, undefined);
  const notes = planNotes(draft, had ?? already);

  async function save() {
    // The moon may have moved the first day while this was open: the app's own count is for the days as they are now.
    const counted = ramadan ? recounted(draft, new Date(), ramadan) : draft;
    const found = draftProblems(counted);
    setProblems(found);
    if (found.length) return;
    setBusy(true);
    setHad(already);
    // OWN-IDS: the same goal however many times it's sent.
    const own = withOwnId(counted as GoalDraft) as PlanDraft;
    setDraft(own);
    keepGoalDraft(keepAs, own as GoalDraft);
    try {
      await (ramadan ? api.saveRamadan : api.save)(spaceId, own as GoalDraft);
      dropGoalDraft(keepAs);
      await Promise.all([api.finish(sessionId, true).catch(() => undefined), queryClient.invalidateQueries({ queryKey: ['goals'] })]);
      onSaved();
    } catch (error) {
      setProblems([(ramadan && error instanceof GoalError && error.reason === 'invalid' ? 'We couldn’t save it as a Ramadan plan. Ramadan may have ended. Your plan is still here.' : error instanceof GoalError && WHY[error.reason]) || 'We couldn’t save it just now. Your plan is still here. Try again.']);
      setHad(null);
      setBusy(false);
    }
  }

  const inMonth = monthName(month);
  const title = draft.title.trim() || 'Give your goal a name';
  const why = draft.why?.trim() ? `“${draft.why.trim()}”` : 'Tap to say why it matters to you.';
  const change = { label: 'Change your goal and why it matters', open: () => setSheet('goal') };
  return (
    <div className={`${g.body} ${s.stack}`}>
      {ramadan ? <Crescent headingRef={heading} title={title} onChange={change}>{why}</Crescent> : <Sky headingRef={heading} title={title} onChange={change}><p className={s.whyLine}>{why}</p></Sky>}
      {changed && say && <Bubble><p>{say}</p></Bubble>}

      <h3 className={s.label}>{ramadan ? 'Your day in Ramadan' : 'Your day'}</h3>
      <div className={s.card}>
        {draft.actions.length === 0 && <p className={s.note}>Add at least one action.</p>}
        <PlanSteps actions={draft.actions} unit={draft.target_unit.trim()} sister={sister} onChange={setActions} />
      </div>
      {notes.map((note) => <p key={note} className={s.note}>{note}</p>)}

      {ramadan ? <RamadanDates days={ramadan} /> : <div className={s.two}>
        <button type="button" className={s.cell} onClick={() => setSheet('target')}>
          <strong>{draft.target_value ? withCommas(draft.target_value) : 'No target'}</strong><span>{draft.ownTarget ? `${draft.target_unit.trim()} in ${inMonth}` : `actions to tick in ${inMonth}`}</span><span className={s.hidden}>Change the target</span>
        </button>
        <div className={s.cell}><strong>{shortDay(starts).replace(',', '')}</strong><span>the day it starts</span></div>
      </div>}

      {problems.length > 0 && <div className={g.errors} role="alert"><ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
      <Button block disabled={busy} progress={busy ? 'busy' : undefined} onClick={() => void save()}>{busy ? 'Saving…' : ramadan ? 'Save my Ramadan plan' : `Save to ${inMonth}`}</Button>
      {canTalk && <button type="button" className={s.soft} onClick={onTalk}>Ask the coach to change it</button>}
      <p className={s.note}>Tap anything to change it. None of these is a MUST unless you make it one.</p>
      <p className={s.under}><TextButton className={s.quiet} onClick={() => { dropGoalDraft(keepAs); onDrop(); }}>Throw it away</TextButton></p>
      {report}

      {sheet === 'goal' && (
        <Sheet title="Change your goal" closeLabel="Done" closeRow onClose={() => setSheet(null)}><div className={s.look}>
          <label className={g.capsLabel} htmlFor="coach-goal">Your goal</label>
          <input id="coach-goal" className={g.input} value={draft.title} maxLength={120} onChange={(e) => update({ ...draft, title: e.target.value })} />
          <label className={g.capsLabel} htmlFor="coach-why">Why it matters</label>
          <p className={g.help}>{plan.why && draft.why === plan.why ? 'In your own words, from this chat. Change it or clear it.' : 'What would reaching this goal mean to you?'}</p>
          <textarea id="coach-why" className={`${g.input} ${s.why}`} rows={3} maxLength={500} value={draft.why ?? ''} placeholder="You can leave this empty."
            onChange={(e) => update({ ...draft, why: e.target.value })} />
        </div></Sheet>
      )}
      {sheet === 'target' && (
        <Sheet title="Change the target" closeLabel="Done" closeRow onClose={() => setSheet(null)}><div className={s.look}>
          <p className={s.text}>The app counts the days your actions fall on this month. Each one you tick moves you towards it. Your days are judged on your actions, not on this number.</p>
          <div className={s.target}>
            <input aria-label={`Target for ${inMonth}`} className={g.input} inputMode="numeric" autoComplete="off" maxLength={15} value={draft.target_value ? withCommas(draft.target_value) : ''}
              onChange={(e) => update({ ...draft, ownTarget: true, target_value: Math.min(TARGET_TOP, wholeNumber(e.target.value)) })} />
            <input aria-label="What you’re counting" className={g.input} maxLength={40} value={draft.target_unit} onChange={(e) => update({ ...draft, ownTarget: true, target_unit: e.target.value })} />
          </div>
          <p className={g.example}>{draft.ownTarget ? 'Your own target.' : 'The app counted this from the days your actions fall on.'}</p>
        </div></Sheet>
      )}
    </div>
  );
}
