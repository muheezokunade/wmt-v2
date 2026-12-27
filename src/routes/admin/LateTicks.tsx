import { useState } from 'react';
import { Button, Row, ScreenSkeleton, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { lateLine } from '../../lib/lateTicks';
import { shortDay, useMissedDays } from '../../lib/undoMissed';
import s from './Admin.module.css';

const PAGE = 20;

/**
 * /admin/missed-days/late (SYNC-LATER part B): ticks made before their day closed, by the phone's own clock, that reached us
 * after it. One line per member and day, newest first, for 90 days.
 */
export function Component() {
  const space = useSpace();
  const allowed = space.role === 'owner' || space.role === 'admin';
  const days = useMissedDays(space.id, allowed);
  const [pages, setPages] = useState(1);
  const late = days.data?.late ?? [];
  const shown = late.slice(0, pages * PAGE);

  return (
    <>
      <SubHeader title="Ticks that arrived late" subline="Made before the day closed, and sent later" backTo="/admin/missed-days" />
      <div className={s.body}>
        {!allowed ? (
          <p className={s.empty}>Only the group&apos;s owner and admins can see this.</p>
        ) : days.isLoading ? <ScreenSkeleton label="Loading late ticks" hero={false} rows={6} /> : days.isError ? (
          <>
            <p className={s.errors} role="alert">We couldn&apos;t load the late ticks. Check your connection and try again.</p>
            <Button variant="secondary" onClick={() => void days.refetch()}>Try again</Button>
          </>
        ) : (
          <>
            <p className={s.itemLine}>Each tick was made before its day closed, by the phone&apos;s own clock, and reached us after. The last 90 days.</p>
            {late.length === 0 && <p className={s.empty}>No ticks arrived late in the last 90 days.</p>}
            {shown.length > 0 && <div className={s.lookGroup}>{shown.map((l) => (
              <Row key={`${l.member.id}:${l.day}`} title={`${l.member.first_name ?? 'A member'} · ${shortDay(l.day)}`} subline={lateLine(l)} />
            ))}</div>}
            {late.length > shown.length && (
              <Button variant="secondary" block onClick={() => setPages((n) => n + 1)}>Show {Math.min(PAGE, late.length - shown.length)} more of {late.length - shown.length}</Button>
            )}
          </>
        )}
      </div>
    </>
  );
}
