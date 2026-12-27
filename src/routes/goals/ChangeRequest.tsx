import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, SegmentedControl, SubHeader, Failure } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { amountOk, monthStart, useGoals, type Action } from '../../lib/goals';
import {
  CHANGE_PENDING_LINE, MIN_REASON, STATUS_WORD, cancelActionRequest, changeMessage, changes, dayWord, describe, myActionRequestsKey,
  requestActionChange, shapeOf, useMyActionRequests, type ChangeKind, type MyActionRequest,
} from '../../lib/actionRequests';
import { changeDraftKey, dropChange, keepChange, keptChange } from '../../lib/changeDraft';
import { ActionEditor } from './GoalEditor';
import g from './Goals.module.css';
import s from '../grace/Grace.module.css';
import c from './ChangeRequest.module.css';

/** Old and new side by side: only the fields that change. */
export function BeforeAfter({ rows, caption }: { rows: Array<{ label: string; before: string; after: string }>; caption: string }) {
  return (
    <div className={c.compareBox}>
    <table className={c.compare}>
      <caption className={c.caption}>{caption}</caption>
      <thead>
        <tr><th scope="col"><span className={c.hidden}>Field</span></th><th scope="col">Now</th><th scope="col">After</th></tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}><th scope="row">{r.label}</th><td data-label="Now">{r.before}</td><td data-label="After" className={c.after}>{r.after}</td></tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

function RequestCard({ r, busy, onCancel }: { r: MyActionRequest; busy: boolean; onCancel: (id: string) => void }) {
  const tone = r.status === 'approved' ? s.tagOk : r.status === 'not_approved' ? s.tagBad : '';
  return (
    <section className={s.card} aria-label={`${r.kind === 'delete' ? 'Delete' : 'Change'} request: ${STATUS_WORD[r.status]}`}>
      <p className={`${s.tag} ${tone}`}>{STATUS_WORD[r.status].toUpperCase()}</p>
      {r.kind === 'delete' ? (
        <p className={`${s.cardText} ${c.name}`}>Delete “{r.before.title}”</p>
      ) : (
        r.after && <BeforeAfter caption="Your change" rows={changes(r.before, r.after)} />
      )}
      {r.status === 'approved' && r.effective_from && (
        <p className={s.cardText}>{r.kind === 'delete' ? 'It stops' : 'It changes'} from {dayWord(r.effective_from)}.</p>
      )}
      {r.note && <p className={s.cardText}>Admin&apos;s note: “{r.note}”</p>}
      {r.status === 'waiting' && (
        <Button variant="secondary" block disabled={busy} onClick={() => onCancel(r.id)}>Cancel the request</Button>
      )}
    </section>
  );
}

/**
 * /goals/:goalId/change/:taskId (CHANGE-REQUEST): outside the month-end window, ask to edit or delete one action,
 * with a reason and an optional photo. An admin approves or doesn't; until then the action counts as it is now,
 * and an approved change starts the next day. Her requests for this action are listed with their status.
 */
export function Component() {
  const { goalId, taskId } = useParams();
  const [params] = useSearchParams();
  const space = useSpace();
  const auth = useAuth();
  const queryClient = useQueryClient();
  const userId = auth.user?.id ?? null;
  const month = params.get('month') ?? monthStart(new Date());
  const goals = useGoals(space.id, userId, month);
  const goal = goals.data?.find((x) => x.id === goalId);
  const action = goal?.actions.find((a) => a.id === taskId);
  const requests = useMyActionRequests(space.id, Boolean(userId));
  const mine = (requests.data ?? []).filter((r) => r.task_id === taskId || (action?.series_id && r.series_id === action.series_id));
  const waiting = mine.some((r) => r.status === 'waiting');

  const [kind, setKind] = useState<ChangeKind>('edit');
  const [draft, setDraft] = useState<Action | null>(null);
  const [reason, setReason] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoBox, setPhotoBox] = useState(0); // a new box, so the same photo can be chosen again
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // REQUEST-KEPT: what was typed comes back after Back or a reload, and is kept as it changes, until it's sent.
  const key = userId && taskId ? changeDraftKey(userId, space.id, taskId) : null;
  const restored = useRef(false);
  // Before the screen is painted, so the action's saved value never shows for a moment first (and a test reading the box
  // right away sees what was kept: #940's run, 26 Dec).
  useLayoutEffect(() => {
    if (restored.current || !key || !action) return;
    restored.current = true;
    const kept = keptChange(key, action);
    if (!kept) return;
    setKind(kept.kind);
    setDraft(kept.draft);
    setReason(kept.reason);
  }, [key, action]);
  useEffect(() => {
    if (restored.current && key && action) keepChange(key, action, { kind, draft, reason });
  }, [key, action, kind, draft, reason]);

  if (!action || !goal) {
    return (
      <>
        <SubHeader title="Request a change" backTo={goalId ? `/goals/${goalId}/edit` : '/goals'} />
        <div className={s.body}>
          {goals.isLoading ? <div aria-busy="true" style={{ minHeight: 200 }} /> : <p className={s.help}>This action is no longer there.</p>}
        </div>
      </>
    );
  }

  const edited = draft ?? { ...action };
  const before = shapeOf(action);
  const after = shapeOf(edited);
  const diff = changes(before, after);
  const reasonOk = reason.trim().length >= MIN_REASON;
  const ready = !waiting && reasonOk && (kind === 'delete' || diff.length > 0) && after.title.length >= 2 && (kind === 'delete' || amountOk(after));

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: myActionRequestsKey(space.id) });
  }

  async function send() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await requestActionChange({ spaceId: space.id, taskId: action!.id!, kind, after: kind === 'edit' ? after : null, reason, photo });
      if (key) dropChange(key);
      await refresh();
      setNotice('Sent. An admin will look at it, and you’ll see the answer here.');
      setReason('');
      setKind('edit'); // a new request starts as a change, as the page does
      setPhoto(null);
      setPhotoBox((n) => n + 1);
      setDraft(null);
    } catch (err) {
      setError(changeMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string) {
    setBusy(true);
    setError(null);
    try {
      await cancelActionRequest(id);
      await refresh();
      setNotice('Cancelled. Your action stays as it is.');
    } catch (err) {
      setError(changeMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SubHeader title="Request a change" subline="An admin approves it" backTo={`/goals/${goal.id}/edit${params.get('month') ? `?month=${month}` : ''}`} />
      <div className={s.body}>
        <p className={s.help}>
          Goals change in the month-end window. Outside it, ask here: an admin approves or doesn&apos;t, and an approved change starts the next day.
        </p>
        <h2 className={`${s.h2} ${c.name}`}>{action.title}</h2>
        <div className={c.summaryBox}>
        <dl className={c.summary}>
          {describe(before).slice(1).map((row) => (
            <div key={row.key}><dt>{row.label}</dt><dd>{row.value}</dd></div>
          ))}
        </dl>
        </div>

        {mine.length > 0 && (
          <>
            <h2 className={s.h2}>Your requests</h2>
            {mine.map((r) => <RequestCard key={r.id} r={r} busy={busy} onCancel={(id) => void cancel(id)} />)}
          </>
        )}

        {waiting ? (
          <p className={s.notice}>A request for this action is waiting for an admin. You can cancel it above.</p>
        ) : (
          <>
            <h2 className={s.h2}>New request</h2>
            <SegmentedControl label="What do you want?" value={kind} onChange={setKind}
              options={[{ id: 'edit', name: 'Change it' }, { id: 'delete', name: 'Delete it' }]} />

            {kind === 'edit' ? (
              <>
                <ActionEditor action={edited} onChange={(patch) => setDraft({ ...edited, ...patch })} />
                {diff.length > 0 ? (
                  <BeforeAfter caption="What changes" rows={diff} />
                ) : (
                  <p className={s.help}>Change something above, and you&apos;ll see it here next to how it is now.</p>
                )}
              </>
            ) : (
              <p className={`${s.help} ${c.name}`}>“{action.title}” stops from the day after it&apos;s approved. Your past days stay as they are.</p>
            )}

            <label className={s.h2} htmlFor="change-reason" style={{ display: 'block' }}>Why?</label>
            <textarea id="change-reason" className={`${s.input} ${s.reasonBox}`} maxLength={1000} value={reason}
              aria-describedby="change-reason-help" onChange={(e) => setReason(e.target.value)} />
            <p id="change-reason-help" className={s.help}>
              At least {MIN_REASON} characters. Only admins see it{reason.trim().length > 0 && !reasonOk ? ` (${MIN_REASON - reason.trim().length} more)` : ''}.
            </p>

            {/* As on Ask for a pause: the whole button opens the picker, and the photo they chose is named. */}
            <h2 className={s.h2}>Photo <span className={g.optional}>(optional)</span></h2>
            <div className={s.fileRow}>
              <label className={s.fileButton}>
                {photo ? 'Change the photo' : 'Add a photo'}
                <input key={photoBox} className={s.file} type="file" accept="image/jpeg,image/png,image/webp,application/pdf"
                  aria-label={photo ? 'Change the photo' : 'Add a photo (optional)'} aria-describedby="change-photo-help" disabled={busy}
                  onChange={(e) => { const file = e.target.files?.[0]; if (file) setPhoto(file); }} />
              </label>
              {photo && <span role="status">{photo.name}</span>}
              {photo && <button type="button" className={s.link} disabled={busy} onClick={() => { setPhoto(null); setPhotoBox((n) => n + 1); }}>Remove</button>}
            </div>
            <p id="change-photo-help" className={s.help}>A letter or a rota, if it helps. Only admins see it.</p>

            <p className={s.notice}>{CHANGE_PENDING_LINE}</p>
            <div style={{ marginTop: 16 }}>
              <Button block disabled={busy || !ready} onClick={() => void send()}>Send request</Button>
            </div>
          </>
        )}
        {notice && <p className={s.notice} role="status">{notice}</p>}
        {error && <Failure className={s.error}>{error}</Failure>}
      </div>
    </>
  );
}
