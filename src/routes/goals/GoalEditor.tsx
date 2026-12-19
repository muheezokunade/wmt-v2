import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Chip, ChipGroup, FieldHelp, HoldButton, SubHeader, Toggle } from '../../components/ui';
import { useMotion, useTick } from '../../lib/motion';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import {
  ANCHORS,
  PILLARS,
  SCHEDULES,
  WEEKDAYS,
  GoalError,
  actionWhen,
  GOAL_TEMPLATES,
  draftProblems,
  dropGoal,
  monthName,
  monthStart,
  saveGoal,
  goalChange,
  goalWindow,
  shortDay,
  tomorrowOf,
  useGoals,
  windowSentence,
  type Action,
  type GoalDraft,
} from '../../lib/goals';
import s from './Goals.module.css';
import { ActionTimeSheet } from '../../components/ActionTimeSheet';
import { setActionTime } from '../../lib/actionTime';
import { cleanTarget, setActionTarget, TARGET_MAX } from '../../lib/actionTarget';

/** "What's this?" on each field, in plain words (Dec-35). */
const HELP = {
  pillar: 'The part of your life this goal is about: Faith, Health, Learning or Work. It colours the goal so you can see your balance at a glance.',
  goal: 'What you want to achieve this month, in a few words. For example, "Pray all five on time" or "Walk every day".',
  why: 'Your own reason, in your own words. It shows when you open the goal, to keep you going on the hard days.',
  target: 'A number to aim for by the end of the month and what you are counting, like 150 prayers on time. It shows how far along you are; your days are judged on your daily actions, not on this number.',
  actions: 'The small things you do to reach the goal. They show on Today for you to tick, and they decide whether each day is on track.',
  must: 'Non-negotiable (shown as MUST on Today): an action you can\'t skip. If you miss it, the day counts as missed, even if you ticked everything else.',
  amount: 'How much one tick adds toward your target. "Read 2 pages" toward "Read 60 pages" adds 2 each time you tick it. Leave it at 1 when each tick is one of what you count.',
};

const NEW_ACTION: Action = { title: '', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false };

const WHY: Record<string, string> = {
  needs_an_action: 'Add at least one daily action.',
  month_closed: 'That month has ended, so its goals can no longer change.',
  goal_not_found: 'This goal is no longer there. It may have been dropped.',
  not_a_member: "You're not a member of this Space.",
  invalid: 'Something in the goal was refused. Check the target and the actions.',
  network: 'No connection. Check your internet and try again.',
  edit_window_closed: 'Goals can be changed or dropped only from noon on the last day of the month to noon on the 1st.',
};

