import s from './OfflineBar.module.css';
import { useOffline } from './useOffline';

/**
 * M-01 (UX audit): says that the phone is offline and what happens to ticks. It sits on the tab bar, not under the
 * header, so nothing on the screen moves when a connection comes and goes.
 */
export function OfflineBar({ on = 'phone' }: { on?: 'phone' | 'device' }) {
  const offline = useOffline();
  // The empty box stays in the page: a screen reader announces what appears in it, not a box that appears.
  return (
    <div aria-live="polite">
      {offline && <p className={s.bar}>You&apos;re offline. Ticks are saved on this {on} and sent when you&apos;re back.</p>}
    </div>
  );
}
