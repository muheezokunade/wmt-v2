import { useCallback, useState } from 'react';
import type { CardPerson } from '../lib/cardCanvas';
import type { ShareCard } from '../lib/shareCard';
import { ShareCardLoader } from './ShareCardLoader';

/** A card, or how to make one from the member's own numbers when the sheet opens. */
export type CardSource = ShareCard | (() => Promise<ShareCard>);

/**
 * Puts Share cards on a screen: `share(card)` opens the sheet, and `sheet` goes in the screen. A preview page
 * gives a made-up person, so it needs no sign-in.
 */
export function useShareCard(sample?: CardPerson) {
  const [source, setSource] = useState<CardSource | null>(null);
  const share = useCallback((card: CardSource) => setSource(() => card), []);
  const sheet = source ? <ShareCardLoader source={source} sample={sample} onClose={() => setSource(null)} /> : null;
  return { share, sheet };
}
