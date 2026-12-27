import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button, FieldHelp, Sheet } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import {
  EXCUSED_MAX_DAYS, addDays, backDateRange, endExcused, excusedMessage, excusedOptionsKey, extendExcused, reopenExcused, shortDay,
  startExcused, useExcusedOptions, type ExcusedState,
} from '../../lib/excused';
import s from './ExcusedDays.module.css';

const CARRY_ON = 'wmt.excused-carry-on';
const carriedOn = (endsOn: string) => { try { return window.localStorage.getItem(CARRY_ON) === endsOn; } catch { return false; } };
const carryOn = (endsOn: string) => { try { window.localStorage.setItem(CARRY_ON, endsOn); } catch { /* the line comes back on reload */ } };
const earlier = (a: string, b: string) => (a < b ? a : b);

type Asking = null | { kind: 'start' } | { kind: 'extend'; endsOn: string; latest: string } | { kind: 'reopen'; latest: string };

/**
 * EXCUSED-2: the row on a sister's Today. "Excused days · until Sat 27 Dec · End now" while it runs,
 * else "Start excused days", which asks when she expects to be back (7 days ahead by default, at most 15).
 * LONGER-EXCUSED (Reviewer, #830 27 Dec c665): a longer choice when Muheez has set its most days (never a number that
 * isn't set); Extend while they run; on the last day "Your excused days end tomorrow. Extend them or carry on."; and,
 * once, putting the end back when they ran out and she hadn't finished. Only she sees any of it.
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
    : asking.kind === 'extend' ? { min: addDays(asking.endsOn, 1), max: asking.latest }
    : { min: range.min, max: asking.latest };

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
  const canExtend = Boolean(state && current && current.latest > state.ends_on);
  const lastDay = Boolean(state && state.ends_on === addDays(today, 1) && !carriedOn(state.ends_on));
  const extend = () => {
    if (state && current) ask({ kind: 'extend', endsOn: state.ends_on, latest: current.latest }, earlier(addDays(state.ends_on, 7), current.latest));
  };
  const reopen = !state ? options?.reopen ?? null : null;

  return (
    <>
      {reopen && (
        <div className={`${s.row} ${s.strip}`}>
          <p className={s.text}>
            <span className={s.title}>Excused days</span>
            <span>They ended on {shortDay(reopen.ended_on)}. Not finished?</span>
          </p>
          <Button variant="secondary" onClick={() => ask({ kind: 'reopen', latest: reopen.latest }, earlier(addDays(today, 7), reopen.latest))}>Put them back</Button>
        </div>
      )}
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
            asking.kind === 'extend' ? extendExcused(backOn) : asking.kind === 'reopen' ? reopenExcused(backOn) : long ? startExcused(backOn, true) : startExcused(backOn))}>
            {asking.kind === 'extend' ? 'Extend' : asking.kind === 'reopen' ? 'Put them back' : 'Start excused days'}
          </Button>
        </Sheet>
      )}
    </>
  );
}
