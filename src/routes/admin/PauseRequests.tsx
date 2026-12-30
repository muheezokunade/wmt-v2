import { notLoaded } from '../../lib/loaded';
import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, ScreenSkeleton, SubHeader, EmptyState } from '../../components/ui';
import { StillTaps } from '../../components/StillTaps';
import { useSpace } from '../../app/space';
import { memberOption, useAdminMembers, type AdminMember } from '../../lib/adminMembers';
import { memberDetails, similarLine, similarNames, tellApart } from '../../lib/nearNames';
import { useFileLink } from '../../lib/files';
import { familyName, initials } from '../../lib/families';
import { isoDate } from '../../lib/goals';
import {
  MAX_PAUSE_DAYS, MIN_REASON, PRAYERS_COUNT, PRAYERS_TOO_ADMIN, addDays, adminCreatePause, adminEndPause, adminPauseRequestsKey, useEndPreview, useMemberTicks, decidePauseRequest, pauseDates, pauseLength, pauseMessage, pauseMovesFee,
  useAdminPauseRequests, waitingPauseRequestsKey, type AdminPauseRequest,
} from '../../lib/pauseRequests';
import {
  adminActionRequestsKey, changeMessage, changes, dayWord, decideActionRequest, useAdminActionRequests, waitingActionRequestsKey,
  type AdminActionRequest,
} from '../../lib/actionRequests';
import { capital, pronouns } from '../../lib/pronouns';
import { BeforeAfter } from '../goals/ChangeRequest';
import { ConfirmPauseSheet, EndPauseSheet } from './PauseSheets';
import { LongText } from '../../components/LongText';
import { overLong } from '../../lib/longWords';
import { Fold } from '../../components/ui/Fold';
import s from './Admin.module.css';

/** Pictures only: /dev/you/requests?end=<id> opens that pause's End sheet, ?confirm the check before a pause is saved. */
const previewParam = (key: string) => (typeof window !== 'undefined' && window.location.pathname.startsWith('/dev/') ? new URLSearchParams(window.location.search).get(key) : null);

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
      <p className={s.detailTitle}>{name} asks to pause{r.family ? ` · ${familyName(r.family)}` : ''}</p>
      <p className={s.detailLine}>{pauseDates(r.start_day, r.end_day)} · {days === 1 ? '1 day' : `${days} days`}</p>
      {!r.all_actions && <p className={s.detailLine}>Actions: {r.actions.join(', ')}</p>}
      {/* PAUSE-PRAYERS */}
      {r.prayers_too !== undefined && <p className={s.detailLine}>{r.prayers_too ? PRAYERS_TOO_ADMIN : PRAYERS_COUNT}</p>}
      <p className={s.detailLine}><Fold>“{r.reason}”</Fold></p>
      {r.photo_file_id && <Photo id={r.photo_file_id} />}
      <Overdue kinds={r.overdue ?? []} />
      <History h={r.history} />
      <label className={s.label} htmlFor={`note-${r.id}`}>Note to {name} (needed if you don&apos;t approve)</label>
      <LongText id={`note-${r.id}`} className={s.textarea} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className={s.stack} style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Button disabled={busy || overLong(note) > 0} onClick={() => void decide(true)}>Approve</Button>
        <Button variant="secondary" disabled={busy || !note.trim() || overLong(note) > 0} onClick={() => void decide(false)}>Don&apos;t approve</Button>
      </div>
      {error && <p className={s.detailLine} role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
    </section>
  );
}

/**
 * CHANGE-REQUEST: a member asks to change or delete an action outside the month-end window. The same card as a
 * pause: who, her family, the action before → after (or "delete"), the reason, any photo and her 90 days.
 * Approved, it starts her next day.
 */
