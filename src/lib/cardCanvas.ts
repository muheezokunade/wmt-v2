import logoUrl from '../assets/brand/wmt-coloured.svg';
import logoOnLightUrl from '../assets/brand/wmt-coloured-on-light.svg';
import logoWhiteUrl from '../assets/brand/wmt-white.svg';
import nairaUrl from '../assets/fonts/manrope-naira.woff2';

/**
 * CARD-02 (docs/design/share-cards-v2): drawing the share cards on the phone. A photo or one of the app's
 * skies fills the card, a dark scrim goes over it, and everything is written in Manrope. Nothing is uploaded.
 */
export type Sky = 'sunrise' | 'day' | 'dusk';
export const SKIES: Record<Sky, string> = {
  sunrise: '/img/theme/dawn-sunrise-2x.webp',
  day: '/img/theme/dawn-day-2x.webp',
  dusk: '/img/sign-in-2x.webp',
};
export const CARD = { teal: '#2fbf9f', white: '#ffffff', night: '#0d1020', scrim: [8, 10, 20] as const, soft: 0.78, side: 64, top: 84, bottom: 120, gap: 44 } as const;
/** N-56: WhatsApp draws over the top and bottom of a full-screen picture, so nothing is written in the first 220 px or the last 250. */
export const STATUS = { top: 220, bottom: 250 } as const;
export const white = (alpha: number) => `rgba(255,255,255,${alpha})`;
export type Backdrop = CanvasImageSource & { width: number; height: number };
export type Ctx = CanvasRenderingContext2D;

// Manrope's own ascent and descent, so a line sits where the design's HTML puts it.
const ASCENT = 1.066;
const DESCENT = 0.3;
/** Where text sits in a CSS line box: the baseline's distance from the top of the line. */
export const baseline = (px: number, lineHeight: number) => (lineHeight - (ASCENT + DESCENT) * px) / 2 + ASCENT * px;

let naira: Promise<unknown> | undefined;
/** Manrope in every weight the cards use, with its own naira sign. */
export async function loadCardFonts(): Promise<void> {
  if (typeof FontFace !== 'undefined' && document.fonts) {
    naira ??= new FontFace('Manrope Naira', `url(${nairaUrl}) format('woff2')`, { unicodeRange: 'U+20A6', weight: '200 800' }).load()
      .then((font) => { document.fonts.add(font); }, () => { naira = undefined; });
  }
  await Promise.all([naira, ...['300', '500', '600', '700', '800'].map((w) => document.fonts?.load(`${w} 64px Manrope`).catch(() => undefined))]);
}
export const font = (weight: number, px: number) => `${weight} ${px}px 'Manrope Naira', Manrope, sans-serif`;

/** Letter spacing in px, drawn glyph by glyph: canvas letterSpacing is missing on many iPhones. */
export function spacedWidth(ctx: Ctx, text: string, spacing: number): number {
  return ctx.measureText(text).width + spacing * [...text].length;
}
export function spacedText(ctx: Ctx, text: string, x: number, y: number, spacing: number): void {
  if (!spacing) { ctx.fillText(text, x, y); return; }
  let before = '';
  [...text].forEach((letter, i) => {
    // Measured from the start each time, so pairs keep their kerning.
    ctx.fillText(letter, x + ctx.measureText(before + letter).width - ctx.measureText(letter).width + i * spacing, y);
    before += letter;
  });
}

/** Breaks text into lines that fit, and a word that is wider than a whole line into pieces. */
export function wrapText(ctx: Ctx, text: string, width: number, spacing = 0): string[] {
  const out: string[] = [];
  let line = '';
  const fits = (value: string) => spacedWidth(ctx, value, spacing) <= width;
  for (let word of text.split(/\s+/).filter(Boolean)) {
    if (fits(line ? `${line} ${word}` : word)) { line = line ? `${line} ${word}` : word; continue; }
    if (line) out.push(line);
    while (!fits(word) && [...word].length > 1) {
      const letters = [...word];
      let n = letters.length - 1;
      while (n > 1 && !fits(letters.slice(0, n).join(''))) n -= 1;
      out.push(letters.slice(0, n).join(''));
      word = letters.slice(n).join('');
    }
    line = word;
  }
  if (line) out.push(line);
  return out;
}

/** One line, cut with "…" when it's too long. */
export function clip(ctx: Ctx, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  const letters = [...text];
  while (letters.length && ctx.measureText(`${letters.join('').trimEnd()}…`).width > width) letters.pop();
  return `${letters.join('').trimEnd()}…`;
}

