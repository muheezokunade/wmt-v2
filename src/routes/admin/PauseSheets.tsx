import { useEffect, useId, useRef } from 'react';
import { Button, Sheet } from '../../components/ui';
import { addDays, endCountWords, pauseDates, pauseLength, prayersTooFor, type EndPreview, type MemberTicks } from '../../lib/pauseRequests';
import { capital, pronouns } from '../../lib/pronouns';
import { familyName, initials } from '../../lib/families';
import { LongText } from '../../components/LongText';
import { overLong } from '../../lib/longWords';
import s from './Admin.module.css';

type Gender = 'brother' | 'sister' | null | undefined;

const day = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
const date = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
const who = (name: string | null, family: string | null) => `${name ?? 'A member'} · ${family ? familyName(family) : 'no family'}`;
const daysWord = (n: number) => (n === 1 ? '1 day' : `${n} days`);
const actionsWord = (n: number) => (n === 1 ? '1 action' : `${n} actions`);

/**
 * END-PAUSE (Reviewer, #830 27 Dec 06:31, c591): before an admin's pause is saved, the member once more: initials, the name
 * as the list shows it, family, the dates and what it does. If they ticked something today or yesterday, that's the best
 * sign of a wrong name, so it says so (counts only). "Choose someone else" goes back with the dates and reason kept.
 */
export function ConfirmPauseSheet({ name, label, details, similar, already, gender, start, end, feeDate, ticks, busy, error, onPause, onChooseAgain }: {
  name: string | null;
  /** The name as the list shows it: first name · family (· email when two are alike). */
  label: string;
  /** Under the name: Admin if they are one, and what tells them apart (email for the owner, or when they joined). */
  details: string;
  /** c605: other members whose names are one or two letters away, and how they differ; null when none. */
  similar: string | null;
  /**
   * A pause they already have on those days: "covered" (all actions on every chosen day: nothing to add), "refused" (the
   * app won't add an overlapping one), or "replaces" (a pause of some actions, which this one replaces on the shared days).
   */
  already: { kind: 'covered' | 'refused' | 'replaces'; dates: string } | null;
  gender: Gender; start: string; end: string;
  /** Their next fee date, if they pay one now and this pause moves it (by its days); null when it doesn't. */
  feeDate: string | null;
  /** How many actions they ticked today and yesterday; null until it's known. */
  ticks: MemberTicks | null;
  busy: boolean; error: string | null;
  onPause: () => void; onChooseAgain: () => void;
}) {
  const p = pronouns(gender ?? null);
  const days = pauseLength(start, end);
  const shown = name ?? 'this member';
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) foot.current?.querySelector('button')?.focus(); }, [error]);
  const ticked = ticks && (ticks.today > 0 ? `${actionsWord(ticks.today)} today` : ticks.yesterday > 0 ? `${actionsWord(ticks.yesterday)} yesterday` : null);
  return (
    <Sheet title={`Pause ${shown}?`} onClose={onChooseAgain} closeLabel="Choose someone else" closeRow>
      <div className={s.sheetPerson}>
        <span className={s.ini} aria-hidden="true">{initials(name)}</span>
        <div>
          <p className={s.sheetWho}>{label}</p>
          {details && <p className={s.sheetDetails}>{details}</p>}
        </div>
      </div>
      {similar && <p className={s.sheetWarn}>{similar}</p>}
      {ticked && <p className={s.sheetWarn} role="alert">{name ?? 'They'} ticked {ticked}. Are you sure this is the right person?</p>}
      <p className={s.sheetLine}>All {p.possessive} actions, {pauseDates(start, end)} ({daysWord(days)}). {prayersTooFor(p.possessive)}</p>
      {/* Nothing will be added when they're already paused, or the app won't add another: no fee or notice line then. */}
      {(!already || already.kind === 'replaces') && feeDate && (
        <p className={s.sheetLine}>{capital(p.possessive)} fee date moves {daysWord(days)} later, from {date(feeDate)} to {date(addDays(feeDate, days))}.</p>
      )}
      {(!already || already.kind === 'replaces') && <p className={s.sheetLine}>{capital(p.subject)}{p.subject === 'they' ? '’re' : '’s'} told at once.</p>}
      {already?.kind === 'covered' && <p className={s.sheetWarn}>{name ?? 'They'} {p.subject === 'they' ? 'are' : 'is'} already paused on all of these days.</p>}
      {already?.kind === 'refused' && (
        <p className={s.sheetWarn}>{name ?? 'They'} already {p.subject === 'they' ? 'have' : 'has'} a pause or a request on some of these days ({already.dates}), so the app can’t add another. End that one first, or choose other days.</p>
      )}
      {already?.kind === 'replaces' && (
        <p className={s.sheetWarn}>{name ?? 'They'} already {p.subject === 'they' ? 'have' : 'has'} a pause of some actions ({already.dates}). This one replaces it on the days they share.</p>
      )}
      <div ref={foot} className={`${s.pickFoot} ${s.sheetFoot}`}>
        {error && <p className={s.errors} role="alert">{error}</p>}
        {(!already || already.kind === 'replaces') && (
          <Button block disabled={busy} onClick={onPause}>{busy ? 'Pausing…' : `Yes, pause ${shown}`}</Button>
        )}
      </div>
    </Sheet>
  );
}