function ChangeHistory({ h }: { h: AdminActionRequest['history'] }) {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const pauses = h.pauses.length ? h.pauses.map((p) => pauseDates(p.start_day, p.end_day)).join('; ') : 'none';
  return (
    <p className={s.detailLine}>
      Last 90 days: {n(h.change_requests, 'other change request', 'other change requests')} · {n(h.pause_requests, 'pause request', 'pause requests')}
      {' · '}paused {pauses} · {n(h.leave_days, 'leave day', 'leave days')} · {n(h.pardons, 'pardon', 'pardons')} · {n(h.missed_days, 'missed day', 'missed days')}
    </p>
  );
}

function ChangeRequestCard({ r }: { r: AdminActionRequest }) {
  const their = pronouns(r.member.gender).possessive;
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
      await decideActionRequest(r.id, approve, note);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminActionRequestsKey(space.id) }),
        queryClient.invalidateQueries({ queryKey: waitingActionRequestsKey(space.id) }),
      ]);
    } catch (err) {
      setError(changeMessage(err));
      setBusy(false);
    }
  }

  return (
    <section className={s.detail} style={{ marginTop: 12 }} aria-label={`${name}: ${r.kind === 'delete' ? 'delete' : 'change'} request`}>
      <div className={s.detailLabel}>{r.kind === 'delete' ? 'DELETE AN ACTION' : 'CHANGE AN ACTION'}</div>
      <p className={s.detailTitle}>
        {name} asks to {r.kind === 'delete' ? 'delete' : 'change'} “{r.before.title}”{r.family ? ` · ${familyName(r.family)}` : ''}
      </p>
      {r.goal && <p className={s.detailLine}>Goal: {r.goal}</p>}
      {r.kind === 'edit' && r.after ? (
        <BeforeAfter caption="Before and after" rows={changes(r.before, r.after)} />
      ) : (
        <p className={s.detailLine}>The action stops from the day after you approve. {capital(their)} past days stay.</p>
      )}
      <p className={s.detailLine}><Fold>“{r.reason}”</Fold></p>
      {r.photo_file_id && <Photo id={r.photo_file_id} />}
      <ChangeHistory h={r.history} />
      {r.kind === 'edit' && <p className={s.detailLine}>If you approve, it starts on {their} next day.</p>}
      <label className={s.label} htmlFor={`note-${r.id}`}>Note to {name} (needed if you don&apos;t approve)</label>
      <LongText id={`note-${r.id}`} className={s.textarea} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className={s.stack} style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Button disabled={busy || overLong(note) > 0} onClick={() => void decide(true)}>Approve</Button>
        <Button variant="secondary" disabled={busy || !note.trim() || overLong(note) > 0} onClick={() => void decide(false)}>Don&apos;t approve</Button>
      </div>
      {error && <p className={s.detailLine} role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
    </section>
  );
}

/** c599: in "Choose a member", what tells apart every name that has a near match, not only identical ones. */
function choiceLabel(m: AdminMember, all: AdminMember[]): string {
  const label = memberOption(m, all);
  const apart = tellApart(m);
  return apart && similarNames(m, all).length > 0 && !label.endsWith(apart) ? `${label} · ${apart}` : label;
}

