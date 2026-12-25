import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Chip, FieldHelp, Sheet, Tag, Toggle } from '../../components/ui';
import { NumberField } from './NumberField';
import { EXCUSED_HELP } from '../../lib/excused';
import { AMOUNT_TOP, WEEKDAYS, amountOk, clock, type Action, type Anchor, type GoalDraft } from '../../lib/goals';
import { PRAYER_TIMES, actionLine, actionSentence, ideasFor, oftenWords, whenWords } from './actionWords';
import { BackIcon } from '../../components/ui/icons';
import { cleanTarget, TARGET_MAX } from '../../lib/actionTarget';
import { ActionTimeError } from '../../lib/actionTime';
import s from './ActionCard.module.css';

/**
 * GOAL-TIME (Muheez, #830 25 Dec 16:23 and 16:41): an action is rows, each with an icon in a pale tile, a small label, its
 * value and a chevron: How often, When (optional), MUST, then Remove, More and Done. When is a sheet: after a prayer (with
 * today's time when it's known) or at a time (the phone's own control), Done, and "No set time". Morning and Evening aren't
 * offered any more; an action that has one keeps it and says so.
 */

export type PrayerClock = { fajr: string; dhuhr: string; asr: string; maghrib: string; isha: string };

const ICONS: Partial<Record<Anchor, ReactNode>> = { after_fajr: <Sunrise />, after_zuhr: <Sun />, after_asr: <LowSun />, after_maghrib: <Sunset />, after_isha: <Moon /> };
const PRAYERS = PRAYER_TIMES.map((p) => ({ ...p, icon: ICONS[p.id] }));

const whenIcon = (a: Pick<Action, 'anchor'>) => (a.anchor === 'at_time' ? <Clock /> : PRAYERS.find((p) => p.id === a.anchor)?.icon ?? <Clock />);

/** A closed action: its icon, name, "Every day · After Fajr", MUST and a chevron. */
export function ActionRow({ action, note, onOpen, lit = false }: { action: Action; note?: string; onOpen: () => void; lit?: boolean }) {
  return (
    <button type="button" className={`${s.closed} ${lit ? s.lit : ''}`} onClick={onOpen} data-lit={lit || undefined}>
      <span className={s.tile} aria-hidden="true">{whenIcon(action)}</span>
      <span className={s.closedText}>
        <span className={s.closedName}>{action.title || 'New action'}</span>
        <span className={s.closedLine}>{[cleanTarget(action.target), actionLine(action)].filter(Boolean).join(' · ')}{note ?? ''}</span>
      </span>
      {action.must && <Tag kind="must" />}
      <span className={s.chevron} aria-hidden="true"><Chevron /></span>
    </button>
  );
}

