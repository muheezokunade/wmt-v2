import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink, FieldHelp, ScreenSkeleton, Sheet, Skeleton, SubHeader } from '../../components/ui';
import { VoiceNotePlayer } from '../../components/ui/VoiceNotePlayer';
import { VoiceRecorder, type Recording } from '../../components/VoiceRecorder';
import { AskForMoreTime } from '../../components/extensions/AskForMoreTime';
import { useAuth } from '../../lib/auth';
import { forgetNote, keptNote } from '../../lib/keptNote';
import { FileError, uploadFile, useFileLink } from '../../lib/files';
import { BAIL_COST, bailOutMissItem, dueWhen, missMessage, naira, shrinkImage, submitMissItem, useMissItem, awaitsCheck, submitMissItemWhatsapp, useWhatsappNotes, RECORD_MISS_NOTES } from '../../lib/missed';
import { useMyDay } from '../../lib/today';
import { useProfile } from '../../lib/you';
import { formatTimeIn } from '../../lib/time';
import { NO_CONNECTION } from '../../lib/wentWrong';
import { Fold } from '../../components/ui/Fold';
import s from './MissItem.module.css';

/**
 * One missed-day item (07 C5; canvas Voice note): record the voice note or upload the donation
 * proof, and send it for an admin to confirm. One's own voice note (100 coins) and the donation
 * (50 coins) can be bailed out with coins; a buddy note can't.
 */

const ITEM_OUTCOME = {
  submitted: 'Sent. An admin will confirm it.',
  confirmed: 'Confirmed.',
  bailed_out: 'Cleared with coins.',
  void: 'Waived.',
};

const REFLECTION_PROMPTS = [
  'The facts: what happened yesterday.',
  'Why you fell short.',
  'Pattern check: has this happened before?',
  'The correction: what you will change.',
  'Close with: "I am staying in. Tomorrow I will …"',
];

const UPLOAD_FAILED: Record<string, string> = {
  too_large: 'That file is too big (10 MB at most).',
  invalid_file: "That file type can't be used. Use a photo or a PDF.",
  network: 'No connection. Your recording is still here; try again.',
  paused: 'Uploads are paused for a little while. Your recording is still here; try again later.',
};

/** A voice note that wasn't sent. The recording is still on the phone whatever went wrong, so the words say so. */
function voiceFailed(err: unknown): string {
  const known = err instanceof FileError ? UPLOAD_FAILED[err.reason] : undefined;
  if (known) return known;
  const said = missMessage(err);
  if (said === NO_CONNECTION) return UPLOAD_FAILED.network ?? said;
  if (said === 'Something went wrong on our side. Please try again.') return 'Something went wrong on our side. Your recording is still here; try again.';
  return said;
}

/** The recording messages, for a donation's photo or PDF. */
const PROOF_UPLOAD_FAILED: Record<string, string> = {
  ...UPLOAD_FAILED,
  network: 'No connection. Your file is still here; try again.',
  paused: 'Uploads are paused for a little while. Your file is still here; try again later.',
};

/** The note that was sent. Recorded before 16 Dec's change, it opens only for who could hear it then. */
function SentNote({ fileId }: { fileId: string }) {
  const link = useFileLink(fileId);
  if (link.data) return <VoiceNotePlayer src={link.data} label="the voice note" onExpired={() => void link.refetch()} />;
  if (link.isPending) return <Skeleton width={220} height={56} />; // as tall as the player (N-09)
  if (link.error instanceof FileError && link.error.reason === 'not_allowed') return <p className={s.sent}>This voice note is private.</p>;
  return (
    <div role="alert">
      <p className={s.error}>We couldn&apos;t load the voice note. Check your connection and try again.</p>
      <Button variant="secondary" disabled={link.isFetching} onClick={() => void link.refetch()}>Try again</Button>
    </div>
  );
}

