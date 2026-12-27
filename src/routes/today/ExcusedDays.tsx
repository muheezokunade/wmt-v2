import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button, FieldHelp, Sheet, TextButton } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import {
  EXCUSED_MAX_DAYS, addDays, backDateRange, declineReopenExcused, endExcused, excusedMessage, excusedOptionsKey, extendExcused, reopenExcused, shortDay,
  startExcused, useExcusedOptions, type ExcusedState,
} from '../../lib/excused';
import s from './ExcusedDays.module.css';

const CARRY_ON = 'wmt.excused-carry-on';
const carriedOn = (endsOn: string) => { try { return window.localStorage.getItem(CARRY_ON) === endsOn; } catch { return false; } };
const carryOn = (endsOn: string) => { try { window.localStorage.setItem(CARRY_ON, endsOn); } catch { /* the line comes back on reload */ } };
const earlier = (a: string, b: string) => (a < b ? a : b);

type Asking = null | { kind: 'start' } | { kind: 'extend'; endsOn: string; latest: string; startsOn: string; short: boolean } | { kind: 'reopen'; latest: string; startsOn: string | null; short: boolean };

/**
 * EXCUSED-2: the row on a sister's Today. "Excused days · until Sat 27 Dec · End now" while it runs,
 * else "Start excused days", which asks when she expects to be back (7 days ahead by default, at most 15).
 * LONGER-EXCUSED (Reviewer, #830 27 Dec c665): a longer choice when Muheez has set its most days (never a number that
 * isn't set); Extend while they run; on the last day "Your excused days end tomorrow. Extend them or carry on."; and,
 * once, putting the end back when they ran out and she hadn't finished. Only she sees any of it.
 * Reviewer 18:51: Extend offers the longer choice too, counted from the day they started; and "put back" is one box with
 * one button, in place of "Not praying these days?", with "They've finished" as the quiet second choice that closes it.
 */
