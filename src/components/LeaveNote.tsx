import { useCallback, useEffect, useRef } from 'react';
import { useBlocker } from 'react-router-dom';
import { Button, Sheet } from './ui';

/**
 * FIVE-MINUTES: a voice note isn't kept on the phone, so going to another page with one in hand asks first. Leaving means
 * it's gone, even half sent. (A closed tab asks in the browser's own words;
 * iPhones don't.)
 */
export function LeaveNote({ when, held = false, busy = false, onLeave, children }: {
  when: boolean;
  /** Waiting in memory only (a full phone): another page is safe, closing the app isn't. */
  held?: boolean;
  /** It's being saved this moment: too late to leave without it, and too soon to say it's safe. */
  busy?: boolean;
  /** At the tap, not when the page closes: the next page can take a moment, and a send could land in it. */
  onLeave: () => void;
  children: string;
}) {
  const blocker = useBlocker(({ currentLocation: a, nextLocation: b }) => when && (a.pathname !== b.pathname || a.search !== b.search));
  // Once for each question: the tap and the effect below can both ask to go on, and the router throws the second time.
  const gone = useRef(false);
  useEffect(() => { if (blocker.state === 'unblocked') gone.current = false; }, [blocker.state]);
  const goOn = useCallback(() => {
    if (blocker.state !== 'blocked' || gone.current) return;
    gone.current = true;
    blocker.proceed();
  }, [blocker]);
  useEffect(() => {
    if (!when && !held) return undefined;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [when, held]);
  // It was sent while they were being asked: nothing to lose, so they go where they were going.
  useEffect(() => { if (!when) goOn(); }, [when, goOn]);
  if (!when || blocker.state !== 'blocked') return null;
  return (
    <Sheet title="Leave without your voice note?" onClose={() => blocker.reset()} closeLabel="Stay here"
      instead={<Button variant="secondary" block disabled={busy} onClick={() => { onLeave(); goOn(); }}>Leave without it</Button>}>
      <p>{children}</p>
    </Sheet>
  );
}
