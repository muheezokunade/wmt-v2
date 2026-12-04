import { useSyncExternalStore } from 'react';
import { subscribeUpdate, updateReady } from './appUpdate';
import s from './UpdateBar.module.css';

/** D-16: a new version arrived while the member was typing or recording. One tap reloads. */
export function UpdateBar() {
  const ready = useSyncExternalStore(subscribeUpdate, updateReady, () => false);
  if (!ready) return null;
  return (
    <div className={s.bar} role="status">
      <span className={s.text}>New version ready</span>
      <button type="button" className={s.button} onClick={() => window.location.reload()}>
        Refresh
      </button>
    </div>
  );
}