export function ExcusedDays({ state, today, onChanged }: { state: ExcusedState; today: string; onChanged: () => void }) {
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const queryClient = useQueryClient();
  const options = useExcusedOptions(userId).data ?? null;
  const [asking, setAsking] = useState<Asking>(null);
  const range = backDateRange(today);
  const [backOn, setBackOn] = useState(range.initial);
  const [long, setLong] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, setCarried] = useState(0);
  const backId = useId();
  const longest = options?.longest ?? null;

  // The calendar's bounds for what's being asked.
  const bounds = !asking ? null
    : asking.kind === 'start' ? { min: range.min, max: long && longest ? addDays(today, longest) : range.max }
    : asking.kind === 'extend' ? { min: addDays(asking.endsOn, 1), max: long && longest ? addDays(asking.startsOn, longest) : asking.latest }
    : { min: range.min, max: long && longest && asking.startsOn ? addDays(asking.startsOn, longest) : asking.latest };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      setAsking(null);
      void queryClient.invalidateQueries({ queryKey: excusedOptionsKey(userId) });
      onChanged();
    } catch (e) {
      setError(excusedMessage(e, bounds?.max));
    } finally {
      setBusy(false);
    }
  };
  const ask = (next: Asking, initial: string) => { setBackOn(initial); setLong(false); setError(null); setAsking(next); };

  const current = state && options?.current ? options.current : null;
  // From the short choice the longer one can still be taken, so Extend shows even at 15 days.
  const longerToo = Boolean(current && !current.long && longest);
  const canExtend = Boolean(state && current && (current.latest > state.ends_on || longerToo));
  const lastDay = Boolean(state && state.ends_on === addDays(today, 1) && !carriedOn(state.ends_on));
  const extend = () => {
    if (!state || !current) return;
    const next = current.latest > state.ends_on ? earlier(addDays(state.ends_on, 7), current.latest) : '';
    ask({ kind: 'extend', endsOn: state.ends_on, latest: current.latest, startsOn: current.starts_on, short: longerToo }, next);
    // The 15 days are used up: the longer choice is the only way on, so it's chosen, to its last day.
    if (!next && longest) { setLong(true); setBackOn(addDays(current.starts_on, longest)); }
  };
  const reopen = !state ? options?.reopen ?? null : null;
  // Reviewer 19:58: putting back offers the longer choice too; when the 15 days have already run out, it's the only way.
  const putBack = () => {
    if (!reopen) return;
    const longerToo = Boolean(longest && reopen.starts_on && !reopen.long);
    const shortRoom = reopen.latest > today;
    ask({ kind: 'reopen', latest: reopen.latest, startsOn: reopen.starts_on ?? null, short: longerToo }, shortRoom ? earlier(addDays(today, 7), reopen.latest) : '');
    if (!shortRoom && longest && reopen.starts_on) { setLong(true); setBackOn(earlier(addDays(today, 7), addDays(reopen.starts_on, longest))); }
  };

  return (
    <>
      {reopen ? (
        <div className={`${s.row} ${s.strip} ${s.putBack}`}>
          <p className={s.text}>
            <span className={s.title}>Excused days</span>
            <span>They ended on {shortDay(reopen.ended_on)}. Not finished?</span>
          </p>
          <Button variant="secondary" disabled={busy} onClick={putBack}>Put them back</Button>
          <TextButton className={s.quiet} disabled={busy} onClick={() => void run(declineReopenExcused)}>They’ve finished</TextButton>
          {error && !asking && <p className={s.error} role="alert">{error}</p>}
        </div>
      ) : (
      <div className={state ? `${s.row} ${s.strip}` : s.row}>
        {state && lastDay ? (
          <>
            <p className={s.text}>
              <span className={s.title}>Excused days</span>
              <span>Your excused days end tomorrow. Extend them or carry on.</span>
            </p>
            <span className={s.actions}>
              {canExtend && <Button variant="secondary" disabled={busy} onClick={extend}>Extend</Button>}
              <Button variant="secondary" onClick={() => { carryOn(state.ends_on); setCarried((n) => n + 1); }}>Carry on</Button>
            </span>
          </>
        ) : state ? (
          <>
            <p className={s.text}>
              <span className={s.title}>Excused days</span>
              <span>Until {shortDay(state.ends_on)} · your streak is safe</span>
            </p>
            <span className={s.actions}>
              {canExtend && <Button variant="secondary" disabled={busy} onClick={extend}>Extend</Button>}
              <Button variant="secondary" disabled={busy} onClick={() => void run(endExcused)}>End now</Button>
            </span>
          </>
        ) : (
          <>
            <span className={s.text}>Not praying these days?</span>
            <Button variant="secondary" onClick={() => ask({ kind: 'start' }, range.initial)}>Start excused days</Button>
          </>
        )}
        {error && !asking && <p className={s.error} role="alert">{error}</p>}
      </div>
      )}
      {asking && bounds && (
        <Sheet title={asking.kind === 'extend' ? 'Until when?' : 'When do you expect to be back?'} closeLabel="Cancel" onClose={() => setAsking(null)}>
          {asking.kind === 'start' && (
            <p className={s.help}>
              Until then the five prayers show as “Remember Allaah”, and the actions you marked “Skip on excused days” are set aside.
              It ends by itself on that day, or when you end it.
            </p>
          )}
          {asking.kind === 'extend' && <p className={s.help}>Your excused days carry on, without a break, until the day you choose.</p>}
          {asking.kind === 'reopen' && (
            <p className={s.help}>The days since they ended become excused days too, and close again. You can do this once.</p>
          )}
          {asking.kind === 'extend' && asking.short && longest !== null && (
            <fieldset className={s.choice}>
              <legend className={s.legend}>How long</legend>
              <label className={s.option}>
                <input type="radio" name={`${backId}-long`} checked={!long} disabled={asking.latest <= asking.endsOn}
                  onChange={() => { setLong(false); setBackOn(earlier(addDays(asking.endsOn, 7), asking.latest)); }} />
                <span>Up to {EXCUSED_MAX_DAYS} days{asking.latest <= asking.endsOn ? ' (reached)' : ''}</span>
              </label>
              <label className={s.option}>
                <input type="radio" name={`${backId}-long`} checked={long} onChange={() => { setLong(true); setBackOn(addDays(asking.startsOn, longest)); }} />
                <span>After giving birth, up to {longest} days from {shortDay(asking.startsOn)}</span>
              </label>
            </fieldset>
          )}
          {asking.kind === 'reopen' && asking.short && asking.startsOn && longest !== null && (
            <fieldset className={s.choice}>
              <legend className={s.legend}>How long</legend>
              <label className={s.option}>
                <input type="radio" name={`${backId}-long`} checked={!long} disabled={asking.latest <= today}
                  onChange={() => { setLong(false); setBackOn(earlier(addDays(today, 7), asking.latest)); }} />
                <span>Up to {EXCUSED_MAX_DAYS} days{asking.latest <= today ? ' (reached)' : ''}</span>
              </label>
              <label className={s.option}>
                <input type="radio" name={`${backId}-long`} checked={long}
                  onChange={() => { setLong(true); setBackOn(earlier(addDays(today, 7), addDays(asking.startsOn!, longest))); }} />
                <span>After giving birth, up to {longest} days from {shortDay(asking.startsOn)}</span>
              </label>
            </fieldset>
          )}
          {asking.kind === 'start' && longest !== null && (
            <fieldset className={s.choice}>
              <legend className={s.legend}>How long</legend>
              <label className={s.option}>
                <input type="radio" name={`${backId}-long`} checked={!long} onChange={() => { setLong(false); setBackOn(range.initial); }} />
                <span>Up to {EXCUSED_MAX_DAYS} days</span>
              </label>
              <label className={s.option}>
                <input type="radio" name={`${backId}-long`} checked={long} onChange={() => { setLong(true); setBackOn(addDays(today, longest)); }} />
                <span>After giving birth, up to {longest} days</span>
              </label>
            </fieldset>
          )}
          <div className={s.field}>
            <FieldHelp label={<label htmlFor={backId}>Back on</label>}
              help={asking.kind === 'start'
                ? `The day you expect to be back, from tomorrow to ${long && longest ? longest : EXCUSED_MAX_DAYS} days ahead. Your excused days run from today and end by themselves on that day, or sooner if you end them. Only you see them: others see only your %.`
                : `Up to ${shortDay(bounds.max)}. Only you see your excused days: others see only your %.`} />
            <input id={backId} type="date" value={backOn} min={bounds.min} max={bounds.max} onChange={(e) => setBackOn(e.target.value)} />
          </div>
          {error && <p className={s.error} role="alert">{error}</p>}
          <Button block disabled={busy || !backOn} onClick={() => void run(() =>
            asking.kind === 'extend' ? (long ? extendExcused(backOn, true) : extendExcused(backOn)) : asking.kind === 'reopen' ? (long ? reopenExcused(backOn, true) : reopenExcused(backOn)) : long ? startExcused(backOn, true) : startExcused(backOn))}>
            {asking.kind === 'extend' ? 'Extend' : asking.kind === 'reopen' ? 'Put them back' : 'Start excused days'}
          </Button>
        </Sheet>
      )}
    </>
  );
}
