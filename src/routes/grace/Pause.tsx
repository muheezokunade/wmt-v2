import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, FieldHelp, LoadError, SegmentedControl, Sheet, SubHeader } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { graceKey } from '../../lib/grace';
import { isoDate, lastDay, monthStart, useGoals } from '../../lib/goals';
import { useMembership } from '../../lib/membership';
import {
  MAX_PAUSE_DAYS, MIN_REASON, PAUSE_PENDING_LINE, PRAYERS_TOO, prayersStay, STATUS_WORD, addDays, bookedPausesKey, cancelBookedPause, cancelPauseRequest, dayOptions, feeMoveLine, feePausedLine, myPauseRequestsKey, pauseDates, pauseLength, pauseMessage, pauseMovesFee, requestPause,
  useBookedPauses, useMyPauseRequests, type BookedPause, type MyPauseRequest,
} from '../../lib/pauseRequests';
import { usePrayersCompulsory } from '../../lib/prayersApartDay';
import s from './Grace.module.css';

/** How far ahead the list of start days goes. */
const FURTHEST_START = 90;

function RequestCard({ r, today, onCancel, busy }: { r: MyPauseRequest; today: string; onCancel: (id: string) => void; busy: boolean }) {
  const from = r.effective_from ?? r.start_day;
  const canCancel = r.status === 'waiting' || (r.status === 'approved' && from > today);
  const tone = r.status === 'approved' ? s.tagOk : r.status === 'not_approved' ? s.tagBad : '';
  return (
    <section className={s.card} aria-label={`Pause ${pauseDates(r.start_day, r.end_day)}`}>
      <p className={`${s.tag} ${tone}`}>{STATUS_WORD[r.status].toUpperCase()}</p>
      <p className={s.cardText}>
        <strong>{pauseDates(from, r.end_day)}</strong>
        {' · '}
        {r.all_actions ? 'All my actions' : r.actions.join(', ')}
      </p>
      {r.status === 'approved' && r.effective_from && r.effective_from !== r.start_day && (
        <p className={s.cardText}>Approved after it was due to start, so it runs from {pauseDates(r.effective_from, r.effective_from)}.</p>
      )}
      {r.by_admin && <p className={s.cardText}>An admin set this pause up for you.</p>}
      {r.note && <p className={s.cardText}>Admin&apos;s note: “{r.note}”</p>}
      {canCancel && (
        <Button variant="secondary" block disabled={busy} onClick={() => onCancel(r.id)}>
          {r.status === 'waiting' ? 'Cancel the request' : 'Cancel the pause'}
        </Button>
      )}
    </section>
  );
}

/** A pause she booked herself before pauses needed an admin: hers to cancel until it starts. */
function BookedCard({ p, today, onCancel, busy }: { p: BookedPause; today: string; onCancel: (id: string) => void; busy: boolean }) {
  return (
    <section className={s.card} aria-label={`Pause ${pauseDates(p.start_day, p.end_day)}`}>
      <p className={`${s.tag} ${s.tagOk}`}>BOOKED</p>
      <p className={s.cardText}>
        <strong>{pauseDates(p.start_day, p.end_day)}</strong>
        {' · All my actions'}
      </p>
      <p className={s.cardText}>You booked this one yourself, so it doesn&apos;t need an admin.</p>
      {p.start_day > today && (
        <Button variant="secondary" block disabled={busy} onClick={() => onCancel(p.id)}>
          Cancel the pause
        </Button>
      )}
    </section>
  );
}

/**
 * /you/grace/pause (PAUSE-REQUEST): ask for a pause, 1 to 30 days from tomorrow, for all your actions
 * or the ones you tick, with a reason and an optional photo. An admin approves or doesn't; until then
 * everything counts as normal. Your requests and their status are listed above the form.
 */
