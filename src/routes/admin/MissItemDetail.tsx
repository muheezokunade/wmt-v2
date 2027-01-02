import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, TextButton } from '../../components/ui';
import { VoiceNotePlayer } from '../../components/ui/VoiceNotePlayer';
import { useSpace } from '../../app/space';
import { isOwnItem, readAgain, reviewErrorMessage, reviewItem, settleInQueue, type QueueItem } from '../../lib/adminMissed';
import { fileLink } from '../../lib/files';
import { naira } from '../../lib/missed';
import { formatDateTimeIn, zoneName } from '../../lib/time';
import { Link } from 'react-router-dom';
import type { MemberDay } from './MemberMissedDay';
import type { MissedReason } from '../../lib/today';
import { KIND, missedHeading, shortDay } from './missedWords';
import s from './Admin.module.css';

/** M-64: the voice note or the proof. It says when it's loading, and offers another try when it can't be read. */
function Evidence({ item }: { item: QueueItem }) {
  const what = item.kind === 'donation' ? 'proof' : 'voice note';
  const [broken, setBroken] = useState(false);
  const link = useQuery({
    queryKey: ['file-link', item.file_id], enabled: Boolean(item.file_id), queryFn: () => fileLink(item.file_id as string),
    staleTime: 9 * 60_000, gcTime: 9 * 60_000, retry: false, refetchOnWindowFocus: false,
  });
  // The member can delete the note, and an admin can remove it, from Community → Voice notes.
  if (!item.file_id) return <p className={s.evidence}>The {what} was deleted, so there’s nothing to open.</p>;
  // A note already playing stays there while its link is renewed.
  if (link.isFetching && !(link.data && !broken && item.kind !== 'donation')) return <p className={s.evidence} role="status">Loading the {what}…</p>;
  if (!link.data || broken) {
    return (
      <p className={s.evidence} role="alert">
        The {what} couldn’t load. <TextButton onClick={() => { setBroken(false); void link.refetch(); }}>Try again</TextButton>
      </p>
    );
  }
  if (item.kind !== 'donation') return <VoiceNotePlayer src={link.data} label="the voice note" onExpired={() => void link.refetch()} />;
  if (item.file?.mime === 'application/pdf') {
    return <p className={s.detailLine}><a className={s.link} href={link.data} target="_blank" rel="noreferrer">Open the proof (PDF)</a></p>;
  }
  return (
    <a className={s.proof} href={link.data} target="_blank" rel="noreferrer">
      <img className={s.proofImg} src={link.data} alt="The donation proof" onError={() => setBroken(true)} />
      <span>Tap to enlarge</span>
    </a>
  );
}

/** `onOpen` is where the list keeps its place; `back` is the one they opened and have come back from. */
export type SeeDayPlace = { back: boolean; onOpen: () => void };

/** MISSED-DAY-PAGE: to that member's day, whole. Who and which day go with the tap, not in the address. */
export function SeeDay({ member, name, day, back, onOpen }: MemberDay & SeeDayPlace) {
  return (
    <Link className={s.seeDay} relative="path" to="day" state={{ member, name, day } satisfies MemberDay} onClick={onOpen} data-back-here={back || undefined} aria-label={`See what happened: ${name ?? 'a member'}, ${shortDay(day)}`}>
      See what happened
    </Link>
  );
}

/** One sent item: what it is, what was sent, then Confirm or Ask again. Beside the list on a laptop, its own page on a phone. */
export function MissItemDetail({ item, why, see, userId, onDone }: { item: QueueItem; why?: MissedReason | null; see: SeeDayPlace; userId: string | null; onDone: (notice: string) => void }) {
  const space = useSpace();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = item.owner.first_name ?? 'the member';
  const tz = item.owner.time_zone;
  const canAsk = note.trim().length >= 3;

  async function review(accept: boolean) {
    setBusy(true);
    setError(null);
    try {
      await reviewItem(item.id, accept, accept ? undefined : note);
      // MISSED-TABS: confirmed, it leaves To do at once. Asked again, it has a new deadline, which only the database knows.
      if (accept) settleInQueue(queryClient, space.id, [item.id], 'confirmed');
      else await readAgain(queryClient, space.id);
      onDone(accept ? `Confirmed ${item.owner.first_name ?? 'the member'}'s ${KIND[item.kind].toLowerCase()}.` : 'Asked again.');
    } catch (err) {
      setError(reviewErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={s.detailLabel}>
        {KIND[item.kind].toUpperCase()} · {(item.owner.first_name ?? 'A MEMBER').toUpperCase()}
      </div>
      <h2 className={s.detailTitle}>{missedHeading(item.day, item.pct, why)}</h2>
      <SeeDay member={item.member_id} name={item.member?.first_name ?? null} day={item.day} {...see} />
      <p className={s.detailLine}>
        Due {formatDateTimeIn(new Date(item.due_at), tz)}, {zoneName(tz)}
        <br />
        Sent {formatDateTimeIn(new Date(item.submitted_at ?? item.due_at), tz)}
        {item.min_seconds ? ` · needs at least ${Math.round(item.min_seconds / 60)} minutes` : ''}
      </p>
      {item.submitted_via === 'whatsapp' ? (
        <p className={s.detailLine}>
          <strong>Sent on WhatsApp: check the group.</strong> This note doesn&apos;t pause {item.owner.first_name ?? 'the member'}&apos;s
          ticking while you check. If it isn&apos;t there, ask for it again: once the deadline has passed, that pauses their ticking until they send it. If you ask late at
          night, they have until 9am.
        </p>
      ) : (
        <Evidence item={item} />
      )}
      {item.kind === 'donation' && (
        <p className={s.detailLine}>{naira(item.amount_kobo ?? 0)} to a charity of their choice · the proof is deleted 90 days after you confirm.</p>
      )}
      {isOwnItem(item, userId) ? (
        // QA-1i: nobody confirms their own item (review_miss_item refuses it), so no buttons that can't work.
        <p className={s.detailLine} role="note">
          <strong>This one is yours.</strong> Another admin confirms your own {item.kind === 'donation' ? 'donations' : item.kind === 'buddy_note' ? 'buddy notes' : 'voice notes'}.
        </p>
      ) : (
        <>
          <label className={s.label} htmlFor="ask-note">
            Note to {name} (shown if you ask again)
          </label>
          <textarea id="ask-note" className={s.textarea} aria-describedby="ask-hint" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          <p id="ask-hint" className={s.hint}>Write a note to ask again.</p>
          <div className={s.row2}>
            <Button disabled={busy} onClick={() => void review(true)}>Confirm</Button>
            <Button variant="secondary" disabled={busy || !canAsk} onClick={() => void review(false)}>Ask again</Button>
          </div>
        </>
      )}
      {error && <p className={s.errors} role="alert">{error}</p>}
    </>
  );
}