export function ActionCard({
  action, onChange, onDone, onRemove, onSaveTarget, onSaveWhen, onSaveExcused, flat = false, extra, sister = false, invalid = false, focus = false, locked = false,
  unit = '', saved, stuckUntil, times = null, mustCounts = true,
}: {
  action: Action;
  onChange: (patch: Partial<Action>) => void;
  /** CHANGE-REQUEST: the request screen uses the rows without Remove / Done. */
  onDone?: () => void;
  onRemove?: () => void;
  /** GOAL-REF: a saved action's daily amount saves on its own, any day of the month. */
  onSaveTarget?: (target: string | null) => Promise<void>;
  /** PLACE-ACTIONS: a saved action's time saves at once and counts from today, with no request (what the ··· did). */
  onSaveWhen?: (anchor: Anchor, atTime: string | null) => Promise<void>;
  sister?: boolean;
  /** The save was refused because of this action's name. */
  invalid?: boolean;
  /** N-13: the member opened it, so its name takes the cursor. */
  focus?: boolean;
  /** M-35: a saved action outside the window: its time and how much each day still change. */
  locked?: boolean;
  /** What the goal counts, after "One tick counts as". */
  unit?: string;
  /** What "How much each day" is on the server. */
  saved?: string | null | undefined;
  /** ADD-ACTION: added mid-month, it can't be changed again until this day. */
  stuckUntil?: string | undefined;
  /** Today's prayer times, when they're known. */
  times?: PrayerClock | null;
  /** The group's rule (non_negotiable_miss_is_missed_day): missing a MUST misses the day. */
  mustCounts?: boolean;
  /** EXCUSED-ANYTIME: on a sister's own saved action in a locked month, "Skip on excused days" saves at once, from today. */
  onSaveExcused?: (on: boolean) => Promise<'today' | 'tomorrow' | void>;
  /** In the goal's list: no card of its own (one shape), with what belongs to it (its request link) inside. */
  flat?: boolean;
  extra?: ReactNode;
}) {
  const [excusedSaid, setExcusedSaid] = useState<string | null>(null);
  const [excusedBusy, setExcusedBusy] = useState(false);
  // Once today has closed, a change counts from tomorrow, and the line under the switch says so.
  const [excusedFrom, setExcusedFrom] = useState<'today' | 'tomorrow'>('today');
  async function saveExcused(on: boolean) {
    if (!onSaveExcused) return;
    setExcusedBusy(true);
    try {
      const from = (await onSaveExcused(on)) === 'tomorrow' ? 'tomorrow' : 'today';
      setExcusedFrom(from);
      setExcusedSaid(on ? `Saved. From ${from}, your excused days set it aside.` : `Saved. From ${from}, it counts on your excused days too.`);
    } catch (err) {
      setExcusedSaid(err instanceof Error && err.message.startsWith('This action ends today') ? err.message : "That didn't save. Try again.");
    }
    setExcusedBusy(false);
  }
  const [sheet, setSheet] = useState<'often' | 'when' | null>(null);
  // M-32 and a change request: More is open from the start when there's something in it, or nothing to Done.
  const [more, setMore] = useState(!onDone || Boolean(cleanTarget(action.target)) || (action.amount ?? 1) > 1 || Boolean(action.excused));
  if (!more && !amountOk(action)) setMore(true);
  const [savedTarget, setSavedTarget] = useState(() => cleanTarget(saved));
  const [targetBusy, setTargetBusy] = useState(false);
  const [targetSaid, setTargetSaid] = useState<string | null>(null);
  const [whenSaid, setWhenSaid] = useState<string | null>(null);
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
  async function chooseWhen(anchor: Anchor, atTime: string | null) {
    if (onSaveWhen) {
      await onSaveWhen(anchor, atTime);
      setWhenSaid('Saved. It moves on Today from today.');
    } else onChange({ anchor, at_time: atTime });
  }

  const howMuch = (
    <div className={s.field}>
      <label className={s.label} htmlFor="action-target">How much each day <span className={s.optional}>(optional)</span></label>
      <input id="action-target" className={s.input} placeholder="e.g. 15-20 mins" value={action.target ?? ''} maxLength={TARGET_MAX}
        autoFocus={locked && focus}
        onChange={(e) => { onChange({ target: e.target.value }); setTargetSaid(null); }} />
      {onSaveTarget && cleanTarget(action.target) !== savedTarget && (
        <div className={s.saveRow}>
          <Button variant="secondary" disabled={targetBusy} onClick={() => void saveTarget()}>{targetBusy ? 'Saving…' : 'Save'}</Button>
        </div>
      )}
      {targetSaid && <p className={s.note} role="status">{targetSaid}</p>}
    </div>
  );
  const whenRow = (
    <Row id="action-when" icon={whenIcon(action)} label="Time (optional)" value={whenWords(action) ?? 'Add a time'} add={!whenWords(action)}
      onClick={() => setSheet('when')} />
  );
  const whenSheet = sheet === 'when' && (
    <WhenSheet action={action} times={times} saveNow={Boolean(onSaveWhen)} onChoose={chooseWhen} onClose={() => setSheet(null)} />
  );

  if (locked) {
    return (
      <div className={flat ? `${s.card} ${s.flat}` : s.card}>
        <p className={s.lockedName}>{action.title}</p>
        <p className={s.lockedLine}>{oftenWords(action)}</p>
        <div className={s.rows}>{whenRow}</div>
        {whenSaid && <p className={s.note} role="status">{whenSaid}</p>}
        {howMuch}
        {sister && onSaveExcused && (
          <div className={s.field}>
            <Toggle title="Skip on excused days" subline={excusedFrom === 'tomorrow' ? 'From tomorrow: today has closed.' : 'From today. Days before stay as they are.'}
              checked={Boolean(action.excused)} disabled={excusedBusy} help={EXCUSED_HELP} helpBeside
              onChange={(excused) => { onChange({ excused }); void saveExcused(excused); }} />
            {excusedSaid && <p className={s.note} role="status">{excusedSaid}</p>}
          </div>
        )}
        {onDone ? (
          <div className={s.foot}>{extra ?? <span />}<button type="button" className={s.textLink} onClick={onDone}>Done</button></div>
        ) : extra && <div className={s.extra}>{extra}</div>}
        {whenSheet}
      </div>
    );
  }

  return (
    <div className={s.card}>
      <label className={s.label} htmlFor="action-title">Action</label>
      <input id="action-title" className={s.input} placeholder="e.g. Read 2 pages of Qur'an" value={action.title} maxLength={120}
        aria-invalid={invalid || undefined} autoFocus={focus}
        onChange={(e) => onChange({ title: e.target.value })} />
      <div className={s.rows}>
        <Row id="action-often" icon={<Repeat />} label="How often" value={oftenWords(action)} onClick={() => setSheet('often')}
          invalid={action.schedule === 'days' && !(action.days ?? []).length} />
        {whenRow}
        <div className={`${s.row} ${action.must ? s.mustOn : ''}`}>
          <span className={s.tile} aria-hidden="true"><Alert /></span>
          <span className={s.rowText}>
            <span className={s.rowLabel}>MUST</span>
            <span className={s.rowValue}>{mustCounts ? 'Miss it, and the day is missed' : 'Shown as MUST on Today'}</span>
          </span>
          <Toggle compact title="MUST" checked={action.must} onChange={(must) => onChange({ must })} />
        </div>
      </div>
      {whenSaid && <p className={s.note} role="status">{whenSaid}</p>}
      {action.must && stuckUntil && <p className={s.note}>You can&apos;t change or remove this until noon on {stuckUntil}.</p>}
      {more && (
        <div className={s.more}>
          {howMuch}
          <div className={s.field}>
            <FieldHelp label={<label className={s.label} htmlFor="action-amount">One tick counts as</label>}
              help="How much one tick counts toward your target. If your target is 60 pages and this action is “Read 2 pages”, each tick counts as 2." />
            <div className={s.amount}>
              <NumberField id="action-amount" className={`${s.input} ${s.amountInput}`} top={AMOUNT_TOP} empty={1} value={action.amount ?? 1} onChange={(amount) => onChange({ amount })} />
              <span className={s.amountUnit}>{unit || 'of what you count'}</span>
            </div>
          </div>
          {sister && (
            <Toggle title="Skip on excused days" subline="On the days you're excused from prayer, this won't count for or against your day."
              checked={Boolean(action.excused)} onChange={(excused) => onChange({ excused })} help={EXCUSED_HELP} helpBeside />
          )}
        </div>
      )}
      {onDone && (
        <div className={s.foot}>
          {onRemove ? <button type="button" className={`${s.textLink} ${s.danger}`} onClick={onRemove}>Remove</button> : <span />}
          <span className={s.footRight}>
            <button type="button" className={s.textLink} aria-expanded={more} onClick={() => setMore((v) => !v)}>More</button>
            <button type="button" className={`${s.textLink} ${s.done}`} onClick={onDone}>Done</button>
          </span>
        </div>
      )}
      {sheet === 'often' && <OftenSheet action={action} onChoose={(patch) => onChange(patch)} onClose={() => setSheet(null)} />}
      {whenSheet}
    </div>
  );
}