export const MIN_END_REASON = 10;

/**
 * END-PAUSE: an admin ends a member's pause, with a reason. Booked: it's cancelled, as if it never was. Running: "End it
 * from today" keeps today paused, and their actions count again from tomorrow; "It was a mistake: count the days too" also
 * closes each past day again from what they ticked, and a day that would come out missed stays paused. The sheet says
 * exactly what each way does, from the server's dry run (preview): how many days count, and the fee date.
 */
export function EndPauseSheet({ name, family, gender, start, end, allActions, preview, mistake, reason, busy, error, onMistake, onReason, onEnd, onClose }: {
  name: string | null; family: string | null; gender: Gender; start: string; end: string; allActions: boolean;
  /** The dry run; null while it loads. */
  preview: EndPreview | null;
  mistake: boolean; reason: string;
  busy: boolean; error: string | null;
  onMistake: (mistake: boolean) => void; onReason: (reason: string) => void; onEnd: () => void; onClose: () => void;
}) {
  const p = pronouns(gender ?? null);
  const reasonId = useId();
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) foot.current?.querySelector('button')?.focus(); }, [error]);
  const started = Boolean(preview && start <= preview.today);
  // On its last day only "a mistake" is left to do (from today changes nothing); a pause of some actions has no mistake way.
  const canEnd = Boolean(preview?.end);
  const canMistake = Boolean(preview?.mistake) && allActions;
  const byMistake = canMistake && (mistake || !canEnd);
  const way = byMistake ? preview!.mistake! : preview?.end ?? null;
  const tomorrow = preview ? day(addDays(preview.today, 1)) : '';
  const fee = preview?.fee_now && way?.fee_after && way.fee_after !== preview.fee_now
    ? `${capital(p.possessive)} fee date moves back from ${date(preview.fee_now)} to ${date(way.fee_after)}.` : null;
  const ready = Boolean(way) && reason.trim().length >= MIN_END_REASON && !overLong(reason) && !busy;
  return (
    <Sheet title={`${started ? 'End' : 'Cancel'} ${name ?? 'this member'}’s pause?`} onClose={onClose} closeLabel="Keep it" closeRow>
      <p className={s.sheetWho}>{who(name, family)}</p>
      <p className={s.sheetLine}>Paused {pauseDates(start, end)}, {allActions ? 'all actions' : 'some actions'}.</p>
      {!preview ? (
        <div aria-busy="true" style={{ minHeight: 88 }} />
      ) : !started ? (
        <p className={s.sheetLine}>It hasn’t started, so nothing was paused. Any leave days it gave back are booked again.</p>
      ) : (
        <>
          {canEnd && canMistake && (
            <div role="radiogroup" aria-label="How to end it" className={s.endChoices}>
              <label className={s.endChoice}>
                <input type="radio" name="end-way" checked={!mistake} onChange={() => onMistake(false)} />
                <span>End it from today</span>
              </label>
              <label className={s.endChoice}>
                <input type="radio" name="end-way" checked={mistake} onChange={() => onMistake(true)} />
                <span>It was a mistake: count the days too</span>
              </label>
            </div>
          )}
          {byMistake && way?.today_counts ? (
            <p className={s.sheetLine}>It was made today, so it’s cancelled as if it never was. Today counts as normal.</p>
          ) : byMistake && way ? (
            <>
              <p className={s.sheetLine}>{endCountWords(way.counted, way.kept)}</p>
              <p className={s.sheetLine}>Each past day is closed again from what {p.subject} ticked. A day that would be missed stays paused, so {p.subject} {p.subject === 'they' ? 'owe' : 'owes'} nothing for it.</p>
            </>
          ) : (
            <p className={s.sheetLine}>The days already paused stay paused, and {p.possessive} streak is safe.</p>
          )}
          {!(byMistake && way?.today_counts) && (
            <p className={s.sheetLine}>Today stays paused. {capital(p.possessive)} actions count again from tomorrow, {tomorrow}.</p>
          )}
        </>
      )}
      {fee && <p className={s.sheetLine}>{fee}</p>}
      <label className={s.label} htmlFor={reasonId}>Reason (at least {MIN_END_REASON} characters)</label>
      <LongText id={reasonId} className={s.textarea} value={reason} onChange={(e) => onReason(e.target.value)} />
      <p className={s.sheetLine}>Only admins see the reason. {capital(p.subject)}{p.subject === 'they' ? '’re' : '’s'} told at once.</p>
      <div ref={foot} className={s.pickFoot}>
        {error && <p className={s.errors} role="alert">{error}</p>}
        <Button block disabled={!ready} onClick={onEnd}>{busy ? (started ? 'Ending…' : 'Cancelling…') : started ? 'End the pause' : 'Cancel the pause'}</Button>
      </div>
    </Sheet>
  );
}
