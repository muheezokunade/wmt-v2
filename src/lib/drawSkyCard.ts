import { BELTS } from './beltDefinitions';
import {
  CARD, STATUS, baseline, clip, drawInitials, font, pillShape, spacedText, spacedWidth, wrapText, type Ctx, type Sky,
} from './cardCanvas';
import { PILLAR, type CardVisual, type ShareCard } from './shareCard';

/**
 * CARD-NO-PHOTO, direction A (Muheez, 23 Dec): a share card with no photo is Today's sky. The days, dots or belts sit
 * on the arc, the figure is inside it, up to three more figures are on a panel, and the skyline is at the foot.
 */
type Ink = { ink: string; soft: string; accent: string; on: string; onTick: string; off: string; edge: string; track: string; panel: string; rule: string; pillar: Record<string, string> };
const LIGHT: Ink = {
  ink: '#171f33', soft: 'rgba(23,31,51,0.88)', accent: '#064a40', on: '#0c6b5c', onTick: '#ffffff', off: 'rgba(255,255,255,0.62)', edge: 'rgba(23,31,51,0.42)',
  track: 'rgba(23,31,51,0.26)', panel: 'rgba(255,255,255,0.74)', rule: 'rgba(23,31,51,0.26)',
  pillar: { faith: '#0b5c4f', health: '#285f25', learning: '#1f4f8c', work: '#6a3a8a' },
};
const DARK: Ink = {
  ink: '#ffffff', soft: 'rgba(255,255,255,0.88)', accent: '#4fd8ba', on: '#2fbf9f', onTick: '#06201b', off: 'rgba(255,255,255,0.14)', edge: 'rgba(255,255,255,0.5)',
  track: 'rgba(255,255,255,0.3)', panel: 'rgba(20,18,34,0.66)', rule: 'rgba(255,255,255,0.3)',
  pillar: { faith: PILLAR.faith.colour, health: PILLAR.health.colour, learning: PILLAR.learning.colour, work: PILLAR.work.colour },
};
export const inkFor = (sky: Sky): Ink => (sky === 'dusk' ? DARK : LIGHT);

const W = 1080;
const MID = W / 2;
const ROOM = W - 2 * CARD.side;
/** The words end above the minaret, which starts at 1410. */
export const SKY_FOOT = 1392;
/** Under the name and logo. */
const HEAD = STATUS.top + 166;
const ARC = { top: 500, radius: 380, from: 190, to: -10 } as const;

export type Spot = { x: number; y: number; angle: number };
/** `count` places along the arc, left to right. A few keep close to the top, rather than one at each foot. */
export function onArc(count: number, radius: number, cy: number, widest = 200): Spot[] {
  const step = count > 1 ? Math.min(widest, (ARC.from - ARC.to) / (count - 1)) : 0;
  return Array.from({ length: count }, (_, i) => {
    const angle = 90 + (step * (count - 1)) / 2 - i * step;
    const at = (angle * Math.PI) / 180;
    return { angle, x: MID + radius * Math.cos(at), y: cy - radius * Math.sin(at) };
  });
}

