import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { SalahAlertsCard } from './SalahAlertsCard';
import { pushState, turnOnPush, type PushState } from '../../lib/push';
import { LOCATE_MESSAGE, LocateError, prayerLocationKey, shareMyLocation } from '../../lib/prayerLocation';
import { SALAH_TOPIC, useSalahAlertsFlag } from '../../lib/salahAlerts';
import { firstDayLine, pushNow } from '../../lib/salahAlertsCard';
import { useSetTopic, useTopicsOff } from '../../lib/notificationTopics';

/**
 * SALAH-ALERTS on Today, once the flag is on (Today loads this only then). Nothing shows for someone who has turned them
 * off, or whose phone can't take notifications at all ("unsupported", or not set up yet): the card never promises an
 * alert that can't come. "No thanks" turns salah alerts off, so the card doesn't come back.
 */
/**
 * Today renders this wherever the card could be. The flag is asked here, so Today itself carries none of it (Today had
 * 0.1 KB left, 27 Dec). In previews, ?salah=on, off or blocked draws it for that phone, whatever the flag.
 */
export default function SalahAlertsToday({ spaceId, builtin, lost = false, ...rest }: {
  /** Null until Today has painted. */
  spaceId: string | null;
  /** Whether today has a built-in prayer action: only then. */
  builtin: boolean;
  /** PLACE-NOT-FOUND: no times can be found for their city, so no card: Today's own line says what to do. */
  lost?: boolean;
  userId: string;
  place: string | null;
  method: number;
  day: string;
}) {
  const param = window.location.pathname.startsWith('/dev/') ? new URLSearchParams(window.location.search).get('salah') : null;
  const test: PushState | undefined = param === 'on' || param === 'off' || param === 'blocked' ? param : undefined;
  const flag = useSalahAlertsFlag(test ? null : spaceId);
  if (lost || (!test && !(flag.data && builtin))) return null;
  return <SalahAlertsBody {...rest} test={test} />;
}

function SalahAlertsBody({ userId, place, method, day, test }: {
  userId: string;
  /** "Lagos", "near you", or null with no place yet. */
  place: string | null;
  method: number;
  day: string;
  /** Pictures and tests: this phone's notifications, without asking the browser. */
  test?: PushState;
}) {
  const queryClient = useQueryClient();
  const topicsOff = useTopicsOff(userId);
  const setTopic = useSetTopic(userId);
  const [push, setPush] = useState<PushState | null>(test ?? null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const lineToday = useRef<boolean | null>(null);
  useEffect(() => {
    if (test) return;
    void pushState().then(setPush).catch(() => setPush('unsupported'));
  }, [test]);

  const turnedOff = test ? new Set<string>() : topicsOff.data;
  if (!turnedOff || turnedOff.has(SALAH_TOPIC) || push === null) return null;
  const now = pushNow(push);
  if (now === 'other') return null;
  if (place && now === 'on') {
    lineToday.current ??= firstDayLine(day);
    if (!lineToday.current) return null;
  }

  const notifications = async () => {
    setNote(null);
    try {
      const next = await turnOnPush();
      setPush(next);
    } catch {
      setNote("We couldn't turn notifications on. Please try again.");
    }
  };
  const location = async () => {
    setBusy(true);
    setNote(null);
    try {
      await shareMyLocation(userId, method, day);
      await queryClient.invalidateQueries({ queryKey: prayerLocationKey(userId) });
      // Then the phone's own question about notifications, or no alert can come (Reviewer, 25 Dec 20:26).
      if (now === 'off') await notifications();
    } catch (error) {
      setNote(error instanceof LocateError ? LOCATE_MESSAGE[error.reason] : "We couldn't save your location. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  const off = () => setTopic.mutate({ topic: SALAH_TOPIC, on: false }, { onError: () => setNote("We couldn't save that. Please try again.") });

  return (
    <SalahAlertsCard place={place} push={now} busy={busy || setTopic.isPending} note={note}
      onLocation={() => void location()}
      onNotifications={() => { setBusy(true); void notifications().finally(() => setBusy(false)); }}
      onOff={off} />
  );
}
