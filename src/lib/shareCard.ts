import logoOnLightUrl from '../assets/brand/wmt-coloured-on-light.svg';

/**
 * G-11: share cards (9:16, 1080 by 1920) in the app's story style (canvas "Weekly story"): an ivory
 * panel (Muheez, 12 Dec: #f8f4ea for every card, the belt included; no black-and-gold), a CAPS label, a big light number, a bold line and a muted line, the official logo and
 * "One day. One goal. One another." Drawn on a canvas in Manrope, then shared through the phone's
 * share sheet (WhatsApp status is in it) or saved on a computer. No data leaves the phone except
 * what the member chooses to share.
 */
export type ShareCard = {
  /** CAPS label, e.g. "PERFECT DAY". */
  label: string;
  /** The big figure, e.g. "100" or "30". */
  value: string;
  /** Next to the figure, e.g. "%" or "days". */
  unit?: string;
  /** The bold line under it. */
  line: string;
  /** The muted line, e.g. the date. */
  sub?: string;
  /** Panel colours (tokens: tint and label of the area). */
  tint?: string;
  accent?: string;
};

/** Cards the app offers. */
export function perfectDayCard(day: string, done: number): ShareCard {
  return {
    label: 'PERFECT DAY',
    value: '100',
    unit: '%',
    line: `All ${done} actions done. Alhamdulillah.`,
    sub: new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`)),
  };
}
export function streakCard(days: number): ShareCard {
  return { label: 'STREAK', value: String(days), unit: days === 1 ? 'day' : 'days', line: 'On track every day, in a row.', sub: 'Keep going, one day at a time.' };
}
export function beltCard(belt: string, nextName?: string, nextXp?: number): ShareCard {
  return {
    label: 'NEW BELT',
    value: belt,
    line: `I reached the ${belt} belt.`,
    sub: nextName && nextXp ? `Next: ${nextName} at ${nextXp.toLocaleString('en-GB')} XP` : 'The highest belt there is.',
  };
}

/** G-13: a month, after its review ("March", 22 of 28 days, 4 perfect, 3 of 4 goals hit). */
export function monthCard(name: string, onTrack: number, counted: number, perfect: number, hit: number, goals: number): ShareCard {
  const extras = [perfect ? `${perfect} perfect` : '', goals ? `${hit} of ${goals} goals hit` : ''].filter(Boolean).join(' · ');
  return {
    label: name.toUpperCase(),
    value: String(onTrack),
    unit: `of ${counted} days`,
    line: 'On track this month.',
    sub: extras || 'One day at a time.',
  };
}

/** G-13: the year Wrapped. */
export function wrappedCard(year: number, onTrack: number, counted: number, bestStreak: number, perfect: number): ShareCard {
  return {
    label: `${year} WRAPPED`,
    value: onTrack.toLocaleString('en-GB'),
    unit: `of ${counted.toLocaleString('en-GB')} days`,
    line: 'On track this year.',
    sub: `Longest run ${bestStreak.toLocaleString('en-GB')} days · ${perfect.toLocaleString('en-GB')} perfect days`,
  };
}

export const STREAK_MILESTONES = [7, 30, 100, 365];

const W = 1080;
const H = 1920;
/** The card colours: ivory behind, and text that passes WCAG AA on it (checked in the tests). */
export const CARD_COLOURS = { ivory: '#f8f4ea', label: '#0b5a50', ink: '#171a20', soft: '#3d4146' } as const;
const TINT = CARD_COLOURS.ivory;
const LABEL = CARD_COLOURS.label;
const INK = CARD_COLOURS.ink;
const SOFT = CARD_COLOURS.soft;

/** Wraps text into lines that fit a width. */
function lines(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

async function logo(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = logoOnLightUrl; // the official logo for light backgrounds
  });
}

/** Draws the card and returns it as a PNG. */
export async function drawShareCard(card: ShareCard): Promise<Blob> {
  await Promise.all(['300', '600', '700'].map((w) => document.fonts?.load(`${w} 64px Manrope`).catch(() => undefined)));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no_canvas');
  ctx.fillStyle = card.tint ?? TINT;
  ctx.fillRect(0, 0, W, H);

  const mark = await logo();
  if (mark) ctx.drawImage(mark, 96, 110, 220, 220 * (275 / 372));

  const x = 96;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = card.accent ?? LABEL;
  ctx.font = '700 40px Manrope, sans-serif';
  ctx.fillText(card.label.split('').join(String.fromCharCode(8202)), x, 760);

  ctx.fillStyle = INK;
  const big = card.value.length > 4 ? 200 : 320;
  ctx.font = `300 ${big}px Manrope, sans-serif`;
  ctx.fillText(card.value, x - 12, 760 + big * 0.95);
  let below = 0;
  if (card.unit) {
    const w = ctx.measureText(card.value).width;
    ctx.font = '400 96px Manrope, sans-serif';
    if (x + w + 8 + ctx.measureText(card.unit).width <= W - x) {
      ctx.fillText(card.unit, x + w + 8, 760 + big * 0.95);
    } else {
      // A long unit ("of 330 days") goes under the figure rather than off the card.
      below = 120;
      ctx.fillText(card.unit, x, 760 + big * 0.95 + below);
    }
  }

  let y = 760 + big * 0.95 + 150 + below;
  ctx.font = '700 64px Manrope, sans-serif';
  for (const l of lines(ctx, card.line, W - 2 * x)) {
    ctx.fillText(l, x, y);
    y += 84;
  }
  if (card.sub) {
    y += 24;
    ctx.fillStyle = SOFT;
    ctx.font = '400 44px Manrope, sans-serif';
    for (const l of lines(ctx, card.sub, W - 2 * x)) {
      ctx.fillText(l, x, y);
      y += 62;
    }
  }

  ctx.fillStyle = SOFT;
  ctx.font = '500 36px Manrope, sans-serif';
  ctx.fillText('We Move Tomorrow · One day. One goal. One another.', x, H - 120);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no_image'))), 'image/png'));
}

/**
 * Shares the card: the phone's share sheet when it can share images (WhatsApp status, Instagram,
 * …), else the image is saved. Returns what happened; a member closing the sheet is 'cancelled'.
 */
export async function shareCard(card: ShareCard, draw: (c: ShareCard) => Promise<Blob> = drawShareCard): Promise<'shared' | 'saved' | 'cancelled'> {
  return shareImage(await draw(card), 'wmt-card.png', 'We Move Tomorrow');
}

/**
 * Shares a PNG through the phone's share sheet when it can share images, else saves it. Nothing is
 * uploaded. Returns what happened; closing the sheet is 'cancelled'.
 */
export async function shareImage(blob: Blob, name: string, text: string): Promise<'shared' | 'saved' | 'cancelled'> {
  const file = new File([blob], name, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], text });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
      throw err;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'saved';
}
