import { BELTS } from './beltDefinitions';
import {
  CARD, SKIES, STATUS, baseline, clip, drawBackdrop, drawInitials, drawTopBar, font, loadCardFonts, loadImage, newCanvas,
  pillShape, spacedText, spacedWidth, toPng, white, wrapText, type Backdrop, type CardPerson, type Ctx, type Sky,
} from './cardCanvas';
import { drawSkyWords } from './drawSkyCard';
import { PILLAR, type CardVisual, type ShareCard } from './shareCard';

/**
 * CARD-02: draws a share card (src/lib/shareCard.ts) to the design in docs/design/share-cards-v2. Loaded only when a
 * card is being shared, so it isn't part of opening Today. With no photo it's Today's sky and arc (drawSkyCard.ts).
 */
export const CARD_W = 1080;
export const CARD_H = 1920;
const X = CARD.side;
const ROOM = CARD_W - 2 * X;
/** Nothing is written above this: the name and logo are there. */
export const CONTENT_TOP = STATUS.top + 166;

/** A piece of the card: how tall it is, and how to draw it at a height. */
export type Part = { height: number; draw: (y: number) => void };

/** Lines of one size, as the design's HTML sets them. */
export function textPart(ctx: Ctx, text: string, o: { weight: number; px: number; line: number; colour?: string; spacing?: number }): Part {
  ctx.font = font(o.weight, o.px);
  const rows = wrapText(ctx, text, ROOM, o.spacing ?? 0);
  return {
    height: rows.length * o.line,
    draw: (y) => {
      ctx.font = font(o.weight, o.px);
      ctx.fillStyle = o.colour ?? CARD.white;
      rows.forEach((row, i) => spacedText(ctx, row, X, y + i * o.line + baseline(o.px, o.line), o.spacing ?? 0));
    },
  };
}
export const labelPart = (ctx: Ctx, text: string): Part => textPart(ctx, text, { weight: 800, px: 32, line: 40, colour: CARD.teal, spacing: 0.16 * 32 });
export const footerPart = (ctx: Ctx): Part => textPart(ctx, 'One day. One goal. One another.', { weight: 700, px: 36, line: 46, colour: white(0.9) });

export function column(parts: Part[], gap: number): Part {
  return {
    height: parts.reduce((sum, p) => sum + p.height, 0) + gap * Math.max(0, parts.length - 1),
    draw: (y) => { for (const p of parts) { p.draw(y); y += p.height + gap; } },
  };
}

/** The big figure and its unit on one line, made smaller until both fit. */
function figurePart(ctx: Ctx, value: string, unit: string | undefined, start: number): Part {
  let px = start;
  const widths = () => {
    ctx.font = font(800, px);
    const figure = spacedWidth(ctx, value, -0.06 * px);
    const unitPx = Math.min(96, px * 0.4);
    ctx.font = font(700, unitPx);
    return { figure, unitPx, unit: unit ? 12 + spacedWidth(ctx, unit, -0.03 * unitPx) : 0 };
  };
  let w = widths();
  while (w.figure + w.unit > ROOM && px > 90) { px -= 10; w = widths(); }
  const line = px * 0.86;
  return {
    // A comma ("1,204") hangs below the line, so the words under it move down.
    height: line + (value.includes(',') ? px * 0.13 : 0),
    draw: (y) => {
      const at = y + baseline(px, line);
      ctx.fillStyle = CARD.white;
      ctx.font = font(800, px);
      spacedText(ctx, value, X - px * 0.02, at, -0.06 * px);
      if (!unit) return;
      ctx.font = font(700, w.unitPx);
      spacedText(ctx, unit, X + w.figure + 12, at, -0.03 * w.unitPx);
    },
  };
}

const ARABIC = "'Amiri', 'Quran Foundation Hafs', serif";

function tick(ctx: Ctx, cx: number, cy: number, size: number): void {
  const at = (v: number) => (v - 12) * (size / 24);
  ctx.strokeStyle = '#06201b';
  ctx.lineWidth = 3 * (size / 24);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + at(5), cy + at(12.5));
  ctx.lineTo(cx + at(9.5), cy + at(17));
  ctx.lineTo(cx + at(19), cy + at(7.5));
  ctx.stroke();
}
const rule = (ctx: Ctx, y: number, alpha: number) => { ctx.fillStyle = white(alpha); ctx.fillRect(X, y, ROOM, 2); };
const dot = (ctx: Ctx, cx: number, cy: number, r: number, colour: string) => { ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); };
const block = (ctx: Ctx, x: number, y: number, w: number, h: number, r: number, colour: string) => { pillShape(ctx, x, y, w, h, r); ctx.fillStyle = colour; ctx.fill(); };
const centred = (ctx: Ctx, text: string, cx: number, y: number) => { ctx.textAlign = 'center'; ctx.fillText(text, cx, y); ctx.textAlign = 'left'; };