/**
 * GOAL-TIME, "Add an action" (Muheez, #830 25 Dec 16:49 and 17:50): a page of its own. What will you do (or an idea),
 * When will you do it (How often, Time, MUST, then More), and how it will look on Today, with one sentence that follows
 * every choice. The back arrow keeps what was written; Add this action goes back to the goal.
 */
export function ActionPage({ action, isNew, pillar, unit, sister, times, mustCounts, onChange, onBack, onAdd, invalid = false, stuckUntil, others = [], refused, onRemove, focusOn }: {
  action: Action; isNew: boolean; pillar: GoalDraft['pillar']; unit: string; sister: boolean; times: PrayerClock | null; mustCounts: boolean;
  onChange: (patch: Partial<Action>) => void; onBack: () => void; onAdd: () => void;
  /** Save found this action's name missing: the page opens saying so. */
  invalid?: boolean;
  /** ADD-ACTION: added mid-month, a MUST can't be changed again until this day. */
  stuckUntil?: string;
  /** The names of the goal's other actions: the same one twice is said here, before it's added. */
  others?: string[];
  /** What Save was refused for, about this action (e.g. "That action is already on this goal."). */
  refused?: string;
  /** A set action that isn't locked can be taken off the goal from its page. */
  onRemove?: () => void;
  /** Opened by a refused Save: the field to put the cursor in (e.g. "#action-amount"). */
  focusOn?: string;
}) {
  const [twin, setTwin] = useState(false);
  const [sheet, setSheet] = useState<'often' | 'when' | null>(null);
  const [more, setMore] = useState(Boolean(cleanTarget(action.target)) || (action.amount ?? 1) > 1 || Boolean(action.excused));
  if (!more && !amountOk(action)) setMore(true);
  const [missing, setMissing] = useState(invalid);
  const name = useRef<HTMLInputElement>(null);
  const ideas = action.title.trim() ? [] : ideasFor(pillar);
  const title = useRef<HTMLHeadingElement>(null);
  // A page of its own: it opens at its top, with the heading taking the focus (the field takes it only when it's wrong).
  useEffect(() => {
    window.scrollTo?.(0, 0);
    const field = focusOn ? document.querySelector<HTMLElement>(focusOn) : invalid ? name.current : null;
    if (!field) { title.current?.focus(); return; }
    field.focus({ preventScroll: true });
    field.scrollIntoView?.({ block: 'center' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, as the page opens
  const add = () => {
    if (action.title.trim().length < 2) {
      setMissing(true);
      name.current?.focus();
      return;
    }
    if (!amountOk(action)) {
      // The number says what's wrong beside itself; it only needs to be in front of them.
      setMore(true);
      document.getElementById('action-amount')?.focus();
      return;
    }
    const same = (t: string) => t.trim().toLowerCase() === action.title.trim().toLowerCase();
    if (others.some(same)) {
      setTwin(true);
      name.current?.focus();
      return;
    }
    onAdd();
  };
  const when = whenWords(action);
  const problem = missing && action.title.trim().length < 2 ? "Write what you'll do, or pick an idea."
    : twin ? 'That action is already on this goal.' : refused;
  return (
    <div className={s.page}>
      <header className={s.pageHead}>
        <button type="button" className={s.back} aria-label="Back to the goal" onClick={onBack}><BackIcon /></button>
        <h1 ref={title} className={s.pageTitle} tabIndex={-1}>{isNew ? 'Add an action' : 'Change action'}</h1>
      </header>
      <label className={s.pageLabel} htmlFor="action-title">What will you do?</label>
      <input ref={name} id="action-title" className={s.input} placeholder="e.g. Read 2 pages of Qur'an" value={action.title} maxLength={120}
        aria-invalid={problem ? true : undefined} aria-describedby={problem ? 'action-title-problem' : undefined}
        onChange={(e) => { onChange({ title: e.target.value }); setTwin(false); if (e.target.value.trim().length >= 2) setMissing(false); }} />
      {problem && <p id="action-title-problem" className={s.problem} role="alert">{problem}</p>}
      {ideas.length > 0 && (
        <div className={s.ideas}>
          <span className={s.ideasLabel}>Or pick an idea</span>
          {ideas.map((idea) => (
            <button key={idea} type="button" className={s.idea} onClick={() => { onChange({ title: idea }); setMissing(false); setTwin(false); }}>{idea}</button>
          ))}
        </div>
      )}
      <h2 className={s.pageLabel}>When will you do it?</h2>
      <div className={s.rows}>
        <Row id="action-often" icon={<Repeat />} label="How often" value={oftenWords(action)} onClick={() => setSheet('often')}
          invalid={action.schedule === 'days' && !(action.days ?? []).length} />
        <Row id="action-when" icon={whenIcon(action)} label="Time (optional)" value={when ?? 'Add a time'} add={!when} onClick={() => setSheet('when')} />
        <div className={`${s.row} ${action.must ? s.mustOn : ''}`}>
          <span className={s.tile} aria-hidden="true"><Alert /></span>
          <span className={s.rowText}>
            <span className={s.rowLabel}>MUST</span>
            <span className={s.rowValue}>{mustCounts ? 'Miss it, and the day is missed' : 'Shown as MUST on Today'}</span>
          </span>
          <Toggle compact title="MUST" checked={action.must} onChange={(must) => onChange({ must })} />
        </div>
      </div>
      {action.must && stuckUntil && <p className={s.note}>You can&apos;t change or remove this until noon on {stuckUntil}.</p>}
      <button type="button" className={s.moreLink} aria-expanded={more} onClick={() => setMore((v) => !v)}>More</button>
      {more && (
        <div className={s.more}>
          <div className={s.field}>
            <label className={s.label} htmlFor="action-target">How much each day <span className={s.optional}>(optional)</span></label>
            <input id="action-target" className={s.input} placeholder="e.g. 15-20 mins" value={action.target ?? ''} maxLength={TARGET_MAX}
              onChange={(e) => onChange({ target: e.target.value })} />
          </div>
          <div className={s.field}>
            <FieldHelp label={<label className={s.label} htmlFor="action-amount">One tick counts as</label>}
              help="How much one tick counts toward your target. If your target is 60 pages and this action is “Read 2 pages”, each tick counts as 2." />
            <div className={s.amount}>
              <NumberField id="action-amount" className={`${s.input} ${s.amountInput}`} top={AMOUNT_TOP} empty={1} value={action.amount ?? 1} onChange={(amount) => onChange({ amount })} />
              <span className={s.amountUnit}>{unit || 'of what you count'}</span>
            </div>
          </div>
          {sister && (
            <Toggle title="Skip on excused days" subline="On the days you're excused from prayer, this won't count for or against your day."
              checked={Boolean(action.excused)} onChange={(excused) => onChange({ excused })} help={EXCUSED_HELP} helpBeside />
          )}
        </div>
      )}
      <h2 className={s.pageLabel}>This is how it looks on Today</h2>
      <div className={s.preview} aria-label="How it looks on Today" role="group">
        <span className={s.previewText}>
          <span className={s.previewName}>{action.title.trim() || 'Your action'}{action.must && <span className={s.previewMust}>MUST</span>}</span>
          {[cleanTarget(action.target), action.anchor === 'at_time' && action.at_time ? clock(action.at_time) : null].filter(Boolean).map((line) => (
            <span key={line} className={s.previewLine}>{line}</span>
          ))}
        </span>
        <span className={s.previewCheck} aria-hidden="true" />
      </div>
      <p className={s.sentence} aria-live="polite">{actionSentence(action, mustCounts)}</p>
      <div className={s.pageFoot}>
        <Button block onClick={add}>{isNew ? 'Add this action' : 'Save this action'}</Button>
        {onRemove && <button type="button" className={`${s.textLink} ${s.danger} ${s.removeLink}`} onClick={onRemove}>Remove this action</button>}
      </div>
      {sheet === 'often' && <OftenSheet action={action} onChoose={(patch) => onChange(patch)} onClose={() => setSheet(null)} />}
      {sheet === 'when' && <WhenSheet action={action} times={times} saveNow={false} onChoose={async (anchor, atTime) => onChange({ anchor, at_time: atTime })} onClose={() => setSheet(null)} />}
    </div>
  );
}

function Row({ id, icon, label, value, onClick, add = false, invalid = false }: {
  id?: string; icon: ReactNode; label: string; value: string; onClick: () => void; add?: boolean; invalid?: boolean;
}) {
  return (
    <button id={id} type="button" className={s.row} onClick={onClick} aria-invalid={invalid || undefined}>
      <span className={s.tile} aria-hidden="true">{icon}</span>
      <span className={s.rowText}>
        <span className={s.rowLabel}>{label}</span>
        <span className={`${s.rowValue} ${add ? s.rowAdd : ''}`}>{add && <Plus />}{value}</span>
      </span>
      <span className={s.chevron} aria-hidden="true"><Chevron /></span>
    </button>
  );
}

/** How often: Every day, Weekdays or Choose days, with the seven days. Done only with a valid answer. */
function OftenSheet({ action, onChoose, onClose }: { action: Action; onChoose: (patch: Partial<Action>) => void; onClose: () => void }) {
  const [schedule, setSchedule] = useState(action.schedule);
  const [days, setDays] = useState<number[]>(action.days ?? []);
  const ok = schedule !== 'days' || days.length > 0;
  const choices: Array<{ id: Action['schedule']; label: string }> = [{ id: 'daily', label: 'Every day' }, { id: 'weekdays', label: 'Weekdays' }, { id: 'days', label: 'Choose days' }];
  return (
    <Sheet title="How often?" closeLabel="Cancel" onClose={onClose} round>
      <div className={s.choices} role="radiogroup" aria-label="How often">
        {choices.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={schedule === c.id} className={s.choice} onClick={() => setSchedule(c.id)}>
            <span>{c.label}</span><span className={s.radio} aria-hidden="true" />
          </button>
        ))}
      </div>
      {schedule === 'days' && (
        <div className={s.days} role="group" aria-label="Days" data-days="">
          {WEEKDAYS.map((day, d) => (
            <Chip key={day} selected={days.includes(d)} onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort())}>{day}</Chip>
          ))}
        </div>
      )}
      {!ok && <p className={s.note} role="status">Choose at least one day.</p>}
      <Button block disabled={!ok} onClick={() => { onChoose({ schedule, days: schedule === 'days' ? days : null }); onClose(); }}>Done</Button>
    </Sheet>
  );
}

