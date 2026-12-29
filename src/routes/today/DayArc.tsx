import { useId, type ReactNode } from 'react';
import { arcNow, type ArcPrayer, type ArcLive } from '../../lib/arcNow';
import { useThemed } from '../../components/ui';
import { formatHHMM } from '../../lib/time';
import s from './Today.module.css';

/**
 * The day as an arc (canvas Today): from 5am to when ticking closes, the sun at the member's time now,
 * a dot per action at its hour (actions within an hour share one dot), and the day's
 * percentage in the middle. Prayer times on the arc come with G-17.
 * TODAY-BACK (Muheez, 24 Dec): the dial as it was before #789, with its words ("Lock") and the rules since: no lock
 * time before someone's first day, and no "now" on tomorrow's preview.
 */
type Props = {
  /** The five prayers on the arc (G-17), when the member has set a city. */
  prayers?: ArcPrayer[];
  startHour: number;
  endHour: number;
  /** Null on tomorrow's preview: the day isn't running, so no sun and no line done. */
  nowHour: number | null;
  tasks: Array<{ hour: number; done: boolean }>;
  /** The big figure: the day's %, or on an empty day tomorrow's Fajr or count. */
  figure: ReactNode;
  unit?: string;
  subline: string;
  /** When ticking closes; none before someone's first day (RULES-FIRST). */
  closes?: string;
  /**
   * ARC-NOW: the prayer the day is in lights up and the line under the % counts down to the next, only when this is set:
   * real prayer times for this very day (never stale or stand-in ones), and a day that's running for them (not excused,
   * a full pause, tomorrow's preview, before their first day or locked). `sunrise` ends Fajr's time; a saved day without
   * it lights Fajr for its first hour only.
   */
  now?: ArcLive;
};


type Spot = { lx: number; ly: number; anchor: 'start' | 'middle' | 'end' };
/** Left, right, top, bottom of a label's words, near enough: 12px letters over 11px ones. */
type Box = [number, number, number, number];
const wideOf = (name: string, time: string) => Math.max(name.length * 6.6, time.length * 6.2);
const boxOf = ({ lx, ly, anchor }: Spot, name: string, time: string): Box => {
  const wide = wideOf(name, time);
  const left = lx - (anchor === 'middle' ? wide / 2 : anchor === 'end' ? wide : 0);
  return [left, left + wide, ly - 10, ly + (time ? 15 : 2)];
};
const timeOf = (time: string) => (/^\d\d:\d\d(:\d\d)?$/.test(time) ? formatHHMM(time) : time);

/**
 * The prayer-name fixes since #789, on the old dials: each name goes to the first of its places that is free (its old
 * place first), so no two names print on each other, Isha late still has one, and Maghrib and Isha keep a little air.
 * With none free the dot stays without a name, and the list has the time. A prayer after closing isn't on the arc.
 */
function placeLabels(
  prayers: Array<{ label: string; hour: number; time: string }>, endHour: number, at: (h: number) => { x: number; y: number; u: number },
  closes: { x: number; y: number; time: string } | null, first: (x: number, y: number) => Spot, usual: (x: number, y: number, u: number) => Spot,
  taken: Box[] = [],
) {
  if (closes) taken.push(boxOf({ lx: closes.x, ly: closes.y, anchor: 'middle' }, 'Lock', closes.time));
  const place = (spots: Spot[], name: string, time: string) => {
    const fits = (air: number) => spots.find((p) => {
      const box = boxOf(p, name, time);
      return box[1] <= 358 && !taken.some((b) => box[0] < b[1] && b[0] < box[1] && box[2] < b[3] + air && b[2] < box[3] + air);
    });
    const free = fits(4) ?? fits(0);
    if (free) taken.push(boxOf(free, name, time));
    return free;
  };
  return prayers.filter((q) => q.hour < endHour).map((p, i) => {
    const { x, y, u } = at(p.hour);
    const time = timeOf(p.time);
    const above: Spot = { lx: x, ly: y - 25, anchor: 'middle' };
    const left: Spot = { lx: x - 12, ly: y - 8, anchor: 'end' };
    const beside = Math.max(x + 10, Math.min(x + 12, 357 - wideOf(p.label, time)));
    const right: Spot = { lx: beside, ly: y - 9, anchor: 'start' };
    const lower: Spot = { ...right, ly: y + 1 };
    const others: Spot[] = i === 0 ? [left] : u < 0.25 ? [left] : u < 0.7 ? [above, right, lower] : [right, lower, { ...right, ly: y + 10 }, ...(y < 154 ? [{ lx: x - 14, ly: y - 2, anchor: 'end' as const }] : [])];
    return { x, y, name: p.label, time, spot: place([i === 0 ? first(x, y) : usual(x, y, u), ...others], p.label, time) };
  });
}

