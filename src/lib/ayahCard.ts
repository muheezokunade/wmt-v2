import {
  CARD, SKIES, baseline, drawBackdrop, drawTopBar, font, loadCardFonts, loadImage, newCanvas, spacedText, toPng, white, wrapText,
  type Backdrop, type CardPerson, type Ctx,
} from './cardCanvas';
import { surahName } from './surahNames';
import type { AyahWord } from './quranAyah';

/**
 * Muheez (via #27, 6 Dec): Share an ayah as a WMT card, made in the browser (nothing is uploaded).
 * 1080×1350 for the feed and WhatsApp, 1080×1920 for status and stories, in the share cards' look (CARD-02,
 * docs/design/share-cards-v2): her photo or the sunrise sky, a dark scrim, the ayah in the reader's own Hafs
 * font, unchanged, with its number as in print, and the translation in the member's language when there is one.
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
  /** The translation's name, after the reference (the design of 17 Dec): "Qur’an 13:11 · Sahih International". */
  credit?: string;
  person?: CardPerson | null;
  /** Her own photo behind it. It stays on the phone. */
  photo?: Backdrop | null;
  size: CardSize;
};
export type AyahCardResult = { blob: Blob } | { tooLong: true };

const ARABIC_FONT = "'Quran Foundation Hafs', 'Amiri', serif";
const M = CARD.side;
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

/** The largest size from `sizes` at which the text fits the box; null if none does. */
function fit(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, sizes: number[], width: number, height: number, leading: number) {
  for (const px of sizes) {
    ctx.font = font(px);
    const rows = wrapText(ctx, text, width);
    if (rows.length * px * leading <= height) return { px, rows };
  }
  return null;
}

export const canUseWordCard = (words?: AyahWord[]) =>
  Boolean(words?.length && words.length <= 20 && words.every((word) => word.meaning));

const LABEL_TEXT = 'FROM THE QUR’AN';
const FOOTER = 'One day. One goal. One another.';
/** Where the words end: the footer's place, above the bottom edge. */
const footerTop = (H: number) => H - (H > 1500 ? CARD.bottom : 84) - 36;
const SOFT = white(CARD.soft);

function frame(ctx: Ctx, card: AyahCard, H: number, labelTop: number) {
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = font(800, 32);
  ctx.fillStyle = CARD.teal;
  spacedText(ctx, LABEL_TEXT, M, labelTop + baseline(32, 40), 0.16 * 32);
  ctx.font = font(600, 30);
  ctx.fillStyle = SOFT;
  ctx.fillText(`${surahName(card.key)} · Qur’an ${card.key}${card.credit ? ` · ${card.credit}` : ''}`, M, footerTop(H) - 44 - 38 + baseline(30, 38));
  ctx.font = font(700, 28);
  ctx.fillStyle = white(0.9);
  ctx.fillText(FOOTER, M, footerTop(H) + baseline(28, 36));
}

const TOP = 236;
const CELL = 126;
/** Word by word, for a short ayah: each word over its meaning, then the translation. Null when it doesn't fit. */
function wordLayout(ctx: Ctx, card: AyahCard, W: number, H: number) {
  const words = card.words;
  if (!canUseWordCard(words) || !words) return null;
  const cols = Math.min(words.length, 4);
  const width = (W - M * 2) / cols;
  const grid = Math.ceil(words.length / cols) * CELL;
  const end = footerTop(H) - 44 - 38 - 44;
  const room = end - TOP - 40 - 24 - grid - 40;
  const full = card.translation
    ? fit(ctx, card.translation, (px) => font(600, px), [46, 42, 39, 35, 31, 27, 24], W - 2 * M, room, 1.4)
    : null;
  if (room < 0 || (card.translation && !full)) return null;
  const layout = words.map((word) => {
    const arabic = [58, 52, 45, 38, 32, 27].find((px) => {
      ctx.font = `${px}px ${ARABIC_FONT}`;
      return ctx.measureText(word.arabic).width <= width - 16;
    });
    const meaning = fit(ctx, word.meaning!, (px) => font(600, px), [26, 24, 22, 19], width - 16, 49, 1.25);
    return { word, arabic, meaning };
  });
  if (layout.some(({ arabic, meaning }) => !arabic || !meaning)) return null;
  const height = 40 + 24 + grid + (full ? 40 + full.rows.length * full.px * 1.4 : 0);
  const top = end - height;
  return { top, draw: () => {
    const gridTop = top + 64;
    layout.forEach(({ word, arabic, meaning }, index) => {
      const x = W - M - width * (index % cols + 0.5);
      const y = gridTop + Math.floor(index / cols) * CELL;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.direction = 'rtl';
      ctx.fillStyle = CARD.white;
      ctx.font = `${arabic}px ${ARABIC_FONT}`;
      ctx.fillText(word.arabic, x, y + 28);
      ctx.direction = 'ltr';
      ctx.fillStyle = SOFT;
      ctx.font = font(600, meaning!.px);
      meaning!.rows.forEach((row, line) => ctx.fillText(row, x, y + 74 + line * meaning!.px * 1.25));
      ctx.fillStyle = white(0.2);
      ctx.fillRect(x - width / 2 + 10, y + CELL - 9, width - 20, 2);
    });
    if (full) drawRows(ctx, full.rows, full.px, 1.4, gridTop + grid + 40);
  } };
}

