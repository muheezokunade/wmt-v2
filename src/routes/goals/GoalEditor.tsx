import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Chip, ChipGroup, FieldError, FieldHelp, HoldButton, Sheet, SubHeader, Toggle, LoadError, Tag } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { BackIcon } from '../../components/ui/icons';
import { CoachOffer } from '../../components/CoachOffer';
import { useMotion, useTick } from '../../lib/motion';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { EXCUSED_HELP } from '../../lib/excused';
import { dropGoalDraft, goalDraftKey, keepGoalDraft, keptGoalEdit, keptNewGoal, sameGoal } from '../../lib/goalDrafts';
import { useProfile } from '../../lib/you';
import {
  ANCHORS,
  AMOUNT_TOP,
  PILLARS,
  SCHEDULES,
  TARGET_TOP,
  WEEKDAYS,
  GoalError,
  actionProblems,
  actionWhen,
  addGoalActions,
  addStarts,
  amountOk,
  GOAL_TEMPLATES,
  draftProblems,
  dropGoal,
  monthName,
  monthStart,
  newGoalMonth,
  saveGoal,
  goalChange,
  goalWindow,
  goalsKey,
  lockedLine,
  shortDay,
  startDay,
  startsLine,
  tomorrowOf,
  wholeNumber,
  withCommas,
  useGoals,
  windowSentence,
  type Action,
  type Goal,
  type GoalDraft,
  withOwnId,
} from '../../lib/goals';
import { backToWhole, halfTyped, inHalves } from '../../lib/halves';
import s from './Goals.module.css';
import { useAboveSaveBar } from './useAboveSaveBar';
import { ActionTimeSheet } from '../../components/ActionTimeSheet';
import { setActionTime } from '../../lib/actionTime';
import { cleanTarget, setActionTarget, TARGET_MAX } from '../../lib/actionTarget';
import { STATUS_WORD, dayWord, useMyActionRequests } from '../../lib/actionRequests';

/** "What's this?" on each field, in plain words (Dec-35). */
const HELP = {
  target: 'A number to aim for by the end of the month and what you are counting, like 150 prayers on time. It shows how far along you are; your days are judged on your daily actions, not on this number.',
  must: 'An action you can\'t skip. It shows MUST beside it on Today. If you miss it, the day counts as missed, even if you ticked everything else.',
  amount: 'How much one tick counts toward your target. If your target is 60 pages and this action is "Read 2 pages", each tick counts as 2. Leave it at 1 when each tick is one of what you count.',
};

const NEW_ACTION: Action = { title: '', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false };

const WHY: Record<string, string> = {
  needs_an_action: 'Add at least one daily action.',
  month_closed: 'That month has ended, so its goals can no longer change.',
  goal_not_found: 'This goal is no longer there. It may have been dropped.',
  not_a_member: "You're not a member of this group.",
  invalid: 'Something in the goal was refused. Check the target and the actions.',
  space_paused: 'This group is closed or paused, so nothing can change until it opens again.',
  network: 'No connection. Check your internet and try again.',
  server: "We couldn't save your goal just now. Everything you typed is still here. Try again.",
  not_signed_in: 'Your sign-in has run out. Please sign in again, then try.',
  edit_window_closed: 'Goals can be changed or dropped only from noon on the last day of the month to noon on the 1st.',
  already_there: 'That action is already on this goal.',
  no_days_left: 'This month has no days left. Add it when you plan next month.',
};

