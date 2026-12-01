import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { SubHeader } from '../../components/ui';
import { VoiceRecorder, type Recording } from '../../components/VoiceRecorder';
import { useAuth } from '../../lib/auth';
import { FileError, fileLink, isFilesConfigured, uploadFile, useMyFiles, type FileKind } from '../../lib/files';
import { ONE_MB } from '../../lib/recorder';
import { lastSpaceId, pickSpace, useMySpaces } from '../../lib/spaces';
import s from './Voice.module.css';

const KINDS: Array<{ kind: FileKind; label: string; target: number }> = [
  { kind: 'buddy_note', label: 'Buddy note (2:00)', target: 120 },
  { kind: 'reflection_note', label: 'Reflection (5:00)', target: 300 },
];

const WHY: Record<string, string> = {
  not_signed_in: 'Sign in to upload.',
  not_allowed: 'Not allowed: you are not in this Space.',
  too_large: 'Too large.',
  invalid_file: 'The file was refused.',
  network: 'No connection.',
  unavailable: 'This build has no files Worker address.',
  server: 'The files service failed.',
};

/**
 * /dev/voice (F-07 check): record, see the size, upload to R2 through the files Worker,
 * and play back with a 10-minute link. The missed-day screen at /record/:purpose is D-05.
 */
export function Voice() {
  const auth = useAuth();
  const queryClient = useQueryClient();
  const spaces = useMySpaces(auth.user?.id ?? null);
  const space = spaces.data ? pickSpace(spaces.data, lastSpaceId()) : null;
  const files = useMyFiles(space?.id ?? null, auth.user?.id ?? null);
  const [choice, setChoice] = useState(KINDS[0] ?? { kind: 'buddy_note' as FileKind, label: '', target: 120 });
  const [last, setLast] = useState<Recording | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);

  async function onSend(recording: Recording) {
    setLast(recording);
    setError(null);
    setStatus(null);
    if (!space) {
      setStatus('Recorded locally. Sign in as a member of a Space to upload.');
      return;
    }
    try {
      const file = await uploadFile({ spaceId: space.id, kind: choice.kind, blob: recording.blob, seconds: recording.seconds });
      setStatus(`Uploaded ${file.id.slice(0, 8)} · ${(file.size_bytes / 1024).toFixed(0)} KB`);
      await queryClient.invalidateQueries({ queryKey: ['files'] });
    } catch (err) {
      setError(WHY[err instanceof FileError ? err.reason : 'server'] ?? 'Upload failed.');
      throw err;
    }
  }

  async function play(id: string) {
    setError(null);
    try {
      const url = await fileLink(id);
      setPlaying(url);
    } catch (err) {
      setError(WHY[err instanceof FileError ? err.reason : 'server'] ?? 'Could not play.');
    }
  }

  return (
    <div className={s.page}>
      <SubHeader title="Voice note (dev)" subline={space ? `Uploads to ${space.name}` : 'Not signed in: records only'} backTo="/dev/components" />
      <section className={s.section}>
        <div role="radiogroup" aria-label="Kind" className={s.kinds}>
          {KINDS.map((k) => (
            <button
              key={k.kind}
              type="button"
              role="radio"
              aria-checked={choice.kind === k.kind}
              onClick={() => setChoice(k)}
            >
              {k.label}
            </button>
          ))}
        </div>
        <VoiceRecorder key={choice.kind} targetSeconds={choice.target} minSeconds={1} onSend={onSend} sendError={error} />
        {last && (
          <p data-testid="last-recording">
            Last recording: {last.seconds.toFixed(1)} s, {last.type}, {(last.blob.size / 1024).toFixed(0)} KB
            {last.blob.size < ONE_MB ? ' (under 1 MB)' : ' (over 1 MB!)'}
          </p>
        )}
        {status && <p role="status">{status}</p>}
        {!isFilesConfigured && <p>{WHY.unavailable}</p>}
      </section>
      {space && (
        <section className={s.section}>
          <h2>My uploads</h2>
          {(files.data ?? []).map((file) => (
            <p key={file.id}>
              {file.kind} · {file.duration_seconds ?? '–'} s · {(file.size_bytes / 1024).toFixed(0)} KB{' '}
              <button type="button" onClick={() => void play(file.id)}>
                Play
              </button>
            </p>
          ))}
          {playing && <audio src={playing} controls autoPlay data-testid="player" />}
        </section>
      )}
    </div>
  );
}
