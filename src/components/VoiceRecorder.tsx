import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDuration } from './ui';
import { holdUpdates } from '../app/appUpdate';
import { OpusEncoder, canEncodeOpus } from '../lib/opus/encoder';
import { MAX_VOICE_SECONDS, MIC_CONSTRAINTS, pickRecordingType, recorderOptions } from '../lib/recorder';
import s from './VoiceRecorder.module.css';

const BARS = 34;
/** Light bars still to record, as on the canvas. */
const IDLE_LEVELS = [0.33, 0.52, 0.3, 0.2, 0.41, 0.28, 0.17, 0.14];

export type Recording = { blob: Blob; seconds: number; type: string };

type Phase = 'idle' | 'starting' | 'recording' | 'finishing' | 'recorded' | 'sending' | 'blocked' | 'failed' | 'unsupported';

/** One way of turning the microphone into a file. */
type Engine = { stop: () => void; cancel: () => void };

type VoiceRecorderProps = {
  /** The length asked for, shown as "of 2:00": 120 for a buddy note, 300 for a reflection (07 C5). */
  targetSeconds: number;
  /** Send stays off until the note is this long. Defaults to the target. */
  minSeconds?: number;
  /** Recording stops here: 5 minutes (F-07). */
  maxSeconds?: number;
  /** Uploads the note. Throw to show `sendError` and keep the recording. */
  onSend: (recording: Recording) => Promise<void>;
  /** Who will hear it, said before they record. */
  audience?: string;
  sendError?: string | null;
  /**
   * Bug 4: tells the screen whether a note is being recorded, and the recorded note not yet sent,
   * so a screen with its own Save (Close my day) can send it first instead of losing it.
   */
  onState?: (state: { recording: boolean; unsent: Recording | null }) => void;
};

const canRecord = () => canEncodeOpus() || pickRecordingType() !== null;

/**
 * Records a voice note in the browser, up to 5 minutes: big timer, "of 2:00", a waveform that
 * fills as you speak, Redo, Stop and Send (canvas VoiceNote).
 *
 * Encoding: Opus at 24 kbps by the in-browser encoder (src/lib/opus), so every phone makes the
 * same size, about 0.8 MB for 5 minutes. If that can't load, the browser's own MediaRecorder is
 * used (iPhone's ignores the bitrate, so those notes can be about twice the size).
 */
