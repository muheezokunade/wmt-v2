import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Row, SubHeader, LoadError } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { addFreeDay, freeDayMessage, freeDaysKey, removeFreeDay, useFreeDays } from '../../lib/freeDays';
import s from './Admin.module.css';

const longDate = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
const todayIso = () => new Date().toISOString().slice(0, 10);

/**
 * /admin/free-days (D-12, DEC-17): owners and admins list the days that don't count for anyone,
 * such as Eid. A plain working page; the admin console design is A-02. Every change is audited.
 */
export function Component() {
  const space = useSpace();
  const queryClient = useQueryClient();
  const days = useFreeDays(space.id);
  const [day, setDay] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // OWNER-ONLY (800000): free days are the owner's.
  if (space.role !== 'owner') {
    return (
      <>
        <SubHeader title="Free days" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>
          Only the group owner can change free days.
        </p>
      </>
    );
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: freeDaysKey(space.id) });
      await queryClient.invalidateQueries({ queryKey: ['my-day'] });
    } catch (err) {
      setError(freeDayMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const today = todayIso();
  const upcoming = (days.data ?? []).filter((d) => d.day >= today);
  const past = (days.data ?? []).filter((d) => d.day < today).reverse().slice(0, 10);

  return (
    <>
      <SubHeader title="Free days" subline="Days that don't count for anyone" backTo="/you" />
      <div className={s.body}>

        <label className={s.label} htmlFor="free-day">
          Day
        </label>
        <input id="free-day" type="date" className={s.input} min={today} value={day} onChange={(e) => setDay(e.target.value)} />
        <label className={s.label} htmlFor="free-reason">
          Why
        </label>
        <div className={s.inline}>
          <input
            id="free-reason"
            className={s.input}
            maxLength={120}
            placeholder="Eid al-Fitr"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button
            disabled={busy || !day || reason.trim().length < 2}
            onClick={() =>
              void run(async () => {
                await addFreeDay(space.id, day, reason.trim());
                setDay('');
                setReason('');
              })
            }
          >
            Add
          </Button>
        </div>
        {error && (
          <p className={s.errors} role="alert">
            {error}
          </p>
        )}

        <div className={s.sectionHead}>
          <h2>Coming up</h2>
          {days.data && <span className={s.muted}>{upcoming.length}</span>}
        </div>
        {notLoaded(days) && <LoadError what="the free days" reads={[days]} />}
        {days.data && upcoming.length === 0 && <p className={s.empty}>No free days ahead.</p>}
        {upcoming.length > 0 && <div className={s.lookGroup}>{upcoming.map((d) => (
          <Row
            key={d.day}
            title={longDate(d.day)}
            subline={d.reason}
            value={
              d.day > today ? (
                <button type="button" className={s.link} disabled={busy} onClick={() => void run(() => removeFreeDay(space.id, d.day))}>
                  Remove
                </button>
              ) : (
                <span className={s.muted}>Today</span>
              )
            }
          />
        ))}</div>}

        {past.length > 0 && (
          <>
            <div className={s.sectionHead}>
              <h2>Recent</h2>
            </div>
            <div className={s.lookGroup}>
              {past.map((d) => (
                <Row key={d.day} title={longDate(d.day)} subline={d.reason} />
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}