export function pillShape(ctx: Ctx, x: number, y: number, w: number, h: number, radius: number): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const images = new Map<string, Promise<HTMLImageElement | null>>();
export function loadImage(url: string): Promise<HTMLImageElement | null> {
  const known = images.get(url);
  if (known) return known;
  const loading = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => { images.delete(url); resolve(null); };
    img.src = url;
  });
  images.set(url, loading);
  return loading;
}

const channel = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const luminance = ([r, g, b]: readonly [number, number, number] | readonly number[]) => 0.2126 * channel(r!) + 0.7152 * channel(g!) + 0.0722 * channel(b!);
export const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** How dark the scrim must be over a colour for a text colour to reach `ratio`; never lighter than `least`. */
export function scrimFor(behind: readonly number[], text: readonly number[], ratio: number, least: number): number {
  for (let alpha = least; alpha < 0.95; alpha += 0.01) {
    const mixed = behind.map((c, i) => c * (1 - alpha) + CARD.scrim[i]! * alpha);
    if (contrast(luminance(text), luminance(mixed)) >= ratio) return alpha;
  }
  return 0.95;
}

/** The brightest patch of the card between two heights: what the text there has to stand out from. */
function brightest(ctx: Ctx, w: number, from: number, to: number): number[] {
  const small = document.createElement('canvas');
  small.width = 12;
  small.height = 6;
  const s = small.getContext('2d', { willReadFrequently: true });
  if (!s) return [255, 255, 255];
  s.imageSmoothingQuality = 'high';
  s.drawImage(ctx.canvas, 0, from, w, Math.max(1, to - from), 0, 0, 12, 6);
  const { data } = s.getImageData(0, 0, 12, 6);
  let best = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    const here = [data[i]!, data[i + 1]!, data[i + 2]!];
    if (luminance(here) > luminance(best)) best = here;
  }
  return best;
}

const TEAL_RGB = [47, 191, 159];
const ease = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

/**
 * The photo (or sky) filling the card, then the scrim. On the app's skies it is the design's own scrim. A member's
 * photo can be far brighter than a sky, as when it's taken in the sun, so there it is darkened, gradually, until
 * the words and the logo can be read: 4.5:1 for the smallest words, 3:1 for the logo.
 */
