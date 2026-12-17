import { useId } from 'react';
import { formatHHMM } from '../../lib/time';
import s from './Today.module.css';

/**
 * The day as an arc (canvas Today): from 5am to the lock, the sun at the member's time now,
 * a dot per action at its hour (actions within an hour share one numbered dot), and the day's
 * percentage in the middle. Prayer times on the arc come with G-17.
 */
type Props = {
  /** The five prayers on the arc (G-17), when the member has set a city. */
  prayers?: Array<{ label: string; hour: number; time: string }>;
  startHour: number;
  endHour: number;
  nowHour: number;
  tasks: Array<{ hour: number; done: boolean }>;
  pct: number;
  /** D-16: an empty day shows tomorrow's count instead of a percentage. */
  unit?: string;
  subline: string;
  lockLabel: string;
};

const W = 358;
const H = 200;

export function DayArc({ prayers = [], startHour, endHour, nowHour, tasks, pct, unit = '%', subline, lockLabel }: Props) {
  const gradient = useId();
  const span = Math.max(1, endHour - startHour);
  const pos = (h: number) => {
    const u = Math.max(0, Math.min(1, (h - startHour) / span));
    return { x: 179 - 165 * Math.cos(Math.PI * u), y: 172 - 150 * Math.sin(Math.PI * u) };
  };
  const arc = (h1: number, h2: number) => {
    const pts: string[] = [];
    for (let i = 0; i <= 60; i += 1) {
      const p = pos(h1 + ((h2 - h1) * i) / 60);
      pts.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
    }
    return pts.join(' ');
  };

  const sorted = [...tasks].sort((a, b) => a.hour - b.hour);
  const clusters: Array<{ h0: number; list: typeof sorted }> = [];
  for (const t of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && t.hour - last.h0 <= 1) last.list.push(t);
    else clusters.push({ h0: t.hour, list: [t] });
  }
  const sun = pos(nowHour);
  const end = pos(endHour);

  return (
    <div className={s.arc}>
      <svg viewBox={`0 0 ${W} ${H}`} className={s.arcSvg} aria-hidden="true">
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" className={s.arcTeal} />
            <stop offset="50%" className={s.arcGold} />
            <stop offset="100%" className={s.arcOrange} />
          </linearGradient>
        </defs>
        <polyline points={arc(startHour, endHour)} fill="none" stroke="var(--line)" strokeWidth="1.5" />
        <polyline points={arc(startHour, Math.min(nowHour, endHour))} fill="none" stroke="var(--ink)" style={{ stroke: `var(--look-arc-enabled, var(--ink))`, ['--look-arc-gradient' as string]: `url("#${gradient}")` }} strokeWidth="2.5" strokeLinecap="round" />
        {/* The sun goes under the action dots (D-16 review): a count badge near "now" stays readable. */}
        <circle cx={sun.x} cy={sun.y} r="14" fill="var(--accent)" opacity="0.14" />
        <circle cx={sun.x} cy={sun.y} r="8" fill="var(--accent)" />
        {clusters.map((c, i) => {
          const avg = c.list.reduce((n, t) => n + t.hour, 0) / c.list.length;
          const p = pos(avg);
          const allDone = c.list.every((t) => t.done);
          // UI audit finding 21: no unexplained count in the dot; several actions close together
          // show as one slightly larger dot (the list below names them).
          const r = c.list.length > 1 ? 7 : 5;
          return (
            <g key={i}>
              {/* A ring in the panel's colour lifts the dot off the sun when they meet. */}
              <circle cx={p.x} cy={p.y} r={r + 2.5} fill="var(--tint-today)" />
              <circle cx={p.x} cy={p.y} r={r} fill={allDone ? 'var(--ink)' : 'var(--surface)'} stroke={allDone ? 'var(--ink)' : 'var(--ink-muted)'} strokeWidth="1.5" />
            </g>
          );
        })}
        {prayers.map((p, i) => {
          // Fajr sits under the start of the arc like the lock at its end, low enough to clear the sun
          // and an action marker there (D-16 review); the rest outside the arc.
          const q = pos(p.hour);
          const first = i === 0;
          const dx = q.x - 179;
          const dy = q.y - 172;
          const len = Math.sqrt(dx * dx + dy * dy) || 1;
          const x = first ? q.x : q.x + (dx / len) * 30;
          const y = first ? q.y + 32 : q.y + (dy / len) * 30 - 6;
          return (
            <g key={p.label}>
              <text x={x} y={y} textAnchor="middle" fontSize="11" letterSpacing=".04em" fill="var(--look-label, var(--ink-muted))">
                {p.label}
              </text>
              {p.time && (
                <text x={x} y={y + 14} textAnchor="middle" fontSize="11" fill="var(--look-label, var(--ink-muted))">
                  {formatHHMM(p.time)}
                </text>
              )}
            </g>
          );
        })}
        <text x={end.x} y={end.y + 22} textAnchor="middle" fontSize="11" letterSpacing=".04em" fill="var(--look-label, var(--ink-muted))">
          Lock
        </text>
        <text x={end.x} y={end.y + 36} textAnchor="middle" fontSize="11" fill="var(--look-label, var(--ink-muted))">
          {lockLabel}
        </text>
      </svg>
      <div className={s.arcCenter}>
        <div className={s.pct}>
          {pct}
          {unit && <span className={s.pctUnit}>{unit}</span>}
        </div>
        <div className={s.arcSub}>{subline}</div>
      </div>
    </div>
  );
}