function visualPart(ctx: Ctx, v: CardVisual, tight: number): Part {
  switch (v.kind) {
    case 'ticks': {
      // Up to ten to a row, so a day with many actions still shows every one.
      const rows = Math.max(1, Math.ceil(v.count / 10));
      const cols = Math.ceil(v.count / rows);
      const w = Math.min(160, (ROOM - 14 * (cols - 1)) / cols);
      return {
        height: rows * 64 + (rows - 1) * 14,
        draw: (y) => {
          for (let i = 0; i < v.count; i += 1) {
            const x = X + (i % cols) * (w + 14);
            const top = y + Math.floor(i / cols) * 78;
            block(ctx, x, top, w, 64, 12, CARD.teal);
            tick(ctx, x + w / 2, top + 32, 30);
          }
        },
      };
    }
    case 'week':
      return {
        height: 116,
        draw: (y) => v.days.forEach((d, i) => {
          const cx = X + 32 + (i * (ROOM - 64)) / Math.max(1, v.days.length - 1);
          dot(ctx, cx, y + 32, 32, d.day === 'on' ? CARD.teal : white(d.day === 'missed' ? 0.16 : 0.08));
          if (d.day === 'on') tick(ctx, cx, y + 32, 30);
          else if (d.day === 'missed') {
            ctx.strokeStyle = CARD.white;
            ctx.lineWidth = 3.25;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(cx - 5.5, y + 26.5); ctx.lineTo(cx + 5.5, y + 37.5);
            ctx.moveTo(cx + 5.5, y + 26.5); ctx.lineTo(cx - 5.5, y + 37.5);
            ctx.stroke();
          }
          ctx.font = font(700, 32);
          ctx.fillStyle = white(CARD.soft);
          centred(ctx, d.letter, cx, y + 76 + baseline(32, 40));
        }),
      };
    case 'belts': {
      const w = (ROOM - 10 * (BELTS.length - 1)) / BELTS.length;
      const colours = ['#ffffff', '#e3b929', '#3e7d3a', '#2c64a0', '#7a4a2b', '#171a20'];
      return {
        height: 76,
        draw: (y) => BELTS.forEach((b, i) => {
          const x = X + i * (w + 10);
          const mine = i <= v.reached;
          block(ctx, x, y, w, 22, 999, mine ? colours[i]! : white(0.16));
          // White on a bright photo and black on the scrim both need an edge.
          if (mine && (i === 0 || i === BELTS.length - 1)) { pillShape(ctx, x + 1, y + 1, w - 2, 20, 999); ctx.strokeStyle = white(0.6); ctx.lineWidth = 2; ctx.stroke(); }
          ctx.font = font(700, 32);
          ctx.fillStyle = i === v.reached ? CARD.white : white(CARD.soft);
          ctx.fillText(b.name, x, y + 36 + baseline(32, 40));
        }),
      };
    }
    case 'dots': {
      // Three rows for any month, so the 31st isn't left on a row of its own.
      const cols = Math.max(10, Math.ceil(v.on.length / 3));
      const size = (ROOM - 22 * (cols - 1)) / cols;
      const rows = Math.ceil(v.on.length / cols);
      return {
        height: rows * size + (rows - 1) * 14,
        draw: (y) => v.on.forEach((on, i) => dot(ctx, X + (i % cols) * (size + 22) + size / 2, y + Math.floor(i / cols) * (size + 14) + size / 2, size / 2, on ? CARD.teal : white(0.16))),
      };
    }
    case 'bars': {
      const w = (ROOM - 14 * (v.values.length - 1)) / v.values.length;
      return {
        height: 200,
        draw: (y) => v.values.forEach((m, i) => {
          const x = X + i * (w + 14);
          const h = m.pct > 0 ? Math.max(12, 1.5 * m.pct) : 6;
          block(ctx, x, y + 150 - h, w, h, Math.min(8, h / 2), m.pct > 0 ? CARD.teal : white(0.16));
          ctx.font = font(700, 32);
          ctx.fillStyle = white(CARD.soft);
          centred(ctx, m.letter, x + w / 2, y + 160 + baseline(32, 40));
        }),
      };
    }
    case 'progress':
      return {
        height: 22,
        draw: (y) => {
          block(ctx, X, y, ROOM, 22, 999, white(0.16));
          if (v.pct > 0) block(ctx, X, y, Math.max(22, (ROOM * Math.min(100, v.pct)) / 100), 22, 999, CARD.teal);
        },
      };
    case 'people': {
      // Up to ten in a family: one row of five, or two.
      const names = v.names.slice(0, 10);
      const cols = names.length <= 5 ? names.length : Math.ceil(names.length / 2);
      const rows = Math.ceil(names.length / cols);
      const size = 128;
      const step = cols > 1 ? Math.min(206, (ROOM - size) / (cols - 1)) : 0;
      const cell = step || ROOM;
      return {
        height: rows * 182 + (rows - 1) * 24,
        draw: (y) => names.forEach((name, i) => {
          const cx = X + size / 2 + (i % cols) * step;
          const top = y + Math.floor(i / cols) * 206;
          drawInitials(ctx, cx, top + size / 2, size / 2, 6, [...name].slice(0, 2).join('').toUpperCase(), 36);
          ctx.font = font(700, 32);
          ctx.fillStyle = white(CARD.soft);
          // The first name stays inside the card at either edge.
          const text = clip(ctx, name, cell - 14);
          const half = ctx.measureText(text).width / 2;
          centred(ctx, text, Math.min(CARD_W - X - half, Math.max(X + half, cx)), top + 140 + baseline(32, 42));
        }),
      };
    }
    case 'goals': {
      const px = Math.round(46 * tight);
      const line = Math.round(56 * tight);
      const pad = Math.round(24 * tight);
      const rows = v.goals.map((g) => {
        const { name, colour } = PILLAR[g.pillar];
        ctx.font = font(800, 30);
        const tagW = spacedWidth(ctx, name, 2.4);
        ctx.font = font(700, px);
        return { name, colour, tagW, text: wrapText(ctx, g.title, ROOM - 48 - 26 - tagW) };
      });
      return {
        height: rows.reduce((sum, r) => sum + 2 + 2 * pad + r.text.length * line, 0),
        draw: (y) => rows.forEach((r) => {
          const h = r.text.length * line;
          const mid = y + 2 + pad + h / 2;
          rule(ctx, y, 0.2);
          dot(ctx, X + 11, mid, 11, r.colour);
          ctx.font = font(700, px);
          ctx.fillStyle = CARD.white;
          r.text.forEach((row, i) => ctx.fillText(row, X + 48, y + 2 + pad + i * line + baseline(px, line)));
          ctx.font = font(800, 30);
          ctx.fillStyle = r.colour;
          spacedText(ctx, r.name, CARD_W - X - r.tagW, mid - 16 + baseline(30, 32), 2.4);
          y += 2 + 2 * pad + h;
        }),
      };
    }
    case 'lines': {
      const px = Math.round(42 * tight);
      const parts = v.lines.map((l) => textPart(ctx, l, { weight: 700, px, line: Math.round(52 * tight) }));
      const pad = Math.round(20 * tight);
      return {
        height: parts.reduce((sum, p) => sum + p.height + 2 + 2 * pad, 0),
        draw: (y) => parts.forEach((p) => { rule(ctx, y, 0.22); p.draw(y + 2 + pad); y += p.height + 2 + 2 * pad; }),
      };
    }
    case 'code': {
      const inside = ROOM - 84;
      let px = 88;
      for (ctx.font = font(800, px); spacedWidth(ctx, v.code, 0.06 * px) > inside && px > 30; ctx.font = font(800, px)) px -= 2;
      return {
        height: 212,
        draw: (y) => {
          block(ctx, X, y, ROOM, 212, 16, white(0.14));
          pillShape(ctx, X + 1, y + 1, ROOM - 2, 210, 15);
          ctx.strokeStyle = white(0.3);
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.font = font(800, 32);
          ctx.fillStyle = CARD.teal;
          spacedText(ctx, v.label, X + 42, y + 36 + baseline(32, 40), 0.14 * 32);
          ctx.font = font(800, px);
          ctx.fillStyle = CARD.white;
          spacedText(ctx, v.code, X + 42, y + 82 + baseline(px, 92), 0.06 * px);
        },
      };
    }
  }
}

