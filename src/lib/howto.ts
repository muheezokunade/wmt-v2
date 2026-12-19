/**
 * HOWTO-VIDEOS (#27, Reviewer 19 Dec): the eight short how-to videos in public/howto/ (README.md there lists them).
 * Each is an .mp4 with a poster (.jpg) and English subtitles (.vtt). They're played straight from the site, never
 * precached (vite.config.ts's globPatterns leave out mp4, jpg and vtt) and never re-encoded.
 */
export type HowToId =
  | '01-signing-in'
  | '02-today'
  | '03-goals'
  | '04-missed-a-day'
  | '05-i-slept-off'
  | '06-buddy-family'
  | '07-admin-daily-round'
  | '08-admin-members';

export type HowTo = { id: HowToId; title: string; seconds: number; admins: boolean };

export const HOWTOS: readonly HowTo[] = [
  { id: '01-signing-in', title: 'Signing in', seconds: 52.3, admins: false },
  { id: '02-today', title: 'Your day on Today', seconds: 47.7, admins: false },
  { id: '03-goals', title: 'Setting goals', seconds: 43.0, admins: false },
  { id: '04-missed-a-day', title: 'Missed a day', seconds: 42.5, admins: false },
  { id: '05-i-slept-off', title: 'I slept off', seconds: 40.2, admins: false },
  { id: '06-buddy-family', title: 'Buddy Family and Community', seconds: 45.0, admins: false },
  { id: '07-admin-daily-round', title: 'Admin: the daily round', seconds: 46.8, admins: true },
  { id: '08-admin-members', title: 'Admin: managing members', seconds: 36.8, admins: true },
];

/** The search parameter that opens a video in the sheet, so the back gesture closes it. */
export const VIDEO_PARAM = 'video';

export function howTo(id: string | null | undefined): HowTo | null {
  return HOWTOS.find((h) => h.id === id) ?? null;
}

/** The videos one person sees: the admin ones only for a Space's owner or admins. */
export function howTosFor(isAdmin: boolean): HowTo[] {
  return HOWTOS.filter((h) => isAdmin || !h.admins);
}

export function howToFiles(id: HowToId) {
  return { video: `/howto/${id}.mp4`, poster: `/howto/${id}.jpg`, subtitles: `/howto/${id}.vtt` };
}

/** "52s", or "1m 5s" for anything a minute or longer. */
export function lengthLabel(seconds: number): string {
  const total = Math.round(seconds);
  return total < 60 ? `${total}s` : `${Math.floor(total / 60)}m ${total % 60}s`;
}
