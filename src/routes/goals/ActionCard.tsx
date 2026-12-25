import { useState, type ReactNode } from 'react';
import { Button, Chip, FieldError, FieldHelp, Sheet, Tag, Toggle } from '../../components/ui';
import { EXCUSED_HELP } from '../../lib/excused';
import { AMOUNT_TOP, WEEKDAYS, amountOk, clock, withCommas, wholeNumber, type Action, type Anchor } from '../../lib/goals';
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

const PRAYERS: Array<{ id: Anchor; label: string; key: keyof PrayerClock; icon: ReactNode }> = [
  { id: 'after_fajr', label: 'After Fajr', key: 'fajr', icon: <Sunrise /> },
  { id: 'after_zuhr', label: 'After Zuhr', key: 'dhuhr', icon: <Sun /> },
  { id: 'after_asr', label: 'After Asr', key: 'asr', icon: <LowSun /> },
  { id: 'after_maghrib', label: 'After Maghrib', key: 'maghrib', icon: <Sunset /> },
  { id: 'after_isha', label: 'After Isha', key: 'isha', icon: <Moon /> },
];
const OLD: Partial<Record<Anchor, string>> = { morning: 'Morning', evening: 'Evening' };

/** "Every day", "Weekdays", "Mon, Wed, Fri". */
export function oftenWords(a: Pick<Action, 'schedule' | 'days'>): string {
  if (a.schedule === 'daily') return 'Every day';
  if (a.schedule === 'weekdays') return 'Weekdays';
  return (a.days ?? []).map((d) => WEEKDAYS[d]).join(', ') || 'Choose days';
}
/** "After Fajr", "9:30pm", "Morning" (kept from before), or null for any time. */
export function whenWords(a: Pick<Action, 'anchor' | 'at_time'>): string | null {
  if (a.anchor === 'at_time') return a.at_time ? clock(a.at_time) : null;
  return PRAYERS.find((p) => p.id === a.anchor)?.label ?? OLD[a.anchor] ?? null;
}
/** The closed row's line: "Every day · After Fajr". */
export const actionLine = (a: Action) => [oftenWords(a), whenWords(a)].filter(Boolean).join(' · ');
const whenIcon = (a: Pick<Action, 'anchor'>) => (a.anchor === 'at_time' ? <Clock /> : PRAYERS.find((p) => p.id === a.anchor)?.icon ?? <Clock />);

/** A closed action: its icon, name, "Every day · After Fajr", MUST and a chevron. */
export function ActionRow({ action, note, onOpen }: { action: Action; note?: string; onOpen: () => void }) {
  return (
    <button type="button" className={s.closed} onClick={onOpen}>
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
  action, onChange, onDone, onRemove, onSaveTarget, onSaveWhen, sister = false, invalid = false, focus = false, locked = false,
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
}) {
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
    <Row id="action-when" icon={whenIcon(action)} label="When (optional)" value={whenWords(action) ?? 'Add a time'} add={!whenWords(action)}
      onClick={() => setSheet('when')} />
  );
  const whenSheet = sheet === 'when' && (
    <WhenSheet action={action} times={times} saveNow={Boolean(onSaveWhen)} onChoose={chooseWhen} onClose={() => setSheet(null)} />
  );

  if (locked) {
    return (
      <div className={s.card}>
        <p className={s.lockedName}>{action.title}</p>
        <p className={s.lockedLine}>{oftenWords(action)}</p>
        <div className={s.rows}>{whenRow}</div>
        {whenSaid && <p className={s.note} role="status">{whenSaid}</p>}
        {howMuch}
        {onDone && <div className={s.foot}><span /><button type="button" className={s.textLink} onClick={onDone}>Done</button></div>}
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
              <Amount value={action.amount ?? 1} onChange={(amount) => onChange({ amount })} />
              <span className={s.amountUnit}>{unit || 'of what you count'}</span>
            </div>
          </div>
          {sister && (
            <Toggle title="Skip on excused days" subline="On the days you're excused from prayer, this won't count for or against your day."
              checked={Boolean(action.excused)} onChange={(excused) => onChange({ excused })} help={EXCUSED_HELP} />
          )}
        </div>
      )}
      {onDone && (
        <div className={s.foot}>
          {onRemove ? <button type="button" className={`${s.textLink} ${s.danger}`} onClick={onRemove}>Remove</button> : <span />}
          <span className={s.footRight}>
            <button type="button" className={s.textLink} aria-expanded={more} onClick={() => setMore((v) => !v)}>{more ? 'Less' : 'More'}</button>
            <button type="button" className={`${s.textLink} ${s.done}`} onClick={onDone}>Done</button>
          </span>
        </div>
      )}
      {sheet === 'often' && <OftenSheet action={action} onChoose={(patch) => onChange(patch)} onClose={() => setSheet(null)} />}
      {whenSheet}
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
    <Sheet title="How often?" closeLabel="Cancel" onClose={onClose}>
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
    <Sheet title="When will you do it?" closeLabel="Cancel" onClose={onClose}>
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

/** One tick counts as: a whole number from 1, typed or with − and +. */
function Amount({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const shown = typed ?? withCommas(value);
  const problem = typed !== null && /\.\d/.test(typed) ? 'Whole numbers only' : value > AMOUNT_TOP ? `Up to ${withCommas(AMOUNT_TOP)}` : null;
  return (
    <>
      <input id="action-amount" className={`${s.input} ${s.amountInput}`} inputMode="numeric" autoComplete="off" maxLength={9} value={shown}
        aria-invalid={problem ? true : undefined} aria-describedby={problem ? 'action-amount-problem' : undefined}
        onChange={(e) => { const kept = e.target.value.replace(/[^\d.,]/g, ''); setTyped(kept); onChange(wholeNumber(kept)); }}
        onBlur={() => { if (!value) onChange(1); setTyped(null); }} />
      <FieldError id="action-amount-problem">{problem}</FieldError>
    </>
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
