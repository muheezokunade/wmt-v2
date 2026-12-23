import type { Pillar } from './Chip';
import s from './Controls.module.css';

import { RING_CIRCUMFERENCE, RING_RADIUS as R } from './constants';

type GoalRingProps = {
  percent: number; pillar: Pillar; label: string;
  /** N-31: where a result is shown (Month review), the ring takes its colour: green for hit, red for missed. */
  tone?: 'hit' | 'missed';
};

/** 52px ring in the pillar colour with the percentage inside (07 A3). */
export function GoalRing({ percent, pillar, label, tone }: GoalRingProps) {
  const pct = Math.max(0, Math.min(100, Math.round(percent)));
  const dash = (RING_CIRCUMFERENCE * pct) / 100;
  return (
    <span data-tone={tone} className={`${s.ring} ${tone ? (tone === 'hit' ? s.toneHit : s.toneMissed) : s[pillar]}`} role="img" aria-label={`${label}: ${pct}%`}>
      <svg width="52" height="52" viewBox="0 0 52 52" aria-hidden="true">
        <circle className={s.ringTrack} cx="26" cy="26" r={R} fill="none" strokeWidth="3" />
        {pct > 0 && (
          <circle
            className={s.ringFill}
            cx="26"
            cy="26"
            r={R}
            fill="none"
            strokeWidth="3"
            strokeDasharray={`${dash.toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`}
          />
        )}
      </svg>
      <span className={s.ringPct} aria-hidden="true">
        {pct}%
      </span>
    </span>
  );
}
