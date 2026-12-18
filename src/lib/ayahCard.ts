import logoOnLightUrl from '../assets/brand/wmt-coloured-on-light.svg';
import { surahName } from './surahNames';
import type { AyahWord } from './quranAyah';

/**
 * Muheez (via #27, 6 Dec): Share an ayah as a WMT card, made in the browser (nothing is uploaded).
 * 1080×1350 for the feed and WhatsApp, 1080×1920 for status and stories. The ayah in the reader's Hafs
 * font, unchanged, with its number as in print; the translation in the member's language when there is
 * one; "Al-Baqarah · 2:6"; the translator and source in small type; the official logo; the address.
 * Long ayat shrink to fit; an ayah too long for one card says so (the sheet offers Arabic only or the link).
 */
export type CardSize = 'feed' | 'story';
export const CARD_SIZES: Record<CardSize, { w: number; h: number; label: string }> = {
  feed: { w: 1080, h: 1350, label: 'Feed and WhatsApp (1080×1350)' },
  story: { w: 1080, h: 1920, label: 'Status and stories (1080×1920)' },
};

export type AyahCard = {
  key: string;            // "2:6"
  arabic: string;         // the ayah as the reader shows it
  words?: AyahWord[];
  translation?: string;   // plain text, already in the member's language
  /** Muheez (6 Dec): sources are credited once in WMT (Settings), not on every card. */
  credit?: string;
  size: CardSize;
};
export type AyahCardResult = { blob: Blob } | { tooLong: true };

const TINT = '#eef4f2';
const INK = '#171a20';
const SOFT = '#3d4146';
const LABEL = '#0b5a50';
const ARABIC_FONT = "'Quran Foundation Hafs', 'Amiri', serif";
const M = 96;
const HAFS_URL = 'https://verses.quran.foundation/fonts/quran/hafs/uthmanic_hafs/UthmanicHafs1Ver18.woff2';

/** The reader's Hafs font, loaded for the canvas wherever the card is made. */
let hafs: Promise<unknown> | undefined;
function loadHafs() {
  if (typeof FontFace === 'undefined') return Promise.resolve();
  hafs ??= new FontFace('Quran Foundation Hafs', `url(${HAFS_URL}) format('woff2')`).load()
    .then((font) => { document.fonts.add(font); }, () => { hafs = undefined; });
  return hafs;
}

const arabicDigits = (n: string) => n.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
/** The ayah number as printed at its end: ﴿٦﴾. */
export const ayahMarker = (key: string) => '﴿' + arabicDigits(key.split(':')[1] ?? '') + '﴾';

/** Some Hafs responses already carry their printed ayah number. Leave their text intact. */
export function arabicWithAyahNumber(arabic: string, key: string): string {
  const number = key.split(':')[1] ?? '';
  const ending = arabic.trimEnd().replace(/[\u061c\u200e\u200f\u2066-\u2069]/g, '');
  const digits = ending.match(/([0-9٠-٩۰-۹]+)\s*[﴾﴿۝]?$/u)?.[1];
  const normalized = digits?.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) - (digit <= '٩' ? 0x0660 : 0x06f0)));
  if (normalized === number || ending.endsWith('۝')) return arabic;
  return `${arabic} ${ayahMarker(key)}`;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out;
}

/** The largest size from `sizes` at which the text fits the box; null if none does. */
function fit(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, sizes: number[], width: number, height: number, leading: number) {
  for (const px of sizes) {
    ctx.font = font(px);
    const rows = wrap(ctx, text, width);
    if (rows.length * px * leading <= height) return { px, rows };
  }
  return null;
}

const logo = () => new Promise<HTMLImageElement | null>((resolve) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => resolve(null);
  img.src = logoOnLightUrl;
});

export const canUseWordCard = (words?: AyahWord[]) =>
  Boolean(words?.length && words.length <= 20 && words.every((word) => word.meaning));

