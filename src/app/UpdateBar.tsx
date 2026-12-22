import { useSyncExternalStore } from 'react';
import { putUpdateOff, subscribeUpdate, updateOffered } from './appUpdate';
import { useOffline } from './useOffline';
import s from './UpdateBar.module.css';

/** D-16: a new version is ready. The app never reloads itself in front of a member; one tap does (NO-SELF-RELOAD). */
export function UpdateBar() {
  const offered = useSyncExternalStore(subscribeUpdate, updateOffered, () => false);
  // M-01: with no signal, Refresh would only bring the browser's error page. The offline bar has the place until then.
  const offline = useOffline();
  if (!offered || offline) return null;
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
