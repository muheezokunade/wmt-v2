import type { ReactNode } from 'react';
import { skyEnd } from './sky';
import s from './Hero.module.css';

export type HeroTint = 'today' | 'quran' | 'learn' | 'money' | 'rewards' | 'neutral';

type HeroProps = {
  label: string;
  headingDecoration?: ReactNode;
  value: ReactNode;
  unit?: string;
  line?: ReactNode;
  /** 0 to 100: shows a 4px progress line. */
  progress?: number;
  progressLabel?: string;
  /** 0 to 100: a mark on the progress line for where today is, on a thicker line in one colour. */
  mark?: number | undefined;
  /** P-31: one solid colour. 'good' where more is better; 'near' and 'over' for a limit being reached. Unset keeps the look's own. */
  tone?: 'good' | 'near' | 'over' | undefined;
  tint?: HeroTint;
  /** Today's 80px number; every other hero uses 64px. */
  large?: boolean;
  /** The page's sky (Dawn and Dusk) ends with this hero: its route is in `skyRoutes`. */
  sky?: boolean;
  /** At most one or two buttons. */
  children?: ReactNode;
};

/** One tinted panel per screen carrying the number that matters (07 A3). Runs full width. */
export function Hero({ label, headingDecoration, value, unit, line, progress, progressLabel, mark, tone, tint = 'today', large, sky, children }: HeroProps) {
  const pct = progress === undefined ? undefined : Math.max(0, Math.min(100, Math.round(progress)));
  return (
    <section className={`${s.hero} ${s[tint]}`} aria-label={label} data-sky-end={sky ? '' : undefined} ref={sky ? skyEnd : undefined}>
      {headingDecoration}
      <p className={s.label}>{label}</p>
      <p className={`${s.number} ${large ? s.large : ''}`}>
        {value}
        {unit && <span className={s.unit}>{unit}</span>}
      </p>
      {line && <p className={s.line}>{line}</p>}
      {pct !== undefined && (
        <div
          className={`${s.track} ${mark === undefined ? '' : s.marked}`}
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={progressLabel ?? label}
        >
          <span className={`${s.fill} ${tone ? s[tone] : ''}`} style={{ width: `${pct}%` }} />
          {mark !== undefined && <span className={s.mark} style={{ left: `${mark}%` }} aria-hidden="true" />}
        </div>
      )}
      {children && <div className={s.actions}>{children}</div>}
    </section>
  );
}
