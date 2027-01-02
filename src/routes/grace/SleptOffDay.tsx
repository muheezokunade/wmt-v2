import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, ButtonLink, ScreenSkeleton, SubHeader, Tag } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { graceKey } from '../../lib/grace';
import { sleptOffDayKey, sleptOffDayName, sleptOffKey, sleptOffMessage, tickReopenedDay, useSleptOffDay, type SleptOffTask } from '../../lib/sleptOff';
import { formatTimeIn } from '../../lib/time';
import { TickSheet } from '../today/TickSheet';
import s from './Grace.module.css';

/**
 * /today/slept-off/:day (D-21): the missed day "I slept off" reopened. Each tick goes through the
 * same confirm sheet as Today, and the server works the day out again (%, coins, XP, streak, belt).
 * Open until the member's next 11pm; after that it reads as closed and taps do nothing.
 */
export function Component() {
  const { day } = useParams();
  const space = useSpace();
  const queryClient = useQueryClient();
  const query = useSleptOffDay(space.id, day);
  const [asking, setAsking] = useState<SleptOffTask | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const name = day ? sleptOffDayName(day) : '';
  const d = query.data;
  if (query.isPending) return <ScreenSkeleton label="Loading the day" />;
  if (!d) {
    const failed = notLoaded(query) && sleptOffMessage(query.error) === sleptOffMessage(null);
    return (
      <>
        <SubHeader title="I slept off" subline={name || undefined} backTo="/today" />
        <div className={s.body}>
          {/* A plain "no" from the server has its reason; anything else is a read that failed. */}
          {failed ? <LoadError what="that day" reads={[query]} /> : (
            // M-28: a deliberate state that says which day, why it's closed, and where to go instead.
            <div className={s.closedDay}>
              <svg className={s.closedIcon} width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16" /><path d="m10 14 4 4M14 14l-4 4" />
              </svg>
              <h2 className={s.closedTitle}>{name ? `${name} isn’t open to tick` : 'That day isn’t open to tick'}</h2>
              <p className={s.help}>
                {query.error ? sleptOffMessage(query.error)
                  : 'A day you reopen with “I slept off” stays open until the day closes that night, and for at least an hour. After that it’s closed, and it stays as it was worked out.'}
              </p>
              <p className={s.help}>Anything still owed for a missed day is on Today.</p>
              <div className={s.closedActions}>
                <ButtonLink to="/today">Back to Today</ButtonLink>
                <Link className={s.closedLink} to="/you/grace">Leave and grace</Link>
              </div>
            </div>
          )}
        </div>
      </>
    );
  }

  const done = d.tasks.filter((t) => t.done).length;
  const total = d.tasks.length;
  const until = formatTimeIn(new Date(d.open_until));
  const counts = d.status === 'perfect' || d.status === 'met';

  async function answer(task: SleptOffTask) {
    setAsking(null);
    setBusy(true);
    setError(null);
    try {
      await tickReopenedDay(task.id, d!.day, !task.done);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: sleptOffDayKey(space.id, d!.day) }),
        queryClient.invalidateQueries({ queryKey: sleptOffKey(space.id) }),
        queryClient.invalidateQueries({ queryKey: graceKey(space.id) }),
        queryClient.invalidateQueries({ queryKey: ['my-day'] }),
      ]);
    } catch (err) {
      setError(sleptOffMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SubHeader title="I slept off" subline={d.open ? `${name} is open until ${until}` : `${name} closed at ${until}`} backTo="/today" />
      <div className={s.body}>
        <div className={s.card}>
          <p className={s.cardText} style={{ margin: 0 }}>
            {d.prayers
              // PRAYERS-APART: that day the prayers stood apart: her own actions in the %, and, while they're compulsory, all five to count.
              ? `${d.prayers.own_done} of ${d.prayers.own_total} of your own done · ${d.pct}%. ${counts ? 'The day counts.' : `${d.prayers.compulsory ? 'All five prayers, ' : ''}${d.standard_pct}% of your own and every MUST make it count.`}`
              : total === 0
              ? 'There were no actions that day.'
              : `${done} of ${total} done · ${d.pct}%. ${counts ? 'The day counts.' : `${d.standard_pct}% and every MUST make it count.`}`}
          </p>
        </div>
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        <h2 className={s.h2}>{name}</h2>
        <div className={s.lookGroup}>
          {d.tasks.map((t) => (
            <button
              key={t.id}
              type="button"
              role="checkbox"
              aria-checked={t.done}
              aria-disabled={!d.open || busy || undefined}
              className={s.choice}
              onClick={() => {
                if (d.open && !busy) setAsking(t);
              }}
            >
              <span className={`${s.box} ${t.done ? s.boxOn : ''}`} aria-hidden="true" />
              <span className={s.rowText}>
                <span className={s.rowTitle}>{t.title}</span>
                {t.must && <span className={s.rowSub}><Tag kind="must" /></span>}
              </span>
            </button>
          ))}
        </div>
        {!d.open && <p className={s.help}>This day has closed again. What you ticked before {until} counts.</p>}
      </div>
      {asking && <TickSheet mode={asking.done ? 'untick' : 'tick'} title={asking.title} onYes={() => void answer(asking)} onNo={() => setAsking(null)} />}
    </>
  );
}
