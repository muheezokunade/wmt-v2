import { useEffect, useState, type ComponentType } from 'react';
import { Waiting } from '../routes/auth/Waiting';

/** While a part's file is refused, it is asked for again this often (and as soon as the phone says it's back online). */
const AGAIN_MS = 10_000;

/**
 * A part of a page whose file comes later (Today's size, #27). Unlike React.lazy, a file that can't be fetched never
 * takes the page down with "Something went wrong": `Instead` shows meanwhile (nothing, unless given), and the file is
 * asked for again when the line is back, every 10 seconds while the page is in view, and the next time the part opens.
 * `load` can be called early, so the file is already there when it's needed.
 */
export function quietLazy<P extends object>(get: () => Promise<ComponentType<P>>, Instead?: ComponentType<P & { failed: boolean }>) {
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
    return Instead ? <Instead {...props} failed={failed} /> : null;
  }
  return Object.assign(Quiet, { load });
}

/** For a whole screen whose file can't come: what Reconnecting says, from the first download. Blank while it's asked for. */
export function NoLine({ failed }: { failed: boolean }) {
  if (!failed) return <Waiting />;
  return (
    <main id="main" style={{ minHeight: '100vh', padding: '64px 24px', background: 'var(--surface)', color: 'var(--ink)', textAlign: 'center' }}>
      <h1>Reconnecting…</h1>
      <p>WMT will open as soon as we can reach it.</p>
    </main>
  );
}
