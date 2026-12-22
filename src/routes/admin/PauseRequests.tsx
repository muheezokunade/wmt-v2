import { notLoaded } from '../../lib/loaded';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, ScreenSkeleton, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import { memberOption, useAdminMembers } from '../../lib/adminMembers';
import { useFileLink } from '../../lib/files';
import { initials } from '../../lib/families';
import { isoDate } from '../../lib/goals';
import {
  MAX_PAUSE_DAYS, MIN_REASON, addDays, adminCreatePause, adminPauseRequestsKey, decidePauseRequest, pauseDates, pauseLength, pauseMessage,
  useAdminPauseRequests, waitingPauseRequestsKey, type AdminPauseRequest,
} from '../../lib/pauseRequests';
import s from './Admin.module.css';

const STATUS = { approved: 'APPROVED', not_approved: 'NOT APPROVED', cancelled: 'CANCELLED', waiting: 'WAITING' } as const;

function Photo({ id }: { id: string }) {
  const link = useFileLink(id);
  if (link.isError) return <p className={s.detailLine}>The photo couldn&apos;t be opened.</p>;
  return link.data ? (
    <p className={s.detailLine}><a className={s.link} href={link.data} target="_blank" rel="noreferrer">Open the photo</a></p>
  ) : (
    <p className={s.detailLine}>Loading the photo…</p>
  );
}

const OVERDUE = { missed_day: 'a missed-day item', fee: 'their membership fee' } as const;
function Overdue({ kinds }: { kinds: NonNullable<AdminPauseRequest['overdue']> }) {
  if (!kinds.length) return null;
  return <p className={s.overdue}>Has something overdue: {kinds.map((k) => OVERDUE[k]).join(' and ')}</p>;
}

function History({ h }: { h: AdminPauseRequest['history'] }) {
  const pauses = h.pauses.length ? h.pauses.map((p) => pauseDates(p.start_day, p.end_day)).join('; ') : 'none';
  return (
    <p className={s.detailLine}>
      Last 90 days: paused {pauses}
      {h.partial_pauses ? ` · ${h.partial_pauses} partial ${h.partial_pauses === 1 ? 'pause' : 'pauses'}` : ''}
      {' · '}{h.leave_days} leave {h.leave_days === 1 ? 'day' : 'days'} · {h.pardons} {h.pardons === 1 ? 'pardon' : 'pardons'} · {h.missed_days} missed {h.missed_days === 1 ? 'day' : 'days'}
    </p>
  );
}

function Request({ r }: { r: AdminPauseRequest }) {
  const queryClient = useQueryClient();
  const space = useSpace();
  const name = r.member.first_name ?? 'A member';
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(approve: boolean) {
    setBusy(true);
    setError(null);
    try {
      await decidePauseRequest(r.id, approve, note);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminPauseRequestsKey(space.id) }),
        queryClient.invalidateQueries({ queryKey: waitingPauseRequestsKey(space.id) }),
      ]);
    } catch (err) {
      setError(pauseMessage(err));
      setBusy(false);
    }
  }

  const days = pauseLength(r.start_day, r.end_day);
  return (
    <section className={s.detail} style={{ marginTop: 12 }} aria-label={`${name}: pause request`}>
      <div className={s.detailLabel}>{r.all_actions ? 'ALL ACTIONS' : 'SOME ACTIONS'}</div>
      <p className={s.detailTitle}>{name} asks to pause{r.family ? ` · ${r.family}` : ''}</p>
      <p className={s.detailLine}>{pauseDates(r.start_day, r.end_day)} · {days === 1 ? '1 day' : `${days} days`}</p>
      {!r.all_actions && <p className={s.detailLine}>Actions: {r.actions.join(', ')}</p>}
      <p className={s.detailLine}>“{r.reason}”</p>
      {r.photo_file_id && <Photo id={r.photo_file_id} />}
      <Overdue kinds={r.overdue ?? []} />
      <History h={r.history} />
      <label className={s.label} htmlFor={`note-${r.id}`}>Note to {name} (needed if you don&apos;t approve)</label>
      <textarea id={`note-${r.id}`} className={s.textarea} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className={s.stack} style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Button disabled={busy} onClick={() => void decide(true)}>Approve</Button>
        <Button variant="secondary" disabled={busy || !note.trim()} onClick={() => void decide(false)}>Not approve</Button>
      </div>
      {error && <p className={s.detailLine} role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
    </section>
  );
}

