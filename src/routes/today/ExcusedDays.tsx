import { useState } from 'react';
import { Button, Sheet } from '../../components/ui';
import { backDateRange, endExcused, excusedMessage, shortDay, startExcused, type ExcusedState } from '../../lib/excused';
import s from './ExcusedDays.module.css';

/**
 * EXCUSED-2: the row on a sister's Today. "Excused days · until Sat 27 Dec · End now" while it runs,
 * else "Start excused days", which asks when she expects to be back (7 days ahead by default, at most 15).
 */
export function ExcusedDays({ state, today, onChanged }: { state: ExcusedState; today: string; onChanged: () => void }) {
  const [asking, setAsking] = useState(false);
  const range = backDateRange(today);
  const [backOn, setBackOn] = useState(range.initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      setAsking(false);
      onChanged();
    } catch (e) {
      setError(excusedMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={state ? `${s.row} ${s.strip}` : s.row}>
      {state ? (
        <>
          <p className={s.text}>
            <span className={s.title}>Excused days</span>
            <span>Until {shortDay(state.ends_on)} · your streak is safe</span>
          </p>
          <Button variant="secondary" disabled={busy} onClick={() => void run(endExcused)}>End now</Button>
        </>
      ) : (
        <>
          <span className={s.text}>Not praying these days?</span>
          <Button variant="secondary" onClick={() => { setBackOn(range.initial); setError(null); setAsking(true); }}>Start excused days</Button>
        </>
      )}
      {error && !asking && <p className={s.error} role="alert">{error}</p>}
      {asking && (
        <Sheet title="When do you expect to be back?" closeLabel="Cancel" onClose={() => setAsking(false)}>
          <p className={s.help}>
            Until then the five prayers show as “Remember Allaah”, and the actions you marked “Skip on excused days” are set aside.
            It ends by itself on that day, or when you end it.
          </p>
          <label className={s.field}>
            <span>Back on</span>
            <input type="date" value={backOn} min={range.min} max={range.max} onChange={(e) => setBackOn(e.target.value)} />
          </label>
          {error && <p className={s.error} role="alert">{error}</p>}
          <Button block disabled={busy || !backOn} onClick={() => void run(() => startExcused(backOn))}>Start excused days</Button>
        </Sheet>
      )}
    </div>
  );
}
