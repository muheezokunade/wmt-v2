import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDuration } from './ui';
import { MAX_VOICE_SECONDS, MIC_CONSTRAINTS, pickRecordingType, recorderOptions } from '../lib/recorder';
import s from './VoiceRecorder.module.css';

const BARS = 34;
/** Light bars still to record, as on the canvas. */
const IDLE_LEVELS = [0.33, 0.52, 0.3, 0.2, 0.41, 0.28, 0.17, 0.14];

export type Recording = { blob: Blob; seconds: number; type: string };

type Phase = 'idle' | 'starting' | 'recording' | 'recorded' | 'sending' | 'blocked' | 'unsupported';

type VoiceRecorderProps = {
  /** The length asked for, shown as "of 2:00": 120 for a buddy note, 300 for a reflection (07 C5). */
  targetSeconds: number;
  /** Send stays off until the note is this long. Defaults to the target. */
  minSeconds?: number;
  /** Recording stops here: 5 minutes (F-07). */
  maxSeconds?: number;
  /** Uploads the note. Throw to show `sendError` and keep the recording. */
  onSend: (recording: Recording) => Promise<void>;
  sendError?: string | null;
};

/**
 * Records a voice note in the browser (Opus, about 24 kbps), up to 5 minutes:
 * big timer, "of 2:00", a waveform that fills as you speak, Redo, Stop and Send (canvas VoiceNote).
 */
