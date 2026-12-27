import { useId, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { FieldHelp } from '../../components/ui/WhatsThis';
import { Sheet } from '../../components/ui/Sheet';
import { EXCUSED_MAX_DAYS, backDateRange, endExcused, excusedMessage, shortDay, startExcused, type ExcusedState } from '../../lib/excused';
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
  const backId = useId();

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
          <div className={s.field}>
            <FieldHelp label={<label htmlFor={backId}>Back on</label>}
              help={`The day you expect to be back, from tomorrow to ${EXCUSED_MAX_DAYS} days ahead. Your excused days run from today and end by themselves on that day, or sooner if you end them. Only you see them: others see only your %.`} />
            <input id={backId} type="date" value={backOn} min={range.min} max={range.max} onChange={(e) => setBackOn(e.target.value)} />
          </div>
          {error && <p className={s.error} role="alert">{error}</p>}
          <Button block disabled={busy || !backOn} onClick={() => void run(() => startExcused(backOn))}>Start excused days</Button>
        </Sheet>
      )}
    </div>
  );
}
