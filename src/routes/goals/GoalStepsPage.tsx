import { useEffect, useMemo, useReducer, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useSpace } from '../../app/space';
import { CoachOffer } from '../../components/CoachOffer';
import { ActionTimeSheet } from '../../components/ActionTimeSheet';
import { Button, LoadError, SubHeader } from '../../components/ui';
import { setActionTime } from '../../lib/actionTime';
import { cleanTarget, setActionTarget, TARGET_MAX } from '../../lib/actionTarget';
import { STATUS_WORD, dayWord, useMyActionRequests } from '../../lib/actionRequests';
import { useAuth } from '../../lib/auth';
import { useFirstCountedDay } from '../../lib/firstDayQuery';
import { openingStarts, untilWords, useGoalOpening, type GoalOpening } from '../../lib/goalOpening';
import { dropGoalDraft, goalDraftKey, keepGoalDraft, keptGoalEdit, keptNewGoal } from '../../lib/goalDrafts';
import { addSteps, asSteps, blankSteps, readyMade, refusal, saveSteps, setAgain, stepsSpan, timeWords, type StepAction, type StepsDraft } from '../../lib/goalSteps';
import {
  GOAL_TEMPLATES, addStarts, dropGoal, goalChange, goalWindow, goalsKey, isoDate, lockedLine, monthName, monthStart, newGoalMonth, startDay, useGoals, type Goal,
} from '../../lib/goals';
import { notLoaded } from '../../lib/loaded';
import { useProfile } from '../../lib/you';
import { GoalSteps } from './GoalSteps';
import s from './GoalSteps.module.css';
import g from './Goals.module.css';

/** What they wrote is worth keeping once it isn't the page as it opened. */
const written = ({ title, why, target_value, target_unit, planned, actions, open, half }: StepsDraft) => JSON.stringify([title, why ?? '', target_value, target_unit, planned, actions, open && (open.id || open.title.trim() || open.target?.trim()) ? open : null, half ?? []]);

/** GOAL-STEPS: a new goal (/goals/new) and a saved one (/goals/:id/edit) in three steps. GoalEditor is the page without the switch. */
export function Component() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const auth = useAuth();
  const space = useSpace();
  const userId = auth.user?.id ?? null;
  const zone = useProfile(userId).data?.time_zone;
  useMinute();
  const month = params.get('month') ?? (id ? monthStart(new Date()) : newGoalMonth(zone));
  const opening = useGoalOpening(space.id, id ? userId : null);
  const again = id ? null : params.get('again');
  const goals = useGoals(space.id, userId, month);
  const last = useGoals(space.id, userId, isoDate(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1)), Boolean(again));
  if (again && !last.data) return <Waiting title="Set a goal" backTo="/goals/plan" reads={last} />;
  if (!id) return <NewGoal key={params.get('template') ?? again ?? ''} month={month} goals={goals.data} before={last.data?.find((x) => x.id === again)} />;
  const goal = goals.data?.find((x) => x.id === id);
  // Known first, so the page opens as what it is: to change, or only to add.
  if (goal && !opening.isLoading) return <SavedGoal goal={goal} opening={opening.data} />;
  return <Waiting title="Edit goal" backTo="/goals" reads={goals} />;
}

function Waiting({ title, backTo, reads }: { title: string; backTo: string; reads: ReturnType<typeof useGoals> }) {
  return (
    <>
      <SubHeader title={title} backTo={backTo} />
      <div className={g.body}>
        {notLoaded(reads) ? <LoadError what="this goal" reads={[reads]} /> : !reads.data ? <div aria-busy="true" style={{ minHeight: 200 }} /> : <p className={g.empty}>This goal is no longer there.</p>}
      </div>
    </>
  );
}

/** The days on the page follow the clock: midnight, or the window closing, can pass while it's open. */
function useMinute() {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = window.setInterval(again, 60_000);
    document.addEventListener('visibilitychange', again);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', again); };
  }, []);
}

