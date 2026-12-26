import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, HoldButton, Sheet, SubHeader, LoadError } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { BackIcon } from '../../components/ui/icons';
import { useMotion, useTick } from '../../lib/motion';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { dropGoalDraft, goalDraftKey, keepGoalDraft, keptGoalEdit, keptNewGoal, sameGoal } from '../../lib/goalDrafts';
import { useProfile } from '../../lib/you';
import {
  PILLARS,
  TARGET_TOP,
  GoalError,
  actionProblems,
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
  startsLine,
  tomorrowOf,
  withCommas,
  useGoals,
  windowSentence,
  type Action,
  type Goal,
  type GoalDraft,
  withOwnId,
} from '../../lib/goals';
import s from './Goals.module.css';
import { useAboveSaveBar } from './useAboveSaveBar';
import { setActionExcused, setActionTime } from '../../lib/actionTime';
import { ActionCard, ActionPage, ActionRow, type PrayerClock } from './ActionCard';
import { NumberField } from './NumberField';
import { usePrayerTimes } from '../../lib/prayer';
import { usePrayerPlace } from '../../lib/prayerLocation';
import { useMustRule } from '../../lib/today';
import { cleanTarget, setActionTarget } from '../../lib/actionTarget';
import { STATUS_WORD, dayWord, useMyActionRequests } from '../../lib/actionRequests';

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
    // GOAL-TIME: actions are added on a page of their own, so a new goal starts with none.
    return { month, pillar: 'faith', title: '', why: '', target_value: 0, target_unit: '', actions: [] };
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
  const [openAction, setOpenAction] = useState<number | null>(null);
  // GOAL-TIME: "Add an action" and "Change action" are a page of their own; a new one is lit for a moment on return.
  const [pageNew, setPageNew] = useState(false);
  const [lit, setLit] = useState<number | null>(null);
  const [said, setSaid] = useState<{ text: string; undo?: number } | null>(null);
  // Back on the goal, the action just added or changed is in view.
  useEffect(() => {
    if (lit !== null) document.querySelector<HTMLElement>('[data-lit]')?.scrollIntoView?.({ block: 'center' });
  }, [lit]);
  // N-13: only an action the member opened takes the cursor, not the first one as the screen opens.
  const [tapped, setTapped] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  // The action a problem is about, opened and marked.
  const [badAction, setBadAction] = useState<number | null>(null);
  // Where a refused Save takes them: the first wrong field on the page. A new object each time, so it works again.
  const [wrong, setWrong] = useState<{ field: string } | null>(null);
  // GOAL-TIME: an action that Save found wrong opens on its own page, with the cursor in its first wrong field.
  const [pageFocus, setPageFocus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // GOAL-TIME: the goal's Why and Target sheets.
  const [sheet, setSheet] = useState<'why' | 'target' | null>(null);
  // GOAL-TIME: today's prayer times beside "After Fajr" and the rest, when they're known; and the group's MUST rule.
  const place = usePrayerPlace(profile, auth.user?.id ?? null);
  const prayerTimes = usePrayerTimes(place, new Intl.DateTimeFormat('en-CA', { timeZone: profile?.time_zone ?? 'Africa/Lagos' }).format(today));
  const times: PrayerClock | null = prayerTimes.data ?? null;
  const mustCounts = useMustRule(space.id).data ?? true;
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
    setOpenAction(null);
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
      ...written.actions.filter((a) => !a.id),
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
    setPageFocus('#action-title');
    setWrong({ field: '#action-title' });
  };

  async function onSave() {
    if (!draft || !(change.allowed || adding)) return;
    const found = problemsIn(draft);
    setProblems(found);
    setBadAction(null);
    if (found.length) {
      // The goal's own fields first, on its page; then the first wrong action, on its page.
      const goalField = !adding && wrongGoal(draft);
      if (goalField) {
        setWrong({ field: goalField });
        return;
      }
      // A name that's missing is marked. A number that can't be used says so itself, so its action only needs to be open.
      const index = draft.actions.findIndex((a) => (!adding || !a.id) && wrongIn(a));
      if (index >= 0) {
        const field = wrongIn(draft.actions[index]!) || null;
        if (!named(draft.actions[index]!.title)) mark(index);
        else {
          setOpenAction(index);
          setPageNew(false);
          setPageFocus(field);
          if (field) setWrong({ field });
        }
      }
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
      navigate(out, { replace: true, state: adding && addFrom ? { said: `Added. ${added.length === 1 ? 'It starts' : 'They start'} ${shortDay(addFrom)}.` } : null });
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
  // GOAL-TIME: the goal's sheets, and what's wrong with its target, said beside its row once Save has been tried.
  const targetWrong = problems.length === 0 || locked ? null
    : !(draft.target_value > 0) || !draft.target_unit.trim() ? 'Give it a target you can count, like 150 prayers on time.'
      : draft.target_value > TARGET_TOP ? `Target this month: up to ${withCommas(TARGET_TOP)}.` : null;

  // GOAL-TIME: an action that can still change opens as its own page (a set action outside the window keeps its card).
  const pageAction = openAction !== null ? draft.actions[openAction] : undefined;
  if (pageAction && !(locked && pageAction.id)) {
    const index = openAction!;
    const close = () => { setOpenAction(null); setPageNew(false); setBadAction(null); setPageFocus(null); };
    return (
      <ActionPage
        action={pageAction}
        isNew={pageNew}
        pillar={draft.pillar}
        unit={draft.target_unit.trim()}
        sister={sister}
        times={times}
        mustCounts={mustCounts}
        invalid={badAction === index}
        focusOn={pageFocus ?? undefined}
        refused={badAction === index && named(pageAction.title) ? problems[0] : undefined}
        others={draft.actions.filter((_, i) => i !== index).map((a) => a.title)}
        stuckUntil={!pageAction.id && addFrom ? shortDay(win.opens) : undefined}
        onChange={(patch) => updateAction(index, patch)}
        onBack={() => {
          // The back arrow keeps what was written; a new action with nothing written isn't kept.
          if (pageNew && !pageAction.title.trim()) update({ actions: draft.actions.filter((_, i) => i !== index) });
          close();
        }}
        onAdd={() => {
          const wasNew = pageNew;
          close();
          setLit(index);
          window.setTimeout(() => setLit((l) => (l === index ? null : l)), 1800);
          setSaid(wasNew ? { text: 'Added to your goal.', undo: index } : { text: 'Saved.' });
        }}
        onRemove={pageNew ? undefined : () => {
          update({ actions: draft.actions.filter((_, i) => i !== index) });
          close();
          setSaid({ text: 'Removed.' });
        }}
      />
    );
  }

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
        {/* GOAL-TIME (Muheez, #830 25 Dec 16:41, 16:49): the goal, its part of life as four tiles, then rows that open sheets. */}
        <label className={s.goalLabel} htmlFor="goal-title">What do you want to achieve?</label>
        <GrowingText
          id="goal-title"
          className={s.goalInput}
          rows={1}
          placeholder="e.g. Pray every prayer on time"
          value={draft.title}
          maxLength={120}
          aria-invalid={problems.length > 0 && draft.title.trim().length < 3 ? true : undefined}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
          onChange={(e) => { update({ title: e.target.value.replace(/\n/g, ' ') }); }}
        />
        {problems.length > 0 && draft.title.trim().length < 3 && <p className={s.rowProblem}>Say what you want to achieve.</p>}

        <span className={s.sectionLabel} id="pillar-label">Part of life</span>
        <div className={s.lifeTiles} role="radiogroup" aria-labelledby="pillar-label">
          {PILLARS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={draft.pillar === p.id} className={s.lifeTile} onClick={() => update({ pillar: p.id })}>
              <span className={s.lifeIcon} aria-hidden="true"><PillarIcon pillar={p.id} /></span>
              <span>{p.label}</span>
              {draft.pillar === p.id && (
                <span className={s.lifeTick} aria-hidden="true">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="M20 6 9 17l-5-5" /></svg>
                </span>
              )}
            </button>
          ))}
        </div>

        <div className={s.goalRows}>
          <button id="goal-why-row" type="button" className={s.goalRow} onClick={() => setSheet('why')}>
            <span className={s.goalTile} aria-hidden="true"><HeartIcon /></span>
            <span className={s.goalRowText}>
              <span className={s.goalRowLabel}>Why it matters (optional)</span>
              <span className={draft.why?.trim() ? s.goalRowValue : s.goalRowAdd}>{draft.why?.trim() || 'Add your reason'}</span>
            </span>
            <ChevronIcon />
          </button>
          <button id="goal-target" type="button" className={s.goalRow} onClick={() => setSheet('target')}
            aria-invalid={targetWrong ? true : undefined} aria-describedby={targetWrong ? 'goal-target-problem' : undefined}>
            <span className={s.goalTile} aria-hidden="true"><TargetIcon /></span>
            <span className={s.goalRowText}>
              <span className={s.goalRowLabel}>Target this month</span>
              <span className={draft.target_value > 0 && draft.target_unit.trim() ? s.goalRowValue : s.goalRowAdd}>
                {draft.target_value > 0 && draft.target_unit.trim() ? `${withCommas(draft.target_value)} ${draft.target_unit.trim()}` : 'Set a number to aim for'}
              </span>
            </span>
            <ChevronIcon />
          </button>
          {targetWrong && <p id="goal-target-problem" className={s.rowProblem}>{targetWrong}</p>}
        </div>
        {sheet === 'why' && (
          <WhySheet why={draft.why ?? ''} onDone={(why) => update({ why })} onClose={() => setSheet(null)} />
        )}
        {sheet === 'target' && (
          <TargetSheet value={draft.target_value} unit={draft.target_unit} onDone={(target_value, target_unit) => update({ target_value, target_unit })}
            onClose={() => setSheet(null)} />
        )}
        </>}

        <h2 className={s.sectionHead}>What will you do for it?</h2>
        <p className={s.help}>You tick these on Today.</p>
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
              <ActionCard
                flat
                extra={requestLink}
                action={action}
                invalid={badAction === index}
                focus={tapped}
                locked={locked && Boolean(action.id)}
                unit={draft.target_unit.trim()}
                saved={savedHowMuch(action)}
                stuckUntil={!action.id && addFrom ? shortDay(win.opens) : undefined}
                sister={sister}
                times={times}
                mustCounts={mustCounts}
                onSaveWhen={draft.id && action.id ? async (anchor, atTime) => {
                  // PLACE-ACTIONS: a saved action's time saves at once and counts from today, with no request.
                  await setActionTime(action.id!, anchor, atTime);
                  updateAction(index, { anchor, at_time: atTime });
                  saved(action.id!, { anchor, at_time: atTime });
                  void queryClient.invalidateQueries({ queryKey: ['my-day'] });
                } : undefined}
                onSaveExcused={draft.id && action.id && sister ? async (on) => {
                  // EXCUSED-ANYTIME: from today, never backwards; nobody else can tell.
                  const from = await setActionExcused(action.id!, on);
                  saved(action.id!, { excused: on });
                  void queryClient.invalidateQueries({ queryKey: ['my-day'] });
                  return from;
                } : undefined}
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
              </Fragment>
            ) : (
              <Fragment key={index}>
              <ActionRow action={action} note={startsLine(action, today)} lit={lit === index}
                onOpen={() => { setTapped(true); setPageNew(false); setSaid(null); setOpenAction(index); }} />
              {requestLink}
              </Fragment>
            );
          })}
        </div>
        <button
          type="button"
          id="goal-add-action"
          className={s.addAction}
          disabled={!change.allowed && !addFrom}
          onClick={() => {
            update({ actions: [...draft.actions, { ...NEW_ACTION }] });
            setTapped(true);
            setPageNew(true);
            setSaid(null);
            setOpenAction(draft.actions.length);
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span>{draft.actions.length ? 'Add another action' : 'Add an action'}</span>
        </button>
        {said && (
          <p className={s.addedNote} role="status">
            <span>{said.text}</span>
            {said.undo !== undefined && (
              <button type="button" className={s.inlineLink} onClick={() => {
                // Undo takes away the one just added, and nothing else changed since.
                update({ actions: draft.actions.filter((_, i) => i !== said.undo) });
                setSaid(null);
                setLit(null);
              }}>Undo</button>
            )}
          </p>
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
  : !(d.target_value > 0) || d.target_value > TARGET_TOP || !d.target_unit.trim() ? '#goal-target'
  : !d.actions.length ? '#goal-add-action' : null;
const wrongIn = (a: Action) => !named(a.title) ? '#action-title'
  : a.schedule === 'days' && !(a.days ?? []).length ? '#action-often' : noTime(a) ? '#action-when' : !amountOk(a) ? '#action-amount' : null;
/** After the screen has been drawn and measured. */
function afterPaint(run: () => void) {
  let next = requestAnimationFrame(() => { next = requestAnimationFrame(run); });
  return () => cancelAnimationFrame(next);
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



/** CHANGE-REQUEST and the goal page share one action card (GOAL-TIME). */
export { ActionCard as ActionEditor } from './ActionCard';

/** GOAL-TIME: "Why it matters", in a sheet. Cancel changes nothing. */
function WhySheet({ why, onDone, onClose }: { why: string; onDone: (why: string) => void; onClose: () => void }) {
  const [text, setText] = useState(why);
  return (
    <Sheet title="Why it matters" closeLabel="Cancel" onClose={onClose} aboveKeyboard round>
      <label className={s.label} htmlFor="goal-why">What would reaching this goal mean to you?</label>
      <GrowingText id="goal-why" className={s.whyInput} rows={3} maxLength={500} value={text}
        placeholder="This shows when you open the goal, to keep you going on the hard days." onChange={(e) => setText(e.target.value)} />
      <div data-foot=""><Button block onClick={() => { onDone(text); onClose(); }}>Done</Button></div>
    </Sheet>
  );
}

/** GOAL-TIME: the target, in a sheet: − number +, what's counted, examples, Done. It closes only with a target that can be used. */
function TargetSheet({ value, unit, onDone, onClose }: { value: number; unit: string; onDone: (value: number, unit: string) => void; onClose: () => void }) {
  const [n, setN] = useState(value);
  const [what, setWhat] = useState(unit);
  const ok = n > 0 && n <= TARGET_TOP && what.trim().length > 0;
  const step = (by: number) => setN((v) => Math.min(TARGET_TOP, Math.max(0, v + by)));
  return (
    <Sheet title="Target this month" closeLabel="Cancel" onClose={onClose} aboveKeyboard round>
      <p className={s.help}>A number to aim for by the end of the month. Your days are judged on your daily actions, not on this number.</p>
      <div className={s.targetWrap}><div className={s.targetStep}>
        <button type="button" className={s.stepButton} aria-label="Lower the target" disabled={n <= 0} onClick={() => step(-1)}><span aria-hidden="true">−</span></button>
        <NumberField id="target-number" aria-label="Target number" className={`${s.input} ${s.targetNumber}`} placeholder="0" top={TARGET_TOP} value={n} onChange={setN} />
        <button type="button" className={s.stepButton} aria-label="Raise the target" disabled={n >= TARGET_TOP} onClick={() => step(1)}><span aria-hidden="true">+</span></button>
      </div></div>
      <label className={s.label} htmlFor="target-unit">What are you counting?</label>
      <input id="target-unit" className={s.input} placeholder="prayers on time" value={what} maxLength={40} onChange={(e) => setWhat(e.target.value)} />
      <p className={s.example}>e.g. 150 prayers on time, 12 lessons, 30 days</p>
      <div data-foot=""><Button block disabled={!ok} onClick={() => { onDone(n, what); onClose(); }}>Done</Button></div>
    </Sheet>
  );
}

function ChevronIcon() {
  return <svg className={s.goalChevron} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>;
}
function HeartIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" /></svg>;
}
function TargetIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></svg>;
}
