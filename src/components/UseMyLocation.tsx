import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from './ui';
import { LOCATE_MESSAGE, LocateError, prayerLocationKey, shareMyLocation } from '../lib/prayerLocation';
import s from './UseMyLocation.module.css';

/**
 * SALAH-LOC (Muheez, 18 Dec): "Use my location" for prayer times, in Settings and as Today's gentle prompt. The phone
 * is asked only when this is tapped. If it can't be used (refused, no GPS, too slow, offline) she's told why and
 * nothing changes: her city and the last times still work.
 */
export function UseMyLocation({ userId, method, day, variant = 'secondary', onDone }: {
  userId: string; method: number; day: string; variant?: 'primary' | 'secondary'; onDone?: () => void;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setProblem(null);
    try {
      await shareMyLocation(userId, method, day);
      await queryClient.invalidateQueries({ queryKey: prayerLocationKey(userId) });
      onDone?.();
    } catch (error) {
      setProblem(error instanceof LocateError ? LOCATE_MESSAGE[error.reason] : "We couldn't save your location. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={s.wrap}>
      <Button variant={variant} disabled={busy} onClick={() => void go()}>
        <svg className={s.pin} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" />
        </svg>
        {busy ? 'Finding you…' : 'Use my location'}
      </Button>
      <p className={s.privacy}>Your location is used only to work out prayer times. We keep it rounded to about 1 km.</p>
      {problem && <p className={s.problem} role="alert">{problem}</p>}
    </div>
  );
}
