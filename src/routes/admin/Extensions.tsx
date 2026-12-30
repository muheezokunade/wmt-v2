import { dayKey } from '../../lib/dayKey';
import { notLoaded } from '../../lib/loaded';
import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, ScreenSkeleton, SubHeader, TextButton, EmptyState } from '../../components/ui';
import { StillTaps } from '../../components/StillTaps';
import { useSpace } from '../../app/space';
import { decideExtension, extensionMessage, spaceExtensionsKey, useSpaceExtensions, type SpaceExtension } from '../../lib/extensions';
import { initials } from '../../lib/families';
import { LongText } from '../../components/LongText';
import { overLong } from '../../lib/longWords';
import { Fold } from '../../components/ui/Fold';
import s from './Admin.module.css';
import { formatDateTimeIn } from '../../lib/time';

/**
 * /admin/extensions (D-20, Dec-52): members' requests for more time on a donation or a renewal.
 * Only the Space owner approves (any new date, an optional note) or declines; admins can see them.
 */
const KIND = { donation: 'Missed-day donation', renewal: 'Membership renewal' } as const;
const STATUS = { approved: 'Approved', declined: 'Declined', expired: 'No answer', closed: 'Not needed', pending: 'Open' } as const;
const when = (at: string, timeZone: string) => formatDateTimeIn(new Date(at), timeZone);
/** "Wed 23 Dec" beside the date field, which shows no weekday of its own. */
const weekday = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
/** The day after the deadline, in the member's zone, as yyyy-mm-dd: the earliest new date. */
const dayAfter = (at: string, timeZone: string) => {
  const local = dayKey(new Date(at), timeZone);
  const next = new Date(local + 'T12:00:00Z');
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
};

function Request({ r, owner }: { r: SpaceExtension; owner: boolean }) {
  const queryClient = useQueryClient();
  const space = useSpace();
  const tz = r.member?.time_zone ?? 'Africa/Lagos';
  const name = r.member?.first_name ?? 'A member';
  const [date, setDate] = useState(dayAfter(r.deadline, tz));
  const [note, setNote] = useState('');
  const [declining, setDeclining] = useState(false); // N-113: a "no" always comes with a reason
  const why = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(approve: boolean) {
    setBusy(true);
    setError(null);
    try {
      await decideExtension(r.id, approve, date, note);
      await queryClient.invalidateQueries({ queryKey: spaceExtensionsKey(space.id) });
    } catch (err) {
      setError(extensionMessage(err));
      setBusy(false);
    }
  }

  return (
    <section className={s.detail} style={{ marginTop: 12 }} aria-label={`${name}: ${KIND[r.kind]}`}>
      <div className={s.detailLabel}>{KIND[r.kind].toUpperCase()}</div>
      <p className={s.detailTitle}>{name} asks for more time</p>
      <p className={`${s.detailLine} ${s.dotted}`}><span>Due {when(r.deadline, tz)}</span>{' '}<span>Asked {when(r.created_at, tz)}</span></p>
      <p className={s.detailLine}><Fold>“{r.reason}”</Fold></p>
      {owner ? (
        <>
          {!declining && (
            <>
              <label className={s.label} htmlFor={`date-${r.id}`}>New due date</label>
              <span className={s.dateRow}>
                <input id={`date-${r.id}`} className={s.input} type="date" min={dayAfter(r.deadline, tz)} value={date} onChange={(e) => setDate(e.target.value)} />
                {date && <strong>{weekday(date)}</strong>}
              </span>
            </>
          )}
          <label className={s.label} htmlFor={`note-${r.id}`}>{declining ? `Tell ${name} why` : `Note to ${name} (optional)`}</label>
          <LongText ref={why} id={`note-${r.id}`} className={s.textarea} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className={s.decide}>
            {declining ? (
              <>
                <Button disabled={busy || note.trim().length < 3 || overLong(note) > 0} onClick={() => void decide(false)}>Decline the request</Button>
                <TextButton disabled={busy} onClick={() => setDeclining(false)}>Go back</TextButton>
              </>
            ) : (
              <>
                <Button disabled={busy || !date || overLong(note) > 0} onClick={() => void decide(true)}>Approve</Button>
                <TextButton disabled={busy} onClick={() => { setDeclining(true); why.current?.focus(); }}>Decline</TextButton>
              </>
            )}
          </div>
        </>
      ) : (
        <p className={s.detailLine}>Only the group owner can decide.</p>
      )}
      {error && <p className={s.detailLine} role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
    </section>
  );
}

export function Component() {
  const space = useSpace();
  const requests = useSpaceExtensions(space.id);

  if (space.role !== 'owner' && space.role !== 'admin') {
    return (
      <>
        <SubHeader title="Extensions" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>Only the group owner and admins can see extension requests.</p>
      </>
    );
  }

  const rows = requests.data ?? [];
  const open = rows.filter((r) => r.status === 'pending');
  const decided = rows.filter((r) => r.status !== 'pending');

  return (
    <>
      <SubHeader title="Extensions" subline="Requests for more time" backTo="/you" />
      <div className={s.body}>
        <div className={s.sectionHead}><h2>Waiting for an answer</h2>{requests.data && <span className={s.badge}>{open.length}</span>}</div>
        {notLoaded(requests) ? <LoadError what="the requests" reads={[requests]} />
          : !requests.data ? <ScreenSkeleton label="Loading requests" hero={false} rows={4} />
          : open.length ? <StillTaps of={open.map((r) => r.id).join()}>{open.map((r) => <Request key={r.id} r={r} owner={space.role === 'owner'} />)}</StillTaps>
          : <EmptyState art="bell">No requests waiting. New ones show here.</EmptyState>}

        {decided.length > 0 && (
          <>
            <div className={s.sectionHead}><h2>Last 30 days</h2></div>
            <div className={s.lookGroup}>{decided.map((r) => {
              const tz = r.member?.time_zone ?? 'Africa/Lagos';
              return (
                <div key={r.id} className={`${s.item} ${s.itemStill}`}>
                  <span className={s.ini} aria-hidden="true">{initials(r.member?.first_name ?? null)}</span>
                  <div className={s.itemBody}>
                    <div className={s.itemName}>{r.member?.first_name ?? 'A member'} · {KIND[r.kind]}</div>
                    <div className={s.itemLine}>
                      {r.status === 'approved' && r.new_due_at ? `Now due ${when(r.new_due_at, tz)}` : `Due ${when(r.deadline, tz)}`}
                      {r.note && <span className={s.said}><Fold>“{r.note}”</Fold></span>}
                    </div>
                  </div>
                  <span className={`${s.status} ${r.status === 'approved' ? s.chipGood : r.status === 'declined' ? s.chipBad : s.chipQuiet}`}>{STATUS[r.status]}</span>
                </div>
              );
            })}</div>
          </>
        )}
      </div>
    </>
  );
}