export function Component() {
  const space = useSpace();
  const compulsory = usePrayersCompulsory(space.id);
  const auth = useAuth();
  const queryClient = useQueryClient();
  const userId = auth.user?.id ?? null;
  const requests = useMyPauseRequests(space.id, Boolean(userId));
  const today = isoDate(new Date());
  const booked = useBookedPauses(space.id, userId, today);
  const tomorrow = addDays(today, 1);
  const [start, setStart] = useState(tomorrow);
  const [days, setDays] = useState(7);
  const [scope, setScope] = useState<'all' | 'some'>('all');
  const [chosen, setChosen] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  // A new key empties the file box: the browser keeps its own file name otherwise.
  const [photoBox, setPhotoBox] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // UX Auditor (22 Dec): a pause can't be put back without an admin, so cancelling one asks first.
  const [asking, setAsking] = useState<{ cancel: () => Promise<unknown>; feeDays: number; start?: string; end?: string; made?: string } | null>(null);
  const membership = useMembership(space.id, userId);
  const end = addDays(start || tomorrow, days - 1);
  // Her actions in the month the pause starts, grouped by goal.
  const goals = useGoals(space.id, userId, monthStart(new Date(`${start || tomorrow}T12:00:00`)));
  // GOAL-STEPS: one whose last day is before the pause has nothing to pause.
  const from = start || tomorrow;
  const live = useMemo(() => (goals.data ?? []).map((g) => ({ ...g, actions: g.actions.filter((a) => (lastDay(a) ?? from) >= from) })), [goals.data, from]);
  const groups = useMemo(() => live.filter((g) => g.actions.some((a) => a.id)), [live]);
  const list = requests.data ?? [];
  const reasonOk = reason.trim().length >= MIN_REASON;
  const ready = Boolean(start) && start >= tomorrow && reasonOk && (scope === 'all' || chosen.length > 0);
  // An action without an id (never the case for saved actions, which this page reads) counts as not chosen.
  const allActions = live.flatMap((g) => g.actions);
  const everyAction = scope === 'all' || (allActions.length > 0 && allActions.every((a) => Boolean(a.id) && chosen.includes(a.id as string)));
  const prayersLine = everyAction ? PRAYERS_TOO : scope === 'some' && chosen.length > 0 ? prayersStay(compulsory, 'Your') : null;

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: myPauseRequestsKey(space.id) }),
        queryClient.invalidateQueries({ queryKey: bookedPausesKey(space.id) }),
        queryClient.invalidateQueries({ queryKey: graceKey(space.id) }),
      ]);
      setNotice(done);
      return true;
    } catch (err) {
      setError(pauseMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const sent = await run(
      () => requestPause({ spaceId: space.id, start, end, allActions: scope === 'all', taskIds: chosen, reason, photo }),
      'Sent. An admin will look at it, and you’ll see the answer here.',
    );
    if (sent) {
      setReason('');
      setPhoto(null);
      setPhotoBox((n) => n + 1);
      setChosen([]);
    }
  }

  return (
    <>
      <SubHeader title="Request a pause" subline="An admin approves it" backTo="/you/grace" />
      {asking && (
        <Sheet title="Cancel this pause?" closeLabel="Keep it" onClose={() => setAsking(null)}>
          <p>To pause again, you’ll need to ask an admin.{asking.feeDays > 0 && feeMoveLine(membership.data?.subscription, asking.feeDays, { start: asking.start, end: asking.end, made: asking.made, trialDays: membership.data?.plan?.trial_days })}</p>
          <Button block onClick={() => { setAsking(null); void run(asking.cancel, 'Pause cancelled.'); }}>Cancel the pause</Button>
        </Sheet>
      )}
      <div className={s.body}>
        <p className={s.help}>
          For a hard stretch: illness, travel, a family emergency. Ask for 1 to 30 days from tomorrow, for all your actions or just some. An admin looks
          at your request. On an approved pause the paused actions don&apos;t count and your streak is safe.
        </p>

        {(booked.data ?? []).length > 0 && (
          <>
            <h2 className={s.h2}>Already booked</h2>
            {(booked.data ?? []).map((p) => (
              <BookedCard key={p.id} p={p} today={today} busy={busy} onCancel={(id) => setAsking({ cancel: () => cancelBookedPause(id), feeDays: pauseLength(p.start_day, p.end_day), start: p.start_day, end: p.end_day, made: p.created_at })} />
            ))}
          </>
        )}
        {notLoaded(booked) && <LoadError what="your booked pauses" reads={[booked]} />}
        {notLoaded(requests) && <LoadError what="your requests" reads={[requests]} />}
        {list.length > 0 && (
          <>
            <h2 className={s.h2}>Your requests</h2>
            {list.map((r) => (
              <RequestCard key={r.id} r={r} today={today} busy={busy}
                onCancel={(id) => {
                  if (r.status === 'waiting') void run(() => cancelPauseRequest(id), 'Request cancelled.');
                  else setAsking({ cancel: () => cancelPauseRequest(id), feeDays: r.all_actions ? pauseLength(r.effective_from ?? r.start_day, r.end_day) : 0, start: r.effective_from ?? r.start_day, end: r.end_day, made: r.decided_at ?? r.created_at });
                }} />
            ))}
          </>
        )}

        <div className={s.helpRow}>
          <FieldHelp label={<h2 className={`${s.h2} ${s.inHelp}`}>New request</h2>}
            help={`Pick the first day, from tomorrow, and how many days, 1 to ${MAX_PAUSE_DAYS}. An admin approves it or doesn't. Until it's approved, your actions count as normal. On an approved pause the paused actions don't count and your streak is safe. You can cancel a request, or an approved pause before it starts.`} />
        </div>
        <label className={s.label} htmlFor="pause-start">
          Starts
        </label>
        <select id="pause-start" className={s.input} value={start} onChange={(e) => setStart(e.target.value)}>
          {dayOptions(tomorrow, addDays(today, FURTHEST_START)).map((d) => (
            <option key={d} value={d}>{d === tomorrow ? `Tomorrow, ${pauseDates(d, d)}` : pauseDates(d, d)}</option>
          ))}
        </select>
        <label className={s.label} htmlFor="pause-days">
          For
        </label>
        <select id="pause-days" className={s.input} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {Array.from({ length: MAX_PAUSE_DAYS }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n === 1 ? '1 day' : `${n} days`}
            </option>
          ))}
        </select>
        <p className={s.help} role="status">
          Your pause ends on {pauseDates(end, end)}. You start again on {pauseDates(addDays(end, 1), addDays(end, 1))}.
          {' '}{scope === 'all' ? feePausedLine(membership.data?.subscription, days, { start, end, trialDays: membership.data?.plan?.trial_days }) : (pauseMovesFee() || membership.data?.subscription?.status === 'trialing') && 'Pausing some actions doesn’t change when your fee is due.'}
        </p>

        <div className={s.helpRow}>
          <FieldHelp label={<h2 className={`${s.h2} ${s.inHelp}`} id="pause-what">What to pause</h2>}
            help="All my actions pauses everything for those days. Some actions lets you tick the goal actions to pause; the rest count as normal." />
        </div>
        <SegmentedControl label="What to pause" value={scope} onChange={setScope}
          options={[{ id: 'all', name: 'All my actions' }, { id: 'some', name: 'Some actions' }]} />
        {scope === 'some' && (
          notLoaded(goals) ? (
            <LoadError what="your actions" reads={[goals]} />
          ) : !goals.data ? (
            <div aria-busy="true" style={{ minHeight: 60 }} />
          ) : groups.length === 0 ? (
            <p className={s.help}>You have no goal actions for those days yet.</p>
          ) : (
            groups.map((g) => (
              <fieldset key={g.id} style={{ border: 0, margin: '16px 0 0', padding: 0 }}>
                <legend className={s.label}>{g.title}</legend>
                <div className={s.lookGroup}>
                  {g.actions.filter((a) => a.id).map((a) => {
                    const on = chosen.includes(a.id as string);
                    return (
                      <button key={a.id} type="button" aria-pressed={on} className={s.choice}
                        onClick={() => setChosen(on ? chosen.filter((x) => x !== a.id) : [...chosen, a.id as string])}>
                        <span className={`${s.box} ${on ? s.boxOn : ''}`} aria-hidden="true" />
                        <span>{a.title}{a.must ? ' (MUST)' : ''}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ))
          )
        )}
        {/* PAUSE-PRAYERS: once every action is chosen, the five prayers are paused too. */}
        {prayersLine && <p className={s.help} role="status">{prayersLine}</p>}

        <label className={s.label} htmlFor="pause-reason">
          Reason
        </label>
        <textarea id="pause-reason" className={`${s.input} ${s.reasonBox}`} maxLength={1000} value={reason}
          aria-describedby="pause-reason-help" onChange={(e) => setReason(e.target.value)} />
        <p id="pause-reason-help" className={s.help}>
          At least {MIN_REASON} characters. Only admins see it{reason.trim().length > 0 && !reasonOk ? ` (${MIN_REASON - reason.trim().length} more)` : ''}.
        </p>

        <h2 className={s.h2}>Photo (optional)</h2>
        <div className={s.fileRow}>
          <label className={s.fileButton}>
            {photo ? 'Change the photo' : 'Add a photo'}
            <input key={photoBox} className={s.file} type="file" accept="image/jpeg,image/png,image/webp,application/pdf"
              aria-label={photo ? 'Change the photo' : 'Add a photo (optional)'} aria-describedby="pause-photo-help" disabled={busy}
              onChange={(e) => { const file = e.target.files?.[0]; if (file) setPhoto(file); }} />
          </label>
          {photo && <span role="status">{photo.name}</span>}
          {photo && <button type="button" className={s.link} disabled={busy} onClick={() => { setPhoto(null); setPhotoBox((n) => n + 1); }}>Remove</button>}
        </div>
        <p id="pause-photo-help" className={s.help}>A letter or a ticket. Only admins see it.</p>

        <p className={s.notice}>{PAUSE_PENDING_LINE}</p>
        <div style={{ marginTop: 16 }}>
          <Button block disabled={busy || !ready} onClick={() => void send()}>
            Send request
          </Button>
        </div>
        {notice && (
          <p className={s.notice} role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </>
  );
}