/**
 * P-11: a small "Now" by the orange dot. It goes outside the arc if that's free, else inside, else to one side, and never
 * on a prayer's name, "Lock" or the words in the middle (all already in `taken`). With nowhere free it stays without one.
 */
function nowSpot(now: { x: number; y: number }, cx: number, cy: number, taken: Box[]): { x: number; y: number } | null {
  const dx = now.x - cx; const dy = now.y - cy; const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const along = (d: number) => ({ x: now.x + (dx / len) * d, y: now.y + (dy / len) * d + 4 });
  const spots = [along(19), along(-20), { x: now.x - 22, y: now.y + 4 }, { x: now.x + 22, y: now.y + 4 }];
  const wide = 22;
  const box = (p: { x: number; y: number }): Box => [p.x - wide / 2, p.x + wide / 2, p.y - 9, p.y + 2];
  return spots.find((p) => {
    const b = box(p);
    return b[0] >= 0 && b[1] <= 358 && b[2] >= -8 && !taken.some((t) => b[0] < t[1] + 2 && t[0] < b[1] + 2 && b[2] < t[3] + 2 && t[2] < b[3] + 2);
  }) ?? null;
}

function LabelText({ x, y, anchor, name, time, className, timeClass }: { x: number; y: number; anchor: Spot['anchor']; name: string; time: string; className?: string; timeClass?: string }) {
  return (
    <text textAnchor={anchor} fontSize="11" fill={className ? undefined : 'var(--look-label, var(--ink-muted))'}>
      <tspan x={x} y={y} className={className} letterSpacing={className ? undefined : '.04em'}>{name}</tspan>
      {time && <tspan x={x} y={y + 13} className={timeClass}>{time}</tspan>}
    </text>
  );
}

const W = 358;
const H = 200;