type Part = { height: number; draw: (y: number) => void };
const centred = (ctx: Ctx, text: string, x: number, y: number, spacing = 0) => spacedText(ctx, text, x - (spacedWidth(ctx, text, spacing) - spacing) / 2, y, spacing);
const disc = (ctx: Ctx, x: number, y: number, r: number, fill: string, edge?: string, width = 3) => {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = width; ctx.stroke(); }
};
function strokes(ctx: Ctx, x: number, y: number, size: number, colour: string, lines: number[][]): void {
  ctx.strokeStyle = colour;
  ctx.lineWidth = Math.max(2.5, size * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (const line of lines) for (let i = 0; i < line.length; i += 2) ctx[i ? 'lineTo' : 'moveTo'](x + line[i]! * size, y + line[i + 1]! * size);
  ctx.stroke();
}
const tick = (ctx: Ctx, x: number, y: number, size: number, colour: string) => strokes(ctx, x, y, size, colour, [[-0.32, 0.02, -0.1, 0.24, 0.32, -0.2]]);
const cross = (ctx: Ctx, x: number, y: number, size: number, colour: string) => strokes(ctx, x, y, size, colour, [[-0.22, -0.22, 0.22, 0.22], [0.22, -0.22, -0.22, 0.22]]);
/** Part of the arc, from one angle to a smaller one (degrees, anticlockwise from the right). */
function bow(ctx: Ctx, cy: number, radius: number, from: number, to: number, width: number, colour: string): void {
  ctx.beginPath();
  ctx.arc(MID, cy, radius, (-from * Math.PI) / 180, (-to * Math.PI) / 180);
  ctx.lineCap = 'round';
  ctx.lineWidth = width;
  ctx.strokeStyle = colour;
  ctx.stroke();
}
/** A letter or a belt's name just outside the arc, on the side it belongs to. */
function outside(ctx: Ctx, text: string, spot: Spot, cy: number, distance: number): void {
  const at = (spot.angle * Math.PI) / 180;
  const w = ctx.measureText(text).width;
  const x = MID + distance * Math.cos(at) + (Math.cos(at) * w) / 2;
  ctx.fillText(text, Math.min(W - 36 - w, Math.max(36, x - w / 2)), cy - distance * Math.sin(at) + 11);
}

/** What sits on the arc: the same facts as the picture on a photo card. */
function drawArc(ctx: Ctx, v: CardVisual | undefined, ink: Ink, cy: number, radius: number): void {
  const track = () => bow(ctx, cy, radius, ARC.from, ARC.to, 7, ink.track);
  switch (v?.kind) {
    case 'week': {
      track();
      onArc(v.days.length, radius, cy).forEach((spot, i) => {
        const { day, letter } = v.days[i]!;
        // The track doesn't show through a day that wasn't on track.
        if (day === 'on') { disc(ctx, spot.x, spot.y, 47, ink.on); tick(ctx, spot.x, spot.y, 50, ink.onTick); }
        else {
          disc(ctx, spot.x, spot.y, 45, day === 'missed' ? (ink === LIGHT ? '#eef0f6' : '#3a3f66') : (ink === LIGHT ? '#d5d9e6' : '#262b50'), ink.edge, 4);
          if (day === 'missed') cross(ctx, spot.x, spot.y, 50, ink.ink);
        }
        ctx.font = font(700, 34);
        ctx.fillStyle = ink.soft;
        outside(ctx, letter, spot, cy, radius + 68);
      });
      return;
    }
    case 'ticks': {
      const spots = onArc(v.count, radius, cy, 34);
      const gap = v.count > 1 ? Math.hypot(spots[1]!.x - spots[0]!.x, spots[1]!.y - spots[0]!.y) : 100;
      const r = Math.max(5, Math.min(47, gap / 2 - 5));
      track();
      for (const { x, y } of spots) { disc(ctx, x, y, r, ink.on); if (r > 11) tick(ctx, x, y, r * 1.06, ink.onTick); }
      return;
    }
    case 'dots': {
      const spots = onArc(v.on.length, radius, cy, 14);
      const r = Math.min(18, 0.4 * radius * (ARC.from - ARC.to) * (Math.PI / 180) / Math.max(1, v.on.length - 1));
      spots.forEach(({ x, y }, i) => (v.on[i] ? disc(ctx, x, y, r, ink.on) : disc(ctx, x, y, r - 2.5, ink.off, ink.edge, 4.5)));
      return;
    }
    case 'belts': {
      const colours = ['#ffffff', '#e3b929', '#3f9443', '#2c64a0', '#7a4a2b', '#171a20'];
      const each = (ARC.from - ARC.to) / BELTS.length;
      BELTS.forEach((belt, i) => {
        const from = ARC.from - i * each - 4.5;
        const to = ARC.from - (i + 1) * each + 4.5;
        const mine = i <= v.reached;
        // White on a pale sky and black on a dark one need an edge.
        if (mine) bow(ctx, cy, radius, from, to, 44, ink === LIGHT ? 'rgba(23,31,51,0.45)' : 'rgba(255,255,255,0.45)');
        bow(ctx, cy, radius, from, to, mine ? 38 : 14, mine ? colours[i]! : ink.track);
        ctx.font = font(i === v.reached ? 800 : 600, 32);
        ctx.fillStyle = i === v.reached ? ink.ink : ink.soft;
        const angle = (from + to) / 2;
        outside(ctx, belt.name, { angle, x: 0, y: 0 }, cy, radius + (Math.abs(angle - 90) < 30 ? 54 : Math.abs(angle - 90) < 65 ? 50 : 32));
      });
      return;
    }
    case 'bars': {
      const inner = radius - 44;
      onArc(v.values.length, radius, cy).forEach((spot, i) => {
        const { pct, letter } = v.values[i]!;
        const at = (spot.angle * Math.PI) / 180;
        const line = (length: number, colour: string) => {
          ctx.beginPath();
          ctx.moveTo(MID + inner * Math.cos(at), cy - inner * Math.sin(at));
          ctx.lineTo(MID + (inner + length) * Math.cos(at), cy - (inner + length) * Math.sin(at));
          ctx.lineCap = 'round';
          ctx.lineWidth = 40;
          ctx.strokeStyle = colour;
          ctx.stroke();
        };
        line(70, ink.track);
        if (pct > 0) line(Math.max(1, (70 * Math.min(100, pct)) / 100), ink.on);
        ctx.font = font(700, 32);
        ctx.fillStyle = ink.soft;
        outside(ctx, letter, spot, cy, radius + 74);
      });
      return;
    }
    case 'progress': {
      bow(ctx, cy, radius, ARC.from, ARC.to, 26, ink.track);
      if (v.pct > 0) bow(ctx, cy, radius, ARC.from, ARC.from - ((ARC.from - ARC.to) * Math.min(100, v.pct)) / 100, 26, ink.on);
      return;
    }
    case 'people': {
      const names = v.names.slice(0, 10);
      track();
      const spots = onArc(names.length, radius, cy, 30);
      // Ten in a family sit side by side on a smaller arc.
      const r = spots.length > 1 ? Math.min(56, Math.hypot(spots[1]!.x - spots[0]!.x, spots[1]!.y - spots[0]!.y) / 2 - 2) : 56;
      spots.forEach(({ x, y }, i) => {
        disc(ctx, x, y, r, '#ffffff');
        drawInitials(ctx, x, y, r, 5, [...names[i]!].slice(0, 2).join('').toUpperCase(), Math.max(30, Math.round(r * 0.6)));
      });
      return;
    }
    default: track();
  }
}

/** The same number of lines, as even as they go, so no word is left on a line of its own. */
function balanced(ctx: Ctx, words: string, width: number): string[] {
  const rows = wrapText(ctx, words, width);
  if (rows.length < 2) return rows;
  let best = rows;
  for (let w = width - 20; w > width / 2; w -= 20) {
    const next = wrapText(ctx, words, w);
    if (next.length > rows.length) break;
    best = next;
  }
  return best;
}
const text = (ctx: Ctx, words: string, o: { weight: number; px: number; line: number; colour: string; width?: number }): Part => {
  ctx.font = font(o.weight, o.px);
  const rows = balanced(ctx, words, o.width ?? ROOM);
  return { height: rows.length * o.line, draw: (y) => {
    ctx.font = font(o.weight, o.px);
    ctx.fillStyle = o.colour;
    rows.forEach((row, i) => centred(ctx, row, MID, y + i * o.line + baseline(o.px, o.line)));
  } };
};
const panel = (ctx: Ctx, y: number, height: number, ink: Ink) => { pillShape(ctx, CARD.side, y, ROOM, height, 40); ctx.fillStyle = ink.panel; ctx.fill(); };

function statsPart(ctx: Ctx, items: NonNullable<ShareCard['stats']>, ink: Ink): Part {
  const cell = ROOM / items.length;
  const fit = (value: string, weight: number, start: number, least: number) => {
    let px = start;
    for (ctx.font = font(weight, px); ctx.measureText(value).width > cell - 36 && px > least; ctx.font = font(weight, px)) px -= 1;
    return clip(ctx, value, cell - 36);
  };
  return { height: 186, draw: (y) => {
    panel(ctx, y, 186, ink);
    items.forEach((item, i) => {
      const x = CARD.side + (i + 0.5) * cell;
      if (i) { ctx.fillStyle = ink.rule; ctx.fillRect(CARD.side + i * cell - 1, y + 34, 2, 118); }
      ctx.fillStyle = ink.ink;
      centred(ctx, fit(item.value, 600, 66, 34), x, y + 92);
      ctx.fillStyle = ink.soft;
      centred(ctx, fit(item.label, 600, 33, 30), x, y + 144);
    });
  } };
}

/** Goals, the manifesto and an invite code: words that need the width, so they are on the panel. */
function wordsPart(ctx: Ctx, v: CardVisual | undefined, ink: Ink, tight: number): Part | null {
  const pad = 44;
  const inside = ROOM - 2 * pad;
  const left = CARD.side + pad;
  if (v?.kind === 'code') {
    let px = 88;
    for (ctx.font = font(800, px); spacedWidth(ctx, v.code, 0.05 * px) > inside && px > 30; ctx.font = font(800, px)) px -= 2;
    return { height: 206, draw: (y) => {
      panel(ctx, y, 206, ink);
      ctx.font = font(800, 32);
      ctx.fillStyle = ink.accent;
      centred(ctx, v.label, MID, y + 70, 4.5);
      ctx.font = font(800, px);
      ctx.fillStyle = ink.ink;
      centred(ctx, v.code, MID, y + 128 + px * 0.36, 0.05 * px);
    } };
  }
  if (v?.kind !== 'goals' && v?.kind !== 'lines') return null;
  const px = Math.max(32, Math.round(44 * tight));
  const line = Math.round(px * 1.24);
  const gap = Math.max(10, Math.round(24 * tight));
  const rows = (v.kind === 'goals' ? v.goals.map((g) => ({ words: g.title, pillar: g.pillar })) : v.lines.map((words) => ({ words, pillar: null }))).map(({ words, pillar }) => {
    ctx.font = font(800, 30);
    const tag = pillar ? spacedWidth(ctx, PILLAR[pillar].name, 2) + 26 : 0;
    ctx.font = font(700, px);
    return { pillar, tag, lines: balanced(ctx, words, inside - tag) };
  });
  const height = rows.reduce((sum, r) => sum + r.lines.length * line + 2 * gap, 20);
  return { height, draw: (top) => {
    panel(ctx, top, height, ink);
    let y = top + 10;
    rows.forEach((r, i) => {
      if (i) { ctx.fillStyle = ink.rule; ctx.fillRect(left, y - 1, inside, 2); }
      ctx.font = font(700, px);
      ctx.fillStyle = ink.ink;
      r.lines.forEach((row, n) => ctx.fillText(row, left, y + gap + n * line + baseline(px, line)));
      if (r.pillar) {
        ctx.font = font(800, 30);
        ctx.fillStyle = ink.pillar[r.pillar]!;
        spacedText(ctx, PILLAR[r.pillar].name, W - left - r.tag + 26, y + gap + (r.lines.length * line) / 2 - 20 + baseline(30, 40), 2);
      }
      y += r.lines.length * line + 2 * gap;
    });
  } };
}

/** The figure, a belt's name or the Arabic, in the middle of the arc. */
function drawFigure(ctx: Ctx, card: ShareCard, ink: Ink, cy: number, tight: number): void {
  const most = 560 * tight;
  ctx.fillStyle = ink.ink;
  if (card.arabic) {
    ctx.font = `${Math.round(140 * tight)}px 'Amiri', 'Quran Foundation Hafs', serif`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillText(card.arabic, MID, cy + 60 * tight);
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    return;
  }
  // A finished goal's "/60" would say its 60 again.
  const unit = card.unit === `/${card.value}` ? undefined : card.unit;
  const word = !card.value;
  const value = card.value ?? card.title ?? '';
  const weight = word ? 500 : 300;
  let px = Math.round((word ? 210 : 310) * tight);
  const measured = () => {
    ctx.font = font(weight, px);
    const figure = spacedWidth(ctx, value, -0.03 * px);
    const unitPx = Math.max(40, Math.min(112, px * 0.37));
    ctx.font = font(400, unitPx);
    return { figure, unitPx, unit: unit ? 10 + ctx.measureText(unit).width : 0 };
  };
  let m = measured();
  while (m.figure + m.unit > most && px > 60) { px -= 4; m = measured(); }
  // The middle of a tall figure and of a small one are at the same height.
  const y = cy - 15 * tight + px * 0.36;
  const x = MID - (m.figure + m.unit) / 2;
  ctx.font = font(weight, px);
  spacedText(ctx, value, x, y, -0.03 * px);
  if (!unit) return;
  ctx.fillStyle = ink.soft;
  ctx.font = font(400, m.unitPx);
  ctx.fillText(unit, x + m.figure + 10, y);
}

const LABEL = 0.13 * 32;
/** Everything under the name and logo. */
export function drawSkyWords(ctx: Ctx, card: ShareCard, sky: Sky): void {
  const ink = inkFor(sky);
  const footer = text(ctx, 'One day. One goal. One another.', { weight: 700, px: 38, line: 46, colour: ink.ink });
  const stats = card.stats?.length ? statsPart(ctx, card.stats, ink) : null;
  const labelText = (rows: string[], y: number) => {
    ctx.font = font(800, 32);
    ctx.fillStyle = ink.accent;
    rows.forEach((row, i) => centred(ctx, row, MID, y + i * 42, LABEL));
  };
  const labelRows = (words: string, width: number) => { ctx.font = font(800, 32); return wrapText(ctx, words, width, LABEL); };

  const v = card.visual;
  if (!card.value && !card.arabic && v?.kind !== 'belts') {
    const build = (tight: number) => {
      let px = Math.round(Math.min(150, card.titleSize ?? 150) * tight);
      for (ctx.font = font(600, px); card.title && Math.max(...card.title.split(' ').map((w) => ctx.measureText(w).width)) > ROOM; ctx.font = font(600, px)) px -= 4;
      const parts = [
        card.title && text(ctx, card.title, { weight: 600, px, line: px * 1.08, colour: ink.ink }),
        card.line && text(ctx, card.line, { weight: 600, px: 46, line: 60, colour: ink.ink }),
        card.sub && text(ctx, card.sub, { weight: 600, px: 42, line: 54, colour: ink.ink }),
        wordsPart(ctx, v, ink, tight), stats, footer,
      ].filter(Boolean) as Part[];
      const gap = Math.round(36 * tight);
      return { parts, gap, height: 42 + parts.reduce((sum, p) => sum + p.height + gap, 0) };
    };
    let made = build(1);
    for (let tight = 0.95; made.height > SKY_FOOT - HEAD - 24 && tight > 0.45; tight -= 0.05) made = build(tight);
    let y = Math.max(HEAD + 24, HEAD + (SKY_FOOT - HEAD - made.height) / 2);
    labelText(labelRows(card.label, ROOM), y + 32);
    y += 42 + made.gap;
    for (const p of made.parts) { p.draw(y); y += p.height + made.gap; }
    return;
  }

  const lines = [
    card.line && { words: card.line, px: 46, line: 60 },
    card.sub && { words: card.sub, px: 42, line: 54 },
    v?.kind === 'people' && { words: v.names.slice(0, 10).join(', '), px: 36, line: 48 },
  ].filter(Boolean) as { words: string; px: number; line: number }[];
  const build = (tight: number) => {
    const radius = ARC.radius * tight;
    const cy = ARC.top + radius;
    // One short line sits between the arc's feet; a long one starts under them.
    const foot = cy + radius * Math.sin(Math.PI / 18);
    ctx.font = font(600, 46);
    // Inside the arc a label has one line, or two broken at its dot ("FALAH FAMILY", "LAST WEEK"). A longer one goes under it.
    const halves = card.label.split(' · ');
    const inside = [[card.label], halves].find((rows) => rows.length < 3 && rows.every((row, i) => labelRows(row, (rows.length > 1 && !i ? 430 : 480) * tight).length === 1));
    const under = inside ? [] : halves.flatMap((half) => labelRows(half, ROOM));
    const between = lines.length < 2 && !under.length && (!card.line || ctx.measureText(card.line).width <= 560 * tight);
    const parts = lines.map((l) => text(ctx, l.words, { weight: 600, px: l.px, line: l.line, colour: ink.ink }));
    const top = foot + (between ? 66 : 80);
    if (under.length) parts.unshift({ height: under.length * 42 + 10, draw: (y) => labelText(under, y + 32) });
    const words = parts.reduce((sum, p) => sum + p.height, 0);
    const after = top + words + (stats ? 34 + stats.height : 0);
    return { tight, radius, cy, inside, parts, top, end: after + 36 + footer.height };
  };
  let made = build(1);
  for (let tight = 0.97; made.end > SKY_FOOT && tight > 0.5; tight -= 0.03) made = build(tight);
  const { tight, radius, cy } = made;
  drawArc(ctx, v, ink, cy, radius);
  if (made.inside) labelText(made.inside, cy - 180 * tight - (made.inside.length - 1) * 42);
  drawFigure(ctx, card, ink, cy, tight);
  let y = made.top;
  for (const p of made.parts) { p.draw(y); y += p.height; }
  if (stats) { stats.draw(y + 34); y += 34 + stats.height; }
  footer.draw(y + 36);
}
