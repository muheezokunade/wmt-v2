import colouredUrl from '../assets/brand/wmt-coloured.svg';
import colouredOnLightUrl from '../assets/brand/wmt-coloured-on-light.svg';
import whiteUrl from '../assets/brand/wmt-white.svg';
import blackUrl from '../assets/brand/wmt-black.svg';
import markUrl from '../assets/brand/wmt-mark-coloured.svg';

/**
 * The official WMT logo (DS-02). Files come unchanged from WMT Rebuild > Logo (official WMT files);
 * see scripts/build-brand.mjs. Never redraw, stretch or recolour: only `height` is set,
 * and the width follows the file's own aspect ratio.
 *
 * Where each version goes (Logo board on the design canvas):
 * - `coloured`: on dark and on photos. Website, join, sign in and sign-in code, top left.
 * - `coloured-on-light`: on white. Admin console, top of the side menu; documents.
 * - `white`: one colour, on teal or any busy colour.
 * - `black`: one colour, print and stamps.
 * - `mark`: the official coloured "Logo solo" mark, for icons and small brand moments.
 * Not on the five tab headers: they show the page name.
 */
export type LogoVariant = 'coloured' | 'coloured-on-light' | 'white' | 'black' | 'mark';

const FILES: Record<LogoVariant, { src: string; width: number; height: number }> = {
  coloured: { src: colouredUrl, width: 372, height: 275 },
  'coloured-on-light': { src: colouredOnLightUrl, width: 372, height: 275 },
  white: { src: whiteUrl, width: 372, height: 275 },
  black: { src: blackUrl, width: 372, height: 275 },
  mark: { src: markUrl, width: 187, height: 110 },
};

type LogoProps = {
  variant: LogoVariant;
  /** Rendered height in CSS px. Width keeps the official aspect ratio. */
  height: number;
  /** Empty string when the logo sits next to the words "We Move Tomorrow". */
  alt?: string;
  className?: string;
};

export function Logo({ variant, height, alt = 'We Move Tomorrow', className }: LogoProps) {
  const file = FILES[variant];
  const width = Math.round((height * file.width) / file.height);
  return (
    <img
      src={file.src}
      width={width}
      height={height}
      alt={alt}
      className={className}
      style={{ width, height, objectFit: 'contain', display: 'block' }}
      decoding="async"
    />
  );
}