function NewGoal({ month, goals, before }: { month: string; goals: Goal[] | undefined; before: Goal | undefined }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const space = useSpace();
  const userId = useAuth().user?.id ?? null;
  const profile = useProfile(userId).data;
  const counted = useFirstCountedDay(space.id, userId).data;
  // WELCOME-KEEPS, PLAN-KEEPS: it goes back to where it was opened from.
  const from = params.get('from');
  const out = from === 'welcome' ? '/welcome/4' : from === 'plan' ? '/goals/plan' : '/goals';
  const template = GOAL_TEMPLATES.find((t) => t.key === params.get('template'));
  // SET-AGAIN: a goal whose actions all ended with last month, filled in to start again on the 1st.
  const [old] = useState(before);
  const start = useMemo(() => (template ? readyMade(template, month) : old ? setAgain(old, month) : blankSteps(month)), [template, old, month]);
  const keepAs = userId ? goalDraftKey(userId, space.id, template ? `new:${template.key}` : old ? `new:${old.id}` : 'new') : null;
  const [kept] = useState(() => { const before = keepAs ? keptNewGoal(keepAs, month) : null; return before && asSteps(before); });
  const [touched, setTouched] = useState(false);
  // OWN-IDS: what was kept did reach us, though its answer was lost. It's in their goals, so this page is for another one.
  const [arrived, setArrived] = useState(false);
  if (!arrived && !touched && kept?.new_id !== undefined && goals?.some((x) => x.id === kept.new_id)) setArrived(true);
  useEffect(() => { if (arrived && keepAs) dropGoalDraft(keepAs); }, [arrived, keepAs]);

  const days = stepsSpan(month, profile?.time_zone);
  // NEWCOMERS: nothing counts before their first day, so no action can use a day up before it.
  const span = counted && counted > days.first && counted <= days.end ? { ...days, first: counted } : days;
  return (
    <GoalSteps key={String(arrived)} arrived={arrived} kept={arrived ? null : kept} start={start} span={span} sister={profile?.gender === 'sister'}
      // The same people, and at the same time, as on the one-page form (GoalEditor).
      coach={!template && !old && from !== 'welcome' && <CoachOffer month={params.get('month')} from={from} atOnce line={s.link} />}
      onKeep={(draft) => {
        setTouched(true);
        if (!keepAs) return;
        if (!draft || written(draft) === written(start)) dropGoalDraft(keepAs); else keepGoalDraft(keepAs, draft);
      }}
      onSave={async (draft) => {
        setTouched(true);
        try { await saveSteps(space.id, draft); } catch (error) { throw new Error(refusal(error, draft.actions, draft.month)); }
        void queryClient.invalidateQueries({ queryKey: ['goals'] });
      }}
      onAnother={template || old ? () => navigate(`?${new URLSearchParams({ month, ...(from ? { from } : {}) }).toString()}`, { replace: true }) : undefined}
      onLeave={(saved) => navigate(out, { replace: Boolean(saved) })} />
  );
}

function SavedGoal({ goal, opening }: { goal: Goal; opening: GoalOpening | null | undefined }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const space = useSpace();
  const userId = useAuth().user?.id ?? null;
  const profile = useProfile(userId).data;
  const now = new Date();
  const opened = openingStarts(opening, now, goal.month);
  const change = goalChange(now, goal.month, goal, opened);
  // Once it has opened to change, it stays so until they leave: closed meanwhile, the database refuses, and what they wrote is here.
  const [editing, setEditing] = useState(change.allowed);
  const win = goalWindow(now);
  const addFrom = change.allowed ? null : addStarts(now, goal.month);
  const keepAs = userId ? goalDraftKey(userId, space.id, goal.id) : null;
  const readKept = () => { const found = keepAs ? keptGoalEdit(keepAs, goal) : null; return found && asSteps(found); };
  const [kept, setKept] = useState(readKept);
  // It opened while they were adding an action: the page opens up with what they've written so far.
  if (change.allowed && !editing) { setEditing(true); setKept(readKept()); }
  // The goal as it is on the server when the page opens: read again later, it doesn't take away what they're writing.
  const [before] = useState(goal);
  const start = useMemo(() => asSteps(before), [before]);
  // ADD-ACTION: outside the window what's set is shown as it's saved, and only what's new is theirs.
  const shown = (draft: StepsDraft): StepsDraft => (editing ? draft : { ...asSteps(goal), actions: [...asSteps(goal).actions, ...draft.actions.filter((a) => !a.id)], ...(draft.open && !draft.open.id ? { open: draft.open } : {}), half: draft.half?.filter((a) => !a.id) });
  const seen = kept && shown(kept);
  const starts = change.allowed ? change.starts : addFrom;
  const span = { today: isoDate(now), first: isoDate(starts ?? now), end: stepsSpan(goal.month, profile?.time_zone).end };

  const leave = (said?: string) => navigate('/goals', { replace: Boolean(said), state: said ? { said } : null });
  return (
    <GoalSteps key={String(editing)} kept={seen && written(seen) !== written(shown(start)) ? seen : null} start={shown(start)} span={span} goal={goal} adding={!editing} canAdd={starts !== null}
      sister={profile?.gender === 'sister'}
      note={editing && !change.allowed ? <>Goal setting has closed, so changes can’t be saved now. What you wrote is still here.</> : editing ? <>{opened && opening ? `Goal setting is open until ${untilWords(opening.until)}. ` : ''}Your changes start {startDay(change.starts, now)}.</> : (
        <>{lockedLine(now, goal.month)}{addFrom ? ' You can still add an action.' : ''}{win.open && win.month !== goal.month && <> <Link to="/goals/plan" className={s.inline}>Plan {monthName(win.month)}</Link></>}</>
      )}
      about={(action) => <About goal={goal} action={action} />}
      onDrop={editing ? async () => {
        try { await dropGoal(goal.id); } catch (error) { throw new Error(refusal(error, [], goal.month)); }
        await queryClient.invalidateQueries({ queryKey: ['goals'] });
        leave('Deleted. Your history stays.');
      } : undefined}
      onKeep={(draft) => {
        if (!keepAs) return;
        // Only new actions show here. What they'd changed before it closed stays on the phone too, until they save or start again.
        const now = draft && !editing && kept ? { ...kept, actions: [...kept.actions.filter((a) => a.id), ...draft.actions.filter((a) => !a.id)], open: draft.open, half: [...(kept.half ?? []).filter((a) => a.id), ...(draft.half ?? []).filter((a) => !a.id)] } : draft;
        if (!now || written(now) === written(shown(start))) dropGoalDraft(keepAs); else keepGoalDraft(keepAs, now, goal);
      }}
      onSave={async (draft) => {
        const fresh = draft.actions.filter((a) => !a.id);
        try {
          if (editing) await saveSteps(space.id, draft);
          else await addSteps(goal.id, fresh);
        } catch (error) { throw new Error(refusal(error, editing ? draft.actions : fresh, goal.month)); }
        if (keepAs) dropGoalDraft(keepAs);
        await queryClient.invalidateQueries({ queryKey: ['goals'] });
        leave(editing ? `Saved. Your changes start ${startDay(change.starts, now)}.` : 'Added. Each action shows on Today when it’s time for it.');
      }}
      onLeave={() => leave()} />
  );
}