export function DayArc({ prayers = [], startHour, endHour, nowHour, tasks, figure, unit, subline, closes, now: live }: Props) {
  const gradient = useId();
  const themed = useThemed();
  const here = arcNow(prayers, nowHour, endHour, live);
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
  const sun = nowHour === null ? null : pos(nowHour);
  const end = pos(endHour);
  // Fajr sits under the start of the arc like "Lock" at its end, low enough to clear the sun and an action marker there
  // (D-16 review); the rest outside the arc.
  const taken: Box[] = [];
  const labels = placeLabels(prayers, endHour, (h) => ({ ...pos(h), u: (h - startHour) / span }), closes ? { x: end.x, y: end.y + 22, time: closes } : null,
    (x, y) => ({ lx: x, ly: y + 32, anchor: 'middle' }),
    (x, y) => { const dx = x - 179; const dy = y - 172; const len = Math.sqrt(dx * dx + dy * dy) || 1; return { lx: x + (dx / len) * 30, ly: y + (dy / len) * 30 - 6, anchor: 'middle' }; },
    taken,
  );
  // P-11: clear of the names, the dots, and the % with its words in the middle.
  const dots: Box[] = [...labels.map((l): Box => [l.x - 7, l.x + 7, l.y - 7, l.y + 7]), [end.x - 7, end.x + 7, end.y - 7, end.y + 7]];
  // After the lock the dot rests on it: "Lock" already says where the day is.
  const nowAt = sun && nowHour !== null && nowHour < endHour ? nowSpot(sun, 179, 172, [...taken, ...dots, [69, 289, 78, 200]]) : null;

  return (
    <div className={s.arc}>
      {themed ? <LookArc {...{ prayers, startHour, endHour, nowHour, tasks, closes }} current={here.current} lit={Boolean(here.next)} /> : <svg viewBox={`0 0 ${W} ${H}`} className={s.arcSvg} aria-hidden="true">
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" className={s.arcTeal} />
            <stop offset="50%" className={s.arcGold} />
            <stop offset="100%" className={s.arcOrange} />
          </linearGradient>
        </defs>
        <polyline points={arc(startHour, endHour)} fill="none" stroke="var(--line)" strokeWidth="1.5" />
        {nowHour !== null && <polyline points={arc(startHour, Math.min(nowHour, endHour))} fill="none" stroke="var(--ink)" style={{ stroke: `var(--look-arc-enabled, var(--ink))`, ['--look-arc-gradient' as string]: `url("#${gradient}")` }} strokeWidth="2.5" strokeLinecap="round" />}
        {/* The sun goes under the action dots (D-16 review): a count badge near "now" stays readable. */}
        {sun && <circle cx={sun.x} cy={sun.y} r="14" fill="var(--accent)" opacity="0.14" />}
        {sun && <circle cx={sun.x} cy={sun.y} r="8" fill="var(--accent)" />}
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
        {/* ARC-NOW in Plain: the prayer it's in, lit in the accent, and the ones ahead hollow. Only while it counts down. */}
        {here.next && prayers.filter((p) => p.hour < endHour && nowHour !== null && (p.label === here.current || p.hour > nowHour)).map((p) => {
          const q = pos(p.hour);
          return p.label === here.current
            ? <g key={p.label} data-lit=""><circle cx={q.x} cy={q.y} r="11" fill="var(--accent)" opacity="0.22" /><circle cx={q.x} cy={q.y} r="5" fill="var(--accent)" /></g>
            : <circle key={p.label} cx={q.x} cy={q.y} r="4.5" fill="var(--surface)" stroke="var(--ink-muted)" strokeWidth="1.5" data-ahead="" />;
        })}
        {labels.map((l) => l.spot && <LabelText key={l.name} x={l.spot.lx} y={l.spot.ly} anchor={l.spot.anchor} name={l.name} time={l.time} className={l.name === here.current ? s.arcNameHere : undefined} timeClass={l.name === here.current ? s.arcTimeHere : undefined} />)}
        {closes && <LabelText x={end.x} y={end.y + 22} anchor="middle" name="Lock" time={closes} />}
        {nowAt && <text x={nowAt.x} y={nowAt.y} textAnchor="middle" fontSize="10" fontWeight="600" fill="var(--look-label, var(--ink-muted))" data-now="">Now</text>}
      </svg>}
      <div className={s.arcCenter} data-next={closes ? '' : undefined}>
        <div className={s.pct}>
          {figure}
          {unit && <span className={s.pctUnit}>{unit}</span>}
        </div>
        <div className={s.arcSub}>{subline}</div>
        {/* ARC-NOW: its height is always kept on a day with a lock, line or not, so nothing below the arc moves. Plain text,
            read when they reach it, never announced on its own. */}
        {closes && <div className={s.arcNext} data-arc-next="">{here.next ?? ''}</div>}
      </div>
    </div>
  );
}

