import { Fragment, useCallback, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, FieldHelp, Sheet, Tag, Toggle } from '../../components/ui';
import { BackIcon, ChevronIcon } from '../../components/ui/icons';
import { EXCUSED_HELP, addDays } from '../../lib/excused';
import { canFollow, daysBetween, planDays, plannedTicks, stretches, withAction, withoutAction, type Span } from '../../lib/goalPlan';
import {
  WEEK, asSteps, closeAction, isDone, openAction, unfinished, withBegan, actionMissing, blankSteps, cutBefore, cutWords, dayWords, daysWords, exampleSteps, firstWords, goalMissing, newAction, planMissing, spanWords, timeWords, whatWords, withTarget,
  type Missing, type StepAction, type StepsDraft,
} from '../../lib/goalSteps';
import { AMOUNT_TOP, ANCHORS, PILLARS, TARGET_TOP, WEEKDAYS, monthName, withCommas, type Goal } from '../../lib/goals';
import { newId } from '../../lib/ticks';
import { TARGET_MAX } from '../../lib/actionTarget';
import { GrowingText, NumberField, PillarIcon } from './goalFields';
import { useAboveSaveBar } from './useAboveSaveBar';
import { useKeyboardRoom } from './useKeyboardRoom';
import s from './GoalSteps.module.css';

const HELP = {
  by: 'Your goal shows how far along you are. With “all my actions”, every tick in your plan moves you forward. With “a number”, you choose what to count, like 60 pages, and each tick adds to it. Your days are judged on your actions, not on this.',
  long: 'A few days means the days you do it. “5 days” on weekdays, starting on a Monday, ends on the Friday. All month means until the month ends.',
  start: 'Some actions can wait for another to finish. The dates are set when you save: a day you miss doesn’t move them.',
  must: 'An action you can’t skip. It shows MUST beside it on Today. If you miss it, the day counts as missed, even if you ticked everything else.',
  amount: 'How much one tick adds to your number. If you’re counting 60 pages and this action is “Read 2 pages”, each tick counts as 2. Leave it at 1 when each tick is one of what you count.',
};
type Step = 'goal' | 'actions' | 'action' | 'about' | 'plan' | 'saved';
const STEPS = ['Goal', 'Actions', 'Plan'];
/** How far along the phone's own history this is, by the router's count. */
const depth = () => (window.history.state as { idx?: number } | null)?.idx ?? 0;

/**
 * GOAL-STEPS: a goal in three steps, each action on its own page, and the plan with its dates before anything is saved.
 * The step is in the address, so the phone's own Back goes back one.
 */