/** A saved action outside the window: how much each time and when they usually do it still change, and the rest is asked for. */
function About({ goal, action }: { goal: Goal; action: StepAction }) {
  const queryClient = useQueryClient();
  const space = useSpace();
  const userId = useAuth().user?.id ?? null;
  const now = goal.actions.find((a) => a.id === action.id) ?? action;
  const [much, setMuch] = useState(now.target ?? '');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [timing, setTiming] = useState(false);
  const latest = useMyActionRequests(space.id, Boolean(userId)).data?.find((r) => (r.series_id === action.series_id || r.task_id === action.id) && r.status !== 'cancelled');
  const saved = (patch: Partial<StepAction>) => {
    queryClient.setQueryData<Goal[]>(goalsKey(space.id, userId ?? '', goal.month), (all) =>
      all?.map((x) => (x.id !== goal.id ? x : { ...x, actions: x.actions.map((a) => (a.id === action.id ? { ...a, ...patch } : a)) })));
    for (const queryKey of [['goals'], ['task-targets'], ['my-day']]) void queryClient.invalidateQueries({ queryKey });
  };
  const word = latest && (latest.kind === 'delete' ? 'Delete' : 'Change');
  return (
    <>
      <label className={s.q} htmlFor="action-target">How much each time? <small>(optional)</small></label>
      <input id="action-target" className={s.input} maxLength={TARGET_MAX} placeholder="2 hours" value={much} onChange={(e) => { setMuch(e.target.value); setSaid(''); }} />
      {cleanTarget(much) !== cleanTarget(now.target) && (
        <div className={s.switch}><Button block variant="secondary" disabled={busy} onClick={() => {
          setBusy(true);
          void setActionTarget(action.id!, cleanTarget(much)).then(() => { saved({ target: cleanTarget(much) }); setSaid('Saved. Today shows it from today.'); }, () => setSaid('That didn’t save. Try again.')).finally(() => setBusy(false));
        }}>{busy ? 'Saving…' : 'Save how much'}</Button></div>
      )}
      <p role="status" className={said ? s.sub : s.hidden}>{said}</p>
      <p className={s.q}>When do you usually do it?</p>
      <button type="button" className={s.goal} onClick={() => setTiming(true)}><span>{timeWords(now) || 'Any time'}</span><span className={s.change}>Change</span></button>
      {timing && <ActionTimeSheet title={action.title} anchor={now.anchor} atTime={now.at_time} onClose={() => setTiming(false)}
        onSave={async (anchor, at_time) => { await setActionTime(action.id!, anchor, at_time); saved({ anchor, at_time }); }} />}
      {latest && <p className={s.sub}>{latest.status === 'approved' && latest.effective_from ? `${word} approved: from ${dayWord(latest.effective_from)}` : `${word} request: ${STATUS_WORD[latest.status]}`}</p>}
      <Link className={s.link} to={`/goals/${goal.id}/change/${action.id}?month=${goal.month}`}>{latest?.status === 'waiting' ? 'See your request' : 'Request a change'}</Link>
    </>
  );
}