export function drawBackdrop(ctx: Ctx, w: number, h: number, picture: Backdrop | null, contentTop: number, photo: boolean, bar: number = CARD.top): void {
  ctx.fillStyle = CARD.night;
  ctx.fillRect(0, 0, w, h);
  if (picture) {
    const scale = Math.max(w / picture.width, h / picture.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(picture, (w - picture.width * scale) / 2, (h - picture.height * scale) / 2, picture.width * scale, picture.height * scale);
  }
  // The design: 1,560 px from the bottom, 0% → 50% at 22% → 82% at 48% → 95%.
  const height = Math.min(1560, h - 180);
  const planned = (y: number) => {
    const t = (y - (h - height)) / height;
    if (t <= 0) return 0;
    if (t < 0.22) return (t / 0.22) * 0.5;
    if (t < 0.48) return 0.5 + ((t - 0.22) / 0.26) * 0.32;
    return 0.82 + ((t - 0.48) / 0.52) * 0.13;
  };
  // What the words need over this picture, and what the name and logo need.
  const ratio = photo ? 4.5 : 3;
  const words = scrimFor(brightest(ctx, w, contentTop, h), TEAL_RGB, ratio, 0);
  const top = photo ? scrimFor(brightest(ctx, w, bar - 20, bar + 145), [255, 255, 255], 3, 0) : 0;
  const alpha = (y: number) => Math.max(
    planned(y),
    words * ease((y - (contentTop - 420)) / 400),
    top * (1 - ease((y - (bar + 140)) / 260)),
    // Between the two, a bright photo keeps a little of the shade, so there's no light stripe.
    Math.min(top, words) * 0.35,
  );
  const g = ctx.createLinearGradient(0, 0, 0, h);
  for (let i = 0; i <= 60; i += 1) g.addColorStop(i / 60, `rgba(${CARD.scrim.join(',')},${alpha((i / 60) * h).toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

export type CardPerson = { name: string; meta?: string; initials: string };

const LOGOS = { scrim: logoUrl, light: logoOnLightUrl, dark: logoWhiteUrl };
/** The name pill, top left, and the logo, top right. `all` is a community card: no one member's name on it. */
export async function drawTopBar(ctx: Ctx, w: number, person: CardPerson | 'all' | null, bar: number = CARD.top, behind: keyof typeof LOGOS = 'scrim'): Promise<void> {
  // N-55: on a status card the name and family are 34 px or more, so they read at a phone's size.
  const big = bar !== CARD.top;
  const [namePx, metaPx, half] = big ? [36, 34, 58] : [30, 24, 50];
  const pill = behind === 'light' ? 'rgba(23,31,51,0.72)' : 'rgba(0,0,0,0.38)';
  const x = CARD.side;
  const logoW = 170;
  const logoH = logoW * (275 / 372);
  const mid = bar + logoH / 2;
  const mark = await loadImage(LOGOS[behind]);
  if (mark) ctx.drawImage(mark, w - x - logoW, bar, logoW, logoH);
  if (!person) return;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.direction = 'ltr';
  const room = w - 2 * x - logoW - 48;
  if (person === 'all') {
    ctx.font = font(700, namePx);
    const text = 'All WMT members';
    pillShape(ctx, x, mid - 34, ctx.measureText(text).width + 60, 68, 999);
    ctx.fillStyle = pill;
    ctx.fill();
    ctx.fillStyle = CARD.white;
    ctx.fillText(text, x + 30, mid - 18 + baseline(namePx, 36));
    return;
  }
  const textX = x + 12 + 76 + 20;
  ctx.font = font(700, namePx);
  const name = clip(ctx, person.name, room - 136);
  const nameW = ctx.measureText(name).width;
  ctx.font = font(500, metaPx);
  const meta = person.meta ? clip(ctx, person.meta, room - 136) : '';
  const width = 108 + Math.max(nameW, ctx.measureText(meta).width) + 28;
  pillShape(ctx, x, mid - half, width, 2 * half, 999);
  ctx.fillStyle = pill;
  ctx.fill();
  drawInitials(ctx, x + 12 + 38, mid, 38, 4, person.initials, 24);
  ctx.fillStyle = CARD.white;
  ctx.font = font(700, namePx);
  ctx.fillText(name, textX, (meta ? mid - (big ? 42 : 33) : mid - 18) + baseline(namePx, big ? 42 : 36));
  if (meta) {
    ctx.fillStyle = white(0.9);
    ctx.font = font(500, metaPx);
    ctx.fillText(meta, textX, mid + (big ? 0 : 3) + baseline(metaPx, big ? 42 : 30));
  }
}

/** Initials in a white circle with a teal ring. */
export function drawInitials(ctx: Ctx, cx: number, cy: number, radius: number, ring: number, text: string, px: number): void {
  ctx.beginPath();
  ctx.arc(cx, cy, radius - ring / 2, 0, Math.PI * 2);
  ctx.strokeStyle = CARD.teal;
  ctx.lineWidth = ring;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, radius - ring * 2, 0, Math.PI * 2);
  ctx.fillStyle = CARD.white;
  ctx.fill();
  ctx.fillStyle = '#171a20';
  ctx.font = font(800, px);
  ctx.textAlign = 'center';
  ctx.fillText(text, cx, cy - px * 0.7 + baseline(px, px * 1.4));
  ctx.textAlign = 'left';
}

export function newCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: Ctx } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no_canvas');
  return { canvas, ctx };
}
export const toPng = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no_image'))), 'image/png'));

/**
 * How much of a photo a card can use, and at what size: enough to fill 1080 by 1920, cut to the shapes the cards come
 * in (9:16, and 4:5 for the feed). A 48-megapixel photo is about 195 MB as it is; this is never more than 12.
 */
export function photoFit(width: number, height: number): { sx: number; sy: number; sw: number; sh: number; w: number; h: number } {
  const sw = Math.min(width, height * 0.8);
  const sh = Math.min(height, (width * 16) / 9);
  const scale = Math.min(1, Math.max(1080 / sw, 1920 / sh));
  return { sx: (width - sw) / 2, sy: (height - sh) / 2, sw, sh, w: Math.max(1, Math.round(sw * scale)), h: Math.max(1, Math.round(sh * scale)) };
}

/** The member's photo, read on the phone, the right way up and no larger than a card needs. Never stored or sent. */
export async function readPhoto(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const loading = new Image();
      loading.onload = () => resolve(loading);
      loading.onerror = () => reject(new Error('not_a_photo'));
      loading.src = url;
    });
    const fit = photoFit(img.naturalWidth, img.naturalHeight);
    const { canvas, ctx } = newCanvas(fit.w, fit.h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, fit.sx, fit.sy, fit.sw, fit.sh, 0, 0, fit.w, fit.h);
    img.src = '';
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}
/** Gives a photo's memory back at once, rather than when the browser gets round to it. */
export function dropPhoto(photo: HTMLCanvasElement | null): void {
  if (photo) { photo.width = 0; photo.height = 0; }
}
