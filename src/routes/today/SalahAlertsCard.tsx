import { Link } from 'react-router-dom';
import { Button } from '../../components/ui';
import s from './SalahAlertsCard.module.css';

import type { PushNow } from '../../lib/salahAlertsCard';

/**
 * SALAH-ALERTS (Muheez's decisions; Reviewer, #830 25 Dec 19:26 and 20:26): an alert at each salah, on from the start for
 * everyone who gets notifications. Muheez has seen the pictures (Reviewer, 26 Dec 15:06); it shows once the salah_alerts flag
 * is on. Nobody is told alerts are on unless they can really come:
 *  - a place and notifications on: simply on. One line, on the first day only, and how to turn them off;
 *  - no place: "Get an alert at each Salah?", and Use my location leads on to the phone's own question about notifications;
 *  - a place but notifications off on this phone: the same question, with "Turn on notifications";
 *  - notifications refused before: where to allow them, as the phone can't ask again.
 */
export function SalahAlertsCard({ place, push, busy = false, note, onLocation, onNotifications, onOff }: {
  /** Where the times are for ("Lagos", "near you"), or null with no city or location yet. */
  place: string | null;
  push: PushNow;
  /** While Use my location or Turn on notifications is working. */
  busy?: boolean;
  /** What went wrong, if anything (said under the buttons). */
  note?: string | null;
  onLocation: () => void;
  onNotifications: () => void;
  onOff: () => void;
}) {
  if (place && push === 'on') {
    return (
      <p className={s.line} role="status">
        <span>Salah alerts are on: one at each prayer time, for {place}.</span>
        <button type="button" className={s.link} onClick={onOff}>Turn off</button>
      </p>
    );
  }
  const blocked = push === 'blocked';
  return (
    <section className={s.card} aria-labelledby="salah-ask-h">
      <h2 id="salah-ask-h" className={s.title}>Get an alert at each Salah?</h2>
      <p className={s.text}>
        {place
          ? `One at each prayer time, for ${place}, with your phone's own sound.`
          : "One at each prayer time, with your phone's own sound. Tell us where you are so the times are right."}
      </p>
      {blocked && (
        <p className={s.text}>Notifications are blocked for WMT on this phone. Allow them in your phone&apos;s settings for WMT, then come back.</p>
      )}
      <div className={s.actions}>
        {!place && <Button onClick={onLocation} disabled={busy}>Use my location</Button>}
        {!place && <Link className={s.secondary} to="/you/settings">Type a city</Link>}
        {place && !blocked && <Button onClick={onNotifications} disabled={busy}>Turn on notifications</Button>}
      </div>
      {!place && push === 'off' && <p className={s.small}>Then your phone asks if WMT may send notifications. Say Allow, or no alert can come.</p>}
      {note && <p className={s.small} role="alert">{note}</p>}
      <button type="button" className={s.no} onClick={onOff}>No thanks</button>
    </section>
  );
}
