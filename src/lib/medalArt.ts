import type { Medal, Metal } from './medals';

/** MEDAL-ART: which of Muheez's pictures a medal uses (public/medals/<file>-256.webp and -768.webp). */
export type MedalArtInfo = { file: string; number: string | null; metal: Metal };

const BELT = /^(yellow|green|blue|brown|black)\s+belt\b/i;

/** The picture a medal uses, or null when it has none yet (courses, the Qur'an, service). */
export function artFor(medal: Pick<Medal, 'title' | 'design'>): MedalArtInfo | null {
  const belt = medal.design.emblem === 'belt' ? BELT.exec(medal.title)?.[1]?.toLowerCase() : undefined;
  if (belt) return { file: `belt-${belt}`, number: null, metal: medal.design.metal };
  if (medal.design.emblem === 'number' && ['bronze', 'silver', 'gold'].includes(medal.design.metal) && medal.design.figure) {
    return { file: `streak-${medal.design.metal}-blank`, number: medal.design.figure, metal: medal.design.metal };
  }
  if (medal.design.emblem === 'sunrise') return { file: 'season', number: null, metal: medal.design.metal };
  return null;
}