/** The arc in Dawn and Dusk (docs/design/themes/screens): smaller, with the prayers and the lock as dots and the actions as points between them. */
function LookArc({ prayers = [], startHour, endHour, nowHour, tasks, closes, current, lit }: Pick<Props, 'prayers' | 'startHour' | 'endHour' | 'nowHour' | 'tasks' | 'closes'> & { current: string | null; lit: boolean }) {
  const gradient = useId();
  const span = Math.max(1, endHour - startHour);
  const at = (hour: number) => {
    const u = Math.max(0, Math.min(1, (hour - startHour) / span));
    return { u, x: 179 - 140 * Math.cos(Math.PI * u), y: 172 - 140 * Math.sin(Math.PI * u) };
  };
  const now = nowHour === null ? null : at(nowHour);
  const end = at(endHour);
  // A prayer's own dot stands for its action too.
  const points = tasks.filter((t) => !prayers.some((p) => Math.abs(p.hour - t.hour) < 0.3));
  const taken: Box[] = [];
  const labels = placeLabels(prayers, endHour, at, closes ? { x: end.x, y: end.y + 24, time: closes } : null,
    (x, y) => ({ lx: x, ly: y + 24, anchor: 'middle' }),
    (x, y, u) => (u < 0.25 ? { lx: x + 12, ly: y - 9, anchor: 'start' } : u < 0.7 ? { lx: x, ly: y - 28, anchor: 'middle' } : { lx: x + 11, ly: y - 10, anchor: 'start' }),
    taken,
  );
  // P-11: clear of the names, the dots, and the % with its words in the middle.
  const dots: Box[] = [...labels.map((l): Box => [l.x - 7, l.x + 7, l.y - 7, l.y + 7]), [end.x - 7, end.x + 7, end.y - 7, end.y + 7]];
  const nowAt = now && nowHour !== null && nowHour < endHour ? nowSpot(now, 179, 172, [...taken, ...dots, [69, 289, 104, 214]]) : null;
  return (
    <svg viewBox="0 0 358 214" className={s.arcLookSvg} aria-hidden="true">
      <defs>
        <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="39" y1="0" x2={Math.max(60, now?.x ?? 0)} y2="0">
          <stop offset="0%" className={s.arcTeal} />
          <stop offset="60%" className={s.arcGold} />
          <stop offset="100%" className={s.arcOrange} />
        </linearGradient>
      </defs>
      <path d="M39 172A140 140 0 0 1 319 172" className={now ? s.arcTrack : `${s.arcTrack} ${s.arcDotted}`} />
      {now && now.u > 0 && <path d={`M39 172A140 140 0 0 1 ${now.x.toFixed(1)} ${now.y.toFixed(1)}`} className={s.arcDone} stroke={`url(#${gradient})`} />}
      {points.map((t, i) => {
        const p = at(t.hour);
        return <circle key={i} cx={p.x} cy={p.y} r="3.5" className={t.done ? s.arcTask : s.arcTaskOpen} data-done={t.done || undefined} />;
      })}
      {prayers.filter((p) => p.hour < endHour).map((p) => {
        const q = at(p.hour);
        return (
          <g key={p.label}>
            {p.label === current && <circle cx={q.x} cy={q.y} r="13" className={s.arcHalo} data-lit="" />}
            <circle cx={q.x} cy={q.y} r="6" className={`${s.arcDot} ${lit && nowHour !== null && p.hour > nowHour ? s.arcAhead : ''}`} data-ahead={lit && nowHour !== null && p.hour > nowHour ? '' : undefined} />
          </g>
        );
      })}
      <circle cx={end.x} cy={end.y} r="6" className={s.arcDot} />
      {labels.map((l) => l.spot && <LabelText key={l.name} x={l.spot.lx} y={l.spot.ly} anchor={l.spot.anchor} name={l.name} time={l.time} className={l.name === current ? s.arcNameHere : lit ? s.arcNameSoft : s.arcName} timeClass={l.name === current ? s.arcTimeHere : s.arcTime} />)}
      {closes && <LabelText x={end.x} y={end.y + 24} anchor="middle" name="Lock" time={closes} className={s.arcName} timeClass={s.arcTime} />}
      {now && <circle cx={now.x} cy={now.y} r="8" className={s.arcNow} />}
      {nowAt && <text x={nowAt.x} y={nowAt.y} textAnchor="middle" className={s.arcNowLabel} data-now="">Now</text>}
    </svg>
  );
}
