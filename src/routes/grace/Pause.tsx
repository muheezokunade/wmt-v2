import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { bookPause, cancelPause, graceKey, graceMessage, useGrace } from '../../lib/grace';
import s from './Grace.module.css';

const shortDay = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

/**
 * Pause (D-06, DEC-24): once in 6 months, 7 to 30 days, booked a day ahead, only when nothing is
 * overdue. While paused nothing counts and no XP or coins are earned; the streak is frozen and
 * the family seat is held.
 */
export function Component() {
  const space = useSpace();
  const auth = useAuth();
  const queryClient = useQueryClient();
  const grace = useGrace(space.id, auth.user?.id ?? null);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const [start, setStart] = useState(tomorrow);
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pause = grace.data?.pause ?? null;

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: graceKey(space.id) });
      setNotice(done);
    } catch (err) {
      setError(graceMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SubHeader title="Pause" subline="For a long break" backTo="/you/grace" />
      <div className={s.body}>
        <p className={s.help}>
          Once in 6 months you can pause for 7 to 30 days, booked at least a day ahead and only when nothing is overdue. While you&apos;re paused
          nothing counts and you earn no XP or coins; your streak is frozen and your place in your family is kept.
        </p>
        {pause ? (
          <>
            <p className={s.notice}>
              Paused from {shortDay(pause.start_day)} to {shortDay(pause.end_day)}.
            </p>
            <div style={{ marginTop: 16 }}>
              <Button variant="secondary" block disabled={busy} onClick={() => void run(() => cancelPause(space.id), 'Pause cancelled.')}>
                Cancel the pause
              </Button>
            </div>
          </>
        ) : (
          <>
            <label className={s.h2} htmlFor="pause-start" style={{ display: 'block' }}>
              Starts
            </label>
            <input id="pause-start" type="date" className={s.input} min={tomorrow} value={start} onChange={(e) => setStart(e.target.value)} />
            <label className={s.h2} htmlFor="pause-days" style={{ display: 'block' }}>
              For
            </label>
            <select id="pause-days" className={s.input} value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {Array.from({ length: 24 }, (_, i) => i + 7).map((n) => (
                <option key={n} value={n}>
                  {n} days
                </option>
              ))}
            </select>
            <div style={{ marginTop: 24 }}>
              <Button block disabled={busy || !start} onClick={() => void run(() => bookPause(space.id, start, days), 'Pause booked.')}>
                Pause
              </Button>
            </div>
          </>
        )}
        {notice && (
          <p className={s.notice} role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </>
  );
}
