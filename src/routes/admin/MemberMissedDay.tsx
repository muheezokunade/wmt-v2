import { useLocation, useNavigate } from 'react-router-dom';
import { useSpace } from '../../app/space';
import { LoadError, ScreenSkeleton, SubHeader } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { missedDayName, useMissedDay } from '../../lib/missedDay';
import { MissedDayView } from '../missed/MissedDayView';
import s from '../missed/MissedDay.module.css';

/** What "See what happened" passes along: who and which day aren't in the address, as with the open item (M-64). */
export type MemberDay = { member: string; name: string | null; day: string };

/** /admin/missed-days/day (MISSED-DAY-PAGE): a member's missed day, read only. Each opening is written to the audit log. */
export function Component() {
  const space = useSpace();
  const asked = (useLocation().state ?? null) as MemberDay | null;
  const admin = space.role === 'owner' || space.role === 'admin';
  const query = useMissedDay(space.id, asked?.day, asked?.member ?? '', admin && Boolean(asked));
  const navigate = useNavigate();
  return (
    <>
      <SubHeader title="What happened" subline={asked && admin ? `${asked.name ?? 'A member'} · ${missedDayName(asked.day)}` : undefined}
        onBack={() => void (asked ? navigate(-1) : navigate('/admin/missed-days'))} />
      {admin && query.data ? <MissedDayView page={query.data} /> : (
        <div className={s.body}>
          {!admin ? <p className={s.since}>Only the group owner and admins can see a member’s missed day.</p>
            : !asked ? <p className={s.since}>Open a day from Missed days to see what happened.</p>
              : notLoaded(query) ? <LoadError what="that day" reads={[query]} />
                : query.isPending ? <ScreenSkeleton label="Loading that day" rows={6} />
                  : <p className={s.since}>There’s nothing to show for this day. It may no longer count as missed.</p>}
        </div>
      )}
    </>
  );
}