export function Component() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [parameters] = useSearchParams();
  const origin = parameters.get('from');
  const back = origin === 'grace' ? '/you/grace' : origin === 'money' ? '/grow/money' : origin === 'donations' ? '/grow/money/donations' : '/today';
  const queryClient = useQueryClient();
  const auth = useAuth();
  const profile = useProfile(auth.user?.id ?? null);
  const item = useMissItem(id);
  // TEN-MINUTES: settled another way (WhatsApp checked, coins, an admin): a note kept on this phone for it goes too.
  const settledId = item.data && item.data.status !== 'open' && !awaitsCheck(item.data) ? item.data.id : null;
  const userId = auth.user?.id;
  useEffect(() => { if (settledId && userId) void forgetNote(`${userId} ${settledId}`); }, [settledId, userId]);
  const [error, setError] = useState<string | null>(null);
  // The error under "Or pay with coins" is only ever the coins' own: a voice note that failed says so at the recorder.
  const [coinsFailed, setCoinsFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [proof, setProof] = useState<File | null>(null);
  const [asking, setAsking] = useState(false);
  const [spending, setSpending] = useState(false);
  const whatsapp = useWhatsappNotes(item.data && item.data.kind !== 'donation' ? item.data.space_id : undefined);
  // NOTES-ON-WHATSAPP: a recording already kept on this phone for this item, not yet sent, can still be sent from here.
  const keepAs = auth.user && item.data ? `${auth.user.id} ${item.data.id}` : undefined;
  const [kept, setKept] = useState<boolean | null>(null);
  useEffect(() => {
    if (RECORD_MISS_NOTES || !keepAs) return;
    let live = true;
    keptNote(keepAs).then((note) => { if (live) setKept(Boolean(note)); }, () => { if (live) setKept(false); });
    return () => { live = false; };
  }, [keepAs]);
  const timeZone = profile.data?.time_zone ?? 'Africa/Lagos';
  // N-24: her coin balance, beside what coins would clear.
  const coins = useMyDay(item.data?.space_id ?? '', item.data ? (auth.user?.id ?? null) : null).data?.stats.coins;

  async function done() {
    await queryClient.invalidateQueries({ queryKey: ['miss-items'] });
    await queryClient.invalidateQueries({ queryKey: ['miss-item', id] });
    await queryClient.invalidateQueries({ queryKey: ['my-day'] });
    await queryClient.invalidateQueries({ queryKey: ['missed-donations'] });
    navigate(back, { replace: true });
  }

  if (!item.data) {
    return (
      <>
        <SubHeader title="Missed day" backTo={back} />
        {item.isLoading ? <div className={s.body}><ScreenSkeleton label="Loading" hero={false} rows={3} /></div>
          : item.isSuccess ? <p className={s.body}>This item wasn&apos;t found. It may have been dealt with already.</p>
            : <div className={s.body}>
                {/* Failed, or waiting for a connection. Not "dealt with": it may still be due. */}
                <p role="alert">We couldn&apos;t load this item. It may still be due. Check your connection and try again.</p>
                <Button variant="secondary" disabled={item.isFetching} onClick={() => void item.refetch()}>Try again</Button>
              </div>}
      </>
    );
  }
  const it = item.data;
  const mine = it.member_id === it.owner_id;
  // A buddy's note, opened by the member it was recorded for.
  const forMe = !mine && it.member_id === auth.user?.id;
  const sent = it.status === 'submitted' || it.status === 'confirmed';
  const name = it.member?.first_name ?? 'your buddy';
  const { when: due, left } = dueWhen(it.due_at, timeZone);
  const overdue = Date.parse(it.due_at) <= Date.now() && !it.held;
  const cost = BAIL_COST[it.kind];
  const short = cost !== null && coins !== undefined && coins < cost;

  async function onVoice(recording: Recording) {
    setError(null);
    try {
      const file = await uploadFile({ spaceId: it.space_id, kind: it.kind === 'buddy_note' ? 'buddy_note' : 'reflection_note', blob: recording.blob, seconds: recording.seconds, visibility: 'space' });
      await submitMissItem(it.id, file.id);
    } catch (err) {
      setError(voiceFailed(err));
      setCoinsFailed(false);
      throw err;
    }
    await done();
  }

  async function onProof() {
    if (!proof) return;
    setBusy(true);
    setError(null);
    setCoinsFailed(false);
    try {
      const blob = await shrinkImage(proof);
      const file = await uploadFile({ spaceId: it.space_id, kind: 'donation_proof', blob });
      await submitMissItem(it.id, file.id);
      await done();
    } catch (err) {
      setError(err instanceof FileError ? (PROOF_UPLOAD_FAILED[err.reason] ?? missMessage(err)) : missMessage(err));
      setBusy(false);
    }
  }

  async function onWhatsapp() {
    setBusy(true);
    setError(null);
    setCoinsFailed(false);
    try {
      await submitMissItemWhatsapp(it.id);
      setAsking(false);
      // Stay here: the screen now says it's waiting for an admin, which is what they need to know.
      await Promise.all([['miss-items'], ['miss-item', id], ['my-day']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    } catch (err) {
      setError(missMessage(err));
      // Turned off while she was here: read it again, so the recorder comes back and she has a way to send it.
      if (err instanceof Error && err.message === 'whatsapp_off') void whatsapp.refetch();
    } finally {
      setBusy(false);
    }
  }

  async function onBail() {
    setBusy(true);
    setError(null);
    setCoinsFailed(false);
    try {
      await bailOutMissItem(it.id);
      setSpending(false);
      await done();
    } catch (err) {
      setError(missMessage(err));
      setCoinsFailed(true);
      setBusy(false);
    }
  }

  // NOTES-ON-WHATSAPP: the recorder shows only when the app records notes, when this Space doesn't take WhatsApp notes (or
  // that couldn't be read, so there'd be no other way to send one), or for a note already recorded on this phone.
  // Not known (failed, or paused with no connection and nothing saved) counts as off: the recorder can keep the note.
  const whatsappOn = whatsapp.data === true;
  const whatsappKnown = whatsapp.data !== undefined || whatsapp.fetchStatus === 'fetching';
  const record = RECORD_MISS_NOTES || kept === true || !whatsappKnown || whatsapp.data === false;
  const viaWhatsapp = !RECORD_MISS_NOTES && whatsappOn && !record;
  const title = it.kind === 'donation' ? 'Donation' : 'Voice note';
  const subline =
    it.kind === 'donation' ? 'For a missed day' : forMe ? 'From your buddy' : it.kind === 'buddy_note' ? `To ${name} · buddy note` : 'Your reflection';
  const contextTitle = mine || forMe ? 'You missed a day' : `${name} missed a day`;
  // UX pass (#762): once it's late, "was due today, 9:00am (overdue)", so "overdue" never sits alone on a line.
  const late = overdue && it.status === 'open';
  const contextLine =
    it.kind === 'donation'
      ? `${naira(it.amount_kobo ?? 0)} to a charity · proof ${late ? `was due ${due} (overdue)` : `by ${due}`}`
      : `${Math.round((it.min_seconds ?? 0) / 60)}-minute ${it.kind === 'buddy_note' ? 'buddy note' : 'voice note'} · ${late ? `was due ${due} (overdue)` : `due ${due}`}`;

  return (
    <>
      <SubHeader title={title} subline={subline} backTo={back} />
      <div className={s.body}>
        <div className={s.context}>
          {/* N-23: a clock, for what's due, instead of her own initials. */}
          <span className={s.avatar} aria-hidden="true">
            <svg className={s.clock} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
          </span>
          <div>
            <div className={s.contextTitle}>{contextTitle}</div>
            <div className={s.contextLine}>
              {(it.status === 'open' || it.status === 'submitted') && contextLine}
              {/* M-27: how long is left, unless it's waiting on a pardon. */}
              {it.status === 'open' && !it.held && left ? ` (${left})` : ''}
              {it.held && it.status === 'open' ? ' · waits for the pardon panel' : ''}
            </div>
          </div>
        </div>

        {/* MISSED-DAY-PAGE: my own day, whole: what I left, what I did and when. */}
        {mine && it.status !== 'void' && <div className={s.see}><ButtonLink variant="secondary" block relative="path" to={`../../missed/${it.day}`}>See what happened</ButtonLink></div>}

        {it.note && it.status === 'open' && (
          <p className={s.note} role="status">
            <Fold>An admin asked you to send it again: {it.note}</Fold>
          </p>
        )}

        {sent && it.kind !== 'donation' && it.file_id && <div className={s.heard}><SentNote fileId={it.file_id} /></div>}
        {forMe ? (
          awaitsCheck(it) ? <p className={s.sent} role="status">Your buddy said they sent it in the WhatsApp group.</p>
            : !sent && <p className={s.sent} role="status">Your buddy hasn&apos;t sent it yet.</p>
        ) : it.status !== 'open' && !awaitsCheck(it) ? (
          <p className={s.sent} role="status">
            {ITEM_OUTCOME[it.status]}
          </p>
        ) : it.kind === 'donation' ? (
          <section className={s.proof} aria-labelledby="proof-h">
            <h2 id="proof-h">Upload the proof</h2>
            <p className={s.help}>
              Give {naira(it.amount_kobo ?? 0)} to a charity of your choice, then upload the receipt or a screenshot. WMT never collects
              or holds this money.
            </p>
            <FieldHelp label="Donation proof" help="Use a photo or PDF showing the donation you made. WMT sends it to an admin to confirm." />
            <label className={s.file}>
              <input type="file" accept="image/*,application/pdf" onChange={(e) => setProof(e.target.files?.[0] ?? null)} />
              <span>{proof ? proof.name : 'Choose a photo or PDF'}</span>
            </label>
            <Button block disabled={!proof || busy} onClick={() => void onProof()}>
              {busy ? 'Sending…' : 'Send proof'}
            </Button>
          </section>
        ) : (
          <>
            {awaitsCheck(it) && (
            <div className={s.sent} role="status">
              <strong>Waiting for admin check</strong>
              <p className={s.help}>
                You said you sent it in the WMT WhatsApp group at {formatTimeIn(new Date(it.submitted_at ?? it.due_at), timeZone)}.{' '}
                This note doesn&apos;t pause your ticking while an admin checks it.
              </p>
            </div>
            )}
            {/* N-23: what to say comes first, then the recorder, then the other way to send it. */}
            <h2 className={s.h2}>{it.kind === 'buddy_note' ? 'What to say' : 'Five things to cover'}</h2>
            {it.kind === 'buddy_note' ? (
              <p className={s.help}>Where you fell short as {name}&apos;s buddy, and what you&apos;ll do differently.</p>
            ) : (
              <ol className={s.prompts}>
                {REFLECTION_PROMPTS.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ol>
            )}
            {record && awaitsCheck(it) && <h2 className={s.h2}>Or record it here instead</h2>}
            {record && (
              <div className={s.recorder}>
                <VoiceRecorder targetSeconds={it.min_seconds ?? 120} minSeconds={it.min_seconds ?? 120} onSend={onVoice} audience="Everyone in WMT can hear this."
                  keepAs={keepAs} sendError={asking || coinsFailed ? null : error} />
              </div>
            )}
            {viaWhatsapp && it.status === 'open' && (
              <div className={s.other}>
                <p className={s.help}>Send it in the WMT WhatsApp group, then tap the button. An admin checks it there.</p>
                <Button block disabled={busy} onClick={() => { setError(null); setAsking(true); }}>I sent it on WhatsApp</Button>
              </div>
            )}
            {!viaWhatsapp && whatsappOn && it.status === 'open' && (
              <div className={s.other}>
                <p className={s.help}>Or send it in the WMT WhatsApp group. An admin checks it there.</p>
                <Button variant="secondary" block disabled={busy} onClick={() => { setError(null); setAsking(true); }}>I sent it on WhatsApp</Button>
              </div>
            )}
          </>
        )}

        {error && !spending && it.status === 'open' && it.kind === 'donation' && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}

        {/* D-20: a donation (not a voice note) can be extended by the owner. */}
        {it.kind === 'donation' && it.status === 'open' && mine && (
          <AskForMoreTime kind="donation" target={it.id} deadline={it.due_at} timeZone={timeZone} onDecided={() => void item.refetch()} />
        )}

        {cost && (it.status === 'open' || awaitsCheck(it)) && (
          <section className={s.bail} aria-labelledby="coins-h">
            {/* N-24: its own heading, what it costs and what she has. */}
            <h2 id="coins-h" className={s.h2}>Or pay with coins</h2>
            <p className={s.help}>
              {short ? `It costs ${cost} coins. You have ${coins}.`
                : `Coins you've earned can clear this instead.${coins !== undefined ? ` You have ${coins.toLocaleString('en-GB')}.` : ''}`}
            </p>
            {/* N-24: the two prices side by side, as the rules set them, so neither is a surprise. */}
            <p className={s.help}>Your own voice note costs {BAIL_COST.reflection_note} coins and the donation {BAIL_COST.donation}, as in the rules. A buddy&apos;s note can&apos;t be cleared with coins.</p>
            <Button variant="secondary" block disabled={busy || short} onClick={() => { setError(null); setSpending(true); }}>
              Use {cost} coins instead
            </Button>
            {error && coinsFailed && !asking && !spending && it.kind !== 'donation' && (
              <p className={s.error} role="alert">
                {error}
              </p>
            )}
          </section>
        )}
        {/* M-21: the app's own sheet, not the browser's pop-up. */}
        {spending && cost && (
          <Sheet title={`Use ${cost} coins instead?`} closeLabel="Keep my coins" onClose={() => { setSpending(false); setError(null); }}>
            <p>This clears it without {it.kind === 'donation' ? 'the donation' : 'the voice note'}. The day still counts as missed, and it can&apos;t be undone.</p>
            {error && <p className={s.error} role="alert">{error}</p>}
            <Button block disabled={busy} onClick={() => void onBail()}>{busy ? 'Clearing…' : `Use ${cost} coins`}</Button>
          </Sheet>
        )}
        {asking && it.status === 'open' && (
          <Sheet title="Sent on WhatsApp?" closeLabel="Cancel" onClose={() => { setAsking(false); setError(null); }}>
            <p>Confirm you&apos;ve sent your voice note in the WMT WhatsApp group. An admin will check it. This
              note doesn&apos;t pause your ticking while they do.</p>
            {error && <p className={s.error} role="alert">{error}</p>}
            <Button block disabled={busy} onClick={() => void onWhatsapp()}>{busy ? 'Saving…' : "Yes, I've sent it"}</Button>
          </Sheet>
        )}
      </div>
    </>
  );
}