/** Add a goal (/goals/new) and Edit goal (/goals/:id/edit): canvas GoalEditor (07 C7). */
export function Component() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const space = useSpace();
  const auth = useAuth();
  const today = new Date();
  const month = params.get('month') ?? monthStart(today);
  const goals = useGoals(space.id, auth.user?.id ?? null, month);
  const existing = id ? goals.data?.find((g) => g.id === id) : undefined;

  const template = GOAL_TEMPLATES.find((t) => t.key === params.get('template'));
  const [draft, setDraft] = useState<GoalDraft | null>(() => {
    if (id) return null;
    if (template) {
      const { key: _key, ...rest } = template;
      void _key;
      return { ...rest, month, actions: rest.actions.map((a) => ({ ...a })) };
    }
    return { month, pillar: 'faith', title: '', why: '', target_value: 0, target_unit: '', actions: [{ ...NEW_ACTION }] };
  });
  const [openAction, setOpenAction] = useState<number | null>(id ? null : 0);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // PLACE-ACTIONS: an existing action's "When do you usually do this?", saved at once and from today.
  const [timeFor, setTimeFor] = useState<number | null>(null);
  const motion = useMotion();
  const tick = useTick();

  useEffect(() => {
    if (existing && !draft) setDraft({ ...existing, actions: existing.actions.map((a) => ({ ...a })) });
  }, [existing, draft]);

  if (id && !draft) {
    return (
      <>
        <SubHeader title="Edit goal" backTo="/goals" />
        <div className={s.body}>
          {goals.isLoading ? <div aria-busy="true" style={{ minHeight: 200 }} /> : <p className={s.empty}>This goal is no longer there.</p>}
        </div>
      </>
    );
  }
  if (!draft) return null;

  const change = goalChange(today, draft.month, draft.id ? { id: draft.id } : undefined);
  const starts = change.starts;
  const update = (patch: Partial<GoalDraft>) => setDraft({ ...draft, ...patch });
  const updateAction = (index: number, patch: Partial<Action>) =>
    update({ actions: draft.actions.map((a, i) => (i === index ? { ...a, ...patch } : a)) });

  async function onSave() {
    if (!draft || !change.allowed) return;
    const found = draftProblems(draft);
    setProblems(found);
    if (found.length) return;
    setBusy(true);
    try {
      await saveGoal(space.id, draft);
      await queryClient.invalidateQueries({ queryKey: ['goals'] });
      // UI-MOTION: the button's tick shows for a moment before Goals opens.
      if (motion) {
        tick.flash();
        await new Promise((done) => window.setTimeout(done, 450));
      }
      navigate('/goals', { replace: true });
    } catch (err) {
      setProblems([WHY[err instanceof GoalError ? err.reason : 'invalid'] ?? WHY.invalid ?? '']);
      setBusy(false);
    }
  }

  // UI-MOTION: with the motion switch on, holding Delete is the confirmation; otherwise the dialog stays.
  async function onDelete(held = false) {
    if (!draft?.id) return;
    if (!held && !window.confirm(`Delete "${draft.title}"? Its daily actions stop tomorrow. Your history stays.`)) return;
    setBusy(true);
    try {
      await dropGoal(draft.id);
      await queryClient.invalidateQueries({ queryKey: ['goals'] });
      navigate('/goals', { replace: true });
    } catch (err) {
      setProblems([WHY[err instanceof GoalError ? err.reason : 'invalid'] ?? '']);
      setBusy(false);
    }
  }

  return (
    <>
      <SubHeader
        title={draft.id ? 'Edit goal' : 'New goal'}
        subline={draft.month !== monthStart(today) ? `For ${monthName(draft.month)}` : undefined}
        backTo="/goals"
      />
      <div className={s.body}>
        {draft.id && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <HoldButton bare className={`${s.textLink} ${s.danger}`} onConfirm={() => void onDelete(motion)} disabled={busy || !change.allowed}>
              Delete
            </HoldButton>
          </div>
        )}

        <FieldHelp
          label={
            <span className={s.label} id="pillar-label">
              Pillar
            </span>
          }
          help={HELP.pillar}
        />
        <ChipGroup label="Pillar" single>
          {PILLARS.map((p) => (
            <Chip key={p.id} mode="radio" selected={draft.pillar === p.id} onClick={() => update({ pillar: p.id })}>
              {p.label}
            </Chip>
          ))}
        </ChipGroup>

        <FieldHelp
          label={
            <label className={s.label} htmlFor="goal-title">
              Goal
            </label>
          }
          help={HELP.goal}
        />
        <input
          id="goal-title"
          className={s.input}
          placeholder="What do you want to achieve?"
          value={draft.title}
          maxLength={120}
          onChange={(e) => update({ title: e.target.value })}
        />

        <FieldHelp
          label={
            <label className={s.label} htmlFor="goal-why">
              Why it matters to you
            </label>
          }
          help={HELP.why}
        />
        <textarea
          id="goal-why"
          className={s.textarea}
          placeholder="This shows when you open the goal"
          value={draft.why ?? ''}
          maxLength={500}
          onChange={(e) => update({ why: e.target.value })}
        />

        <FieldHelp label={<span className={s.label}>Target this month</span>} help={HELP.target} />
        <div className={s.target}>
          <input
            aria-label="Target number"
            className={s.input}
            inputMode="numeric"
            placeholder="150"
            value={draft.target_value ? String(draft.target_value) : ''}
            onChange={(e) => update({ target_value: Number(e.target.value.replace(/\D/g, '').slice(0, 6)) || 0 })}
          />
          <input
            aria-label="Target unit"
            className={s.input}
            placeholder="prayers on time"
            value={draft.target_unit}
            maxLength={40}
            onChange={(e) => update({ target_unit: e.target.value })}
          />
        </div>

        <div className={s.sectionHead}>
          <FieldHelp label={<h2>Daily actions</h2>} help={HELP.actions} />
          <button
            type="button"
            className={s.textLink}
            onClick={() => {
              update({ actions: [...draft.actions, { ...NEW_ACTION }] });
              setOpenAction(draft.actions.length);
            }}
          >
            Add an action
          </button>
        </div>

        {draft.actions.map((action, index) =>
          openAction === index ? (
            <ActionEditor
              key={index}
              action={action}
              onChange={(patch) => updateAction(index, patch)}
              onSaveTarget={draft.id && action.id ? async (target) => {
                await setActionTarget(action.id!, target);
                void queryClient.invalidateQueries({ queryKey: ['goals'] });
                void queryClient.invalidateQueries({ queryKey: ['task-targets'] });
              } : undefined}
              onDone={() => setOpenAction(null)}
              onRemove={() => {
                update({ actions: draft.actions.filter((_, i) => i !== index) });
                setOpenAction(null);
              }}
            />
          ) : (
            <div key={index} className={s.actionRowWrap}>
              <button type="button" className={s.actionRow} onClick={() => setOpenAction(index)}>
                <span>
                  <span className={s.actionName}>{action.title || 'New action'}</span>
                  {cleanTarget(action.target) && <span className={s.when}>{cleanTarget(action.target)}</span>}
                  <span className={s.when}>{actionWhen(action)}</span>
                </span>
                {action.must && <span className={s.must}>MUST</span>}
              </button>
              {draft.id && action.id && (
                <button type="button" className={s.actionMore} aria-label={`When do you usually do ${action.title}?`} onClick={() => setTimeFor(index)}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" />
                  </svg>
                </button>
              )}
            </div>
          ),
        )}

        {timeFor !== null && draft.actions[timeFor]?.id && (
          <ActionTimeSheet
            title={draft.actions[timeFor]!.title}
            anchor={draft.actions[timeFor]!.anchor}
            atTime={draft.actions[timeFor]!.at_time}
            onSave={async (anchor, atTime) => {
              const index = timeFor;
              await setActionTime(draft.actions[index]!.id!, anchor, atTime);
              updateAction(index, { anchor, at_time: atTime });
              void queryClient.invalidateQueries({ queryKey: ['goals'] });
              void queryClient.invalidateQueries({ queryKey: ['my-day'] });
            }}
            onClose={() => setTimeFor(null)}
          />
        )}

        <p className={s.note}>
          {!change.allowed
            ? windowSentence(goalWindow(today))
            : starts.toDateString() === today.toDateString()
              ? `Changes start today, ${shortDay(starts)}.`
              : starts.toDateString() === tomorrowOf(today).toDateString()
                ? `Changes start tomorrow, ${shortDay(starts)}.`
                : `Changes start on ${shortDay(starts)}.`}
        </p>

        {problems.length > 0 && (
          <div className={s.errors} role="alert">
            <ul>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        )}

        <div className={s.save}>
          <Button block onClick={() => void onSave()} disabled={busy || !change.allowed} progress={tick.done ? 'done' : busy ? 'busy' : undefined}>
            {busy ? 'Saving…' : 'Save goal'}
          </Button>
        </div>
      </div>
    </>
  );
}