export function VoiceRecorder({ targetSeconds, minSeconds = targetSeconds, maxSeconds = MAX_VOICE_SECONDS, onSend, sendError }: VoiceRecorderProps) {
  const [phase, setPhase] = useState<Phase>(() => (pickRecordingType() ? 'idle' : 'unsupported'));
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [playing, setPlaying] = useState(false);

  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const tick = useRef<number | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const previewUrl = useRef<string | null>(null);
  const sendAfterStop = useRef(false);

  const cleanup = useCallback(() => {
    if (tick.current !== null) window.clearInterval(tick.current);
    tick.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    void audioContext.current?.close().catch(() => undefined);
    audioContext.current = null;
  }, []);

  useEffect(
    () => () => {
      cleanup();
      if (recorder.current?.state === 'recording') recorder.current.stop();
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    },
    [cleanup],
  );

  const send = useCallback(
    async (note: Recording) => {
      setPhase('sending');
      try {
        await onSend(note);
        setPhase('recorded');
      } catch {
        setPhase('recorded');
      }
    },
    [onSend],
  );

  const stop = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);

  async function start() {
    const type = pickRecordingType();
    if (!type) return setPhase('unsupported');
    setPhase('starting');
    setRecording(null);
    setElapsed(0);
    setLevels([]);
    chunks.current = [];
    try {
      stream.current = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
    } catch {
      return setPhase('blocked');
    }

    // Levels for the waveform: one sample per bar's share of the target length.
    const context = new AudioContext();
    audioContext.current = context;
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream.current).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const sampleEvery = Math.max(200, (targetSeconds * 1000) / BARS);
    let peak = 0;
    let lastSample = 0;

    const media = new MediaRecorder(stream.current, recorderOptions(type));
    recorder.current = media;
    media.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.current.push(event.data);
    };
    media.onstop = () => {
      const seconds = Math.min(maxSeconds, (performance.now() - startedAt.current) / 1000);
      cleanup();
      const blob = new Blob(chunks.current, { type: type.split(';')[0] });
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
      previewUrl.current = URL.createObjectURL(blob);
      const note = { blob, seconds, type: blob.type };
      setElapsed(seconds);
      setRecording(note);
      setPhase('recorded');
      if (sendAfterStop.current) {
        sendAfterStop.current = false;
        void send(note);
      }
    };

    media.start(1000);
    startedAt.current = performance.now();
    setPhase('recording');
    tick.current = window.setInterval(() => {
      const now = performance.now();
      const seconds = (now - startedAt.current) / 1000;
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += ((v - 128) / 128) ** 2;
      peak = Math.max(peak, Math.min(1, Math.sqrt(sum / samples.length) * 4));
      if (now - lastSample >= sampleEvery) {
        lastSample = now;
        const level = peak;
        peak = 0;
        setLevels((previous) => (previous.length >= BARS ? previous : [...previous, level]));
      }
      setElapsed(seconds);
      if (seconds >= maxSeconds) media.stop();
    }, 100);
  }

  function redo() {
    sendAfterStop.current = false;
    if (recorder.current?.state === 'recording') {
      recorder.current.onstop = () => cleanup();
      recorder.current.stop();
    }
    player.current?.pause();
    setPlaying(false);
    setRecording(null);
    setElapsed(0);
    setLevels([]);
    setPhase('idle');
  }

  function onSendClick() {
    if (phase === 'recording') {
      sendAfterStop.current = true;
      stop();
    } else if (recording) {
      void send(recording);
    }
  }

  function togglePreview() {
    if (!previewUrl.current) return;
    if (!player.current) {
      player.current = new Audio();
      player.current.onended = () => setPlaying(false);
    }
    if (playing) {
      player.current.pause();
      setPlaying(false);
    } else {
      player.current.src = previewUrl.current;
      void player.current.play().then(() => setPlaying(true), () => setPlaying(false));
    }
  }

  const longEnough = elapsed >= minSeconds;
  const filled = Math.min(BARS, Math.floor((elapsed / targetSeconds) * BARS));
  const bars = Array.from({ length: BARS }, (_, i) => {
    const done = i < filled;
    const level = done ? (levels[i] ?? 0.25) : (IDLE_LEVELS[i % IDLE_LEVELS.length] ?? 0.2);
    return { done, height: Math.round(8 + Math.max(0, Math.min(1, level)) * 50) };
  });

  if (phase === 'unsupported') {
    return <p className={`${s.message} ${s.error}`}>This browser can't record voice notes. Open WMT in an up-to-date Safari or Chrome.</p>;
  }

  return (
    <div className={s.recorder}>
      <div className={s.time} role="timer" aria-label={`Recorded ${formatDuration(Math.floor(elapsed))}`}>
        {formatDuration(Math.floor(elapsed))}
      </div>
      <div className={s.of}>of {formatDuration(targetSeconds)}</div>
      <div className={s.wave} aria-hidden="true">
        {bars.map((bar, i) => (
          <span key={i} className={bar.done ? s.done : undefined} style={{ height: bar.height }} />
        ))}
      </div>

      <div className={s.controls}>
        <button type="button" className={s.side} onClick={redo} disabled={phase === 'idle' || phase === 'starting' || phase === 'sending'}>
          Redo
        </button>
        {phase === 'recording' ? (
          <button type="button" className={s.big} aria-label="Stop recording" onClick={stop}>
            <span className={s.square} />
          </button>
        ) : phase === 'recorded' || phase === 'sending' ? (
          <button type="button" className={s.big} aria-label={playing ? 'Pause' : 'Play your note'} onClick={togglePreview}>
            <span className={playing ? s.pause : s.play} />
          </button>
        ) : (
          <button type="button" className={s.big} aria-label="Start recording" onClick={() => void start()} disabled={phase === 'starting'}>
            <span className={s.dot} />
          </button>
        )}
        <button
          type="button"
          className={`${s.side} ${s.send}`}
          onClick={onSendClick}
          disabled={!longEnough || !(phase === 'recording' || phase === 'recorded')}
        >
          {phase === 'sending' ? 'Sending…' : 'Send'}
        </button>
      </div>

      {phase === 'blocked' && (
        <p className={`${s.message} ${s.error}`} role="alert">
          WMT needs your microphone to record. Allow it in your browser settings, then try again.
        </p>
      )}
      {phase === 'recording' && !longEnough && (
        <p className={s.message}>Send opens at {formatDuration(minSeconds)}. Recording stops at {formatDuration(maxSeconds)}.</p>
      )}
      {sendError && phase === 'recorded' && (
        <p className={`${s.message} ${s.error}`} role="alert">
          {sendError}
        </p>
      )}
    </div>
  );
}
