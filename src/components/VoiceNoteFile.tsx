import { useState } from 'react';
import { fileLink } from '../lib/files';
import { VoiceNotePlayer } from './ui/VoiceNotePlayer';

/**
 * A member's saved voice note, by its file. The link lasts ten minutes, so it's asked for on the first tap. There is one
 * sound for each note: tapping again pauses it. (30 Dec: every tap started another copy over the last one, with no way to
 * stop them.)
 */
export function VoiceNoteFile({ id, label, seconds, errorClass }: { id: string; label: string; seconds?: number | null; errorClass?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [state, setState] = useState<'ready' | 'loading' | 'failed'>('ready');
  /** Only a tap starts it. After a new link it goes on by itself, if it was playing. */
  const [tapped, setTapped] = useState(false);

  async function load(byTap: boolean) {
    setTapped(byTap);
    setState('loading');
    try {
      const link = await fileLink(id);
      // The same link again (two asked for in one second) wouldn't be loaded again, and Play would do nothing.
      if (link === src) return failed();
      setSrc(link);
      setState('ready');
    } catch {
      failed();
    }
    return undefined;
  }
  function failed() {
    setSrc(null);
    setState('failed');
  }

  return (
    <>
      <VoiceNotePlayer src={src} label={label} seconds={seconds} autoPlay={tapped} busy={state === 'loading' && !src}
        onNeed={() => void load(true)} onExpired={() => void load(false)} onFailed={failed} />
      {state === 'failed' && <p className={errorClass} role="alert">This voice note won&apos;t play right now. Check your connection and try again.</p>}
    </>
  );
}
