// Shared constants and helpers for the UI components (kept out of component files).

export type PostKind = 'rant' | 'dua' | 'wins' | 'deeds';

/** The one reaction per post type (07 C9). */
export const REACTION_PATHS = {
  heart: 'M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 12 5.5 5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z',
  hands: 'M7 11V6a2 2 0 0 1 4 0v5M11 10V4a2 2 0 0 1 4 0v6M15 10V6a2 2 0 0 1 4 0v7a7 7 0 0 1-7 7h-1a6 6 0 0 1-6-6v-2a2 2 0 0 1 4 0',
  star: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z',
  check: 'M20 6 9 17l-5-5',
} as const;

/** One main reaction per type (07 C9). XP is never given for reactions (07 C10). */
export const POST_KINDS: Record<PostKind, { label: string; icon: keyof typeof REACTION_PATHS; verb: string; done: string; noun: string; one: string }> = {
  rant: { label: 'Rant', icon: 'heart', verb: 'Felt this', done: 'You felt this', noun: 'people felt this', one: 'person felt this' },
  dua: { label: "Du'a request", icon: 'hands', verb: 'I prayed', done: 'You prayed', noun: 'people prayed', one: 'person prayed' },
  wins: { label: 'Win', icon: 'star', verb: 'Maa shaa Allaah', done: 'Maa shaa Allaah', noun: 'said Maa shaa Allaah', one: 'said Maa shaa Allaah' },
  deeds: { label: 'Good deed', icon: 'check', verb: 'Do it today', done: 'Added to Today', noun: 'people tried this', one: 'person tried this' },
};

/** UI-NIGHT-01 (#27, 18 Dec): "1 person felt this", not "1 people felt this". */
export function reactionCountText(kind: PostKind, count: number) {
  const k = POST_KINDS[kind];
  return `${count} ${count === 1 ? k.one : k.noun}`;
}

/** What follows "You" or "You and 3 others" on the counts line (RANT-LINKEDIN). */
const AFTER_YOU: Record<PostKind, string> = { rant: 'felt this', dua: 'prayed', wins: 'said Maa shaa Allaah', deeds: 'tried this' };

/** RANT-LINKEDIN: "You and 11 others felt this" once she has reacted; otherwise the count as before. */
export function reactionLine(kind: PostKind, count: number, reacted: boolean) {
  if (!reacted) return reactionCountText(kind, count);
  const others = Math.max(0, count - 1);
  if (others === 0) return `You ${AFTER_YOU[kind]}`;
  return `You and ${others} ${others === 1 ? 'other' : 'others'} ${AFTER_YOU[kind]}`;
}

/** The five tabs (07 Part B). Tab 4 is Grow (Qur'an, Learn, Money), not Learn. */
export const TABS = [
  { label: 'Today', to: '/today' },
  { label: 'Goals', to: '/goals' },
  { label: 'Community', to: '/community' },
  { label: 'Grow', to: '/grow' },
  { label: 'You', to: '/you' },
] as const;

export const RING_RADIUS = 23;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function formatDuration(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