async function drawWordLayout(ctx: CanvasRenderingContext2D, card: AyahCard, W: number, H: number) {
  const words = card.words;
  if (!canUseWordCard(words) || !words) return false;
  const cols = Math.min(words.length, 4);
  const width = (W - M * 2) / cols;
  const cell = 126;
  const gridTop = 250;
  const translationTop = gridTop + Math.ceil(words.length / cols) * cell + 55;
  const full = card.translation
    ? fit(ctx, card.translation, (px) => `400 ${px}px Manrope, sans-serif`, [39, 35, 31, 27, 24],
      W - 2 * M, H - 130 - translationTop, 1.45)
    : null;
  if (card.translation && !full) return false;

  const layout = words.map((word) => {
    const arabic = [52, 45, 38, 32, 27].find((px) => {
      ctx.font = `${px}px ${ARABIC_FONT}`;
      return ctx.measureText(word.arabic).width <= width - 16;
    });
    const meaning = fit(ctx, word.meaning!, (px) => `400 ${px}px Manrope, sans-serif`,
      [24, 22, 19], width - 16, 49, 1.25);
    return { word, arabic, meaning };
  });
  if (layout.some(({ arabic, meaning }) => !arabic || !meaning)) return false;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '600 46px Manrope, sans-serif';
  ctx.fillText(`${surahName(card.key)} ${card.key}`, M, 145);
  const mark = await logo();
  if (mark) ctx.drawImage(mark, W - M - 125, 101, 125, 125 * (275 / 372));

  layout.forEach(({ word, arabic, meaning }, index) => {
    const x = W - M - width * (index % cols + 0.5);
    const y = gridTop + Math.floor(index / cols) * cell;
    ctx.textAlign = 'center';
    ctx.direction = 'rtl';
    ctx.fillStyle = INK;
    ctx.font = `${arabic}px ${ARABIC_FONT}`;
    ctx.fillText(word.arabic, x, y + 28);
    ctx.direction = 'ltr';
    ctx.fillStyle = SOFT;
    ctx.font = `400 ${meaning!.px}px Manrope, sans-serif`;
    meaning!.rows.forEach((row, line) => ctx.fillText(row, x, y + 74 + line * meaning!.px * 1.25));
    ctx.strokeStyle = '#dce6e2';
    ctx.beginPath();
    ctx.moveTo(x - width / 2 + 10, y + cell - 9);
    ctx.lineTo(x + width / 2 - 10, y + cell - 9);
    ctx.stroke();
  });

  ctx.textAlign = 'left';
  if (full) {
    ctx.fillStyle = INK;
    ctx.font = `400 ${full.px}px Manrope, sans-serif`;
    full.rows.forEach((row, index) => ctx.fillText(row, M, translationTop + full.px * (index * 1.45 + 0.5)));
  }
  ctx.fillStyle = LABEL;
  ctx.font = '600 30px Manrope, sans-serif';
  ctx.fillText('wemovetomorrow.com', M, H - 85);
  return true;
}

async function encodeCard(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((value) => value ? resolve(value) : reject(new Error('no_image')), 'image/png'));
  return { blob };
}

export async function drawAyahCard(card: AyahCard): Promise<AyahCardResult> {
  const { w: W, h: H } = CARD_SIZES[card.size];
  await Promise.all([
    loadHafs(),
    // If that can't be reached, this draws the ayah, never the phone's own font (routes/quran/quranFont.css).
    document.fonts?.load("40px 'Amiri'", 'قُلۡ').catch(() => undefined),
    ...['400', '600', '700'].map((weight) => document.fonts?.load(`${weight} 40px Manrope`).catch(() => undefined)),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no_canvas');
  if (await drawWordLayout(ctx, card, W, H)) return encodeCard(canvas);

  // Layout: logo, then the ayah and its translation in the middle, then the reference, credit and address.
  const top = 300;
  const bottom = H - 300;
  const room = bottom - top;
  const textWidth = W - 2 * M;
  const arabic = arabicWithAyahNumber(card.arabic, card.key);
  // Make room for the actual translation rather than reserving a fixed share of the card.
  let ar: ReturnType<typeof fit> = null;
  let tr: ReturnType<typeof fit> = null;
  for (const px of [128, 112, 96, 84, 76, 68, 60, 54, 48, 44, 40, 36]) {
    ctx.direction = 'rtl';
    ar = fit(ctx, arabic, (size) => `${size}px ${ARABIC_FONT}`, [px], textWidth, room, 1.75);
    ctx.direction = 'ltr';
    if (!ar) continue;
    if (!card.translation) break;
    tr = fit(ctx, card.translation, (size) => `400 ${size}px Manrope, sans-serif`,
      [56, 50, 44, 40, 36, 33, 30, 27], textWidth, room - ar.rows.length * ar.px * 1.75 - 48, 1.45);
    if (tr) break;
  }
  if (!ar || (card.translation && !tr)) return { tooLong: true };

  ctx.fillStyle = TINT;
  ctx.fillRect(0, 0, W, H);
  const mark = await logo();
  if (mark) ctx.drawImage(mark, M, 110, 200, 200 * (275 / 372));

  const arabicHeight = ar.rows.length * ar.px * 1.75;
  const translationHeight = tr ? 48 + tr.rows.length * tr.px * 1.45 : 0;
  let y = top + Math.max(0, (room - arabicHeight - translationHeight) / 2);
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  ctx.font = `${ar.px}px ${ARABIC_FONT}`;
  for (const row of ar.rows) { ctx.fillText(row, W / 2, y + ar.px * 0.875); y += ar.px * 1.75; }
  ctx.direction = 'ltr';
  if (tr) {
    y += 48;
    ctx.fillStyle = SOFT;
    ctx.font = `400 ${tr.px}px Manrope, sans-serif`;
    for (const row of tr.rows) { ctx.fillText(row, W / 2, y + tr.px * 0.72); y += tr.px * 1.45; }
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = LABEL;
  ctx.font = '700 40px Manrope, sans-serif';
  ctx.fillText(`${surahName(card.key)} · ${card.key}`, M, H - 210);
  ctx.fillStyle = SOFT;
  ctx.font = '400 28px Manrope, sans-serif';
  if (card.credit) ctx.fillText(card.credit, M, H - 160);
  ctx.font = '600 30px Manrope, sans-serif';
  ctx.fillText('wemovetomorrow.com', M, H - 100);

  return encodeCard(canvas);
}