function statsPart(ctx: Ctx, items: { value: string; label: string }[]): Part {
  const cell = ROOM / Math.max(3, items.length);
  return {
    height: 148,
    draw: (y) => {
      rule(ctx, y, 0.22);
      items.forEach((s, i) => {
        const x = X + i * cell;
        let px = 60;
        for (ctx.font = font(300, px); ctx.measureText(s.value).width > cell - 20 && px > 34; ctx.font = font(300, px)) px -= 2;
        ctx.fillStyle = CARD.white;
        ctx.fillText(clip(ctx, s.value, cell - 20), x, y + 34 + baseline(60, 68));
        let small = 34;
        for (ctx.font = font(600, small); ctx.measureText(s.label).width > cell - 16 && small > 30; ctx.font = font(600, small)) small -= 1;
        ctx.fillStyle = white(CARD.soft);
        ctx.fillText(clip(ctx, s.label, cell - 16), x, y + 104 + baseline(small, 44));
      });
    },
  };
}

/** The whole card from its parts. `tight` under 1 makes it smaller, for five long goals. */
function contentOf(ctx: Ctx, card: ShareCard, tight: number): Part {
  const head: Part[] = [labelPart(ctx, card.label)];
  if (card.value) head.push(figurePart(ctx, card.value, card.unit, Math.round((card.value.startsWith('₦') ? 300 : 380) * tight)));
  if (card.title) {
    let px = Math.round((card.titleSize ?? 150) * tight);
    // One long word ("Yellow") must fit on one line.
    for (ctx.font = font(800, px); Math.max(...card.title.split(' ').map((w) => spacedWidth(ctx, w, -0.05 * px))) > ROOM; ctx.font = font(800, px)) px -= 6;
    head.push(textPart(ctx, card.title, { weight: 800, px, line: px * (px > 200 ? 0.86 : 0.97), spacing: -0.05 * px }));
  }
  if (card.arabic) {
    const text = card.arabic;
    head.push({ height: 250, draw: (y) => {
      ctx.font = `150px ${ARABIC}`;
      ctx.fillStyle = CARD.white;
      ctx.direction = 'rtl';
      ctx.textAlign = 'left';
      ctx.fillText(text, X, y + 180);
      ctx.direction = 'ltr';
    } });
  }
  if (card.line) head.push(textPart(ctx, card.line, { weight: 700, px: 56, line: 66, spacing: -0.56 }));
  if (card.sub) head.push(textPart(ctx, card.sub, { weight: 600, px: 44, line: 56, colour: white(0.88) }));
  return column([
    column(head, 6),
    ...(card.visual ? [visualPart(ctx, card.visual, tight)] : []),
    ...(card.stats?.length ? [statsPart(ctx, card.stats)] : []),
    footerPart(ctx),
  ], CARD.gap);
}

