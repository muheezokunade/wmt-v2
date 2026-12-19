import { useEffect } from 'react';
import { loadCertificateFonts } from '../../lib/certificateImage';
import type { Metal } from '../../lib/medals';
import type { MedalArtInfo } from '../../lib/medalArt';

import s from './Medal.module.css';

/**
 * MEDAL-ART (#27, Reviewer 19 Dec 08:20): Muheez's medal pictures in place of the drawn designs. Five belts, the
 * bronze, silver and gold streak blanks (30, 100, 365 days) and the season medal, cut out of their paper and
 * served as WebP at 256 and 768 px (public/medals/<name>-<size>.webp, about 10-110 KB each, from his 2 MB PNGs).
 * A streak's number and "DAYS" are engraved on the blank in the app, in Cormorant Garamond 700 with the metal's
 * gradient and a soft shadow (docs/design/evidence/medals-engrave.py), so one blank serves any length.
 * A medal still ahead is the same picture in grey at 45%. Anything without a picture keeps its drawing.
 */
/** The engraving's gradient, top to bottom (the Reviewer's MET). */
const ENGRAVE: Partial<Record<Metal, [string, string]>> = {
  gold: ['rgb(255 226 140)', 'rgb(176 124 36)'],
  silver: ['rgb(250 250 252)', 'rgb(150 155 165)'],
  bronze: ['rgb(240 190 140)', 'rgb(140 84 44)'],
};

/** One medal picture. `large` on the medal's own page (up to 768 px), otherwise the case's 256 px. */
export function MedalArt({ art, locked = false, large = false, label }: { art: MedalArtInfo; locked?: boolean; large?: boolean; label?: string }) {
  useEffect(() => {
    if (art.number) void loadCertificateFonts().catch(() => undefined); // until it loads, a serif stands in
  }, [art.number]);
  const [top, bottom] = ENGRAVE[art.metal] ?? ENGRAVE.gold!;
  const id = `engrave-${art.metal}-${art.number ?? ''}`;
  return (
    <span className={`${s.art} ${locked ? s.locked : ''}`} data-testid="medal-art" data-locked={locked || undefined}
      role={label ? 'img' : undefined} aria-label={label}>
      <img
        src={`/medals/${art.file}-${large ? 768 : 256}.webp`}
        srcSet={`/medals/${art.file}-256.webp 256w, /medals/${art.file}-768.webp 768w`}
        sizes={large ? 'min(86vw, 380px)' : '128px'}
        width={large ? 768 : 256}
        height={large ? 768 : 256}
        loading="lazy"
        decoding="async"
        alt=""
        draggable={false}
      />
      {art.number && (
        <svg viewBox="0 0 1254 1254" className={s.engrave} aria-hidden="true">
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={top} />
              <stop offset="1" stopColor={bottom} />
            </linearGradient>
            <filter id={`${id}-shadow`} x="-10%" y="-10%" width="120%" height="130%">
              <feDropShadow dx="6" dy="8" stdDeviation="6" floodColor="rgb(0 40 32)" floodOpacity="0.7" />
            </filter>
          </defs>
          <g fill={`url(#${id})`} filter={`url(#${id}-shadow)`} fontFamily="'WMT Cert Serif', Georgia, serif" fontWeight="700" textAnchor="middle">
            <text x="627" y="600" dominantBaseline="central" fontSize={art.number.length < 3 ? 300 : 280}>{art.number}</text>
            <text x="634" y="800" dominantBaseline="central" fontSize="70" letterSpacing="14">DAYS</text>
          </g>
        </svg>
      )}
    </span>
  );
}