/** Add a goal (/goals/new) and Edit goal (/goals/:id/edit): canvas GoalEditor (07 C7). */
export function Component() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const space = useSpace();
  const auth = useAuth();
  // EXCUSED-2: only sisters see the "Skip on excused days" switch.
  const profile = useProfile(auth.user?.id ?? null).data;
  const sister = profile?.gender === 'sister';
  const today = new Date();
  // A new goal with no month in its address: on the month's last day it's for the next, as its actions start tomorrow.
  // WELCOME-KEEPS: "Write my own" on step 4 of the welcome comes back to step 4, however they leave.
  // PLAN-KEEPS: a goal added from Plan the month goes back to the plan, which still has to be confirmed.
  const from = params.get('from');
  const out = from === 'welcome' ? '/welcome/4' : from === 'plan' ? '/goals/plan' : '/goals';
  const month = params.get('month') ?? (id ? monthStart(today) : newGoalMonth(profile?.time_zone));
  const goals = useGoals(space.id, auth.user?.id ?? null, month);
  const existing = id ? goals.data?.find((g) => g.id === id) : undefined;

  const template = GOAL_TEMPLATES.find((t) => t.key === params.get('template'));
  const blank = (): GoalDraft => {
    if (template) {
      const { key: _key, ...rest } = template;
      void _key;
      return { ...rest, month, actions: rest.actions.map((a) => ({ ...a })) };
    }
    return { month, pillar: 'faith', title: '', why: '', target_value: 0, target_unit: '', actions: [{ ...NEW_ACTION }] };
  };
  // KEEP-GOAL: what they typed and didn't save is here when they come back.
  const keepAs = auth.user ? goalDraftKey(auth.user.id, space.id, id ?? (template ? `new:${template.key}` : 'new')) : null;
  const [before] = useState(() => (id || !keepAs ? null : keptNewGoal(keepAs, month)));
  const [restored, setRestored] = useState(before !== null);
  const [written, setDraft] = useState<GoalDraft | null>(() => (id ? null : before ?? blank()));
  // Their time zone can arrive after the page opens, and midnight can pass while it's open.
  if (!id && written && written.month !== month) setDraft({ ...written, month });
  const heading = useRef<HTMLHeadingElement>(null);
  const finished = useRef(false);
  // Only what they changed here is theirs to keep: the goal can also change under an open page, from another phone.
  const changed = useRef(before !== null);
  const [openAction, setOpenAction] = useState<number | null>(id ? null : 0);
  // N-13: only an action the member opened takes the cursor, not the first one as the screen opens.
  const [tapped, setTapped] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  // The action a problem is about, opened and marked.
  const [badAction, setBadAction] = useState<number | null>(null);
  // Where a refused Save takes them: the first wrong field on the page. A new object each time, so it works again.
  const [wrong, setWrong] = useState<{ field: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // PLACE-ACTIONS: an existing action's "When do you usually do this?", saved at once and from today.
  const [timeFor, setTimeFor] = useState<number | null>(null);
  // GOAL-LOOK: the ⋯ menu, which holds Delete.
  const [menu, setMenu] = useState(false);
  const [asking, setAsking] = useState(false);
  // CHANGE-REQUEST: her requests, shown on each action they're about.
  const changeRequests = useMyActionRequests(space.id, Boolean(id && auth.user));
  const motion = useMotion();
  const tick = useTick();

  useEffect(() => {
    if (!existing || written) return;
    const kept = keepAs ? keptGoalEdit(keepAs, existing) : null;
    setRestored(kept !== null);
    changed.current = kept !== null;
    setDraft(kept ?? { ...existing, actions: existing.actions.map((a) => ({ ...a })) });
  }, [existing, written, keepAs]);
  useEffect(() => {
    if (!written || !keepAs || finished.current || (id && !existing)) return;
    if (!changed.current) return;
    if (sameGoal(written, existing ?? blank())) dropGoalDraft(keepAs);
    else keepGoalDraft(keepAs, written, existing);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- blank() is only the empty page for this address
  }, [written, existing, keepAs, id]);
  const forget = () => {
    finished.current = true;
    if (keepAs) dropGoalDraft(keepAs);
  };
  function empty() {
    changed.current = false;
    if (keepAs) dropGoalDraft(keepAs);
    setRestored(false);
    setProblems([]);
    setBadAction(null);
    setTapped(false);
    setOpenAction(id ? null : 0);
    setDraft(existing ? { ...existing, actions: existing.actions.map((a) => ({ ...a })) } : blank());
  }
  function startAgain() {
    empty();
    heading.current?.focus(); // the button they tapped has gone
  }
  // OWN-IDS: what was kept did reach us, though its answer was lost. It's in their goals, so this page is for another one.
  const arrived = before !== null && written === before && Boolean(goals.data?.some((g) => g.id === before.new_id));
  useEffect(() => {
    if (arrived) empty();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the goals load
  }, [arrived]);

  const form = useRef<HTMLDivElement>(null);
  const bar = useAboveSaveBar(form);
  useEffect(() => {
    // Once its action is open and the message has made the Save bar taller, so it stops clear of the bar.
    const at = document.activeElement;
    if (wrong) return afterPaint(() => {
      if (document.activeElement !== at) return; // they've already gone to another field themselves
      const field = form.current?.querySelector<HTMLElement>(wrong.field);
      field?.focus({ preventScroll: true });
      field?.scrollIntoView?.({ block: 'center' });
    });
  }, [wrong]);

  if (id && !written) {
    return (
      <>
        <SubHeader title="Edit goal" backTo="/goals" />
        <div className={s.body}>
          {notLoaded(goals) ? <LoadError what="this goal" reads={[goals]} /> : !goals.data ? <div aria-busy="true" style={{ minHeight: 200 }} /> : <p className={s.empty}>This goal is no longer there.</p>}
        </div>
      </>
    );
  }
  if (!written) return null;

  const change = goalChange(today, written.month, written.id ? { id: written.id } : undefined);
  // M-35: outside the window a saved goal reads as set, and only what still works stays a control.
  const locked = Boolean(written.id) && !change.allowed;
  // The window can close (noon on the 1st) with changes on the screen that were never saved. What is set is shown,
  // with what can still be sent: new actions, and how much each day.
  const draft: GoalDraft = locked && existing ? {
    ...existing,
    actions: [
      ...existing.actions.map((a) => { const mine = written.actions.find((w) => w.id === a.id); return mine ? { ...a, target: mine.target } : { ...a }; }),
      ...written.actions.filter((a) => !a.id).map((a) => {
        const amount = backToWhole(a.amount, written.target_unit, existing.target_unit);
        return amount === undefined ? a : { ...a, amount };
      }),
    ],
  } : written;
  const starts = change.starts;
  // ADD-ACTION: outside the window a saved goal still takes new actions, on their own.
  const addFrom = draft.id && !change.allowed ? addStarts(today, draft.month) : null;
  const added = draft.actions.filter((a) => !a.id);
  const adding = Boolean(addFrom && added.length);
  // "How much each day" has its own Save. One changed and then closed is said, so it isn't lost quietly.
  const savedHowMuch = (a: Action) => existing?.actions.find((e) => e.id === a.id)?.target;
  const unsaved = draft.id && !change.allowed ? draft.actions.find((a, i) => a.id && (adding || i !== openAction) && cleanTarget(a.target) !== cleanTarget(savedHowMuch(a))) : undefined;
  /** What an action's own Save changed, on this screen's copy at once: the read after it can fail. */
  const saved = (actionId: string, patch: Partial<Action>) => {
    queryClient.setQueryData<Goal[]>(goalsKey(space.id, auth.user?.id ?? '', month), (all) =>
      all?.map((g) => g.id !== draft.id ? g : { ...g, actions: g.actions.map((a) => (a.id === actionId ? { ...a, ...patch } : a)) }));
    void queryClient.invalidateQueries({ queryKey: ['goals'] });
  };
  const problemsIn = (d: GoalDraft) => (adding ? actionProblems(d.actions.filter((a) => !a.id)) : draftProblems(d));
  const update = (patch: Partial<GoalDraft>) => {
    changed.current = true;
    const next = { ...draft, ...patch };
    // What they've just put right stops being red at once, not at the next Save.
    if (problems.length) {
      const was = problemsIn(draft), still = problemsIn(next);
      setProblems((all) => all.filter((p) => !was.includes(p) || still.includes(p)));
    }
    setDraft(next);
  };
  const updateAction = (index: number, patch: Partial<Action>) => {
    if (index === badAction) {
      // Marked for having no name, it stays marked until it has one. Marked by a refusal, any change may be the answer.
      if ([draft.actions[index]?.title, patch.title].some((t) => t && named(t))) setBadAction(null);
      const ours = problemsIn(draft);
      setProblems((all) => all.filter((p) => ours.includes(p)));
    }
    update({ actions: draft.actions.map((a, i) => (i === index ? { ...a, ...patch } : a)) });
  };
  const mark = (index: number) => {
    if (index < 0) return;
    setBadAction(index);
    setTapped(true);
    setOpenAction(index);
    setWrong({ field: '#action-title' });
  };

  async function onSave() {
    if (!draft || !(change.allowed || adding)) return;
    const found = problemsIn(draft);
    setProblems(found);
    setBadAction(null);
    if (found.length) {
      // A name that's missing is marked. A number that can't be used says so itself, so its action only needs to be open.
      const index = draft.actions.findIndex((a) => (!adding || !a.id) && wrongIn(a));
      if (index >= 0) {
        if (!named(draft.actions[index]!.title)) mark(index);
        else setOpenAction(index);
      }
      const field = (!adding && wrongGoal(draft)) || (index >= 0 && wrongIn(draft.actions[index]!));
      if (field) setWrong({ field });
      return;
    }
    setBusy(true);
    try {
      if (adding) {
        // This closes the screen, so an amount typed and not yet saved goes first. If it can't, nothing is added.
        for (const a of draft.actions) {
          if (!a.id || cleanTarget(a.target) === cleanTarget(savedHowMuch(a))) continue;
          try {
            await setActionTarget(a.id, cleanTarget(a.target));
          } catch {
            setProblems([`The change to “${a.title}” didn't save, so nothing was added yet. Try again.`]);
            setBusy(false);
            return;
          }
          saved(a.id, { target: cleanTarget(a.target) });
          void queryClient.invalidateQueries({ queryKey: ['task-targets'] });
        }
        await addGoalActions(draft.id!, added);
      }
      else {
        // OWN-IDS: kept with what they typed, so it's still the same goal after they close the app and come back.
        const own = withOwnId(draft);
        setDraft(own);
        await saveGoal(space.id, own);
      }
      forget();
      await queryClient.invalidateQueries({ queryKey: ['goals'] });
      // UI-MOTION: the button's tick shows for a moment before Goals opens.
      if (motion) {
        tick.flash();
        await new Promise((done) => window.setTimeout(done, 450));
      }
      // GOAL-SAVED: a new goal can be for a month that isn't on the screen yet, so the next page says it's saved.
      const said = adding && addFrom ? `Added. ${added.length === 1 ? 'It starts' : 'They start'} ${shortDay(addFrom)}.`
        : draft.id ? null : `Saved. “${draft.title.trim()}” starts ${startDay(starts, today)}.`;
      navigate(out, { replace: true, state: said ? { said } : null });
    } catch (err) {
      setProblems([WHY[err instanceof GoalError ? err.reason : 'invalid'] ?? WHY.invalid ?? '']);
      if (err instanceof GoalError && err.reason === 'already_there') {
        const same = (a: Action, b: Action) => a.title.trim().toLowerCase() === b.title.trim().toLowerCase();
        mark(draft.actions.findIndex((a, i) => !a.id && draft.actions.some((b, j) => j < i && same(a, b))));
      }
      setBusy(false);
    }
  }

  // UI-MOTION: with the motion switch on, holding Delete is the confirmation; otherwise a sheet asks (M-21).
  async function onDelete() {
    if (!draft?.id) return;
    setBusy(true);
    try {
      await dropGoal(draft.id);
      forget();
      await queryClient.invalidateQueries({ queryKey: ['goals'] });
      navigate('/goals', { replace: true });
    } catch (err) {
      setProblems([WHY[err instanceof GoalError ? err.reason : 'invalid'] ?? '']);
      setBusy(false);
    }
  }

  const subline = draft.month !== monthStart(today) ? `For ${monthName(draft.month)}` : 'Small actions. Meaningful progress.';
  const win = goalWindow(today);
  const day = starts.toDateString() === today.toDateString() ? `today, ${shortDay(starts)}` : starts.toDateString() === tomorrowOf(today).toDateString() ? `tomorrow, ${shortDay(starts)}` : `on ${shortDay(starts)}`;
  const startLine = draft.id ? `Your changes start ${day}.` : `This goal starts ${day}.`;
  const setTarget = (value: number) => update({ target_value: Math.min(TARGET_TOP, Math.max(0, value)) });

  return (
    <>
      {/* GOAL-LOOK (#27, Reviewer 20 Dec): back on the left, ⋯ (Delete) on the right, a 24px title. */}
      <header className={s.editorHead}>
        <button type="button" className={s.headIcon} aria-label="Back" onClick={() => navigate(out)}>
          <BackIcon />
        </button>
        <div className={s.headText}>
          <h1 ref={heading} tabIndex={-1} className={s.headTitle}>{draft.id ? 'Edit goal' : 'New goal'}</h1>
          <p className={s.headSub}>{subline}</p>
        </div>
        {draft.id && (
          <button type="button" className={s.headIcon} aria-label="Goal options" aria-haspopup="dialog" onClick={() => setMenu(true)}>
            <DotsIcon />
          </button>
        )}
      </header>
      {menu && draft.id && (
        <Sheet title="Goal options" closeLabel="Cancel" onClose={() => setMenu(false)}>
          <HoldButton variant="secondary" block className={s.deleteButton} onConfirm={() => { setMenu(false); if (motion) void onDelete(); else setAsking(true); }} disabled={busy || !change.allowed}>
            Delete goal
          </HoldButton>
          <p className={s.help}>{change.allowed ? 'Its daily actions stop tomorrow. Your history stays.' : windowSentence(win, addFrom !== null)}</p>
        </Sheet>
      )}
      {asking && draft.id && (
        <Sheet title={`Delete “${draft.title}”?`} closeLabel="Keep it" onClose={() => setAsking(false)}>
          <p className={s.help}>Its daily actions stop tomorrow. Your history stays.</p>
          <Button variant="secondary" block className={s.deleteButton} disabled={busy} onClick={() => { setAsking(false); void onDelete(); }}>Delete goal</Button>
        </Sheet>
      )}

      <div ref={form} className={`${s.body} ${s.editorBody}`}>
        {restored && (
          <div className={`${s.planNote} ${s.keptNote}`} role="status">
            <span>We kept what you’d started.</span>
            <button type="button" onClick={startAgain}>Start again</button>
          </div>
        )}
        {!id && !template && from !== 'welcome' && <CoachOffer month={params.get('month')} from={from} atOnce />}
        {locked && (
          <div className={s.setGoal}>
            <p className={s.planNote}>
              {lockedLine(today, draft.month)}{addFrom ? ' You can still add an action.' : ''}
              {win.open && win.month !== draft.month && <> <Link to="/goals/plan" className={s.inlineLink}>Plan {monthName(win.month)}</Link></>}
            </p>
            <dl>
              <dt>Pillar</dt><dd>{PILLARS.find((p) => p.id === draft.pillar)?.label}</dd>
              <dt>Your goal</dt><dd>{draft.title}</dd>
              {draft.why && <><dt>Why it matters</dt><dd>{draft.why}</dd></>}
              <dt>Target this month</dt><dd>{withCommas(draft.target_value)} {draft.target_unit}</dd>
            </dl>
          </div>
        )}
        {!locked && <>
        <span className={s.capsLabel} id="pillar-label">Pillar</span>
        <div className={s.pillarTrack} role="radiogroup" aria-labelledby="pillar-label">
          {PILLARS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={draft.pillar === p.id}
              className={s.pillarOption}
              onClick={() => update({ pillar: p.id })}
            >
              <PillarIcon pillar={p.id} />
              <span>{p.label}</span>
            </button>
          ))}
        </div>

        <label className={s.capsLabel} htmlFor="goal-title">Your goal</label>
        <GrowingText
          id="goal-title"
          className={s.goalInput}
          rows={1}
          placeholder="What do you want to achieve?"
          value={draft.title}
          maxLength={120}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
          onChange={(e) => { update({ title: e.target.value.replace(/\n/g, ' ') }); }}
        />

        <label className={s.capsLabel} htmlFor="goal-why">Why it matters</label>
        <p className={s.help}>What would reaching this goal mean to you?</p>
        <GrowingText
          id="goal-why"
          className={s.whyInput}
          rows={2}
          placeholder="This shows when you open the goal, to keep you going on the hard days."
          value={draft.why ?? ''}
          maxLength={500}
          onChange={(e) => { update({ why: e.target.value }); }}
        />

        <FieldHelp label={<span className={s.capsLabel} id="target-label">Target this month</span>} help={HELP.target} />
        <div className={s.stepper} role="group" aria-labelledby="target-label">
          <button type="button" className={s.stepButton} aria-label="Lower the target" disabled={draft.target_value <= 0}
            onClick={() => setTarget(draft.target_value - 1)}>
            <span aria-hidden="true">−</span>
          </button>
          <NumberField
            key={String(restored)}
            id="target-number"
            aria-label="Target number"
            className={`${s.input} ${s.targetNumber}`}
            placeholder="0"
            top={TARGET_TOP}
            value={draft.target_value}
            onChange={(value) => update({ target_value: value })}
          />
          <button type="button" className={s.stepButton} aria-label="Raise the target" disabled={draft.target_value >= TARGET_TOP}
            onClick={() => setTarget(draft.target_value + 1)}>
            <span aria-hidden="true">+</span>
          </button>
          <div className={s.targetUnit}>
            <label className={s.label} htmlFor="target-unit">What are you counting?</label>
            <input
              id="target-unit"
              className={s.input}
              placeholder="prayers on time"
              value={draft.target_unit}
              maxLength={40}
              onChange={(e) => update({ target_unit: e.target.value })}
            />
          </div>
        </div>
        <p className={s.example}>e.g. 150 prayers on time, 12 lessons, 30 days</p>
        </>}

        <span className={s.capsLabel}>Daily actions</span>
        <p className={s.help}>Small things you can show up for. You tick them on Today, and they decide whether the day counts.</p>
        <div className={s.actionsCard}>
          {draft.actions.length === 0 && (
            <div className={s.actionsEmpty}>
              <SproutIcon />
              <p>Big goals begin with small actions.</p>
            </div>
          )}
          {draft.actions.map((action, index) => {
            // CHANGE-REQUEST: outside the window a saved action changes by request; its latest request shows on it.
            const canRequest = Boolean(draft.id && action.id && !change.allowed);
            const latest = (changeRequests.data ?? []).find((r) => (r.series_id === action.series_id || r.task_id === action.id) && r.status !== 'cancelled');
            const requestLine = latest
              ? latest.status === 'approved' && latest.effective_from
                ? `${latest.kind === 'delete' ? 'Delete' : 'Change'} approved: from ${dayWord(latest.effective_from)}`
                : `${latest.kind === 'delete' ? 'Delete' : 'Change'} request: ${STATUS_WORD[latest.status]}`
              : null;
            const requestLink = canRequest ? (
              <div className={s.requestRow}>
                {requestLine && <span className={s.when}>{requestLine}</span>}
                <Link className={s.requestLink} to={`/goals/${draft.id}/change/${action.id}?month=${draft.month}`}>
                  {latest?.status === 'waiting' ? 'See your request' : 'Request a change'}
                </Link>
              </div>
            ) : null;
            return openAction === index ? (
              <Fragment key={index}>
              <ActionEditor
                action={action}
                invalid={badAction === index}
                focus={tapped}
                locked={locked && Boolean(action.id)}
                unit={draft.target_unit.trim()}
                halves={locked ? undefined : (typed) => inHalves(draft, index, typed)}
                onHalves={({ target_value, target_unit, actions }) => update({ target_value, target_unit, actions })}
                saved={savedHowMuch(action)}
                stuckUntil={!action.id && addFrom ? shortDay(win.opens) : undefined}
                sister={sister}
                onChange={(patch) => updateAction(index, patch)}
                onSaveTarget={draft.id && action.id ? async (target) => {
                  await setActionTarget(action.id!, target);
                  saved(action.id!, { target });
                  void queryClient.invalidateQueries({ queryKey: ['task-targets'] });
                } : undefined}
                onDone={() => setOpenAction(null)}
                onRemove={() => {
                  update({ actions: draft.actions.filter((_, i) => i !== index) });
                  setOpenAction(null);
                }}
              />
              {requestLink}
              </Fragment>
            ) : (
              <Fragment key={index}>
              <div className={s.actionRowWrap}>
                <button type="button" className={s.actionRow} onClick={() => { setTapped(true); setOpenAction(index); }}>
                  <span>
                    <span className={s.actionName}>{action.title || 'New action'}</span>
                    <span className={s.when}>{cleanTarget(action.target) ? `${cleanTarget(action.target)} · ` : ''}{actionWhen(action)}{startsLine(action, today)}</span>
                  </span>
                  {action.must && <Tag kind="must" />}
                </button>
                {draft.id && action.id && (
                  <button type="button" className={s.actionMore} aria-label={`When do you usually do ${action.title}?`} onClick={() => setTimeFor(index)}>
                    <DotsIcon size={18} />
                  </button>
                )}
              </div>
              {requestLink}
              </Fragment>
            );
          })}
        </div>
        <button
          type="button"
          className={s.addAction}
          disabled={!change.allowed && !addFrom}
          onClick={() => {
            update({ actions: [...draft.actions, { ...NEW_ACTION }] });
            setTapped(true);
            setOpenAction(draft.actions.length);
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span>Add an action</span>
        </button>

        {timeFor !== null && draft.actions[timeFor]?.id && (
          <ActionTimeSheet
            title={draft.actions[timeFor]!.title}
            anchor={draft.actions[timeFor]!.anchor}
            atTime={draft.actions[timeFor]!.at_time}
            onSave={async (anchor, atTime) => {
              const index = timeFor;
              await setActionTime(draft.actions[index]!.id!, anchor, atTime);
              updateAction(index, { anchor, at_time: atTime });
              saved(draft.actions[index]!.id!, { anchor, at_time: atTime });
              void queryClient.invalidateQueries({ queryKey: ['my-day'] });
            }}
            onClose={() => setTimeFor(null)}
          />
        )}

        {!locked && (
          <div className={s.windowCard}>
            <CalendarIcon />
            <p>{startLine}</p>
          </div>
        )}
        {locked && adding && addFrom && (
          <div className={s.windowCard}>
            <CalendarIcon />
            <p>{added.length === 1 ? 'Your new action counts' : 'Your new actions count'} from {shortDay(addFrom)}.</p>
          </div>
        )}

        {unsaved && <p className={s.onlyNew} role="status">The change to “{unsaved.title}” isn&apos;t saved yet. {adding ? 'It saves when you add the new action.' : 'Open it and tap Save.'}</p>}
      </div>

      {/* UX Auditor (22 Dec): the message sits with the button, which stays on screen, not below the form. */}
      {(!locked || adding || problems.length > 0) && <div ref={bar} className={s.saveBar} data-save-bar="">
        {problems.length > 0 && (
          <div className={s.errors} role="alert">
            <ul>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        )}
        <Button block className={s.saveButton} onClick={() => void onSave()} disabled={busy || !(change.allowed || adding)} progress={tick.done ? 'done' : busy ? 'busy' : undefined}>
          {busy ? 'Saving…' : adding ? (added.length === 1 ? 'Add the action' : `Add ${added.length} actions`) : draft.id ? 'Save changes' : 'Save goal'}
        </Button>
      </div>}
    </>
  );
}

