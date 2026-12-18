import { useEffect, useRef, useState } from 'react';
import { Button, HoldButton, ScreenSkeleton, Sheet, VoiceNotePlayer } from '../../components/ui';
import { formatDuration } from '../../components/ui/constants';
import { PlayIcon } from '../../components/ui/icons';
import { useFileLink } from '../../lib/files';
import { useDeleteVoiceNote, useSpaceVoiceNotes, type SpaceVoiceNote } from '../../lib/voiceNotes';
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
  if (link.data) return <VoiceNotePlayer src={link.data} label={label} seconds={note.seconds} autoPlay />;
  return (
    <>
      <button type="button" className={s.play} aria-label={`${link.isFetching ? 'Loading' : 'Play'} ${label}`} disabled={link.isFetching} onClick={() => (link.isError ? void link.refetch() : setAsked(true))}>
        <PlayIcon /> {link.isFetching ? 'Loading…' : 'Play'}
      </button>
      {link.isError && !link.isFetching && <p className={s.error} role="alert">Couldn&apos;t load this voice note. Try again.</p>}
    </>
  );
}

/** Community → Voice notes (Muheez, 16 Dec): every member's missed-day notes, newest first, with names. */
export function VoiceNotes({ spaceId }: { spaceId: string }) {
  const list = useSpaceVoiceNotes(spaceId);
  const remove = useDeleteVoiceNote(spaceId);
  const [asking, setAsking] = useState<SpaceVoiceNote | null>(null);
  const [notice, setNotice] = useState('');
  const said = useRef<HTMLParagraphElement>(null);
  // The Delete button goes away with its note, so the keyboard carries on from here instead of the top of the page.
  useEffect(() => { if (notice) said.current?.focus(); }, [notice]);

  if (list.isPending) return <ScreenSkeleton label="Loading voice notes" hero={false} rows={4} />;
  if (!list.data) {
    return (
      <div role="alert">
        <p className={s.muted}>Couldn&apos;t load the voice notes. Check your connection.</p>
        <Button variant="secondary" disabled={list.isFetching} onClick={() => void list.refetch()}>Try again</Button>
      </div>
    );
  }
  const notes = list.data.pages.flatMap((page) => page.notes);
  const canRemove = list.data.pages[0]?.can_remove ?? false;
  const nameOf = (note: SpaceVoiceNote) => (note.mine ? 'You' : (note.name ?? 'A member'));
  const labelOf = (note: SpaceVoiceNote) => `${note.mine ? 'your' : `${note.name ?? 'a member'}'s`} voice note from ${dateOf(note.recorded_at)}`;
  const close = () => { setAsking(null); remove.reset(); };

  return (
    <div>
      <p className={s.muted}>Reflections and buddy notes from missed days. Everyone in WMT can hear them, and they&apos;re deleted after 90 days.</p>
      <p ref={said} role="status" tabIndex={-1} className={s.notice}>{notice}</p>
      {notes.length === 0 ? <p className={s.empty}>No voice notes yet. New ones show here as members send them.</p> : (
        <ul className={s.list}>
          {notes.map((note) => (
            <li key={note.id} className={s.note}>
              <div className={s.head}>
                <div className={s.who}>
                  <h2>{nameOf(note)}</h2>
                  <p>
                    {note.kind === 'buddy_note' ? `Buddy note${note.for_name ? ` for ${note.for_name}` : ''}` : 'Reflection'} · {dateOf(note.recorded_at)}
                    {note.seconds !== null && <> · <span aria-hidden="true">{formatDuration(note.seconds)}</span><span className={s.hidden}>{spoken(note.seconds)}</span></>}
                  </p>
                </div>
                {(note.mine || canRemove) && (
                  <button type="button" className={s.remove} aria-label={`${note.mine ? 'Delete' : 'Remove'} ${labelOf(note)}`} onClick={() => { setNotice(''); setAsking(note); }}>
                    {note.mine ? 'Delete' : 'Remove'}
                  </button>
                )}
              </div>
              <Player note={note} label={labelOf(note)} />
            </li>
          ))}
        </ul>
      )}
      {list.isFetchNextPageError && <p className={s.error} role="alert">Couldn&apos;t load more. Try again.</p>}
      {list.hasNextPage && (
        <Button variant="secondary" block disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          {list.isFetchingNextPage ? 'Loading…' : 'Show more'}
        </Button>
      )}
      {asking && (
        <Sheet title={asking.mine ? 'Delete your voice note?' : `Remove ${asking.name ?? 'this member'}'s voice note?`} closeLabel="Cancel" onClose={close}>
          <p className={s.sheetText}>It can&apos;t be brought back. Someone who already has it open can play it for up to 10 more minutes. The missed day stays as it is.</p>
          {remove.isError && <p className={s.error} role="alert">That didn&apos;t work. Check your connection and try again.</p>}
          <HoldButton block disabled={remove.isPending}
            onConfirm={() => remove.mutate(asking.id, { onSuccess: () => { setNotice(asking.mine ? 'Your voice note was deleted.' : 'The voice note was removed.'); close(); } })}>
            {remove.isPending ? 'Deleting…' : asking.mine ? 'Delete' : 'Remove'}
          </HoldButton>
        </Sheet>
      )}
    </div>
  );
}