function ActionEditor({
  action,
  onChange,
  onDone,
  onRemove,
  onSaveTarget,
}: {
  action: Action;
  onChange: (patch: Partial<Action>) => void;
  /** GOAL-REF: a saved action's target saves on its own, any day of the month (the goal itself may be locked). */
  onSaveTarget?: (target: string | null) => Promise<void>;
  onDone: () => void;
  onRemove: () => void;
}) {
  const [savedTarget, setSavedTarget] = useState(() => cleanTarget(action.target));
  const [targetBusy, setTargetBusy] = useState(false);
  const [targetSaid, setTargetSaid] = useState<string | null>(null);
  async function saveTarget() {
    if (!onSaveTarget) return;
    setTargetBusy(true);
    try {
      const next = cleanTarget(action.target);
      await onSaveTarget(next);
      setSavedTarget(next);
      setTargetSaid(next ? 'Saved. Today shows it from today.' : 'Target removed.');
    } catch {
      setTargetSaid("Couldn't save the target. Try again.");
    }
    setTargetBusy(false);
  }
  return (
    <div className={s.actionEditor}>
      <label className={s.label} htmlFor="action-title">
        Action
      </label>
      <input
        id="action-title"
        className={s.input}
        placeholder="e.g. Read 2 pages of Qur'an"
        value={action.title}
        maxLength={120}
        autoFocus
        onChange={(e) => onChange({ title: e.target.value })}
      />

      {/* GOAL-REF: the daily target, shown under the action on Today. */}
      <label className={s.label} htmlFor="action-target">
        Daily target <span className={s.optional}>(optional)</span>
      </label>
      <input
        id="action-target"
        className={s.input}
        placeholder="e.g. 15-20 mins"
        value={action.target ?? ''}
        maxLength={TARGET_MAX}
        onChange={(e) => { onChange({ target: e.target.value }); setTargetSaid(null); }}
      />
      {onSaveTarget && cleanTarget(action.target) !== savedTarget && (
        <div style={{ marginTop: 8 }}>
          <Button variant="secondary" disabled={targetBusy} onClick={() => void saveTarget()}>
            {targetBusy ? 'Saving…' : 'Save target'}
          </Button>
        </div>
      )}
      {targetSaid && <p className={s.note} role="status">{targetSaid}</p>}

      <span className={s.label}>How often</span>
      <ChipGroup label="How often" single>
        {SCHEDULES.map((sch) => (
          <Chip
            key={sch.id}
            mode="radio"
            selected={action.schedule === sch.id}
            onClick={() => onChange({ schedule: sch.id, days: sch.id === 'days' ? (action.days ?? []) : null })}
          >
            {sch.label}
          </Chip>
        ))}
      </ChipGroup>
      {action.schedule === 'days' && (
        <div className={s.days} role="group" aria-label="Days">
          {WEEKDAYS.map((day, d) => {
            const on = (action.days ?? []).includes(d);
            return (
              <Chip
                key={day}
                selected={on}
                onClick={() =>
                  onChange({ days: on ? (action.days ?? []).filter((x) => x !== d) : [...(action.days ?? []), d].sort() })
                }
              >
                {day}
              </Chip>
            );
          })}
        </div>
      )}

      <label className={s.label} htmlFor="action-when">
        When
      </label>
      <select
        id="action-when"
        className={s.select}
        value={action.anchor}
        onChange={(e) => {
          const anchor = e.target.value as Action['anchor'];
          onChange({ anchor, at_time: anchor === 'at_time' ? (action.at_time ?? '21:30') : null });
        }}
      >
        {ANCHORS.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
      </select>
      {action.anchor === 'at_time' && (
        <input
          aria-label="Time"
          type="time"
          className={s.input}
          style={{ marginTop: 10 }}
          value={action.at_time ?? ''}
          onChange={(e) => onChange({ at_time: e.target.value })}
        />
      )}

      {/* Dec-41: how much one tick adds toward the target. */}
      <div style={{ marginTop: 12 }}>
        <FieldHelp
          label={
            <label className={s.label} htmlFor="action-amount">
              Each tick adds
            </label>
          }
          help={HELP.amount}
        />
        <input
          id="action-amount"
          type="number"
          inputMode="numeric"
          min={1}
          max={1000}
          className={s.input}
          value={action.amount ?? 1}
          onChange={(e) => onChange({ amount: Math.min(1000, Math.max(1, Number(e.target.value) || 1)) })}
        />
      </div>

      <div style={{ marginTop: 8 }}>
        <Toggle
          title="Non-negotiable"
          subline="Missing it means the day counts as missed."
          checked={action.must}
          onChange={(must) => onChange({ must })}
          help={HELP.must}
        />
      </div>

      <div className={s.editorFoot}>
        <button type="button" className={`${s.textLink} ${s.danger}`} onClick={onRemove}>
          Remove action
        </button>
        <button type="button" className={s.textLink} onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