export function GoalSteps({ kept, start, span, sister, goal, adding = false, canAdd = true, arrived = false, onAnother, coach, note, about, onDrop, onKeep, onSave, onLeave }: {
  /** What they had begun here before. */
  kept: StepsDraft | null; start: StepsDraft; span: Span & { today: string }; sister: boolean;
  /** A saved goal: it opens on its actions. `adding`: outside the window, when it only takes new ones. */
  goal?: Goal | undefined; adding?: boolean;
  /** "Set another goal", when that's another page than this one. */
  onAnother?: (() => void) | undefined;
  /** What they'd begun here before did reach us, though they weren't told. */
  arrived?: boolean;
  /** One quiet line above a new goal: the coach, for those who have it. */
  coach?: ReactNode;
  /** False on the month's last day, when no day is left to start on. */
  canAdd?: boolean;
  /** Said at the top of a saved goal's actions: when it can change, or from when. */
  note?: ReactNode;
  /** What a saved action still offers when it can't be changed here. */
  about?: (action: StepAction) => ReactNode;
  /** Deletes the goal, when it can be. What it throws, in words, is shown. */
  onDrop?: (() => Promise<void>) | undefined;
  /** Called with every change, and with null when there's nothing to keep. */
  onKeep: (draft: StepsDraft | null) => void;
  /** Saves it. What it throws, in words, is shown beside the button. */
  onSave: (draft: StepsDraft) => Promise<void>;
  /** `saved`: from the page that says it's saved, which Back shouldn't return to. */
  onLeave: (saved?: boolean) => void;
}) {
  const [params] = useSearchParams();
  const { state } = useLocation() as { state: { stepped?: boolean } | null };
  const navigate = useNavigate();
  const home: Step = goal ? 'actions' : 'goal';
  const [written, setDraft] = useState(kept ?? start);
  // Midnight can pass while it's open: a new goal is for the month its first day is in, and a day more may have gone.
  const draft = goal ? withBegan(adding ? { ...written, actions: [...asSteps(goal).actions, ...written.actions.filter((a) => !a.id)] } : written, goal, span.first) : written.month === start.month ? written : { ...written, month: start.month };
  const [restored, setRestored] = useState(kept !== null);
  const [tell, setTell] = useState(arrived);
  const [saved, setSaved] = useState<StepsDraft | null>(null);
  const [missing, setMissing] = useState<Missing | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const bar = useAboveSaveBar(body);
  useKeyboardRoom(page);

  // Only a step they can be on: an address opened later, or after saving, falls back to the last one that is.
  const asked = (params.get('step') ?? home) as Step | 'about';
  const shownOne = asked === 'about' ? draft.actions.find((a) => a.key === params.get('action') && a.id) : undefined;
  const step: Step = saved ? 'saved' : shownOne ? 'about' : asked === 'action' && draft.open && (adding || !goalMissing(draft)) ? 'action'
    : !adding && (asked === 'goal' || goalMissing(draft)) ? 'goal' : asked === 'plan' && !planMissing(draft, span, adding) ? 'plan' : 'actions';

  const search = (to: Step, key?: string) => {
    const next = new URLSearchParams(params);
    if (to === home) next.delete('step'); else next.set('step', to);
    if (key) next.set('action', key); else next.delete('action');
    return { search: next.toString() };
  };
  const go = (to: Step, key?: string) => { setMissing(null); navigate(search(to, key), { state: { stepped: true } }); };
  const back = (to: Step) => { setMissing(null); if (state?.stepped) navigate(-1); else navigate(search(to), { replace: true }); };
  // Asked for a later step with no goal written yet (opened again after saving, "Start again"): the address goes back to the
  // first one, or the page would move on by itself as soon as they'd typed enough.
  const lost = step === 'goal' && asked !== 'goal' && !saved;
  const goalStep = search('goal').search;
  useEffect(() => { if (lost) navigate({ search: goalStep }, { replace: true }); }, [lost, goalStep, navigate]);
  // Saved: this page is done with. Its steps leave the phone's history too, so Back from Goals isn't an empty goal.
  const [opened] = useState(depth);
  const finish = useCallback(() => { const steps = depth() - opened; if (steps > 0) navigate(-steps); else onLeave(true); }, [opened, navigate, onLeave]);
  const seen = useRef(false);
  useEffect(() => {
    if (!saved) seen.current = false;
    else if (asked === 'saved') seen.current = true;
    else if (seen.current) finish();
  }, [saved, asked, finish]);

  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    window.scrollTo?.(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [step]);
  useEffect(() => {
    if (!missing?.field) return; // a save that failed is about no field
    const at = body.current?.querySelector<HTMLElement>(missing.field);
    at?.focus({ preventScroll: true });
    at?.scrollIntoView?.({ block: 'center' });
  }, [missing]);

  const update = (next: StepsDraft) => { setMissing(null); setDraft(next); onKeep(next); };
  const set = (patch: Partial<StepsDraft>) => update({ ...draft, ...patch });
  const edit = (patch: Partial<StepAction>) => set({ open: { ...draft.open!, ...patch } });
  function empty() {
    setMissing(null);
    setRestored(false);
    setTell(false);
    setDraft(start);
    onKeep(null);
  }

  async function save() {
    const found = (adding ? null : goalMissing(draft)) ?? planMissing(draft, span, adding);
    if (found) return setMissing(found);
    // OWN-IDS: kept with what they wrote, so the same goal sent again is never a second one.
    const own = goal || draft.new_id ? draft : { ...draft, new_id: newId() };
    if (own !== draft) { setDraft(own); onKeep(own); }
    setBusy(true);
    setMissing(null);
    try {
      const whole = withTarget({ ...own, open: undefined, half: undefined }, span);
      await onSave(whole);
      onKeep(null);
      if (goal) return; // the page has gone back to Goals, which says it's saved
      setSaved(whole);
      navigate(search('saved'), { replace: true });
    } catch (error) {
      setMissing({ say: error instanceof Error ? error.message : 'We couldn’t save your goal just now. Everything is still here. Try again.', field: '' });
    }
    setBusy(false);
  }

  const plan = planDays(draft.actions, span);
  const frame = { page, body, heading, bar, missing };
  const begun = restored && (
    <div className={s.kept} role="status"><span>We kept what you’d started.</span><button type="button" onClick={() => { empty(); heading.current?.focus(); }}>Start again</button></div>
  );

  if (step === 'goal') {
    return (
      <Screen {...frame} at={0} title="Set your big goal" sub={`What do you want to achieve ${draft.month.slice(0, 7) === span.today.slice(0, 7) ? 'this month' : `in ${monthName(draft.month)}`}?`} onBack={() => (goal ? back('actions') : onLeave())}
        foot={<>
          <Button block onClick={() => { const found = goalMissing(draft); if (found) setMissing(found); else if (goal) back('actions'); else go('actions'); }}>{goal ? 'Done' : 'Next: break it into actions'}</Button>
          {!goal && !draft.title.trim() && !draft.actions.length && <button type="button" className={`${s.link} ${s.extra}`} onClick={() => update({ ...exampleSteps(draft.month), ...(draft.new_id ? { new_id: draft.new_id } : {}) })}>Show me an example</button>}
        </>}>
        {tell && <p className={`${s.kept} ${s.told}`} role="status">Your last goal was saved. It’s in Goals.</p>}
        {begun}
        {coach}
        <label className={s.q} htmlFor="goal-title">My goal</label>
        <GrowingText id="goal-title" className={s.input} rows={1} maxLength={120} placeholder="Build and test my new product" value={draft.title}
          aria-invalid={missing?.field === '#goal-title' || undefined}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} onChange={(e) => set({ title: e.target.value.replace(/\n/g, ' ') })} />

        <Radios label="What part of your life is it for?" name="pillar" className={s.track} optionClass={s.part} value={draft.pillar} onChange={(pillar) => set({ pillar })}
          options={PILLARS.map((p) => ({ id: p.id, label: <><PillarIcon pillar={p.id} size={20} />{p.label}</> }))} />

        <Radios label="How will you know you’ve reached it?" help={HELP.by} name="by" className={s.pick} optionClass={s.opt} dot value={draft.planned ? 'plan' : 'num'} onChange={(by) => set({ planned: by === 'plan' })}
          options={[{ id: 'plan', label: 'I’ve done all my actions', small: 'Good for a project' }, { id: 'num', label: 'I’ve reached a number', small: 'Like 60 pages or 12 lessons' }]} />
        {!draft.planned && (
          <div className={s.num}>
            <NumberField id="target-number" aria-label="Number" className={s.input} placeholder="60" top={TARGET_TOP} value={draft.target_value} onChange={(target_value) => set({ target_value })} />
            <input id="target-unit" aria-label="What are you counting?" className={s.input} maxLength={40} placeholder="pages of Qur’an" value={draft.target_unit} onChange={(e) => set({ target_unit: e.target.value })} />
          </div>
        )}
        <Why value={draft.why ?? ''} onChange={(why) => set({ why })} />
      </Screen>
    );
  }

  const goalCard = adding ? (
    <div className={s.goal}><span><span className={s.cap}>My goal</span><strong>{draft.title}</strong></span></div>
  ) : (
    <button type="button" className={s.goal} onClick={() => (goal ? go('goal') : back('goal'))}>
      <span><span className={s.cap}>My goal</span><strong>{draft.title}</strong></span><span className={s.change}>Change</span>
    </button>
  );

  if (step === 'actions') {
    const names = new Map(draft.actions.map((a) => [a.key, a.title.trim()]));
    const open = (action: StepAction) => { update(openAction(draft, action)); go('action'); };
    // A change to one that's added waits quietly when it's opened again: its row is what the plan has.
    const begunOnly = unfinished(draft).filter((a) => !names.has(a.key));
    const any = draft.actions.length + begunOnly.length > 0;
    const see = () => { const found = planMissing(draft, span, adding); if (found) setMissing(found); else go('plan'); };
    // With nothing added yet, adding is the thing to do.
    const Add = any ? PlainAdd : Button;
    return (
      <Screen {...frame} at={1} title="Break it into actions" sub={goal ? undefined : 'What will you do to get there? Some can start now, and some can wait for another to finish.'} onBack={() => (goal ? onLeave() : back('goal'))}
        foot={(!adding || draft.actions.some((a) => !a.id)) && (draft.actions.length ? <Button block onClick={see}>Next: see my plan</Button> : <button type="button" className={s.soft} onClick={see}>Next: see my plan</button>)}>
        {note && <p className={s.sub}>{note}</p>}
        {begun}
        {goalCard}
        {any ? (
          <ol className={s.acts}>
            {draft.actions.map((a, i) => {
              const days = plan.get(a.key)!.days;
              return (
                <li key={a.key} data-follows={(i > 0 && a.after === draft.actions[i - 1]!.key) || undefined}>
                  <button type="button" className={s.act} data-colour={i % 5} data-action={a.key} onClick={() => (a.id && (adding || isDone(a)) ? go('about', a.key) : open(a))}>
                    <span className={s.n} aria-hidden="true">{i + 1}</span>
                    <span>
                      <span className={s.actName}>{a.title.trim() || 'New action'}{a.must && <> <Tag kind="must" /></>}</span>
                      <small>{whatWords(a)}{a.run === null ? ', all month' : `, for ${daysWords(a.run)}`}</small>
                      {isDone(a) ? <span className={s.starts} data-done="">Ended · {spanWords(days)}</span> : a.began ? <span className={s.starts}>{a.run === null ? 'Started' : 'Until'} {dayWords(a.run === null ? days[0]! : days.at(-1)!)}</span>
                        : <span className={s.starts} data-none={!days.length || undefined}>{a.after ? `Starts after “${names.get(a.after)}”` : `Starts ${lower(firstWords(span.first, span.today))}`}{'\u00a0· '}{days.length ? dayWords(days[0]!) : 'no\u00a0days\u00a0left'}</span>}
                      <Strip days={days} month={draft.month} end={span.end} />
                    </span>
                    <ChevronIcon size={18} />
                  </button>
                </li>
              );
            })}
            {begunOnly.map((a, i) => (
              <li key={a.key}>
                <button type="button" className={s.act} data-action={a.key} onClick={() => open(a)}>
                  <span className={s.n} aria-hidden="true">{draft.actions.length + i + 1}</span>
                  <span><span className={s.actName}>{a.title.trim() || a.target?.trim()}</span><span className={s.starts} data-half="">Not finished</span></span>
                  <ChevronIcon size={18} />
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <div className={s.empty}><strong>Start with the first thing</strong>What has to happen first? For a project, it could be “Market research, 2 hours every day for 5 days”.</div>
        )}
        {canAdd && <Add block data-add="" onClick={() => {
          const after = draft.actions.filter((a) => a.run !== null && !isDone(a) && !plan.get(a.key)!.short && plan.get(a.key)!.days.at(-1)! < span.end).at(-1);
          open(newAction({ after: after?.key ?? null }));
        }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>{any ? 'Add the next action' : 'Add your first action'}</Add>}
        {onDrop && <button type="button" className={`${s.link} ${s.red}`} onClick={() => setAsking(true)}>Delete this goal</button>}
        {onDrop && asking && (
          <Sheet title={`Delete “${draft.title}”?`} closeLabel="Keep it" onClose={() => setAsking(false)}>
            <p className={s.sub}>Its actions stop, and your history stays.</p>
            <button type="button" className={`${s.soft} ${s.red}`} disabled={busy} onClick={() => {
              setAsking(false);
              setBusy(true);
              void onDrop().then(() => onKeep(null), (error: unknown) => { setMissing({ say: error instanceof Error ? error.message : '', field: '' }); setBusy(false); });
            }}>Delete this goal</button>
          </Sheet>
        )}
      </Screen>
    );
  }

  if (step === 'about') {
    return (
      <Screen {...frame} title={shownOne!.title.trim()} onBack={() => back('actions')} foot={<Button block onClick={() => back('actions')}>Done</Button>}>
        <p className={s.say}>{whatWords(shownOne!)}. {isDone(shownOne!) ? 'Ended: ' : ''}{spanWords(plan.get(shownOne!.key)!.days)}.</p>
        {!isDone(shownOne!) && about?.(shownOne!)}
      </Screen>
    );
  }

  if (step === 'action') {
    const a = draft.open!;
    const old = draft.actions.some((x) => x.key === a.key);
    // One they came back to can go too: it's a row in the list.
    const row = old || draft.half?.some((x) => x.key === a.key);
    const all = withAction(draft.actions, a);
    const whole = planDays(all, span);
    const { days, count, short } = whole.get(a.key)!;
    const cut = cutBefore(a, all, whole);
    const before = canFollow(draft.actions, a.key).filter((x) => !isDone(x) || x.key === a.after);
    const most = daysBetween(a.began?.day ?? span.first, span.end) + 1;
    const done = (actions: StepAction[]) => { update(closeAction(draft, a.key, actions)); back('actions'); };
    return (
      <Screen {...frame} title={old ? 'Change this action' : draft.actions.length ? 'Next action' : 'First action'} onBack={() => back('actions')}
        colour={(old ? draft.actions.findIndex((x) => x.key === a.key) : draft.actions.length) % 5} days={<Strip days={days} month={draft.month} end={span.end} />}
        foot={<Button block onClick={() => { const found = actionMissing(a, days, draft.planned, draft.month); if (found) setMissing(cut && !days.length ? { say: cutWords(cut, draft.month), field: '[name="start"]:checked' } : found); else done(all); }}>{old ? 'Save action' : 'Add action'}</Button>}>
        <label className={s.q} htmlFor="action-title">What will you do?</label>
        <GrowingText id="action-title" className={s.input} rows={1} maxLength={120} placeholder={draft.actions.length ? 'Build the prototype' : 'Market research'} value={a.title}
          aria-invalid={missing?.field === '#action-title' || undefined}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} onChange={(e) => edit({ title: e.target.value.replace(/\n/g, ' ') })} />
        <label className={s.q} htmlFor="action-target">How much each time? <small>(optional)</small></label>
        <input id="action-target" className={s.input} maxLength={TARGET_MAX} placeholder="2 hours" value={a.target ?? ''} onChange={(e) => edit({ target: e.target.value })} />

        <Radios label="How often?" name="often" className={s.chips} optionClass={s.chip} value={a.schedule} onChange={(schedule) => edit({ schedule, days: schedule === 'days' ? a.days ?? [1, 3, 5] : null })}
          options={[{ id: 'daily', label: 'Every day' }, { id: 'weekdays', label: 'Weekdays' }, { id: 'days', label: 'Choose days' }]} />
        {a.schedule === 'days' && (
          <div className={s.days} role="group" aria-label="Days" data-days="">
            {WEEK.map((d) => {
              const on = a.days?.includes(d) ?? false;
              return <button key={d} type="button" className={s.day} aria-pressed={on} onClick={() => edit({ days: on ? a.days!.filter((x) => x !== d) : [...(a.days ?? []), d].sort() })}>{WEEKDAYS[d]}</button>;
            })}
          </div>
        )}

        <Radios label="For how long?" help={HELP.long} name="long" className={s.chips} optionClass={s.chip} value={a.run === null ? 'month' : 'days'} onChange={(long) => edit({ run: long === 'month' ? null : Math.min(5, most) })}
          options={[{ id: 'days', label: 'A few days' }, { id: 'month', label: 'All month' }]} />
        {a.run !== null && (
          <div className={s.step}>
            <button type="button" aria-label="One day fewer" disabled={a.run <= 1} onClick={() => edit({ run: a.run! - 1 })}><span aria-hidden="true">−</span></button>
            <b role="status">{daysWords(a.run)}</b>
            <button type="button" aria-label="One day more" disabled={a.run >= most} onClick={() => edit({ run: a.run! + 1 })}><span aria-hidden="true">+</span></button>
          </div>
        )}

        <Radios label="When does it start?" help={HELP.start} name="start" className={s.pick} optionClass={s.opt} dot value={a.after ?? 'first'} onChange={(key) => edit({ after: key === 'first' ? null : key })}
          options={[{ id: 'first', label: firstWords(span.first, span.today), small: dayWords(span.first) }, ...before.map((x) => {
            const at = plan.get(x.key)!;
            return { id: x.key, label: `After “${x.title.trim()}”`, small: !at.days.length ? 'It has no days left' : at.short ? 'It doesn’t finish this month' : `It ends ${dayWords(at.days.at(-1)!)}` };
          })]} />

        <More action={a} planned={draft.planned} unit={draft.target_unit.trim()} sister={sister} onChange={edit} />

        <p className={s.say} role="status">
          {!days.length ? (a.schedule === 'days' && !a.days?.length ? 'Choose the days you’ll do it.' : cut ? cutWords(cut, draft.month) : `There are no days left for this in ${monthName(draft.month)}. Use fewer days, or start it sooner.`)
            : <>You’ll tick this on <b>{daysWords(count)}</b>{days.length > 1 ? <>, from <b>{dayWords(days[0]!)}</b> to <b>{dayWords(days.at(-1)!)}</b></> : <>, <b>{dayWords(days[0]!)}</b></>}.{short && ' The month ends before all your days are done.'}</>}
        </p>
        {row && <button type="button" className={`${s.link} ${s.red}`} onClick={() => done(withoutAction(draft.actions, a.key))}>Remove this action</button>}
      </Screen>
    );
  }

  if (step === 'plan') {
    const begins = (keys: StepAction[]) => keys.map((a) => plan.get(a.key)!.days[0] ?? span.end).sort()[0]!;
    const from = begins(draft.actions) < span.first ? begins(draft.actions) : span.first;
    const long = daysBetween(from, span.end) + 1;
    const fresh = draft.actions.filter((a) => !a.id);
    const first = adding ? begins(fresh) : goal ? span.first : begins(draft.actions);
    const weeks = Array.from({ length: Math.ceil(long / 7) }, (_, i) => i * 7).filter((d) => d === 0 || long - 1 - d >= 4);
    const place = (d: number) => `${(d * 100) / long}%`;
    return (
      <Screen {...frame} at={2} title="Here’s your plan" onBack={() => back('actions')}
        foot={<>
          <Button block disabled={busy} progress={busy ? 'busy' : undefined} onClick={() => void save()}>{busy ? 'Saving…' : adding ? (fresh.length === 1 ? 'Add the action' : `Add ${fresh.length} actions`) : goal ? 'Save my changes' : 'Save my goal'}</Button>
          <button type="button" className={`${s.link} ${s.extra}`} disabled={busy} onClick={() => back('actions')}>Change something</button>
        </>}>
        <div className={s.goal}><span><span className={s.cap}>My goal</span><strong>{draft.title}</strong>
          <span className={s.reached}>{draft.planned ? (goal ? 'Reached when all your actions are done' : `Reached when all ${plannedTicks(plan)} ticks are done`) : `Reached at ${withCommas(draft.target_value)} ${draft.target_unit.trim()}`}</span></span></div>
        <div className={s.cal}>
          <div className={s.weeks} aria-hidden="true">
            {weeks.map((d) => <span key={d} style={{ insetInlineStart: place(d) }}>{d === 0 ? dayWords(from).split('\u00a0').slice(1).join('\u00a0') : Number(addDays(from, d).slice(8))}</span>)}
            {long > 1 && <span className={s.lastDay}>{dayWords(span.end).split('\u00a0').slice(1).join('\u00a0')}</span>}
          </div>
          <ol>
            {draft.actions.map((a, i) => {
              const { days, count, short } = plan.get(a.key)!;
              return (
                <li key={a.key}>
                  <b>{a.title.trim()}{a.must && <> <Tag kind="must" /></>}</b>
                  <small>{whatWords(a)} · {spanWords(days)}{short ? `. The month ends after ${daysWords(count)} of ${a.run}` : ''}</small>
                  <span className={s.bar} data-colour={i % 5} aria-hidden="true">{stretches(days).map(([a, b]) => <i key={a} style={{ insetInlineStart: place(daysBetween(from, a)), width: place(daysBetween(a, b) + 1) }} />)}</span>
                </li>
              );
            })}
          </ol>
        </div>
        <p className={s.say}>Each action shows on Today only when it’s time for it. {adding ? (fresh.length === 1 ? 'Your new action starts' : 'Your new actions start') : goal ? 'Your changes start' : 'You start'} <b>{first === addDays(span.today, 1) ? 'tomorrow' : first === span.today ? 'today' : `on ${dayWords(first)}`}</b>.</p>
      </Screen>
    );
  }

  return <Saved draft={saved ?? draft} span={span} frame={frame} onLeave={finish} onAgain={onAnother ?? (() => { empty(); setDraft(blankSteps(draft.month)); setSaved(null); navigate(search('goal'), { replace: true }); })} />;
}

const PlainAdd = ({ block, ...more }: ComponentProps<'button'> & { block?: boolean }) => <button type="button" className={block ? s.soft : undefined} {...more} />;
/** The month's days in a row, and this action's among them. The dates are in words beside it. */
function Strip({ days, month, end }: { days: string[]; month: string; end: string }) {
  const its = new Set(days);
  return <span className={s.strip} aria-hidden="true">{Array.from({ length: daysBetween(month, end) + 1 }, (_, i) => <i key={i} data-on={its.has(addDays(month, i)) || undefined} />)}</span>;
}
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

type Frame = { page: React.Ref<HTMLDivElement>; body: React.Ref<HTMLDivElement>; heading: React.Ref<HTMLHeadingElement>; bar: React.Ref<HTMLDivElement>; missing: Missing | null };
function Screen({ page, body, heading, bar, missing, at, colour, days, title, sub, onBack, foot, children }: Frame & {
  /** Which of the three steps, from 0. Without it, a page of its own with its name beside Back. */
  at?: number;
  /** An action's own page wears its colour, with its days in the month as they're chosen. */
  colour?: number; days?: ReactNode; title: string; sub?: string | undefined; onBack: () => void; foot: ReactNode; children: ReactNode;
}) {
  const name = <h1 ref={heading} tabIndex={-1}>{title}</h1>;
  return (
    <div ref={page} className={s.page} data-at={at} data-colour={colour}>
      <header className={s.top}>
        {/* A new button on each page (`key`), so a quick second tap does nothing on the next one (lib/secondTap.ts). */}
        <button key={title} type="button" className={s.back} aria-label="Back" onClick={onBack}><BackIcon /></button>
        {at === undefined ? (colour === undefined && name) : (
          <ol className={s.steps} aria-label="Steps">
            {STEPS.map((step, i) => <li key={step} data-on={i <= at || undefined} aria-current={i === at ? 'step' : undefined}>{step}{i < at && <span className={s.hidden}>, done</span>}</li>)}
          </ol>
        )}
      </header>
      <div ref={body} className={s.body}>
        {(at !== undefined || colour !== undefined) && <div className={s.head}>{name}{sub && <p className={s.sub}>{sub}</p>}{days}</div>}
        <div className={s.rest}>{children}</div>
      </div>
      <div ref={bar} className={s.foot} data-save-bar="" hidden={!foot && !missing}>
        {missing && <p className={s.missing} role="alert">{missing.say}</p>}
        <Fragment key={title}>{foot}</Fragment>
      </div>
    </div>
  );
}

/** The browser's own radio buttons, so the arrow keys work and each question is one Tab stop. */
function Radios<T extends string>({ label, help, name, options, value, onChange, className, optionClass, dot }: {
  label: string; help?: string; name: string; options: Array<{ id: T; label: ReactNode; small?: string }>; value: T; onChange: (value: T) => void; className?: string | undefined; optionClass?: string | undefined; dot?: boolean;
}) {
  const id = useId();
  return (
    <>
      <div className={s.ask}><FieldHelp label={<span id={id} className={s.q}>{label}</span>} help={help} /></div>
      <div role="radiogroup" aria-labelledby={id} className={className}>
        {options.map((o) => (
          <label key={o.id} className={optionClass}>
            <input type="radio" name={name} className={s.radio} checked={value === o.id} onChange={() => onChange(o.id)} />
            {dot && <span className={s.dot} aria-hidden="true" />}
            {o.small ? <span>{o.label}<small>{o.small}</small></span> : o.label}
          </label>
        ))}
      </div>
    </>
  );
}

function Why({ value, onChange }: { value: string; onChange: (why: string) => void }) {
  const [open, setOpen] = useState(Boolean(value));
  const field = useRef<HTMLDivElement>(null);
  if (!open && !value) return <button type="button" className={s.link} onClick={() => { setOpen(true); requestAnimationFrame(() => field.current?.querySelector('textarea')?.focus()); }}>Add why it matters</button>;
  return (
    <div ref={field}>
      <label className={s.q} htmlFor="goal-why">Why it matters <small>(optional)</small></label>
      <GrowingText id="goal-why" className={s.input} rows={1} maxLength={500} placeholder="To keep you going on the hard days" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** Time of day, MUST, what a tick counts as, and a sister's "Skip on excused days", behind one link. What's set is never hidden. */
function More({ action: a, planned, unit, sister, onChange }: { action: StepAction; planned: boolean; unit: string; sister: boolean; onChange: (patch: Partial<StepAction>) => void }) {
  const [open, setOpen] = useState(a.anchor !== 'any_time' || a.must || Boolean(a.excused) || (!planned && (a.amount ?? 1) !== 1));
  const first = useRef<HTMLDivElement>(null);
  if (!open) return <button type="button" className={s.link} onClick={() => { setOpen(true); requestAnimationFrame(() => first.current?.querySelector('input')?.focus({ preventScroll: true })); }}>{sister ? 'Add a time of day, a MUST or excused days' : 'Add a time of day or make it a MUST'}</button>;
  return (
    <div ref={first}>
      <Radios label="What time of day?" name="when" className={s.chips} optionClass={s.chip} value={a.anchor} onChange={(anchor) => onChange({ anchor, at_time: anchor === 'at_time' ? a.at_time ?? '21:30' : null })}
        options={ANCHORS.map((x) => ({ id: x.id, label: x.label }))} />
      {a.anchor === 'at_time' && <input id="action-time" type="time" aria-label="Time" className={`${s.input} ${s.time}`} value={a.at_time ?? ''} onChange={(e) => onChange({ at_time: e.target.value })} />}
      {!planned && <>
        <div className={s.ask}><FieldHelp label={<label className={s.q} htmlFor="action-amount">Each tick counts as</label>} help={HELP.amount} /></div>
        <div className={s.amount}><NumberField id="action-amount" className={s.input} top={AMOUNT_TOP} empty={1} value={a.amount ?? 1} onChange={(amount) => onChange({ amount })} /><span>{unit || 'of what you count'}</span></div>
      </>}
      <div className={s.switch}><Toggle title="This is a MUST" subline="Missing it means the day counts as missed." checked={a.must} onChange={(must) => onChange({ must })} help={HELP.must} /></div>
      {sister && <div className={s.switch}><Toggle title="Skip on excused days" subline="Excused days are the days you’re excused from prayer. On them, this won’t count for or against your day." checked={Boolean(a.excused)} onChange={(excused) => onChange({ excused })} help={EXCUSED_HELP} /></div>}
    </div>
  );
}

/** What Today will show on the plan's first day, and what comes next. */
function Saved({ draft, span, frame, onAgain, onLeave }: { draft: StepsDraft; span: Span & { today: string }; frame: Frame; onAgain: () => void; onLeave: () => void }) {
  const plan = planDays(draft.actions, span);
  const starts = draft.actions.map((a) => ({ a, days: plan.get(a.key)!.days })).sort((x, y) => x.days[0]!.localeCompare(y.days[0]!));
  const first = starts[0]!.days[0]!;
  const next = starts.find((x) => x.days[0]! > first);
  return (
    <div ref={frame.page} className={`${s.page} ${s.done}`}>
      <div ref={frame.body} className={s.body}>
        <div className={s.tick} aria-hidden="true"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></div>
        <h1 ref={frame.heading} tabIndex={-1}>Your goal is saved</h1>
        <p className={s.sub}>{first === addDays(span.today, 1) ? 'Tomorrow' : first === span.today ? 'Today' : `On ${dayWords(first)}`}, your Today page will show:</p>
        <ul className={s.shows}>
          {starts.filter((x) => x.days[0] === first).map(({ a }) => (
            <li key={a.key}><span className={s.box} aria-hidden="true" /><span><strong>{a.title.trim()}</strong><small>{[a.target?.trim(), timeWords(a)].filter(Boolean).join(' · ') || 'Tick it when it’s done'}</small></span></li>
          ))}
        </ul>
        {next && <p className={s.next}>Up next: <strong>{next.a.title.trim()}</strong>, {dayWords(next.days[0]!)}</p>}
      </div>
      <div ref={frame.bar} className={s.foot} data-save-bar="">
        <Button block onClick={onAgain}>Set another goal</Button>
        <button type="button" className={s.soft} onClick={onLeave}>I’m done</button>
      </div>
    </div>
  );
}