/** A textarea as tall as its words (the goal stays one line until it wraps). */
function GrowingText(props: ComponentProps<'textarea'>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    // With no width for a moment every word is a line of its own, and the box stayed thousands of pixels tall.
    if (!el?.clientWidth) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(fit, [props.value]);
  // The words wrap again when our font replaces the phone's own, and when the phone is turned.
  useEffect(() => {
    const fonts = document.fonts as FontFaceSet | undefined;
    window.addEventListener('resize', fit);
    fonts?.addEventListener?.('loadingdone', fit);
    void fonts?.ready?.then(fit);
    // Safari can call the fonts ready before it has asked for this one, so ask for it by name.
    const own = ref.current && getComputedStyle(ref.current).font;
    if (own) void fonts?.load?.(own).then(fit, () => undefined);
    return () => { window.removeEventListener('resize', fit); fonts?.removeEventListener?.('loadingdone', fit); };
  }, []);
  return <textarea ref={ref} {...props} />;
}

const named = (title: string) => title.trim().length >= 2; // as actionProblems asks
const noTime = (a: Action) => a.anchor === 'at_time' && !a.at_time;
/** The first wrong field of a goal, and of an action, in the order they're on the page (the same rules as draftProblems). */
const wrongGoal = (d: GoalDraft) => d.title.trim().length < 3 ? '#goal-title'
  : !(d.target_value > 0) || d.target_value > TARGET_TOP ? '#target-number' : !d.target_unit.trim() ? '#target-unit' : null;
