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
  /** None before their first day (RULES-FIRST): nothing closes. */
  closes?: string;
};

const CX = 179;
const CY = 176;
const R = 150;
type Dot = { x: number; y: number; u: number };
type Place = { lx: number; ly: number; anchor: 'start' | 'middle' | 'end' };
/** Left, right, top, bottom of a label's words, near enough: 12px letters over 11px ones. */
type Box = [number, number, number, number];
const wideOf = (name: string, time: string) => Math.max(name.length * 6.6, time.length * 6.2);
const boxOf = ({ lx, ly, anchor }: Place, name: string, time: string): Box => {
  const wide = wideOf(name, time);
  const left = lx - (anchor === 'middle' ? wide / 2 : anchor === 'end' ? wide : 0);
  return [left, left + wide, ly - 10, ly + (time ? 15 : 2)];
};

export function DayArc({ prayers = [], startHour, endHour, nowHour, figure, unit, subline, closes }: Props) {
  const gradient = useId();
  const span = Math.max(1, endHour - startHour);
  const at = (hour: number): Dot => {
    const u = Math.max(0, Math.min(1, (hour - startHour) / span));
    return { u, x: CX - R * Math.cos(Math.PI * u), y: CY - R * Math.sin(Math.PI * u) };
  };

  // Labels go beside their dots, outside the arc, and never on each other: each takes the first of its places that is free.
  // With none free the dot stays without a name, and the list has the time. A prayer after closing isn't on this arc.
  const end = at(endHour);
  const taken: Box[] = closes ? [boxOf({ lx: end.x, ly: end.y + 24, anchor: 'middle' }, 'Closes', closes)] : [];
  const place = (places: Place[], name: string, time = '') => {
    const fits = (air: number) => places.find((p) => {
      const box = boxOf(p, name, time);
      return box[1] <= 358 && !taken.some((b) => box[0] < b[1] && b[0] < box[1] && box[2] < b[3] + air && b[2] < box[3] + air);
    });
    const free = fits(4) ?? fits(0); // a little air between two close prayers where there's room, never a name lost for it
    if (free) taken.push(boxOf(free, name, time));
    return free;
  };
  const labels = prayers.filter((q) => q.hour < endHour).map((p, i) => {
    const dot = at(p.hour);
    const { x, y, u } = dot;
    const time = /^\d\d:\d\d/.test(p.time) ? formatHHMM(p.time) : p.time;
    const above: Place = { lx: x, ly: y - 25, anchor: 'middle' };
    const left: Place = { lx: x - 12, ly: y - 8, anchor: 'end' };
    // Near the right-hand edge a name comes up to 2px closer to its dot, and from there it goes inside the arc, so Isha
    // after 8pm still has one. Inside stops above the line under the big number.
    const beside = Math.max(x + 10, Math.min(x + 12, 357 - wideOf(p.label, time)));
    const right: Place = { lx: beside, ly: y - 9, anchor: 'start' };
    const lower: Place = { ...right, ly: y + 1 };
    const spot = place(i === 0 ? [{ lx: x, ly: y + 24, anchor: 'middle' }, left] : u < 0.25 ? [left] : u < 0.7 ? [above, right, lower] : [right, lower, { ...right, ly: y + 10 }, ...(y < 154 ? [{ lx: x - 14, ly: y - 2, anchor: 'end' as const }] : [])], p.label, time);
    return { ...dot, name: p.label, time, done: p.done, spot };
  });
  // "Now" goes above its dot, or inside the arc when a prayer's name is there. At either end the dot speaks for itself.
  const now = nowHour === null ? null : at(nowHour);
  const nowSpot = now && now.u >= 0.08 && now.u <= 0.92
    ? place([
        ...(now.u > 0.62 ? [] : [now.u < 0.3 ? { lx: now.x - 12, ly: now.y - 9, anchor: 'end' as const } : { lx: now.x, ly: now.y - 14, anchor: 'middle' as const }]),
        now.u > 0.62 ? { lx: now.x - 14, ly: now.y + 5, anchor: 'end' } : now.u < 0.3 ? { lx: now.x + 14, ly: now.y + 9, anchor: 'start' } : { lx: now.x, ly: now.y + 24, anchor: 'middle' },
      ], 'Now')
    : undefined;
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
        {closes && <LabelText x={end.x} y={end.y + 24} anchor="middle" name="Closes" time={closes} />}
        {now && <circle cx={now.x} cy={now.y} r="7.5" className={s.arcNow} />}
        {nowSpot && <text x={nowSpot.lx} y={nowSpot.ly} textAnchor={nowSpot.anchor} className={s.arcName}>Now</text>}
        {labels.map((l) => (
          <g key={l.time + l.name}>
            {l.done ? (
              <>
                <circle cx={l.x} cy={l.y} r="7" className={s.arcPrayed} />
                <path d={`M${l.x - 3} ${l.y + 0.2}l2 2.1 4-4.4`} className={s.arcTick} />
              </>
            ) : <circle cx={l.x} cy={l.y} r="6.5" className={s.arcDot} />}
            {l.spot && <LabelText x={l.spot.lx} y={l.spot.ly} anchor={l.spot.anchor} name={l.name} time={l.time} />}
          </g>
        ))}
      </svg>
      <div className={s.arcCenter}>
        <div className={s.pct}>
          {figure}
          {unit && <span className={s.pctUnit}>{unit}</span>}
        </div>
        {/* SIDEWAYS: each part of the line after a "·" may start a line of its own (Today.module.css), where the dial is small. */}
        <div className={s.arcSub}>{subline.split(' · ').map((part, i) => (
          <span key={i} className={s.arcSubPart}>{i > 0 && <span className={s.arcSubDot}> · </span>}{part}</span>
        ))}</div>
      </div>
    </div>
  );
}

function LabelText({ x, y, anchor, name, time }: { x: number; y: number; anchor: 'start' | 'middle' | 'end'; name: string; time: string }) {
  return (
    <text textAnchor={anchor}>
      <tspan x={x} y={y} className={s.arcName}>{name}</tspan>
      {/* 13px under the name upright (11px × 13/11); in proportion where the labels are drawn larger. */}
      <tspan x={x} dy={`${13 / 11}em`} className={s.arcTime}>{time}</tspan>
    </text>
  );
}
