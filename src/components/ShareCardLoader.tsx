import { Suspense, lazy } from 'react';
import type { CardPerson } from '../lib/cardCanvas';
import type { CardSource } from './useShareCard';

// The sheet and the drawing load when a card is shared, not with the screen it's shared from.
const ShareCardSheet = lazy(() => import('./ShareCardSheet').then((m) => ({ default: m.ShareCardSheet })));
const MyShareCardSheet = lazy(() => import('./ShareCardSheet').then((m) => ({ default: m.MyShareCardSheet })));

export function ShareCardLoader({ source, sample, onClose }: { source: CardSource; sample?: CardPerson | undefined; onClose: () => void }) {
  return (
    <Suspense fallback={null}>
      {sample ? <ShareCardSheet source={source} person={sample} onClose={onClose} /> : <MyShareCardSheet source={source} onClose={onClose} />}
    </Suspense>
  );
}
