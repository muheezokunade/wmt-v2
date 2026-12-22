import type { ReactNode } from 'react';
import { useWide } from './useWide';
import s from './FeedColumns.module.css';

/**
 * The Feed tab (approved boards, 22 Dec). One column on a phone and a tablet: the family, then the feed with the pinned
 * announcement in it. On a laptop the feed comes first and the family and the announcement stand beside it, in the
 * page's own order too, so the keyboard goes the way the eye does.
 */
export function FeedColumns({ family, pinned, feed }: { family: ReactNode; pinned: ReactNode; feed: (pinned: ReactNode) => ReactNode }) {
  const wide = useWide();
  if (!wide) return <>{family}{feed(pinned)}</>;
  return (
    <div className={s.columns}>
      <div className={s.main}>{feed(null)}</div>
      <div className={s.side}>{family}{pinned}</div>
    </div>
  );
}
