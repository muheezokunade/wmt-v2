import { useEffect, useRef, useState } from 'react';
import { EmptyState, LoadError, Button, HoldButton, ScreenSkeleton, Sheet, Failure } from '../../components/ui';
import { VoiceNotePlayer } from '../../components/ui/VoiceNotePlayer';
import { notLoaded } from '../../lib/loaded';
import { useFileLink } from '../../lib/files';
import { useAuth } from '../../lib/auth';
import { useDeleteVoiceNote, useMyStarred, useSpaceVoiceNotes, useStarVoiceNote, type SpaceVoiceNote } from '../../lib/voiceNotes';
import { initials } from '../../lib/families';
import f from '../feed/Feed.module.css';
import s from './VoiceNotes.module.css';

const dateOf = (iso: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));
const spoken = (seconds: number) => {
  const [m, sec] = [Math.floor(seconds / 60), seconds % 60];
  return [m ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : '', sec || !m ? `${sec} ${sec === 1 ? 'second' : 'seconds'}` : ''].filter(Boolean).join(' ');
};

/** The link lasts ten minutes, so it's asked for when someone taps Play, not for the whole list. */
function Player({ note, label }: { note: SpaceVoiceNote; label: string }) {
  const [asked, setAsked] = useState(false);
  const link = useFileLink(asked ? note.id : null);
  return (
    <>
      <VoiceNotePlayer wide src={link.data ?? null} label={label} seconds={note.seconds} autoPlay onExpired={() => void link.refetch()} busy={link.isFetching && !link.data}
        onNeed={() => (link.isError ? void link.refetch() : setAsked(true))} />
      {link.isError && !link.isFetching && <p className={s.error} role="alert">We couldn&apos;t load this voice note. Check your connection and try again.</p>}
    </>
  );
}

const SHOW = [
  { id: 'all', label: 'All', has: () => true },
  { id: 'reflections', label: 'Reflections', has: (n: SpaceVoiceNote) => n.kind === 'reflection_note' },
  { id: 'buddy', label: 'Buddy notes', has: (n: SpaceVoiceNote) => n.kind === 'buddy_note' },
  { id: 'yours', label: 'Yours', has: (n: SpaceVoiceNote) => n.mine },
];

