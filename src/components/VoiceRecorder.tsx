import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDuration } from './ui';
import { holdUpdates } from '../app/appUpdate';
import { forgetNote, keepPart, keptNote, STORAGE_WAIT_MS } from '../lib/keptNote';
import { OpusEncoder, canEncodeOpus, noteFrom } from '../lib/opus/encoder';
import { addLevel, MAX_VOICE_SECONDS, MIC_CONSTRAINTS, pickRecordingType, recorderOptions } from '../lib/recorder';
import { useWakeLock } from '../lib/wakeLock';
import s from './VoiceRecorder.module.css';

const BARS = 34;
/** Light bars still to record, as on the canvas. */
const IDLE_LEVELS = [0.33, 0.52, 0.3, 0.2, 0.41, 0.28, 0.17, 0.14];

/** `inHand`: there's a note, or part of one, that would be lost with the recorder; also while it's being sent. */
export type VoiceState = { recording: boolean; unsent: Recording | null; inHand?: boolean };
export type Recording = { blob: Blob; seconds: number; type: string };

type Phase = 'idle' | 'starting' | 'recording' | 'paused' | 'finishing' | 'recorded' | 'sending' | 'blocked' | 'failed' | 'unsupported';

/** One way of turning the microphone into a file. */
type Engine = {
  stop: () => void;
  cancel: () => void;
  /** The sound recorded so far, not the time gone by: a phone call takes the microphone, and the clock runs on. */
  seconds: () => number;
  pause: () => void;
  /** `source` is a new microphone, when the call took the old one for good. */
  carryOn: (source: MediaStreamAudioSourceNode | null) => void;
};
/** A note from before that was too short to send, to carry on from. */
type Before = { pages: Uint8Array[]; seconds: number };
/** What the encoder's pages are kept as (they become a WebM file when the note is finished). */
const PAGES = 'pages';

type VoiceRecorderProps = {
  /** The length asked for, shown as "of 2:00": 120 for a buddy note, 300 for a reflection (07 C5). */
  targetSeconds: number;
  /** Send stays off until the note is this long. Defaults to the target. */
  minSeconds?: number;
  /** Recording stops here: 10 minutes. */
  maxSeconds?: number;
  /** Uploads the note. Throw to show `sendError` and keep the recording. */
  onSend: (recording: Recording) => Promise<void>;
  /** Who will hear it, said before they record. */
  audience?: string;
  /** Keeps the note on this phone under this name until it's sent: whose it is and what it's for. */
  keepAs?: string;
  /** `onSend` only attaches it (a rant): the screen lets it go itself, once it's posted. */
  keepOnSend?: boolean;
  sendError?: string | null;
  /**
   * Bug 4: tells the screen whether a note is being recorded, and the recorded note not yet sent,
   * so a screen with its own Save (Close my day) can send it first instead of losing it.
   */
  onState?: (state: VoiceState) => void;
  /** The screen has put it out of sight: recording pauses (nobody is recorded without seeing it), and the note stays. */
  away?: boolean;
  /** The screen's own button is sending the note: the same as Send, so it can't be thrown away meanwhile. */
  sending?: boolean;
};

const canRecord = () => canEncodeOpus() || pickRecordingType() !== null;

/**
 * Records a voice note in the browser, up to 10 minutes: big timer, "of 2:00", a waveform that
 * fills as you speak, Redo, Stop and Send (canvas VoiceNote).
 *
 * Encoding: Opus at 24 kbps by the in-browser encoder (src/lib/opus), so every phone makes the
 * same size, about 0.9 MB for 5 minutes. If that can't load, the browser's own MediaRecorder is
 * used (iPhone's ignores the bitrate, so those notes can be about twice the size).
 *
 * TEN-MINUTES (#830, 24 Dec): a call pauses it and they carry on in the same note, the screen stays on, and with
 * `keepAs` a note that wasn't sent is here when they come back.
 */
