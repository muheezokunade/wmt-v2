import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useSpace } from '../../app/space';
import { LoadError, ScreenSkeleton, SubHeader } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { missedDayName, useMissedDay } from '../../lib/missedDay';
import { MissedDayView } from './MissedDayView';
import s from './MissedDay.module.css';

/** /today/missed/:day (MISSED-DAY-PAGE): my own missed day, from "See what happened". */
export function Component() {
  const { day = '' } = useParams();
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day));
  const query = useMissedDay(useSpace().id, valid ? day : undefined, null);
  const navigate = useNavigate();
  // Back to where they came from: Today, or the voice note.
  const first = useLocation().key === 'default';
  return (
    <>
      <SubHeader title="What happened" subline={valid ? missedDayName(day) : undefined} onBack={() => void (first ? navigate('/today') : navigate(-1))} />
      {query.data ? <MissedDayView page={query.data} items="../../item" /> : (
        <div className={s.body}>
          {valid && notLoaded(query) ? <LoadError what="that day" reads={[query]} />
            : valid && query.isPending ? <ScreenSkeleton label="Loading that day" rows={6} />
              : <p className={s.since}>There’s nothing to show for this day. Only a day that counted as missed has a page.</p>}
        </div>
      )}
    </>
  );
}