/** When will you do it? After a prayer (today's time beside each, when known) or at a time. Done, or No set time. */
function WhenSheet({ action, times, saveNow, onChoose, onClose }: {
  action: Action; times: PrayerClock | null; saveNow: boolean;
  onChoose: (anchor: Anchor, atTime: string | null) => Promise<void>; onClose: () => void;
}) {
  const [kind, setKind] = useState<'prayer' | 'time'>(action.anchor === 'at_time' ? 'time' : 'prayer');
  const [prayer, setPrayer] = useState<Anchor | null>(PRAYERS.some((p) => p.id === action.anchor) ? action.anchor : null);
  const [time, setTime] = useState(action.at_time ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ok = kind === 'time' ? /^\d{2}:\d{2}/.test(time) : prayer !== null;
  async function done(anchor: Anchor, atTime: string | null) {
    setBusy(true);
    setProblem(null);
    try {
      await onChoose(anchor, atTime);
      onClose();
    } catch (err) {
      setProblem(err instanceof ActionTimeError ? err.message : "Couldn't save. Try again.");
      setBusy(false);
    }
  }
  return (
    <Sheet title="When will you do it?" closeLabel="Cancel" onClose={onClose} round>
      <div className={s.kinds} role="radiogroup" aria-label="When">
        <button type="button" role="radio" aria-checked={kind === 'prayer'} className={s.kind} onClick={() => setKind('prayer')}><Moon />After a prayer</button>
        <button type="button" role="radio" aria-checked={kind === 'time'} className={s.kind} onClick={() => setKind('time')}><Clock />At a time</button>
      </div>
      {kind === 'prayer' ? (
        <div className={s.choices} role="radiogroup" aria-label="After a prayer">
          {PRAYERS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={prayer === p.id} className={s.choice} onClick={() => setPrayer(p.id)}>
              <span className={s.choiceIcon} aria-hidden="true">{p.icon}</span>
              <span className={s.choiceLabel}>{p.label}</span>
              {times?.[p.key] && <span className={s.choiceTime}>{clock(times[p.key])}</span>}
              <span className={s.radio} aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : (
        <label className={s.timeField}>
          <span className={s.label}>Time</span>
          <input id="action-time" type="time" className={s.input} value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
      )}
      {saveNow && <p className={s.note}>From today. It only moves it on Today; what counts doesn&apos;t change.</p>}
      {problem && <p className={s.problem} role="alert">{problem}</p>}
      <Button block disabled={busy || !ok} onClick={() => void done(kind === 'time' ? 'at_time' : prayer!, kind === 'time' ? time : null)}>
        {busy ? 'Saving…' : 'Done'}
      </Button>
      {action.anchor !== 'any_time' && (
        <button type="button" className={`${s.textLink} ${s.noTime}`} disabled={busy} onClick={() => void done('any_time', null)}>No set time</button>
      )}
    </Sheet>
  );
}

// Icons (Lucide shapes, 18 px).
const Icon = ({ children }: { children: ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
);
export function Repeat() { return <Icon><path d="m17 2 4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14" /><path d="m7 22-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3" /></Icon>; }
export function Clock() { return <Icon><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></Icon>; }
export function Moon() { return <Icon><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" /></Icon>; }
function Sunrise() { return <Icon><path d="M12 2v8" /><path d="m4.93 10.93 1.41 1.41" /><path d="M2 18h2" /><path d="M20 18h2" /><path d="m19.07 10.93-1.41 1.41" /><path d="M22 22H2" /><path d="m8 6 4-4 4 4" /><path d="M16 18a4 4 0 0 0-8 0" /></Icon>; }
function Sun() { return <Icon><circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" /></Icon>; }
function LowSun() { return <Icon><path d="M12 10V9" /><path d="m4.93 10.93 1.41 1.41" /><path d="M2 18h2" /><path d="M20 18h2" /><path d="m19.07 10.93-1.41 1.41" /><path d="M22 22H2" /><path d="M16 18a4 4 0 0 0-8 0" /></Icon>; }
function Sunset() { return <Icon><path d="M12 10V2" /><path d="m4.93 10.93 1.41 1.41" /><path d="M2 18h2" /><path d="M20 18h2" /><path d="m19.07 10.93-1.41 1.41" /><path d="M22 22H2" /><path d="m16 6-4 4-4-4" /><path d="M16 18a4 4 0 0 0-8 0" /></Icon>; }
function Alert() { return <Icon><circle cx="12" cy="12" r="10" /><path d="M12 8v4" /><path d="M12 16h.01" /></Icon>; }
function Plus() { return <Icon><path d="M5 12h14" /><path d="M12 5v14" /></Icon>; }
function Chevron() { return <Icon><path d="m9 18 6-6-6-6" /></Icon>; }