export function VoiceRecorder({ targetSeconds, minSeconds = targetSeconds, maxSeconds = MAX_VOICE_SECONDS, onSend, audience, sendError, onState }: VoiceRecorderProps) {
  const [phase, setPhase] = useState<Phase>(() => (canRecord() ? 'idle' : 'unsupported'));
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [playing, setPlaying] = useState(false);

  const engine = useRef<Engine | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const startedAt = useRef(0);
  const tick = useRef<number | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const previewUrl = useRef<string | null>(null);
  const sendAfterStop = useRef(false);

  // D-16: no reload for a new version while recording or with a note not yet sent.
  const busy = phase === 'starting' || phase === 'recording' || phase === 'finishing' || phase === 'recorded' || phase === 'sending';
  useEffect(() => (busy ? holdUpdates() : undefined), [busy]);
  useEffect(() => {
    onState?.({
      recording: phase === 'starting' || phase === 'recording' || phase === 'finishing',
      unsent: phase === 'recorded' ? recording : null,
    });
  }, [phase, recording, onState]);

  const stopCapture = useCallback(() => {
    if (tick.current !== null) window.clearInterval(tick.current);
    tick.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }, []);

  const cleanup = useCallback(() => {
    stopCapture();
    void audioContext.current?.close().catch(() => undefined);
    audioContext.current = null;
  }, [stopCapture]);

  useEffect(
    () => () => {
      engine.current?.cancel();
      engine.current = null;
      cleanup();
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

  const finished = useCallback(
    (note: Recording) => {
      cleanup();
      engine.current = null;
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
      previewUrl.current = URL.createObjectURL(note.blob);
      setElapsed(note.seconds);
      setRecording(note);
      setPhase('recorded');
      if (sendAfterStop.current) {
        sendAfterStop.current = false;
        void send(note);
      }
    },
    [cleanup, send],
  );

  const stop = useCallback(() => {
    if (!engine.current) return;
    const current = engine.current;
    stopCapture();
    setPhase('finishing');
    current.stop();
  }, [stopCapture]);

  const seconds = () => Math.min(maxSeconds, (performance.now() - startedAt.current) / 1000);

  function opusEngine(context: AudioContext, source: MediaStreamAudioSourceNode, encoder: OpusEncoder): Engine {
    const node = context.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (event) => encoder.encode(new Float32Array(event.inputBuffer.getChannelData(0)));
    source.connect(node);
    node.connect(context.destination);
    return {
      stop: () => {
        const length = seconds();
        node.disconnect();
        encoder.finish().then(
          ({ blob }) => finished({ blob, seconds: length, type: blob.type }),
          () => {
            cleanup();
            engine.current = null;
            setPhase('failed');
          },
        );
      },
      cancel: () => {
        node.disconnect();
        encoder.cancel();
      },
    };
  }

  function mediaRecorderEngine(media: MediaStream, type: string): Engine {
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(media, recorderOptions(type));
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: type.split(';')[0] });
      finished({ blob, seconds: seconds(), type: blob.type });
    };
    recorder.start(1000);
    return {
      stop: () => {
        if (recorder.state === 'recording') recorder.stop();
      },
      cancel: () => {
        recorder.onstop = null;
        if (recorder.state === 'recording') recorder.stop();
      },
    };
  }

  async function start() {
    setPhase('starting');
    setRecording(null);
    setElapsed(0);
    setLevels([]);
    // Made inside the tap, before any await: iPhones only start audio during a user gesture.
    const context = new AudioContext();
    audioContext.current = context;
    void context.resume().catch(() => undefined);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
    } catch {
      cleanup();
      return setPhase('blocked');
    }
    const source = context.createMediaStreamSource(stream.current);

    // Levels for the waveform: one sample per bar's share of the target length.
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const sampleEvery = Math.max(200, (targetSeconds * 1000) / BARS);
    let peak = 0;
    let lastSample = 0;

    let chosen: Engine | null = null;
    if (canEncodeOpus()) {
      const encoder = new OpusEncoder(context.sampleRate);
      try {
        await encoder.whenReady();
        chosen = opusEngine(context, source, encoder);
      } catch {
        encoder.cancel();
      }
    }
    if (!chosen) {
      const type = pickRecordingType();
      if (!type) {
        cleanup();
        return setPhase('unsupported');
      }
      chosen = mediaRecorderEngine(stream.current, type);
    }
    engine.current = chosen;

    startedAt.current = performance.now();
    setPhase('recording');
    tick.current = window.setInterval(() => {
      const now = performance.now();
      const at = (now - startedAt.current) / 1000;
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
      setElapsed(at);
      if (at >= maxSeconds) stop();
    }, 100);
  }

  function redo() {
    sendAfterStop.current = false;
    engine.current?.cancel();
    engine.current = null;
    cleanup();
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
      {/* N-30: say whether the length is the least or the most. */}
      <div className={s.of}>{minSeconds >= targetSeconds ? `At least ${formatDuration(targetSeconds)}` : `Up to ${formatDuration(maxSeconds)}`}</div>
      {/* N-23, N-30: no empty waveform (it read as a stray dash) until there's something recorded to draw. */}
      {!(phase === 'idle' || phase === 'starting' || phase === 'blocked') && (
        <div className={s.wave} aria-hidden="true">
          {bars.map((bar, i) => <span key={i} className={bar.done ? s.done : undefined} style={{ height: bar.height }} />)}
        </div>
      )}
      {/* N-23: who will hear it, in a strip right above the record button. */}
      {audience && (
        <p className={s.audience}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7" /><path d="M18 14.2a6.5 6.5 0 0 1 3.5 5.8" /></svg>
          {audience}
        </p>
      )}

      <div className={s.controls}>
        <button
          type="button"
          className={s.side}
          onClick={redo}
          disabled={phase === 'idle' || phase === 'starting' || phase === 'finishing' || phase === 'sending'}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
          Redo
        </button>
        {phase === 'recording' ? (
          <button type="button" className={s.big} aria-label="Stop recording" onClick={stop}>
            <span className={s.square} />
          </button>
        ) : phase === 'recorded' || phase === 'sending' || phase === 'finishing' ? (
          <button type="button" className={s.big} aria-label={playing ? 'Pause' : 'Play your note'} onClick={togglePreview}>
            <span className={playing ? s.pause : s.play} />
          </button>
        ) : (
          <span className={s.bigWrap}>
            <button type="button" className={s.big} aria-label="Start recording" onClick={() => void start()} disabled={phase === 'starting'}>
              <span className={s.dot} />
            </button>
            {/* N-30: the red button says what it does. */}
            <span className={s.bigLabel} aria-hidden="true">Tap to record</span>
          </span>
        )}
        <button
          type="button"
          className={`${s.side} ${s.send}`}
          onClick={onSendClick}
          disabled={!longEnough || !(phase === 'recording' || phase === 'recorded')}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12 20 4l-6 16-3-7-7-1z" /></svg>
          {phase === 'sending' || (phase === 'finishing' && sendAfterStop.current) ? 'Sending…' : 'Send'}
        </button>
      </div>

      {phase === 'blocked' && (
        <p className={`${s.message} ${s.error}`} role="alert">
          WMT needs your microphone to record. Allow it in your browser settings, then try again.
        </p>
      )}
      {phase === 'failed' && (
        <p className={`${s.message} ${s.error}`} role="alert">
          Something went wrong saving that note. Please record it again.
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
