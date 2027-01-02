/**
 * HOWTO-VIDEOS (#27, Reviewer 19 Dec): the how-to videos in public/howto/ (README.md there lists them).
 * Each is an .mp4 with a poster (.jpg) and English subtitles (.vtt). They're played straight from the site, never
 * precached (vite.config.ts's globPatterns leave out mp4, jpg and vtt) and never re-encoded.
 *
 * NEW-GUIDE (Muheez, 31 Dec): the guide films, in Muheez's voice, took the place of the six first member videos. Their
 * numbers are the guide's chapters. Left out until members can use what they show: 9, 12, 15, 28 to 33 and 41. Also left out:
 * 26 and 27, which show ayat (the Qur'an's text never goes in this public repository).
 */
export type HowToId =
  | '02-join-and-sign-in'
  | '03-your-first-ten-minutes'
  | '04-our-manifesto'
  | '05-put-wmt-on-your-phone'
  | '06-find-your-way-around'
  | '07-your-day-on-today'
  | '08-how-a-day-counts'
  | '10-close-your-day'
  | '43-when-you-have-no-network'
  | '11-set-a-goal-that-sticks'
  | '13-change-your-goals'
  | '14-look-back-so-you-can-look-ahead'
  | '16-your-family'
  | '17-your-buddy'
  | '18-the-feed'
  | '19-rants'
  | '20-write-a-post'
  | '21-you-missed-a-day'
  | '22-when-your-buddy-misses-a-day'
  | '23-i-slept-off'
  | '24-leave-pause-and-pardon'
  | '25-excused-days-for-sisters'
  | '34-courses-and-money'
  | '35-belts-coins-and-medals'
  | '36-seasons'
  | '37-the-leaderboard'
  | '38-share-your-progress'
  | '39-your-membership'
  | '40-bring-somebody'
  | '42-make-it-yours'
  | '44-when-youre-stuck'
  | '45-start-small-then-stay'
  | '07-admin-daily-round'
  | '08-admin-members';

export const HOWTO_SECTIONS = [
  'Start here',
  'Every day',
  'Your goals',
  'Family and Community',
  'Missed days and days off',
  'Learn, earn and share',
  'Your membership and settings',
] as const;
export type HowToSection = (typeof HOWTO_SECTIONS)[number];

/** `section` is the heading a member's video sits under; the admin ones have their own. */
export type HowTo = { id: HowToId; title: string; seconds: number; admins: boolean; section: HowToSection | null };

const film = (section: HowToSection, id: HowToId, title: string, seconds: number): HowTo => ({ id, title, seconds, admins: false, section });

export const HOWTOS: readonly HowTo[] = [
  film('Start here', '02-join-and-sign-in', 'Join and sign in', 54.4),
  film('Start here', '03-your-first-ten-minutes', 'Your first ten minutes', 148.0),
  film('Start here', '04-our-manifesto', 'Our manifesto', 91.6),
  film('Start here', '05-put-wmt-on-your-phone', 'Put WMT on your phone', 36.4),
  film('Start here', '06-find-your-way-around', 'Find your way around', 38.4),
  film('Every day', '07-your-day-on-today', 'Your day on Today', 47.0),
  film('Every day', '08-how-a-day-counts', 'How a day counts', 37.1),
  film('Every day', '10-close-your-day', 'Close your day', 37.0),
  // '43-when-you-have-no-network' is out until the app opens a day with no network (aim 15 January). Its files stay.
  film('Your goals', '11-set-a-goal-that-sticks', 'Set a goal that sticks', 57.9),
  film('Your goals', '13-change-your-goals', 'Change your goals', 39.1),
  film('Your goals', '14-look-back-so-you-can-look-ahead', 'Look back, so you can look ahead', 54.4),
  film('Family and Community', '16-your-family', 'Your family', 41.0),
  film('Family and Community', '17-your-buddy', 'Your buddy', 32.3),
  film('Family and Community', '18-the-feed', 'The feed', 40.8),
  film('Family and Community', '19-rants', 'Rants', 29.9),
  film('Family and Community', '20-write-a-post', 'Write a post', 33.2),
  film('Missed days and days off', '21-you-missed-a-day', 'You missed a day', 55.4),
  film('Missed days and days off', '22-when-your-buddy-misses-a-day', 'When your buddy misses a day', 32.9),
  film('Missed days and days off', '23-i-slept-off', 'I slept off', 41.2),
  film('Missed days and days off', '24-leave-pause-and-pardon', 'Leave, pause and pardon', 51.6),
  film('Missed days and days off', '25-excused-days-for-sisters', 'Excused days, for sisters', 48.0),
  film('Learn, earn and share', '34-courses-and-money', 'Courses and money', 40.8),
  film('Learn, earn and share', '35-belts-coins-and-medals', 'Belts, coins and medals', 53.5),
  film('Learn, earn and share', '36-seasons', 'Seasons', 26.5),
  film('Learn, earn and share', '37-the-leaderboard', 'The leaderboard', 31.1),
  film('Learn, earn and share', '38-share-your-progress', 'Share your progress', 41.7),
  film('Your membership and settings', '39-your-membership', 'Your membership', 72.0),
  film('Your membership and settings', '40-bring-somebody', 'Bring somebody', 20.3),
  film('Your membership and settings', '42-make-it-yours', 'Make it yours', 30.1),
  film('Your membership and settings', '44-when-youre-stuck', 'When you’re stuck', 21.7),
  film('Your membership and settings', '45-start-small-then-stay', 'Start small, then stay', 33.9),
  { id: '07-admin-daily-round', title: 'Admin: the daily round', seconds: 46.8, admins: true, section: null },
  { id: '08-admin-members', title: 'Admin: managing members', seconds: 36.8, admins: true, section: null },
];

/** The first videos' links still open the film that took their place. public/_redirects does the same for their files. */
export const REPLACED: Readonly<Record<string, HowToId>> = {
  '01-signing-in': '02-join-and-sign-in',
  '02-today': '07-your-day-on-today',
  '03-goals': '11-set-a-goal-that-sticks',
  '04-missed-a-day': '21-you-missed-a-day',
  '05-i-slept-off': '23-i-slept-off',
  '06-buddy-family': '16-your-family',
};

/** The search parameter that opens a video in the sheet, so the back gesture closes it. */
export const VIDEO_PARAM = 'video';

export function howTo(id: string | null | undefined): HowTo | null {
  const now = id && Object.hasOwn(REPLACED, id) ? REPLACED[id] : id;
  return HOWTOS.find((h) => h.id === now) ?? null;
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

/** The list's own way: "52 sec", or "1 min 32 sec". */
export function lengthInWords(seconds: number): string {
  const total = Math.round(seconds);
  if (total < 60) return `${total} sec`;
  return total % 60 ? `${Math.floor(total / 60)} min ${total % 60} sec` : `${total / 60} min`;
}