/** The sky as it is, with no scrim. Its own colours stand in when the picture can't be loaded. */
function drawSky(ctx: Ctx, sky: Sky, picture: HTMLImageElement | null): void {
  const g = ctx.createLinearGradient(0, 0, 0, CARD_H);
  const colours = { sunrise: ['#8ca8da', '#ffe1e0', '#fff3b8'], day: ['#5f9bdd', '#c8ebff', '#fbe6c4'], dusk: ['#081738', '#2f3a6e', '#6b3f5c'] }[sky];
  colours.forEach((c, i) => g.addColorStop(i / 2, c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  if (!picture) return;
  const scale = Math.max(CARD_W / picture.naturalWidth, CARD_H / picture.naturalHeight);
  const [w, h] = [picture.naturalWidth * scale, picture.naturalHeight * scale];
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture, (CARD_W - w) / 2, (CARD_H - h) / 2, w, h);
}

export type CardOptions = { person?: CardPerson | null; photo?: Backdrop | null; /** Which sky (`stylesFor`), or the card's own; a photo wins over it. */ style?: string };

/** Draws the card and returns it as a PNG. */
export async function drawShareCard(card: ShareCard, { person = null, photo = null, style }: CardOptions = {}): Promise<Blob> {
  const sky: Sky = style && style in SKIES ? style as Sky : card.sky;
  const [, picture] = await Promise.all([
    loadCardFonts(),
    photo ? null : loadImage(SKIES[sky]),
    card.arabic ? document.fonts?.load("150px 'Amiri'", card.arabic).catch(() => undefined) : null,
  ]);
  const { canvas, ctx } = newCanvas(CARD_W, CARD_H);
  ctx.textBaseline = 'alphabetic';
  const who = card.community ? 'all' : person;
  if (!photo) {
    drawSky(ctx, sky, picture);
    await drawTopBar(ctx, CARD_W, who, STATUS.top, sky === 'dusk' ? 'dark' : 'light');
    drawSkyWords(ctx, card, sky);
    return toPng(canvas);
  }
  let content = contentOf(ctx, card, 1);
  for (let tight = 0.95; content.height > CARD_H - STATUS.bottom - CONTENT_TOP && tight > 0.5; tight -= 0.05) content = contentOf(ctx, card, tight);
  const top = CARD_H - STATUS.bottom - content.height;
  drawBackdrop(ctx, CARD_W, CARD_H, photo, top, true, STATUS.top);
  await drawTopBar(ctx, CARD_W, who, STATUS.top);
  content.draw(top);
  return toPng(canvas);
}
