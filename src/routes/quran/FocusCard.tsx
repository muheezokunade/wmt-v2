import { useRef, useState, type PointerEvent } from 'react';
import { Button } from '../../components/ui';
import { ayahName } from '../../lib/surahNames';
import type { MushafPage, MushafVerse, ReaderSettings } from '../../lib/quranReader';
import { ReaderText } from './ReaderText';
import { Field, QuranForm } from './QuranForms';
import s from './Focus.module.css';

export type FocusActions = {
  addRevision: (key: string, page: number) => Promise<unknown>;
  readNote: (key: string) => Promise<string>;
  saveNote: (key: string, body: string) => Promise<unknown>;
};

export function FocusCard({ page, verse, settings, actions, onSwipe, preview }: {
  page: MushafPage; verse: MushafVerse; settings: ReaderSettings; actions: FocusActions;
  onSwipe: (direction: 1 | -1) => void; preview: boolean;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const remainingPlays = useRef(0);
  const [repeat, setRepeat] = useState(1);
  const [status, setStatus] = useState('');
  const [revision, setRevision] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [note, setNote] = useState<string | null>(null);

  function turn(event: PointerEvent) {
    const origin = pointer.current;
    pointer.current = null;
    if (!origin) return;
    const dx = event.clientX - origin.x;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(event.clientY - origin.y) * 1.5) onSwipe(dx < 0 ? 1 : -1);
  }

  function play() {
    if (!audio.current) return;
    audio.current.currentTime = 0;
    remainingPlays.current = repeat - 1;
    void audio.current.play().catch(() => setStatus('Couldn’t play this recitation. Try again.'));
  }

  function replay() {
    if (remainingPlays.current <= 0 || !audio.current) return;
    remainingPlays.current--;
    audio.current.currentTime = 0;
    void audio.current.play().catch(() => setStatus('Couldn’t repeat this recitation. Try again.'));
  }

  async function addRevision() {
    setRevision('saving');
    try {
      await actions.addRevision(verse.key, page.page);
      setRevision('saved');
      setStatus('Saved for revision.');
    } catch {
      setRevision('idle');
      setStatus('Couldn’t add this ayah. Try again.');
    }
  }

  async function openNote() {
    try {
      setNote(await actions.readNote(verse.key));
    } catch {
      setStatus('We couldn’t load your note. Check your connection and try again.');
    }
  }

  async function share() {
    const url = 'https://quran.com/' + verse.key.replace(':', '/');
    try {
      if (navigator.share) await navigator.share({ title: 'Qur’an ' + verse.key, url });
      else {
        await navigator.clipboard.writeText(url);
        setStatus('Ayah link copied.');
      }
    } catch (error) {
      if ((error as Error).name !== 'AbortError') setStatus(url);
    }
  }

  return <section className={s.card} aria-label={ayahName(verse.key)}>
    <div className={s.swipe} onPointerDown={(event) => {
      if (event.isPrimary) {
        pointer.current = { x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }
    }} onPointerUp={turn} onPointerCancel={() => { pointer.current = null; }}>
      <ReaderText data={{ ...page, verses: [verse] }} settings={{ ...settings, mode: 'verse' }} playing={null} preview={preview} />
    </div>
    <div className={s.tools}>
      {verse.audio && <>
        <Button variant="secondary" onClick={play}>Play ayah</Button>
        <Field label="Repeat" help="Choose how many times to play this ayah.">
          {(id) => <select id={id} value={repeat} onChange={(event) => setRepeat(Number(event.target.value))}>
            {[1, 2, 3, 5, 10].map((times) => <option key={times} value={times}>{times} {times === 1 ? 'time' : 'times'}</option>)}
          </select>}
        </Field>
      </>}
      <Button variant="secondary" disabled={revision !== 'idle'} onClick={() => void addRevision()}>
        {revision === 'saved' ? 'Saved for revision' : revision === 'saving' ? 'Saving…' : 'Save for revision'}
      </Button>
      <Button variant="secondary" onClick={() => note === null ? void openNote() : setNote(null)}>
        {note === null ? 'Write a note' : 'Close note'}
      </Button>
      <Button variant="secondary" onClick={() => void share()}>Share ayah</Button>
    </div>
    {verse.audio && <audio aria-label="Ayah recitation" controls preload="none" ref={audio}
      src={verse.audio} onEnded={replay} onError={() => setStatus('Recitation is unavailable for this ayah.')} />}
    {note !== null && <QuranForm button="Save private note" save={async (data) => {
      const body = String(data.get('note')).trim();
      await actions.saveNote(verse.key, body);
      setNote(body);
    }}>
      <Field label="Qur’an journal note" help="Only you can read this note. It stays with this ayah in your Qur’an journal.">
        {(id) => <textarea id={id} name="note" required maxLength={2000} rows={4} defaultValue={note} />}
      </Field>
    </QuranForm>}
    {status && <p role="status">{status}</p>}
  </section>;
}
