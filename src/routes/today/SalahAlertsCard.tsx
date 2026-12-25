import { Link } from 'react-router-dom';
import { Button } from '../../components/ui';
import s from './SalahAlertsCard.module.css';

/**
 * SALAH-ALERTS (Muheez's decisions; Reviewer, #830 25 Dec 19:26): an alert at each salah, on from the start for everyone who
 * gets notifications. Words and pictures for Muheez first; this card shows only in previews (?salah) until he says yes.
 *  - `ask`: she has no city or location yet, so nothing can be sent. Asked once: "Get an alert at each salah?"
 *  - `on`: she has a place, so they are simply on. One line, on the first day only, and how to
 *    turn them off.
 */
export function SalahAlertsCard({ mode, place, onLocation, onOff }: {
  mode: 'ask' | 'on';
  /** Where the times are for, as Settings says it ("Lagos", "Near you"). */
  place?: string;
  onLocation: () => void;
  onOff: () => void;
}) {
  if (mode === 'on') {
    return (
      <p className={s.line} role="status">
        <span>Salah alerts are on: one at each prayer time, for {place}.</span>
        <button type="button" className={s.link} onClick={onOff}>Turn off</button>
      </p>
    );
  }
  return (
    <section className={s.card} aria-labelledby="salah-ask-h">
      <h2 id="salah-ask-h" className={s.title}>Get an alert at each salah?</h2>
      <p className={s.text}>One at each prayer time, with your phone&apos;s own sound. Tell us where you are so the times are right.</p>
      <div className={s.actions}>
        <Button onClick={onLocation}>Use my location</Button>
        <Link className={s.secondary} to="/you/settings">Type a city</Link>
      </div>
      <button type="button" className={s.no} onClick={onOff}>No thanks</button>
    </section>
  );
}
