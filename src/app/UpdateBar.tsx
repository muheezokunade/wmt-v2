import { useSyncExternalStore } from 'react';
import { putUpdateOff, subscribeUpdate, updateOffered } from './appUpdate';
import { useOffline } from './useOffline';
import s from './UpdateBar.module.css';

/**
 * BAR-OFF-WELCOME (#830 28 Dec): not while someone is signing in, joining or in the welcome steps. There, at 390 px, it sat on
 * the step's own button ("I agree…", "Read the full rulebook") and took the tap. The new version still comes at the next full
 * load, and the bar shows on the first screen after.
 */
export const BAR_HIDDEN_ON = /^\/(welcome|signin|join)(\/|$)/;
const noPathChanges = () => () => {};
const currentPath = () => window.location.pathname;

/** D-16: a new version is ready. The app never reloads itself in front of a member; one tap does (NO-SELF-RELOAD). */
export function UpdateBar({ subscribePath = noPathChanges }: { /** The router's subscribe, so the bar knows the screen. */ subscribePath?: (listener: () => void) => () => void }) {
  const offered = useSyncExternalStore(subscribeUpdate, updateOffered, () => false);
  const path = useSyncExternalStore(subscribePath, currentPath, () => '/');
  // M-01: with no signal, Refresh would only bring the browser's error page. The offline bar has the place until then.
  const offline = useOffline();
  if (!offered || offline || BAR_HIDDEN_ON.test(path)) return null;
  return (
    <div className={s.bar} role="status">
      <span className={s.text}>New version ready</span>
      <button type="button" className={s.later} onClick={putUpdateOff}>
        Later
      </button>
      <button type="button" className={s.button} onClick={() => window.location.reload()}>
        Refresh
      </button>
    </div>
  );
}
