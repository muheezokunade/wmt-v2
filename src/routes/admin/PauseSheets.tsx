import { useEffect, useRef } from 'react';
import { Button, Sheet } from '../../components/ui';
import { addDays, pauseDates, pauseLength } from '../../lib/pauseRequests';
import { capital, pronouns } from '../../lib/pronouns';
import { familyName } from '../../lib/families';
import s from './Admin.module.css';

type Gender = 'brother' | 'sister' | null | undefined;

const day = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
const date = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
const who = (name: string | null, family: string | null) => `${name ?? 'A member'} · ${family ? familyName(family) : 'no family'}`;

/**
 * END-PAUSE (Reviewer, #830 26 Dec 23:21): before an admin's pause is saved, the member's name, family and dates once more,
 * so the wrong person picked in the list is seen before anything changes.
 */
export function ConfirmPauseSheet({ name, family, gender, start, end, feeDate, busy, error, onPause, onClose }: {
  name: string | null; family: string | null; gender: Gender; start: string; end: string;
  /** Their next fee date, if they pay one now; it moves by the pause's days. */
  feeDate: string | null;
  busy: boolean; error: string | null;
  onPause: () => void; onClose: () => void;
}) {
  const p = pronouns(gender ?? null);
  const days = pauseLength(start, end);
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) foot.current?.querySelector('button')?.focus(); }, [error]);
  return (
    <Sheet title={`Pause ${name ?? 'this member'}?`} onClose={onClose} closeLabel="Go back" closeRow>
      <p className={s.sheetWho}>{who(name, family)}</p>
      <p className={s.sheetLine}>All {p.possessive} actions, {pauseDates(start, end)} ({days === 1 ? '1 day' : `${days} days`}).</p>
      {feeDate && <p className={s.sheetLine}>{capital(p.possessive)} fee date moves {days === 1 ? '1 day' : `${days} days`} later, from {date(feeDate)} to {date(addDays(feeDate, days))}.</p>}
      <p className={s.sheetLine}>{capital(p.subject)}{p.subject === 'they' ? '’re' : '’s'} told at once.</p>
      <div ref={foot} className={s.pickFoot}>
        {error && <p className={s.errors} role="alert">{error}</p>}
        <Button block disabled={busy} onClick={onPause}>{busy ? 'Pausing…' : `Pause ${name ?? 'them'}`}</Button>
      </div>
    </Sheet>
  );
}

/** What the server says about ending one: the member's today, and their fee date now and after (null with no fee). */
export type Ending = { today: string; fee_now: string | null; fee_after: string | null };

/**
 * END-PAUSE: an admin ends a member's pause. Before it starts, it's cancelled as if it never was. Once it has started,
 * today stays paused and their actions count again from tomorrow, their tomorrow: the day began with no reminders, and
 * it can't turn into a missed day that nobody warned them about. Days already paused stay paused. Their fee date moves
 * back by the days they won't use, and they're told.
 */
export function EndPauseSheet({ name, family, gender, start, end, allActions, ending, busy, error, onEnd, onClose }: {
  name: string | null; family: string | null; gender: Gender; start: string; end: string; allActions: boolean; ending: Ending;
  busy: boolean; error: string | null; onEnd: () => void; onClose: () => void;
}) {
  const p = pronouns(gender ?? null);
  const started = start <= ending.today;
  const unused = started ? pauseLength(addDays(ending.today, 1), end) : pauseLength(start, end);
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) foot.current?.querySelector('button')?.focus(); }, [error]);
  const fee = ending.fee_now && ending.fee_after && ending.fee_now !== ending.fee_after
    ? `${capital(p.possessive)} fee date moves back ${unused === 1 ? '1 day' : `${unused} days`}, from ${date(ending.fee_now)} to ${date(ending.fee_after)}.`
    : null;
  return (
    <Sheet title={`${started ? 'End' : 'Cancel'} ${name ?? 'this member'}’s pause?`} onClose={onClose} closeLabel="Keep it" closeRow>
      <p className={s.sheetWho}>{who(name, family)}</p>
      <p className={s.sheetLine}>Paused {pauseDates(start, end)}, {allActions ? 'all actions' : 'some actions'}.</p>
      {started ? (
        <>
          <p className={s.sheetLine}>Today stays paused. {capital(p.possessive)} actions count again from tomorrow, {day(addDays(ending.today, 1))}.</p>
          <p className={s.sheetLine}>The days already paused stay paused, and {p.possessive} streak is safe.</p>
        </>
      ) : (
        <p className={s.sheetLine}>It hasn’t started, so nothing was paused. Any leave days it gave back are booked again.</p>
      )}
      {fee && <p className={s.sheetLine}>{fee}</p>}
      <p className={s.sheetLine}>{capital(p.subject)}{p.subject === 'they' ? '’re' : '’s'} told at once.</p>
      <div ref={foot} className={s.pickFoot}>
        {error && <p className={s.errors} role="alert">{error}</p>}
        <Button block disabled={busy} onClick={onEnd}>{busy ? (started ? 'Ending…' : 'Cancelling…') : started ? 'End the pause' : 'Cancel the pause'}</Button>
      </div>
    </Sheet>
  );
}
