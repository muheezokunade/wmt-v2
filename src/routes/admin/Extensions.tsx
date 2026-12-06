import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { decideExtension, extensionMessage, spaceExtensionsKey, useSpaceExtensions, type SpaceExtension } from '../../lib/extensions';
import { initials } from '../../lib/families';
import s from './Admin.module.css';

/**
 * /admin/extensions (D-20, Dec-52): members' requests for more time on a donation or a renewal.
 * Only the Space owner approves (any new date, an optional note) or declines; admins can see them.
 */
const KIND = { donation: 'Missed-day donation', renewal: 'Membership renewal' } as const;
const STATUS = { approved: 'APPROVED', declined: 'DECLINED', expired: 'NO ANSWER', pending: 'OPEN' } as const;
const when = (at: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone })
    .format(new Date(at)).replace(' am', 'am').replace(' pm', 'pm');
/** The day after the deadline, in the member's zone, as yyyy-mm-dd: the earliest new date. */
const dayAfter = (at: string, timeZone: string) => {
  const local = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(at));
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
      <p className={s.detailLine}>Due {when(r.deadline, tz)} · asked {when(r.created_at, tz)}</p>
      <p className={s.detailLine}>“{r.reason}”</p>
      {owner ? (
        <>
          <label className={s.label} htmlFor={`date-${r.id}`}>New date</label>
          <input id={`date-${r.id}`} className={s.input} type="date" min={dayAfter(r.deadline, tz)} value={date}
            onChange={(e) => setDate(e.target.value)} style={{ fontSize: 16 }} />
          <label className={s.label} htmlFor={`note-${r.id}`}>Note to {name} (optional)</label>
          <textarea id={`note-${r.id}`} className={s.textarea} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)}
            style={{ fontSize: 16 }} />
          <div className={s.stack} style={{ gridTemplateColumns: '1fr 1fr' }}>
            <Button disabled={busy || !date} onClick={() => void decide(true)}>Approve</Button>
            <Button variant="secondary" disabled={busy} onClick={() => void decide(false)}>Decline</Button>
          </div>
        </>
      ) : (
        <p className={s.detailLine}>Only the Space owner can decide.</p>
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
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>Only the Space owner and admins can see extension requests.</p>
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
        {requests.isError && <p className={s.empty} role="alert">Couldn’t load the requests. Check your connection.</p>}
        <div className={s.sectionHead}><h2>Waiting for an answer</h2><span className={s.badge}>{open.length}</span></div>
        {requests.isLoading ? <p className={s.empty}>Loading…</p>
          : open.length ? open.map((r) => <Request key={r.id} r={r} owner={space.role === 'owner'} />)
          : <p className={s.empty}>No requests waiting.</p>}

        {decided.length > 0 && (
          <>
            <div className={s.sectionHead}><h2>Last 30 days</h2></div>
            {decided.map((r) => {
              const tz = r.member?.time_zone ?? 'Africa/Lagos';
              return (
                <div key={r.id} className={s.item}>
                  <span className={s.ini} aria-hidden="true">{initials(r.member?.first_name ?? null)}</span>
                  <div className={s.itemBody}>
                    <div className={s.itemName}>{r.member?.first_name ?? 'A member'} · {KIND[r.kind]}</div>
                    <div className={s.itemLine}>
                      {r.status === 'approved' && r.new_due_at ? `Now due ${when(r.new_due_at, tz)}` : `Due ${when(r.deadline, tz)}`}
                      {r.note ? ` · “${r.note}”` : ''}
                    </div>
                  </div>
                  <span className={`${s.badge} ${r.status === 'approved' ? s.badgeOk : r.status === 'declined' ? s.badgeBad : ''}`}>{STATUS[r.status]}</span>
                </div>
              );
            })}
          </>
        )}
      </div>
    </>
  );
}
