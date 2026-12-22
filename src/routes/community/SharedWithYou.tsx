import { LoadError, Row, ScreenSkeleton, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { SHARED_DAYS, sharedBy, useSharedWithMe } from '../../lib/journal';
import { notLoaded } from '../../lib/loaded';
import { Entry } from '../close/PastEntries';
import s from '../close/Close.module.css';

/**
 * SHARED-WITH-YOU (/community/shared; D-18, Dec-40): what members of the reader's family, their buddy or their mentee
 * chose to share from Close your day. Before this, sharing an entry showed it to nobody. Only the last 14 days.
 */
export function Component() {
  const space = useSpace();
  const userId = useAuth().user?.id ?? null;
  const shared = useSharedWithMe(space.id, userId);

  return (
    <>
      <SubHeader title="Shared with you" subline={`From Close your day, the last ${SHARED_DAYS} days`} backTo="/community/family" />
      <div className={s.body}>
        {notLoaded(shared) ? <LoadError what="what was shared with you" reads={[shared]} />
          : !shared.data ? <ScreenSkeleton label="Loading what was shared with you" hero={false} rows={4} />
          : shared.data.length === 0 ? (
            <p className={s.muted}>Nothing in the last {SHARED_DAYS} days. When someone shares their day with you from Close your day, you’ll read it here.</p>
          ) : (
            <div className={s.lookCard}>
              <ul className={s.sharedList}>
                {shared.data.map((e) => <Entry key={e.id} entry={e} by={e.first_name ?? 'A member'} />)}
              </ul>
            </div>
          )}
      </div>
    </>
  );
}

/** The way in, on the Family page. Not there when there's nothing to read, or when that couldn't be checked. */
export function SharedWithYouRow({ spaceId, userId }: { spaceId: string; userId: string | null }) {
  const entries = useSharedWithMe(spaceId, userId).data ?? [];
  if (entries.length === 0) return null;
  return <Row title="Shared with you" subline={`From ${sharedBy(entries)}`} to="/community/shared" />;
}