const wrongIn = (a: Action) => !named(a.title) ? '#action-title'
  : a.schedule === 'days' && !(a.days ?? []).length ? '[data-days] button' : noTime(a) ? '#action-time' : !amountOk(a) ? '#action-amount' : null;
/** After the screen has been drawn and measured. */
function afterPaint(run: () => void) {
  let next = requestAnimationFrame(() => { next = requestAnimationFrame(run); });
  return () => cancelAnimationFrame(next);
}

/**
 * BIG-NUMBERS: a number of what they count. What's typed stays as it was typed, with its thousands marked, and a line under
 * the field says when it can't be used. `value` is 0 while there's none, or it isn't a whole number.
 */
function NumberField({ id, top, value, onChange, className, empty = 0, onHalf, ...props }: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & {
  id: string; top: number; value: number; onChange: (value: number) => void; /** What an empty field goes back to when it's left. */ empty?: number;
  /** HALVES: what to offer under a typed half. */ onHalf?: ((typed: number) => ReactNode) | undefined;
}) {
  const [typed, setTyped] = useState('');
  // Changed from outside (the two buttons, Start again), the number wins over what was typed before.
  const shown = wholeNumber(typed) === value ? typed : value ? withCommas(value) : '';
  const grouped = (text: string) => (/^[\d,]*\d[\d,]*$/.test(text) ? withCommas(wholeNumber(text)) : text);
  const problem = /\.\d/.test(shown) ? 'Whole numbers only' : value > top ? `Up to ${withCommas(top)}` : null;
  const half = halfTyped(shown);
  const offer = half !== null && onHalf?.(half);
  return (
    <>
      <input {...props} id={id} className={className} inputMode={onHalf ? 'decimal' : 'numeric'} autoComplete="off" maxLength={15} value={shown}
        aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-problem` : undefined}
        onChange={(e) => {
          const { value: text, selectionStart } = e.target;
          // HALVES: a phone set to another language has a comma where the dot is, so "0,5" is a half. Only after a zero: "1,500" is on its way to being fifteen hundred.
          const plain = text.replace(/[^\d.,]/g, '');
          const kept = onHalf ? plain.replace(/^0?,(\d?)$/, '0.$1') : plain;
          // Only at the end: rewriting the middle of a number would move where they're typing.
          setTyped(selectionStart === text.length ? grouped(kept) : kept);
          onChange(wholeNumber(kept));
        }}
        onBlur={() => {
          const none = !value && !problem;
          setTyped(none ? '' : grouped(shown));
          if (none && empty) onChange(empty);
        }} />
      <div className={s.numberProblem} role="status"><FieldError id={`${id}-problem`}>{problem}</FieldError>{offer}</div>
    </>
  );
}

function DotsIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" />
    </svg>
  );
}

function PillarIcon({ pillar }: { pillar: GoalDraft['pillar'] }) {
  const path = {
    faith: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />,
    health: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />,
    learning: <><path d="M3 5.5c3-1 6-1 9 1 3-2 6-2 9-1v13c-3-1-6-1-9 1-3-2-6-2-9-1Z" /><path d="M12 6.5v13" /></>,
    work: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 12h18" /></>,
  }[pillar];
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {path}
    </svg>
  );
}

function SproutIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 21v-9" /><path d="M12 12C12 8 9 6 5 6c0 4 3 6 7 6Z" /><path d="M12 14c0-3.5 2.5-5.5 7-5.5 0 3.5-2.5 5.5-7 5.5Z" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg className={s.windowIcon} width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  );
}

export function ActionEditor({
  action,
  onChange,
  onDone,
  onRemove,
  onSaveTarget,
  sister = false,
  invalid = false,
  focus = false,
  locked = false,
  unit = '',
  halves,
  onHalves,
  saved,
  stuckUntil,
}: {
  action: Action;
  /** The save was refused because of this action's name. */
  invalid?: boolean;
  /** N-13: the member opened it, so its name takes the cursor. */
  focus?: boolean;
  /** M-35: a saved action outside the window. Only how much each day still changes. */
  locked?: boolean;
  /** What the goal counts, said after "Each tick counts as". */
  unit?: string;
  /** HALVES: the goal said in halves when a half is typed, and the way to take it. Only where the whole goal can change. */
  halves?: ((typed: number) => GoalDraft | null) | undefined;
  onHalves?: (next: GoalDraft) => void;
  /** What "How much each day" is on the server, so a change that isn't saved can still be. */
  saved?: string | null | undefined;
  /** ADD-ACTION: added mid-month, it can't be changed again until this day. */
  stuckUntil?: string | undefined;
  sister?: boolean;
  onChange: (patch: Partial<Action>) => void;
  /** GOAL-REF: a saved action's target saves on its own, any day of the month (the goal itself may be locked). */
  onSaveTarget?: (target: string | null) => Promise<void>;
  /** CHANGE-REQUEST: the request screen reuses the fields without Remove / Done. */
  onDone?: () => void;
  onRemove?: () => void;
}) {
  const [savedTarget, setSavedTarget] = useState(() => cleanTarget(saved));
  const [targetBusy, setTargetBusy] = useState(false);
  const [targetSaid, setTargetSaid] = useState<string | null>(null);
  async function saveTarget() {
    if (!onSaveTarget) return;
    setTargetBusy(true);
    try {
      const next = cleanTarget(action.target);
      await onSaveTarget(next);
      setSavedTarget(next);
      setTargetSaid(next ? 'Saved. Today shows it from today.' : 'Removed.');
    } catch {
      setTargetSaid("That didn't save. Try again.");
    }
    setTargetBusy(false);
  }
  const howMuch = (
    <>
      {/* GOAL-REF: the daily target, shown under the action on Today. */}
      <label className={s.label} htmlFor="action-target">
        How much each day <span className={s.optional}>(optional)</span>
      </label>
      <input
        id="action-target"
        className={s.input}
        autoFocus={locked && focus}
        placeholder="e.g. 15-20 mins"
        value={action.target ?? ''}
        maxLength={TARGET_MAX}
        onChange={(e) => { onChange({ target: e.target.value }); setTargetSaid(null); }}
      />
      {onSaveTarget && cleanTarget(action.target) !== savedTarget && (
        <div style={{ marginTop: 8 }}>
          <Button variant="secondary" disabled={targetBusy} onClick={() => void saveTarget()}>
            {targetBusy ? 'Saving…' : 'Save'}
          </Button>
        </div>
      )}
      {targetSaid && <p className={s.note} role="status">{targetSaid}</p>}
    </>
  );
  // M-32: a new action asks two things. What is already set is said on the closed row, so nothing is hidden.
  // On a change request (no Done) they're open from the start: any of them may be what she wants changed.
  const [more, setMore] = useState(!onDone);
  // A number or time that can't be used is never out of sight. Put right, it stays: closing would take the field they're in.
  if (!more && (!amountOk(action) || noTime(action))) setMore(true);
  const set = [
    cleanTarget(action.target),
    action.anchor === 'any_time' ? null : action.anchor === 'at_time' ? 'At a time' : ANCHORS.find((a) => a.id === action.anchor)?.label,
    (action.amount ?? 1) > 1 ? `counts as ${withCommas(action.amount!)}` : null,
    action.must ? 'MUST' : null,
    action.excused ? 'skipped on excused days' : null,
  ].filter(Boolean).join(' · ');
  if (locked) {
    return (
      <div className={s.actionEditor}>
        <p className={s.lockedAction}>
          <span className={s.actionName}>{action.title}</span>
          <span className={s.when}>{actionWhen(action)}</span>
        </p>
        {howMuch}
        <div className={s.editorFoot}>
          <span />
          <button type="button" className={s.textLink} onClick={onDone}>Done</button>
        </div>
      </div>
    );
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
        aria-invalid={invalid || undefined}
        autoFocus={focus}
        onChange={(e) => onChange({ title: e.target.value })}
      />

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
        <div className={s.days} role="group" aria-label="Days" data-days="">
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

      <button type="button" className={s.moreOptions} aria-expanded={more} onClick={() => setMore((v) => !v)}>
        <span>
          <span className={s.actionName}>More options</span>
          <span className={s.when}>{set || 'Time of day, how much, MUST'}</span>
        </span>
        <span className={s.moreChevron} aria-hidden="true" />
      </button>
      {more && <>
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
          id="action-time"
          aria-label="Time"
          type="time"
          className={s.input}
          style={{ marginTop: 10 }}
          value={action.at_time ?? ''}
          onChange={(e) => onChange({ at_time: e.target.value })}
        />
      )}

      {howMuch}

      {/* Dec-41: how much one tick adds toward the target. */}
      <div style={{ marginTop: 12 }}>
        <FieldHelp
          label={
            <label className={s.label} htmlFor="action-amount">
              Each tick counts as
            </label>
          }
          help={halves ? `${HELP.amount} Doing half? Type 0.5.` : HELP.amount}
        />
        <div className={s.amount}>
        <NumberField
          id="action-amount"
          className={s.input}
          top={AMOUNT_TOP}
          empty={1}
          value={action.amount ?? 1}
          onChange={(amount) => onChange({ amount })}
          onHalf={halves && ((typed) => {
            if (!unit) return <div className={s.halves}><p>Say what you’re counting first, like pages. Then it can be counted in halves.</p></div>;
            const next = halves(typed);
            return next && (
              <div className={s.halves}>
                <p>Count this goal in {next.target_unit} instead. {next.target_value > 0 ? `Your target becomes ${withCommas(next.target_value)}, and each tick` : 'Each tick'} counts as {withCommas(typed * 2)}.{next.actions.length > 1 && ' Your other actions change to match.'}</p>
                <button type="button" className={s.halvesButton} onClick={() => { onHalves?.(next); document.getElementById('action-amount')?.focus(); }}>Count in {next.target_unit}</button>
              </div>
            );
          })}
        />
        <span className={s.amountUnit}>{unit || 'of what you count'}</span>
        </div>
      </div>

      <div style={{ marginTop: 8 }}>
        <Toggle
          title="This is a MUST"
          subline="Missing it means the day counts as missed."
          checked={action.must}
          onChange={(must) => onChange({ must })}
          help={HELP.must}
        />
        {action.must && stuckUntil && <p className={s.note}>You can&apos;t change or remove this until noon on {stuckUntil}.</p>}
      </div>

      {sister && (
        <div style={{ marginTop: 8 }}>
          <Toggle
            title="Skip on excused days"
            subline="Excused days are the days you're excused from prayer. On them, this won't count for or against your day."
            checked={Boolean(action.excused)}
            onChange={(excused) => onChange({ excused })}
            help={EXCUSED_HELP}
          />
        </div>
      )}
      </>}

      {onRemove && onDone && (
        <div className={s.editorFoot}>
          <button type="button" className={`${s.textLink} ${s.danger}`} onClick={onRemove}>
            Remove action
          </button>
          <button type="button" className={s.textLink} onClick={onDone}>
            Done
          </button>
        </div>
      )}
    </div>
  );
}
