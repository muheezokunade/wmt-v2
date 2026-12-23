import { useState } from 'react';
import { useParams } from 'react-router-dom';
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
    return (
      <>
        <SubHeader title="I slept off" backTo="/today" />
        <div className={s.body}>
          {/* A plain "no" from the server has its reason; anything else is a read that failed. */}
          {notLoaded(query) && sleptOffMessage(query.error) === sleptOffMessage(null)
            ? <LoadError what="that day" reads={[query]} />
            : <p className={s.help}>{query.error ? sleptOffMessage(query.error) : "That day isn't open to tick."}</p>}
          <div style={{ marginTop: 16 }}>
            <ButtonLink variant="secondary" to="/today">
              Back to Today
            </ButtonLink>
          </div>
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
            {total === 0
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