export function VoiceRecorder({ targetSeconds, minSeconds = targetSeconds, maxSeconds = MAX_VOICE_SECONDS, onSend, audience, keepAs, keepOnSend = false, sendError, onState, away = false, sending = false }: VoiceRecorderProps) {
  const [step, setPhase] = useState<Phase>(() => (canRecord() ? 'idle' : 'unsupported'));
  const phase: Phase = sending && step === 'recorded' ? 'sending' : step;
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [playing, setPlaying] = useState(false);
  const [micOff, setMicOff] = useState(false);
  const [fromBefore, setFromBefore] = useState(false);
  /** Until we know whether a note is waiting on this phone: starting now would record over it. */
  const [looking, setLooking] = useState(Boolean(keepAs));

  const engine = useRef<Engine | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const before = useRef<Before | null>(null);
  const live = useRef(false);
  const tick = useRef<number | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const previewUrl = useRef<string | null>(null);
  const sendAfterStop = useRef(false);

  // D-16: no reload for a new version while recording or with a note not yet sent.
  const busy = phase === 'starting' || phase === 'recording' || phase === 'paused' || phase === 'finishing' || phase === 'recorded' || phase === 'sending';
  // A phone that locks takes the microphone, and stops a long note on its way.
  useWakeLock(phase === 'recording' || phase === 'finishing' || phase === 'sending');
  useEffect(() => (busy ? holdUpdates() : undefined), [busy]);
  useEffect(() => {
    onState?.({
      recording: phase === 'starting' || phase === 'recording' || phase === 'paused' || phase === 'finishing',
      unsent: step === 'recorded' ? recording : null,
      inHand: busy,
    });
  }, [phase, step, recording, busy, onState]);

  const stopCapture = useCallback(() => {
    live.current = false;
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
        if (keepAs && !keepOnSend) void forgetNote(keepAs);
        setFromBefore(false);
        setPhase('recorded');
      } catch {
        setPhase('recorded');
      }
    },
    [onSend, keepAs, keepOnSend],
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

  // A note that wasn't sent: the tab was closed, the battery went, or the line wouldn't take it.
  useEffect(() => {
    if (!keepAs) return undefined;
    let here = true;
    // Some phones' storage never answers: after STORAGE_WAIT_MS Record is free, and a late answer is ignored.
    const giveUp = setTimeout(() => { here = false; setLooking(false); }, STORAGE_WAIT_MS);
    void keptNote(keepAs).then((kept) => {
      if (!here) return;
      clearTimeout(giveUp);
      setLooking(false);
      if (!kept) return;
      try {
        const note = kept.type === PAGES ? noteFrom(kept.parts)
          : { blob: new Blob(kept.parts as BlobPart[], { type: kept.type.split(';')[0] }), seconds: kept.seconds };
        if (note.seconds < 1) return;
        // The file runs a hair under the time it was recorded for (the encoder's first few milliseconds).
        const seconds = Math.min(maxSeconds, Math.max(note.seconds, kept.seconds));
        setElapsed(seconds);
        if (kept.type === PAGES && seconds < minSeconds && canEncodeOpus()) {
          before.current = { pages: kept.parts, seconds };
          setPhase('paused');
          return;
        }
        previewUrl.current = URL.createObjectURL(note.blob);
        setRecording({ blob: note.blob, seconds, type: note.blob.type });
        setFromBefore(true);
        setPhase('recorded');
      } catch {
        // Not readable: nothing to bring back.
      }
    });
    return () => { here = false; clearTimeout(giveUp); };
    // Once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keepAs]);

  function opusEngine(context: AudioContext, source: MediaStreamAudioSourceNode, encoder: OpusEncoder, from: number): Engine {
    const node = context.createScriptProcessor(4096, 1, 1);
    let samples = 0;
    let on = true;
    const seconds = () => Math.min(maxSeconds, from + samples / context.sampleRate);
    node.onaudioprocess = (event) => {
      if (!on || seconds() >= maxSeconds) return;
      const data = new Float32Array(event.inputBuffer.getChannelData(0));
      samples += data.length;
      encoder.encode(data);
    };
    source.connect(node);
    node.connect(context.destination);
    return {
      seconds,
      pause: () => { on = false; },
      carryOn: (next) => { next?.connect(node); on = true; },
      stop: () => {
        const length = seconds();
        on = false;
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
    let n = 0;
    let ms = 0;
    let since: number | null = performance.now();
    const seconds = () => Math.min(maxSeconds, (ms + (since === null ? 0 : performance.now() - since)) / 1000);
    const hold = () => { ms = seconds() * 1000; since = null; };
    const recorder = new MediaRecorder(media, recorderOptions(type));
    recorder.ondataavailable = (event) => {
      if (event.data.size === 0) return;
      chunks.push(event.data);
      if (!keepAs) return;
      const [at, length] = [n++, seconds()];
      void event.data.arrayBuffer().then((bytes) => keepPart(keepAs, at, new Uint8Array(bytes), type, length), () => undefined);
    };
    recorder.onstop = () => {
      hold();
      const blob = new Blob(chunks, { type: type.split(';')[0] });
      finished({ blob, seconds: seconds(), type: blob.type });
    };
    recorder.start(1000);
    return {
      seconds,
      pause: () => { hold(); if (recorder.state === 'recording') recorder.pause(); },
      // Its microphone can't be changed: if the call took it for good, the recorder has stopped by itself, with the note kept.
      carryOn: () => { since = performance.now(); if (recorder.state === 'paused') recorder.resume(); },
      stop: () => {
        if (recorder.state !== 'inactive') recorder.stop();
      },
      cancel: () => {
        recorder.onstop = null;
        if (recorder.state !== 'inactive') recorder.stop();
      },
    };
  }

  /** A call, or anything else that takes the microphone. What's recorded stays, and they choose when to go on. */
  function pause() {
    if (!live.current || !engine.current) return;
    live.current = false;
    if (tick.current !== null) window.clearInterval(tick.current);
    tick.current = null;
    engine.current.pause();
    setElapsed(engine.current.seconds());
    setPhase('paused');
  }

  useEffect(() => {
    if (!away) return;
    pause();
    player.current?.pause();
    setPlaying(false);
    // Also when it only starts once they've gone (the phone was still asking for the microphone).
  }, [away, step]);

  function watchMicrophone(context: AudioContext, media: MediaStream) {
    context.onstatechange = () => { if (context.state !== 'running' && context.state !== 'closed') pause(); };
    const track = media.getAudioTracks()[0];
    track?.addEventListener('ended', pause);
    // A moment's silence isn't a call.
    track?.addEventListener('mute', () => window.setTimeout(() => { if (track.muted) pause(); }, 500));
  }

  function goOn() {
    live.current = true;
    setMicOff(false);
    setPhase('recording');
    const samples = new Uint8Array(analyser.current?.fftSize ?? 512);
    const sampleEvery = Math.max(200, (targetSeconds * 1000) / BARS);
    let peak = 0;
    let lastSample = 0;
    tick.current = window.setInterval(() => {
      const now = performance.now();
      const at = engine.current?.seconds() ?? 0;
      analyser.current?.getByteTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += ((v - 128) / 128) ** 2;
      peak = Math.max(peak, Math.min(1, Math.sqrt(sum / samples.length) * 4));
      if (now - lastSample >= sampleEvery) {
        lastSample = now;
        const level = peak;
        peak = 0;
        setLevels((previous) => addLevel(previous, level, BARS));
      }
      setElapsed(at);
      if (at >= maxSeconds) stop();
    }, 100);
  }

  async function carryOn() {
    const [running, context] = [engine.current, audioContext.current];
    if (!running || !context) return start(before.current);
    setPhase('starting');
    // Inside the tap, before any await, as in start().
    const resumed = context.resume().catch(() => undefined);
    let source: MediaStreamAudioSourceNode | null = null;
    const track = stream.current?.getAudioTracks()[0];
    if (!track || track.readyState !== 'live' || track.muted) {
      stream.current?.getTracks().forEach((old) => old.stop());
      try {
        stream.current = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
      } catch {
        setMicOff(true);
        return setPhase('paused');
      }
      source = context.createMediaStreamSource(stream.current);
      if (analyser.current) source.connect(analyser.current);
      watchMicrophone(context, stream.current);
    }
    await Promise.race([resumed, new Promise((resolve) => window.setTimeout(resolve, 3000))]);
    if (engine.current !== running) return undefined; // left, or started again, meanwhile
    if (context.state !== 'running') return setPhase('paused'); // still on the call
    running.carryOn(source);
    return goOn();
  }

  async function start(from: Before | null = null) {
    setPhase('starting');
    setMicOff(false);
    setFromBefore(false);
    setRecording(null);
    setElapsed(from?.seconds ?? 0);
    // Carrying on a note from before: what's there keeps its bars, and the new ones follow them.
    setLevels(from ? Array<number>(Math.min(BARS, Math.floor((from.seconds / targetSeconds) * BARS))).fill(0.25) : []);
    // Made inside the tap, before any await: iPhones only start audio during a user gesture.
    const context = new AudioContext();
    audioContext.current = context;
    void context.resume().catch(() => undefined);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
    } catch {
      cleanup();
      setMicOff(true);
      return setPhase(from ? 'paused' : 'blocked');
    }
    const source = context.createMediaStreamSource(stream.current);

    // Levels for the waveform: one sample per bar's share of the target length.
    analyser.current = context.createAnalyser();
    analyser.current.fftSize = 512;
    source.connect(analyser.current);
    if (keepAs && !from) void forgetNote(keepAs);

    let chosen: Engine | null = null;
    if (canEncodeOpus()) {
      let n = from?.pages.length ?? 0;
      const encoder = new OpusEncoder(context.sampleRate, from?.pages, (page) => {
        if (keepAs) keepPart(keepAs, n++, page, PAGES, engine.current?.seconds() ?? from?.seconds ?? 0);
      });
      try {
        await encoder.whenReady();
        chosen = opusEngine(context, source, encoder, from?.seconds ?? 0);
      } catch {
        encoder.cancel();
      }
    }
    if (!chosen && from) {
      cleanup(); // the browser's own recorder can't add to it; what's there stays
      return setPhase('paused');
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

    before.current = null;
    watchMicrophone(context, stream.current);
    return goOn();
  }

  function redo() {
    sendAfterStop.current = false;
    engine.current?.cancel();
    engine.current = null;
    before.current = null;
    if (keepAs) void forgetNote(keepAs);
    cleanup();
    player.current?.pause();
    setFromBefore(false);
    setMicOff(false);
    setPlaying(false);
    setRecording(null);
    setElapsed(0);
    setLevels([]);
    setPhase('idle');
  }

  function onSendClick() {
    if (phase === 'recording' || phase === 'paused') {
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
      {/* N-23, N-30: no empty waveform (it read as a stray dash) until there's something recorded to draw. Its room is kept
          from the start, so tapping Record doesn't push Stop down, off a phone held sideways (Reviewer, #830, 24 Dec). */}
      <div className={s.wave} aria-hidden="true">
        {!(phase === 'idle' || phase === 'starting' || phase === 'blocked') &&
          bars.map((bar, i) => <span key={i} className={bar.done ? s.done : undefined} style={{ height: bar.height }} />)}
      </div>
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
            <button type="button" className={s.big} aria-label={phase === 'paused' ? 'Carry on recording' : 'Start recording'}
              onClick={() => void (phase === 'paused' ? carryOn() : start())} disabled={phase === 'starting' || looking}>
              <span className={s.dot} />
            </button>
            {/* N-30: the red button says what it does. */}
            <span className={s.bigLabel} aria-hidden="true">{phase === 'paused' ? 'Tap to carry on' : 'Tap to record'}</span>
          </span>
        )}
        <button
          type="button"
          className={`${s.side} ${s.send}`}
          onClick={onSendClick}
          disabled={!longEnough || !(phase === 'recording' || phase === 'paused' || phase === 'recorded')}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12 20 4l-6 16-3-7-7-1z" /></svg>
          {phase === 'sending' || (phase === 'finishing' && sendAfterStop.current) ? 'Sending…' : 'Send'}
        </button>
      </div>

      {phase === 'paused' && !micOff && <p className={s.message} role="status">Recording paused. What you&apos;ve said is kept.</p>}
      {fromBefore && phase === 'recorded' && !sendError && <p className={s.message} role="status">This is your note from before. It hasn&apos;t been sent yet.</p>}
      {(phase === 'blocked' || (phase === 'paused' && micOff)) && (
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
