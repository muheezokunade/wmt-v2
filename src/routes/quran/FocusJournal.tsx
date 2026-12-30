import { useState } from 'react';
import { Button } from '../../components/ui';
import { ayahName } from '../../lib/surahNames';
import { Fold } from '../../components/ui/Fold';

export type FocusNote = { ayah: string; body: string };
type JournalState = { status: 'idle' | 'loading' | 'error' } | { status: 'loaded'; notes: FocusNote[] };

export function FocusJournal({ load }: { load: () => Promise<FocusNote[]> }) {
  const [journal, setJournal] = useState<JournalState>({ status: 'idle' });
  async function showNotes() {
    setJournal({ status: 'loading' });
    try {
      setJournal({ status: 'loaded', notes: await load() });
    } catch {
      setJournal({ status: 'error' });
    }
  }

  return <details onToggle={(event) => {
    if (event.currentTarget.open) void showNotes();
  }}>
    <summary>Qur’an journal</summary>
    {journal.status === 'loading' && <p role="status">Loading your notes…</p>}
    {journal.status === 'error' && <p role="status">We couldn’t load your notes. Check your connection and try again. <Button variant="secondary"
      onClick={() => void showNotes()}>Try again</Button></p>}
    {journal.status === 'loaded' && (journal.notes.length
      ? <dl>{journal.notes.map((note) => <div key={note.ayah}>
        <dt>{ayahName(note.ayah)}</dt><dd><Fold>{note.body}</Fold></dd>
      </div>)}</dl>
      : <p>Your notes from Focus sessions will appear here.</p>)}
  </details>;
}