/** Community → Voice notes (Muheez, 16 Dec): every member's missed-day notes, newest first, with names. */
export function VoiceNotes({ spaceId }: { spaceId: string }) {
  const list = useSpaceVoiceNotes(spaceId);
  const remove = useDeleteVoiceNote(spaceId);
  const userId = useAuth().user?.id ?? null;
  const starredIds = useMyStarred(spaceId, userId);
  const star = useStarVoiceNote(spaceId, userId);
  const [starFailed, setStarFailed] = useState<string | null>(null);
  const [asking, setAsking] = useState<SpaceVoiceNote | null>(null);
  const [notice, setNotice] = useState('');
  const [show, setShow] = useState('all');
  const [open, setOpen] = useState<string | null>(null);
  const said = useRef<HTMLParagraphElement>(null);
  // The Delete button goes away with its note, so the keyboard carries on from here instead of the top of the page.
  useEffect(() => { if (notice) said.current?.focus(); }, [notice]);

  if (notLoaded(list)) return <LoadError what="the voice notes" reads={[list]} />;
  if (!list.data) return <ScreenSkeleton label="Loading voice notes" hero={false} rows={4} />;
  const notes = list.data.pages.flatMap((page) => page.notes);
  const shown = notes.filter(SHOW.find((x) => x.id === show)?.has ?? (() => true));
  const canRemove = list.data.pages[0]?.can_remove ?? false;
  const nameOf = (note: SpaceVoiceNote) => (note.mine ? 'You' : (note.name ?? 'A member'));
  const labelOf = (note: SpaceVoiceNote) => `${note.mine ? 'your' : `${note.name ?? 'a member'}'s`} voice note from ${dateOf(note.recorded_at)}`;
  const close = () => { setAsking(null); remove.reset(); };

  return (
    <div>
      <p className={s.muted}>After a missed day, members record a reflection, and their buddy records a note to them. Every member can listen. Each one is deleted after 90 days. Star your own to keep them.</p>
      <p ref={said} role="status" tabIndex={-1} className={s.notice}>{notice}</p>
      {notes.length > 0 && (
        <div className={`${f.walls} ${s.show}`} role="group" aria-label="Which voice notes">
          {SHOW.map((x) => <button key={x.id} type="button" className={f.wall} aria-pressed={x.id === show} onClick={() => { setShow(x.id); setOpen(null); }}>{x.label}</button>)}
        </div>
      )}
      {notes.length === 0 ? <EmptyState art="voice">No voice notes yet. New ones show here as members send them.</EmptyState> : shown.length === 0 ? (
        <p className={s.muted}>{list.hasNextPage ? 'None in the newest voice notes. Show more to look further back.' : 'None yet.'}</p>
      ) : (
        <ul className={s.list}>
          {shown.map((note) => (
            <li key={note.id} className={s.note}>
              <div className={s.head}>
                <span className={note.mine ? `${s.face} ${s.me}` : s.face} aria-hidden="true">{initials(note.name)}</span>
                <div className={s.who}>
                  <h2>{nameOf(note)}</h2>
                  <p className={s.meta}>{note.kind === 'buddy_note' ? (note.for_name ? `Note to ${note.for_name}` : 'Buddy note') : 'Reflection'} · {dateOf(note.recorded_at)}{note.seconds !== null && <span className={s.hidden}> · {spoken(note.seconds)}</span>}</p>
                </div>
                {note.mine ? (
                  <button type="button" className={s.dots} aria-label={`More options for ${labelOf(note)}`} aria-expanded={open === note.id} onClick={() => setOpen(open === note.id ? null : note.id)}>···</button>
                ) : canRemove && (
                  <button type="button" className={s.remove} aria-label={`Remove ${labelOf(note)}`} onClick={() => { setNotice(''); setAsking(note); }}>Remove</button>
                )}
              </div>
              {open === note.id && (
                <div className={s.options}>
                {starredIds.data && (() => {
                  // STAR-NOTE: her own notes only; starred ones are kept past 90 days.
                  const on = starredIds.data.includes(note.id);
                  const busy = star.isPending && star.variables?.id === note.id;
                  return (
                    <button type="button" className={`${s.star} ${on ? s.starOn : ''}`} aria-pressed={on} disabled={busy}
                      onClick={() => { setStarFailed(null); star.mutate({ id: note.id, starred: !on }, { onError: () => setStarFailed(note.id) }); }}>
                      <StarIcon filled={on} /> {on ? 'Starred' : 'Star'}{' '}<span className={s.hidden}>{labelOf(note)}</span>
                    </button>
                  );
                })()}
                  <button type="button" className={s.delete} aria-label={`Delete ${labelOf(note)}`} onClick={() => { setNotice(''); setAsking(note); }}>Delete</button>
                </div>
              )}
              {note.mine && starredIds.data?.includes(note.id) && <p className={s.kept}>Kept after 90 days, until you unstar or delete it.</p>}
              {starFailed === note.id && <Failure className={s.error}>That didn&apos;t work. Check your connection and try again.</Failure>}
              <Player note={note} label={labelOf(note)} />
            </li>
          ))}
        </ul>
      )}
      {list.isFetchNextPageError && <p className={s.error} role="alert">We couldn&apos;t load more. Check your connection and try again.</p>}
      {list.hasNextPage && (
        <Button variant="secondary" block disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          {list.isFetchingNextPage ? 'Loading…' : 'Show more'}
        </Button>
      )}
      {asking && (
        <Sheet title={asking.mine ? 'Delete your voice note?' : `Remove ${asking.name ?? 'this member'}'s voice note?`} closeLabel="Cancel" onClose={close}>
          <p className={s.sheetText}>It can&apos;t be brought back. Someone who already has it open can play it for up to 10 more minutes. The missed day stays as it is.</p>
          {remove.isError && <Failure className={s.error}>That didn&apos;t work. Check your connection and try again.</Failure>}
          <HoldButton block disabled={remove.isPending}
            onConfirm={() => remove.mutate(asking.id, { onSuccess: () => { setNotice(asking.mine ? 'Your voice note was deleted.' : 'The voice note was removed.'); close(); } })}>
            {remove.isPending ? 'Deleting…' : asking.mine ? 'Delete' : 'Remove'}
          </HoldButton>
        </Sheet>
      )}
    </div>
  );
}

const StarIcon = ({ filled }: { filled: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
    <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z" />
  </svg>
);