/** An emergency raised on WhatsApp: pause a member's whole day directly, from today, with a reason. */
function PauseAMember() {
  const space = useSpace();
  const queryClient = useQueryClient();
  const members = useAdminMembers(space.id, true);
  const today = isoDate(new Date());
  const [member, setMember] = useState('');
  const [start, setStart] = useState(today);
  const [days, setDays] = useState(3);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const end = addDays(start || today, days - 1);

  async function create() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await adminCreatePause({ spaceId: space.id, memberId: member, start, end, reason });
      await queryClient.invalidateQueries({ queryKey: adminPauseRequestsKey(space.id) });
      const who = members.data?.find((m) => m.user_id === member);
      setNotice(`${who ? memberOption(who, members.data ?? []) : 'The member'}: paused ${pauseDates(start, end)}, and they've been told.`);
      setReason('');
      setMember('');
    } catch (err) {
      setError(pauseMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={s.detail} style={{ marginTop: 12 }} aria-labelledby="pause-member-title">
      <p className={s.detailTitle} id="pause-member-title">Pause a member</p>
      <p className={s.detailLine}>For an emergency raised another way, like on WhatsApp. It pauses all their actions and moves their fee.</p>
      <label className={s.label} htmlFor="pause-member">Member</label>
      <select id="pause-member" className={s.input} value={member} onChange={(e) => setMember(e.target.value)}>
        <option value="">Choose a member</option>
        {(members.data ?? []).filter((m) => m.membership_status !== 'left' && m.membership_status !== 'removed').map((m) => (
          <option key={m.user_id} value={m.user_id}>{memberOption(m, members.data ?? [])}</option>
        ))}
      </select>
      <label className={s.label} htmlFor="pause-member-start">Starts</label>
      <input id="pause-member-start" className={s.input} type="date" min={today} value={start} onChange={(e) => setStart(e.target.value)} />
      <label className={s.label} htmlFor="pause-member-days">For</label>
      <select id="pause-member-days" className={s.input} value={days} onChange={(e) => setDays(Number(e.target.value))}>
        {Array.from({ length: MAX_PAUSE_DAYS }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>{n === 1 ? '1 day' : `${n} days`}</option>
        ))}
      </select>
      <label className={s.label} htmlFor="pause-member-reason">Reason (at least {MIN_REASON} characters)</label>
      <textarea id="pause-member-reason" className={s.textarea} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
      <div style={{ marginTop: 12 }}>
        <Button disabled={busy || !member || !start || reason.trim().length < MIN_REASON} onClick={() => void create()}>Pause them</Button>
      </div>
      {notice && <p className={s.detailLine} role="status">{notice}</p>}
      {error && <p className={s.detailLine} role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
    </section>
  );
}

/**
 * /admin/pause-requests (PAUSE-REQUEST): members' requests to pause, each with who, their family, the
 * dates, which actions, the reason, any photo and their last 90 days, so abuse is visible. Approve, or
 * don't with a note; either way it's audit-logged and the member is told in the app.
 */
export function Component() {
  const space = useSpace();
  const allowed = space.role === 'owner' || space.role === 'admin';
  const requests = useAdminPauseRequests(space.id, allowed);

  if (!allowed) {
    return (
      <>
        <SubHeader title="Pause requests" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>Only the Space owner and admins can see pause requests.</p>
      </>
    );
  }

  const rows = requests.data ?? [];
  const waiting = rows.filter((r) => r.status === 'waiting');
  const decided = rows.filter((r) => r.status !== 'waiting');

  return (
    <>
      <SubHeader title="Pause requests" subline="Approve or not, with their history" backTo="/you" />
      <div className={s.body}>
        <div className={s.sectionHead}><h2>Waiting for an answer</h2>{requests.data && <span className={s.badge}>{waiting.length}</span>}</div>
        {notLoaded(requests) ? <LoadError what="the requests" reads={[requests]} />
          : !requests.data ? <ScreenSkeleton label="Loading requests" hero={false} rows={4} />
          : waiting.length ? waiting.map((r) => <Request key={r.id} r={r} />)
          : <p className={s.empty}>No requests waiting.</p>}

        <PauseAMember />

        {decided.length > 0 && (
          <>
            <div className={s.sectionHead}><h2>Last 30 days</h2></div>
            <div className={s.lookGroup}>{decided.map((r) => (
              <div key={r.id} className={s.item}>
                <span className={s.ini} aria-hidden="true">{initials(r.member.first_name)}</span>
                <div className={s.itemBody}>
                  <div className={s.itemName}>{r.member.first_name ?? 'A member'} · {pauseDates(r.effective_from ?? r.start_day, r.end_day)}</div>
                  <div className={s.itemLine}>
                    {r.all_actions ? 'All actions' : r.actions.join(', ')}
                    {r.by_admin ? ' · set up by an admin' : ''}
                    {r.note ? ` · “${r.note}”` : ''}
                  </div>
                </div>
                <span className={`${s.badge} ${r.status === 'approved' ? s.badgeOk : r.status === 'not_approved' ? s.badgeBad : ''}`}>{STATUS[r.status]}</span>
              </div>
            ))}</div>
          </>
        )}
      </div>
    </>
  );
}