function drawRows(ctx: Ctx, rows: string[], px: number, leading: number, y: number) {
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = CARD.white;
  ctx.font = font(700, px);
  rows.forEach((row, i) => ctx.fillText(row, M, y + i * px * leading + baseline(px, px * leading)));
}

/** The ayah, then its translation, as large as both can be. */
function ayahLayout(ctx: Ctx, card: AyahCard, W: number, H: number) {
  const arabic = arabicWithAyahNumber(card.arabic, card.key);
  const translation = card.translation ? `“${card.translation.replace(/^[“"]|[”"]$/g, '')}”` : '';
  const end = footerTop(H) - 44 - 38 - 44;
  const room = end - TOP - 94;
  // Marks above and below the letters need more air when they're large.
  const leading = (px: number) => (px > 64 ? 2 : 1.75);
  const find = (within: number, arabicSizes: number[], sizes: number[]) => {
    for (const px of arabicSizes) {
      ctx.direction = 'rtl';
      const ar = fit(ctx, arabic, (size) => `${size}px ${ARABIC_FONT}`, [px], W - 2 * M, within, leading(px));
      ctx.direction = 'ltr';
      if (!ar) continue;
      const height = ar.rows.length * px * leading(px);
      if (!translation) return { ar, tr: null, height };
      const tr = fit(ctx, translation, (size) => font(700, size), sizes, W - 2 * M, within - height - 36, 1.28);
      if (tr) return { ar, tr, height: height + 36 + tr.rows.length * tr.px * 1.28 };
    }
    return null;
  };
  // Rather in the lower half, with the picture showing above, and the whole card for a long ayah. Neither text goes
  // below an easy size until the whole card has been used.
  const easyArabic = [110, 96, 84, 76, 70, 62, 54];
  const easy = [50, 46, 42, 38];
  const found = [0.5, 0.7, 1].reduce<ReturnType<typeof find>>((best, part) => best ?? find(room * part, easyArabic, easy), null)
    ?? find(room, [...easyArabic, 48, 44, 40, 36], easy) ?? find(room, [...easyArabic, 48, 44, 40, 36], [34, 30, 27]);
  if (!found) return null;
  const { ar, tr, height } = found;
  const top = end - height - 94;
  return { top, draw: () => {
    let y = top + 94; // the label, and air for the marks above the first line
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = CARD.white;
    ctx.font = `${ar.px}px ${ARABIC_FONT}`;
    const line = ar.px * leading(ar.px);
    for (const row of ar.rows) { ctx.fillText(row, W - M, y + line / 2); y += line; }
    if (tr) drawRows(ctx, tr.rows, tr.px, 1.28, y + 36);
  } };
}

const fonts = () => Promise.all([
  loadHafs(),
  // If that can't be reached, this draws the ayah, never the phone's own font (routes/quran/quranFont.css).
  document.fonts?.load("40px 'Amiri'", 'قُلۡ').catch(() => undefined),
  loadCardFonts(),
]);

/** Whether the ayah fits one card, without drawing it. */
export async function ayahCardFits(card: AyahCard): Promise<boolean> {
  await fonts();
  const { w: W, h: H } = CARD_SIZES[card.size];
  const { ctx } = newCanvas(1, 1);
  return Boolean(wordLayout(ctx, card, W, H) ?? ayahLayout(ctx, card, W, H));
}

export async function drawAyahCard(card: AyahCard): Promise<AyahCardResult> {
  const { w: W, h: H } = CARD_SIZES[card.size];
  const [, sky] = await Promise.all([fonts(), card.photo ? null : loadImage(SKIES.sunrise)]);
  const { canvas, ctx } = newCanvas(W, H);
  const layout = wordLayout(ctx, card, W, H) ?? ayahLayout(ctx, card, W, H);
  if (!layout) return { tooLong: true };
  drawBackdrop(ctx, W, H, card.photo ?? sky, layout.top, Boolean(card.photo));
  await drawTopBar(ctx, W, card.person ? { ...card.person, meta: 'Shared from the Qur’an reader' } : null);
  frame(ctx, card, H, layout.top);
  layout.draw();
  return { blob: await toPng(canvas) };
}
