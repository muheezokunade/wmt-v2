import { useEffect, useState, type ComponentType } from 'react';
import { Button } from '../components/ui/Button';
import { Waiting } from '../routes/auth/Waiting';

/** While a part's file is refused, it is asked for again this often (and as soon as the phone says it's back online). */
const AGAIN_MS = 10_000;

/** What a stand-in is told: whether the file has been refused, and what its "Try again" does. */
export type Late = { failed: boolean; again: () => Promise<void> };

/**
 * SAFARI-LATE (#27, 23 Dec): when a file that a part needs can't come, Safari remembers it and never asks for that file
 * again, line or no line, until the page is opened afresh. So "Try again" asks once more, and if that still fails while
 * WMT answers, opens the page afresh. Only on a tap: with a screen up, the app never reloads itself. It's lib/reload's
 * openAfresh, small enough for the first download.
 */
async function openAgain(): Promise<void> {
  if (!navigator.serviceWorker?.controller) {
    try {
      if (!(await fetch(`/?asked=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout?.(8000) })).ok) return;
    } catch {
      return; // No line: a reload would swap the app for the browser's own error page.
    }
  }
  window.location.reload();
}

export function Again({ again, block }: Pick<Late, 'again'> & { block?: boolean }) {
  const [trying, setTrying] = useState(false);
  return <Button block={block} disabled={trying} onClick={() => { setTrying(true); void again().finally(() => setTrying(false)); }}>{trying ? 'Trying…' : 'Try again'}</Button>;
}

/**
 * A part of a page whose file comes later (Today's size, #27). Unlike React.lazy, a file that can't be fetched never
 * takes the page down with "Something went wrong": `Instead` shows meanwhile (nothing, unless given), and the file is
 * asked for again when the line is back, every 10 seconds while the page is in view, and the next time the part opens.
 * `load` can be called early, so the file is already there when it's needed.
 */
export function quietLazy<P extends object>(get: () => Promise<ComponentType<P>>, Instead?: ComponentType<P & Late>) {
  let ready: ComponentType<P> | null = null;
  let asking: Promise<ComponentType<P>> | null = null;
  const load = () => (asking ??= get().then((part) => (ready = part), (error: unknown) => { asking = null; throw error; }));

  function Quiet(props: P) {
    const [Part, setPart] = useState<ComponentType<P> | null>(() => ready);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (Part) return undefined;
      let live = true;
      const ask = () => void load().then((part) => { if (live) setPart(() => part); }, () => { if (live) setFailed(true); });
      const now = () => { if (document.visibilityState === 'visible') ask(); };
      ask();
      const again = window.setInterval(now, AGAIN_MS);
      window.addEventListener('online', ask);
      return () => { live = false; window.clearInterval(again); window.removeEventListener('online', ask); };
    }, [Part]);
    if (Part) return <Part {...props} />;
    const again = () => load().then((part) => { setPart(() => part); }, openAgain);
    return Instead ? <Instead {...props} failed={failed} again={again} /> : null;
  }
  return Object.assign(Quiet, { load });
}

/** For a whole screen whose file can't come: what Reconnecting says, from the first download. Blank while it's asked for. */
export function NoLine({ failed, again }: Late) {
  if (!failed) return <Waiting />;
  return (
    <main id="main" style={{ minHeight: '100vh', padding: '64px 24px', background: 'var(--surface)', color: 'var(--ink)', textAlign: 'center' }}>
      <h1>Reconnecting…</h1>
      <p>WMT will open as soon as we can reach it.</p>
      <Again again={again} />
    </main>
  );
}
