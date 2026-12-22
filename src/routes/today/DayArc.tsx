import { useId, type ReactNode } from 'react';
import { formatHHMM } from '../../lib/time';
import s from './Today.module.css';

/**
 * The day as an arc (NEW-TODAY, the UX Auditor's boards of 22 Dec): from Fajr to when ticking closes. The line fills as
 * time passes, each prayer sits at its own time with a tick once prayed, and "Now" is where the day has got to.
 */
type Props = {
  /** The five prayers (G-17), when the member has set a city. */
  prayers?: Array<{ label: string; hour: number; time: string; done?: boolean }>;
  startHour: number;
  endHour: number;
  /** Null when the day isn't running (tomorrow's preview): no "Now", and a dotted line. */
  nowHour: number | null;
  /** The big figure and its unit: 53 and "%", 5:35 and "am", or how many actions there are tomorrow. */
  figure: ReactNode;
  unit?: string;
  subline: string;
  closes: string;
};

const CX = 179;
const CY = 176;
const R = 150;
type Dot = { x: number; y: number; u: number };
type Label = Dot & { name: string; time: string; done?: boolean; lx: number; ly: number; anchor: 'start' | 'middle' | 'end' };

export function DayArc({ prayers = [], startHour, endHour, nowHour, figure, unit, subline, closes }: Props) {
  const gradient = useId();
  const span = Math.max(1, endHour - startHour);
  const at = (hour: number): Dot => {
    const u = Math.max(0, Math.min(1, (hour - startHour) / span));
    return { u, x: CX - R * Math.cos(Math.PI * u), y: CY - R * Math.sin(Math.PI * u) };
  };

  // Labels go beside their dots, outside the arc, and never on each other. A prayer after closing isn't on this arc.
  const labels: Label[] = [];
  for (const [i, p] of prayers.filter((q) => q.hour < endHour).entries()) {
    const dot = at(p.hour);
    const base = { ...dot, name: p.label, time: /^\d\d:\d\d/.test(p.time) ? formatHHMM(p.time) : p.time, done: p.done };
    const last = labels[labels.length - 1];
    if (i === 0) labels.push({ ...base, lx: dot.x, ly: dot.y + 24, anchor: 'middle' });
    else if (dot.u < 0.25) labels.push({ ...base, lx: dot.x - 12, ly: dot.y - 8, anchor: 'end' });
    else if (dot.u < 0.7 && !(last?.anchor === 'middle' && last.u > 0.1 && dot.x - last.lx < 50)) labels.push({ ...base, lx: dot.x, ly: dot.y - 25, anchor: 'middle' });
    else {
      const above = last?.anchor === 'start' ? last.ly + 28 : -Infinity;
      const ly = Math.max(dot.y - 9, above);
      // Too near the end for a name of its own: "Closes" is there. The dot stays, and the list has the time.
      labels.push({ ...base, name: ly > CY - 14 ? '' : p.label, lx: dot.x + 12, ly, anchor: 'start' });
    }
  }
  const end = at(endHour);
  const now = nowHour === null ? null : at(nowHour);
  // "Now" goes above its dot, or inside the arc when a prayer's name is there. At either end the dot speaks for itself.
  const crowded = now && (now.u > 0.62 || labels.some((l) => l.u > 0.1 && Math.abs(l.lx - now.x) < 40));
  const nowLabel = !now || now.u < 0.08 || now.u > 0.92
    ? null
    : crowded
      ? now.u > 0.62 ? { x: now.x - 14, y: now.y + 5, anchor: 'end' as const } : { x: now.x, y: now.y + 24, anchor: 'middle' as const }
      : now.u < 0.3 ? { x: now.x - 12, y: now.y - 9, anchor: 'end' as const } : { x: now.x, y: now.y - 14, anchor: 'middle' as const };
  const path = (to: Dot) => `M${CX - R} ${CY}A${R} ${R} 0 0 1 ${to.x.toFixed(1)} ${to.y.toFixed(1)}`;

  return (
    <div className={s.arc}>
      <svg viewBox="0 0 358 216" className={s.arcSvg} aria-hidden="true">
        <defs>
          <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1={CX - R} y1="0" x2={Math.max(60, now?.x ?? 0)} y2="0">
            <stop offset="35%" className={s.arcFrom} />
            <stop offset="100%" className={s.arcTo} />
          </linearGradient>
        </defs>
        <path d={path(end)} className={now ? s.arcTrack : `${s.arcTrack} ${s.arcDotted}`} />
        {now && now.u > 0 && <path d={path(now)} className={s.arcDone} stroke={`url(#${gradient})`} />}
        <circle cx={end.x} cy={end.y} r="5.5" className={s.arcDot} />
        <LabelText x={end.x} y={end.y + 24} anchor="middle" name="Closes" time={closes} />
        {now && <circle cx={now.x} cy={now.y} r="7.5" className={s.arcNow} />}
        {nowLabel && <text x={nowLabel.x} y={nowLabel.y} textAnchor={nowLabel.anchor} className={s.arcName}>Now</text>}
        {labels.map((l) => (
          <g key={l.time + l.name}>
            {l.done ? (
              <>
                <circle cx={l.x} cy={l.y} r="7" className={s.arcPrayed} />
                <path d={`M${l.x - 3} ${l.y + 0.2}l2 2.1 4-4.4`} className={s.arcTick} />
              </>
            ) : <circle cx={l.x} cy={l.y} r="6.5" className={s.arcDot} />}
            {l.name && <LabelText x={l.lx} y={l.ly} anchor={l.anchor} name={l.name} time={l.time} />}
          </g>
        ))}
      </svg>
      <div className={s.arcCenter}>
        <div className={s.pct}>
          {figure}
          {unit && <span className={s.pctUnit}>{unit}</span>}
        </div>
        <div className={s.arcSub}>{subline}</div>
      </div>
    </div>
  );
}

function LabelText({ x, y, anchor, name, time }: { x: number; y: number; anchor: 'start' | 'middle' | 'end'; name: string; time: string }) {
  return (
    <text textAnchor={anchor}>
      <tspan x={x} y={y} className={s.arcName}>{name}</tspan>
      <tspan x={x} y={y + 13} className={s.arcTime}>{time}</tspan>
    </text>
  );
}
