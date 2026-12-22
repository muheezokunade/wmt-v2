import { useId } from 'react';
import { useThemed } from '../../components/ui';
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
  /** None before her first day (RULES-FIRST): nothing locks. */
  lockLabel?: string;
};

const W = 358;
const H = 200;

export function DayArc({ prayers = [], startHour, endHour, nowHour, tasks, pct, unit = '%', subline, lockLabel }: Props) {
  const gradient = useId();
  const themed = useThemed();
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
      {themed ? <LookArc {...{ prayers, startHour, endHour, nowHour, tasks, lockLabel }} /> : <svg viewBox={`0 0 ${W} ${H}`} className={s.arcSvg} aria-hidden="true">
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
              <circle cx={p.x} cy={p.y} r={r} data-done={allDone || undefined} fill={allDone ? 'var(--ink)' : 'var(--surface)'} stroke={allDone ? 'var(--ink)' : 'var(--ink-muted)'} strokeWidth="1.5" />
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
        {lockLabel && <>
          <text x={end.x} y={end.y + 22} textAnchor="middle" fontSize="11" letterSpacing=".04em" fill="var(--look-label, var(--ink-muted))">
            Lock
          </text>
          <text x={end.x} y={end.y + 36} textAnchor="middle" fontSize="11" fill="var(--look-label, var(--ink-muted))">
            {lockLabel}
          </text>
        </>}
      </svg>}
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

/** The arc in Dawn and Dusk (docs/design/themes/screens): smaller, with the prayers and the lock as dots and the actions as points between them. */
function LookArc({ prayers = [], startHour, endHour, nowHour, tasks, lockLabel }: Pick<Props, 'prayers' | 'startHour' | 'endHour' | 'nowHour' | 'tasks' | 'lockLabel'>) {
  const gradient = useId();
  const span = Math.max(1, endHour - startHour);
  const at = (hour: number) => {
    const u = Math.max(0, Math.min(1, (hour - startHour) / span));
    return { u, x: 179 - 140 * Math.cos(Math.PI * u), y: 172 - 140 * Math.sin(Math.PI * u) };
  };
  const now = at(nowHour);
  const end = at(endHour);
  const [first, ...rest] = prayers;
  // A prayer's own dot stands for its action too.
  const points = tasks.filter((t) => !prayers.some((p) => Math.abs(p.hour - t.hour) < 0.3));
  return (
    <svg viewBox="0 0 358 214" className={s.arcLookSvg} aria-hidden="true">
      <defs>
        <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="39" y1="0" x2={Math.max(60, now.x)} y2="0">
          <stop offset="0%" className={s.arcTeal} />
          <stop offset="60%" className={s.arcGold} />
          <stop offset="100%" className={s.arcOrange} />
        </linearGradient>
      </defs>
      <path d="M39 172A140 140 0 0 1 319 172" className={s.arcTrack} />
      {now.u > 0 && <path d={`M39 172A140 140 0 0 1 ${now.x.toFixed(1)} ${now.y.toFixed(1)}`} className={s.arcDone} stroke={`url(#${gradient})`} />}
      {points.map((t, i) => {
        const p = at(t.hour);
        return <circle key={i} cx={p.x} cy={p.y} r="3.5" className={t.done ? s.arcTask : s.arcTaskOpen} data-done={t.done || undefined} />;
      })}
      {first && <PrayerLabel {...at(first.hour)} name={first.label} time={first.time} place="under" />}
      {/* A prayer after the lock isn't on this arc. One just before it keeps its dot, but its label would run into
          "of today" in the middle; the list below has its time. */}
      {rest.filter((p) => p.hour < endHour).map((p, _i, all) => {
        const q = at(p.hour);
        if (q.u > 0.88) return <circle key={p.label} cx={q.x} cy={q.y} r="6" className={s.arcDot} />;
        if (q.u < 0.7) return <PrayerLabel key={p.label} {...q} name={p.label} time={p.time} place={q.u < 0.25 ? 'right' : 'over'} />;
        // Outside the arc (Maghrib, Isha): Maghrib's label rises above its dot and Isha's drops below hers, so
        // the two never run into each other.
        const outside = all.filter((o) => { const u = at(o.hour).u; return u >= 0.7 && u <= 0.88; });
        const second = outside.indexOf(p) % 2 === 1;
        return <PrayerLabel key={p.label} {...q} name={p.label} time={p.time} place={second ? 'outsideDown' : 'outsideUp'} />;
      })}
      {lockLabel && <PrayerLabel x={end.x} y={end.y} name="Lock" time={lockLabel} place="under" />}
      <circle cx={now.x} cy={now.y} r="8" className={s.arcNow} />
    </svg>
  );
}

function PrayerLabel({ x, y, name, time, place }: { x: number; y: number; name: string; time: string; place: 'under' | 'over' | 'left' | 'right' | 'outsideUp' | 'outsideDown' }) {
  const when = /^\d\d:\d\d(:\d\d)?$/.test(time) ? formatHHMM(time) : time;
  const beside = place === 'left' ? -12 : 12;
  return (
    <>
      <circle cx={x} cy={y} r="6" className={s.arcDot} />
      {/* Muheez (21 Dec): Maghrib and Isha sat inside the arc, over the % area. Now outside it, to the right of
          their dots, name over time, like the others. */}
      {place === 'outsideUp' || place === 'outsideDown' ? (
        <text textAnchor="start">
          <tspan x={x + (place === 'outsideUp' ? 11 : 17)} y={place === 'outsideUp' ? y - 10 : y + 9} className={s.arcName}>{name}</tspan>
          <tspan x={x + (place === 'outsideUp' ? 11 : 17)} y={place === 'outsideUp' ? y + 3 : y + 22} className={s.arcTime}>{when}</tspan>
        </text>
      ) : place === 'left' || place === 'right' ? (
        <text x={x + beside} y={y + 4} textAnchor={place === 'left' ? 'end' : 'start'} className={s.arcName}>{name} {when}</text>
      ) : (
        <text textAnchor="middle">
          <tspan x={x} y={place === 'under' ? y + 24 : y - 28} className={s.arcName}>{name}</tspan>
          <tspan x={x} y={place === 'under' ? y + 38 : y - 14} className={s.arcTime}>{when}</tspan>
        </text>
      )}
    </>
  );
}