/** An emergency raised on WhatsApp: pause a member's whole day directly, from today, with a reason. */
function PauseAMember() {
  const space = useSpace();
  const queryClient = useQueryClient();
  const members = useAdminMembers(space.id, true);
  const today = isoDate(new Date());
  const sample = previewParam('confirm') !== null;
  const [member, setMember] = useState(() => (sample ? members.data?.[0]?.user_id ?? '' : ''));
  const [start, setStart] = useState(today);
  const [days, setDays] = useState(3);
  const [reason, setReason] = useState(() => (sample ? 'Raised on WhatsApp: in hospital this week, with her mother.' : ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // END-PAUSE: the member's name, family and dates once more before anything is saved.
  const [confirming, setConfirming] = useState(sample);
  const end = addDays(start || today, days - 1);
  const chosen = members.data?.find((m) => m.user_id === member);
  // END-PAUSE (c591): what they ticked today and yesterday, the best sign of a wrong name. Asked when the sheet opens.
  const ticks = useMemberTicks(space.id, confirming ? member || null : null);
  // c599: a pause they already have on some of those days (waiting or approved), from the list this page already has.
  const requests = useAdminPauseRequests(space.id, true);
  // c605: covered (all actions, every chosen day: nothing to add), refused (the app won't add an overlapping one: any waiting
  // request, or a pause of all actions), or replaces (an approved pause of some actions, which a full one replaces).
  const overlaps = (requests.data ?? []).filter((r) => r.member.id === member && (r.status === 'approved' || r.status === 'waiting')
    && (r.effective_from ?? r.start_day) <= end && r.end_day >= start);
  const dates = (r: AdminPauseRequest) => pauseDates(r.effective_from ?? r.start_day, r.end_day);
  const covering = overlaps.find((r) => r.status === 'approved' && r.all_actions && (r.effective_from ?? r.start_day) <= start && r.end_day >= end);
  const refusing = overlaps.find((r) => r.status === 'waiting' || r.all_actions);
  const replacing = overlaps.find((r) => r.status === 'approved' && !r.all_actions);
  const alreadyPaused = covering ? { kind: 'covered' as const, dates: dates(covering) }
    : refusing ? { kind: 'refused' as const, dates: dates(refusing) }
      : replacing ? { kind: 'replaces' as const, dates: dates(replacing) } : null;

  async function create() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await adminCreatePause({ spaceId: space.id, memberId: member, start, end, reason });
      await queryClient.invalidateQueries({ queryKey: adminPauseRequestsKey(space.id) });
      const who = members.data?.find((m) => m.user_id === member);
      const { subject } = pronouns(who?.gender);
      setNotice(`${who ? memberOption(who, members.data ?? []) : 'The member'}: paused ${pauseDates(start, end)}, and ${subject}${subject === 'they' ? "'ve" : "'s"} been told.`);
      setReason('');
      setMember('');
      setConfirming(false);
    } catch (err) {
      setError(pauseMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={s.detail} style={{ marginTop: 12 }} aria-labelledby="pause-member-title">
      <p className={s.detailTitle} id="pause-member-title">Pause a member</p>
      <p className={s.detailLine}>For an emergency raised another way, like on WhatsApp. It pauses all their actions{pauseMovesFee() && ' and moves their fee'}. {PRAYERS_TOO_ADMIN}</p>
      <label className={s.label} htmlFor="pause-member">Member</label>
      <select id="pause-member" className={s.input} value={member} onChange={(e) => setMember(e.target.value)}>
        <option value="">Choose a member</option>
        {(members.data ?? []).filter((m) => m.membership_status !== 'left' && m.membership_status !== 'removed').map((m) => (
          <option key={m.user_id} value={m.user_id}>{choiceLabel(m, members.data ?? [])}</option>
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
      <LongText id="pause-member-reason" className={s.textarea} value={reason} onChange={(e) => setReason(e.target.value)} />
      <div style={{ marginTop: 12 }}>
        <Button disabled={busy || !member || !start || reason.trim().length < MIN_REASON || overLong(reason) > 0} onClick={() => { setError(null); setNotice(null); setConfirming(true); }}>Pause them</Button>
      </div>
      {notice && <p className={s.detailLine} role="status">{notice}</p>}
      {error && !confirming && <p className={s.detailLine} role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      {confirming && chosen && (
        <ConfirmPauseSheet name={chosen.first_name} label={memberOption(chosen, members.data ?? [])} gender={chosen.gender} start={start} end={end}
          details={memberDetails(chosen)} similar={similarLine(chosen, members.data ?? [], familyName)} already={alreadyPaused}
          feeDate={chosen.subscription_status === 'active' && pauseMovesFee() ? chosen.current_period_end?.slice(0, 10) ?? null : null}
          ticks={ticks.data ?? null} busy={busy} error={error} onPause={() => void create()}
          // "Choose someone else": back to the list with the dates and reason kept, and no member chosen.
          onChooseAgain={() => { if (!busy) { setConfirming(false); setMember(''); setError(null); } }} />
      )}
    </section>
  );
}

function Decided({ name, title, line, status, action }: { name: string | null; title: string; line: string; status: keyof typeof STATUS; action?: ReactNode }) {
  return (
    <div className={s.item}>
      <span className={s.ini} aria-hidden="true">{initials(name)}</span>
      <div className={s.itemBody}>
        <div className={s.itemName}>{name ?? 'A member'} · {title}</div>
        <div className={s.itemLine}><Fold>{line}</Fold></div>
        {action}
      </div>
      <span className={`${s.badge} ${status === 'approved' ? s.badgeOk : status === 'not_approved' ? s.badgeBad : ''}`}>{STATUS[status]}</span>
    </div>
  );
}

function DecidedPause({ r }: { r: AdminPauseRequest }) {
  const queryClient = useQueryClient();
  const space = useSpace();
  const [open, setOpen] = useState(() => previewParam('end') === r.id);
  const [mistake, setMistake] = useState(() => previewParam('mistake') !== null);
  const [reason, setReason] = useState(() => (previewParam('end') === r.id ? 'Paused by mistake: it was meant for another member.' : ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const line = [r.all_actions ? 'All actions' : r.actions.join(', '), r.by_admin ? 'set up by an admin' : '',
    r.ended_early_on ? `ended early${r.end_counted ? `, ${r.end_counted === 1 ? '1 day' : `${r.end_counted} days`} counted again` : ''}` : '',
    r.note ? `“${r.note}”` : '']
    .filter(Boolean).join(' · ');
  const start = r.effective_from ?? r.start_day;
  // END-PAUSE: one that can still be ended or cancelled, by the member's own today (the server says it).
  const ending = r.status === 'approved' && r.ending ? r.ending : null;
  const started = Boolean(ending && start <= ending.today);
  const preview = useEndPreview(open && ending ? r.id : null);
  async function end() {
    setBusy(true);
    setError(null);
    try {
      const byMistake = mistake || !preview.data?.end;
      const result = await adminEndPause(r.id, Boolean(byMistake && preview.data?.mistake && r.all_actions), reason);
      await queryClient.invalidateQueries({ queryKey: adminPauseRequestsKey(space.id) });
      setOpen(false);
      setDone(!result.started ? 'Cancelled, and they’ve been told.'
        : result.counted > 0 ? `Ended. ${result.counted === 1 ? '1 day counts' : `${result.counted} days count`} again, and they’ve been told.`
          : 'Ended. Their actions count again from tomorrow, and they’ve been told.');
    } catch (err) {
      setError(pauseMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Decided name={r.member.first_name} title={pauseDates(start, r.end_day)} line={line} status={r.status}
        action={(ending || done) && (
          <div className={s.endPauseRow}>
            {ending && <Button variant="secondary" className={s.endPause} onClick={() => setOpen(true)}>{started ? 'End this pause' : 'Cancel this pause'}</Button>}
            {done && <p className={s.itemLine} role="status">{done}</p>}
          </div>
        )} />
      {open && ending && (
        <EndPauseSheet name={r.member.first_name} family={r.family} gender={r.member.gender} start={start} end={r.end_day} allActions={r.all_actions}
          preview={preview.data ?? null} mistake={mistake} reason={reason} busy={busy} error={error ?? (preview.isError && !preview.data ? pauseMessage(preview.error) : null)}
          onMistake={setMistake} onReason={setReason} onEnd={() => void end()} onClose={() => { if (!busy) setOpen(false); }} />
      )}
    </>
  );
}

function DecidedChange({ r }: { r: AdminActionRequest }) {
  const line = [r.effective_from ? `From ${dayWord(r.effective_from)}` : r.status === 'cancelled' ? `${capital(pronouns(r.member.gender).subject)} cancelled it` : '', r.note ? `“${r.note}”` : '']
    .filter(Boolean).join(' · ');
  return <Decided name={r.member.first_name} title={`${r.kind === 'delete' ? 'Delete' : 'Change'} “${r.before.title}”`} line={line} status={r.status} />;
}

/**
 * /admin/requests (CHANGE-REQUEST; was /admin/pause-requests, PAUSE-REQUEST): members' requests to pause, change or
 * delete an action, each with who, their family, the
 * dates, which actions, the reason, any photo and their last 90 days, so abuse is visible. Approve, or
 * don't with a note; either way it's audit-logged and the member is told in the app.
 */
export function Component() {
  const space = useSpace();
  const allowed = space.role === 'owner' || space.role === 'admin';
  const requests = useAdminPauseRequests(space.id, allowed);
  const changeRequests = useAdminActionRequests(space.id, allowed);
  const [ready, setReady] = useState(false);

  if (!allowed) {
    return (
      <>
        <SubHeader title="Requests" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>Only the group owner and admins can see requests.</p>
      </>
    );
  }

  // CHANGE-REQUEST: pauses and action changes in one list, oldest waiting first.
  type Item = { kind: 'pause'; r: AdminPauseRequest } | { kind: 'change'; r: AdminActionRequest };
  const items: Item[] = [
    ...(requests.data ?? []).map((r) => ({ kind: 'pause' as const, r })),
    ...(changeRequests.data ?? []).map((r) => ({ kind: 'change' as const, r })),
  ];
  const waiting = items.filter((i) => i.r.status === 'waiting').sort((a, b) => a.r.created_at.localeCompare(b.r.created_at));
  const decided = items.filter((i) => i.r.status !== 'waiting')
    .sort((a, b) => (b.r.decided_at ?? b.r.created_at).localeCompare(a.r.decided_at ?? a.r.created_at));
  // Two lists. If one can't be read, the other still shows, but not a count or "none": there may be more.
  const unread = notLoaded(requests) || notLoaded(changeRequests);
  const loading = !requests.data || !changeRequests.data;
  // Nothing to tap until both lists have answered: an older request from the second one would come in above the first, and
  // a tap on Approve could land on someone else's.
  const answered = [requests, changeRequests].every((read) => read.data || notLoaded(read));
  // Once shown, it stays: "Try again" on one list took the other away, and what was typed in the form (Claude 9, 24 Dec).
  if (answered && !ready) setReady(true);

  return (
    <>
      <SubHeader title="Requests" subline="Pauses and action changes, with their history" backTo="/you" />
      <div className={s.body}>
        <div className={s.sectionHead}><h2>Waiting for an answer{loading ? '' : ` (${waiting.length})`}</h2></div>
        {unread && <LoadError what="the requests" reads={[requests, changeRequests]} />}
        {ready && <StillTaps of={waiting.map((i) => i.r.id).join()}>
          {waiting.map((i) => (i.kind === 'pause' ? <Request key={`p-${i.r.id}`} r={i.r} /> : <ChangeRequestCard key={`c-${i.r.id}`} r={i.r} />))}
        </StillTaps>}
        {!ready && <ScreenSkeleton label="Loading requests" hero={false} rows={4} />}
        {!loading && waiting.length === 0 && <EmptyState art="bell">No requests waiting. New ones show here.</EmptyState>}

        {ready && <PauseAMember />}

        {ready && decided.length > 0 && (
          <>
            <div className={s.sectionHead}><h2>Last 30 days</h2></div>
            <div className={s.lookGroup}>
              {decided.map((i) => (i.kind === 'change' ? <DecidedChange key={`c-${i.r.id}`} r={i.r} /> : <DecidedPause key={`p-${i.r.id}`} r={i.r} />))}
            </div>
          </>
        )}
      </div>
    </>
  );
}
