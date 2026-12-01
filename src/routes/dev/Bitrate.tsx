import { useRef, useState } from 'react';
import { SubHeader } from '../../components/ui';
import { OPUS_BITRATE, OpusEncoder, canEncodeOpus } from '../../lib/opus/encoder';
import s from './Voice.module.css';

/**
 * /dev/bitrate (F-07 follow-up): which recording settings keep a 5-minute voice note under 1 MB
 * on iPhone (Safari and Chrome both use WebKit). Each option records for the chosen time, then
 * reports the bytes, the real bitrate and the projected size of a 5-minute note. No upload,
 * no sign-in. Not a member feature: remove once F-07's recording settings are decided.
 */

type Source = 'mic' | 'mic-16k' | 'mic-exact';
type Option = { id: string; label: string; type: string; bitrate?: number; bitsPerSecond?: boolean; source: Source; wasm?: boolean };

const OPTIONS: Option[] = [
  { id: 'A', label: 'WebM Opus, 24 kbps asked (today)', type: 'audio/webm;codecs=opus', bitrate: 24_000, source: 'mic' },
  { id: 'B', label: 'WebM Opus, 24 kbps + bitsPerSecond', type: 'audio/webm;codecs=opus', bitrate: 24_000, bitsPerSecond: true, source: 'mic' },
  { id: 'C', label: 'WebM Opus via Web Audio, mono 16 kHz', type: 'audio/webm;codecs=opus', bitrate: 24_000, source: 'mic-16k' },
  { id: 'D', label: 'WebM Opus, mic asked for exact mono 16 kHz', type: 'audio/webm;codecs=opus', bitrate: 24_000, source: 'mic-exact' },
  { id: 'E', label: 'MP4 AAC, 24 kbps asked', type: 'audio/mp4', bitrate: 24_000, source: 'mic' },
  { id: 'F', label: 'MP4 AAC via Web Audio, mono 16 kHz, 24 kbps', type: 'audio/mp4', bitrate: 24_000, source: 'mic-16k' },
  { id: 'G', label: 'MP4 AAC, 16 kbps asked', type: 'audio/mp4', bitrate: 16_000, source: 'mic' },
  { id: 'H', label: 'WebM Opus, no bitrate asked (browser default)', type: 'audio/webm;codecs=opus', source: 'mic' },
  { id: 'W', label: 'In-browser Opus encoder (WebAssembly), 24 kbps, saved as WebM', type: 'audio/webm', bitrate: OPUS_BITRATE, source: 'mic', wasm: true },
];

/** The WebAssembly encoder from the microphone: ScriptProcessor -> worker -> WebM. */
async function runWasm(option: Option, seconds: number, onTick: (left: number) => void): Promise<Result> {
  const base = { id: option.id, label: option.label };
  if (!canEncodeOpus()) return { ...base, outcome: 'no WebAssembly / Worker / AudioContext' };
  let mic: MediaStream;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (err) {
    return { ...base, outcome: `microphone refused: ${(err as Error).name}` };
  }
  const context = new AudioContext();
  const encoder = new OpusEncoder(context.sampleRate);
  await encoder.whenReady();
  const node = context.createScriptProcessor(4096, 1, 1);
  node.onaudioprocess = (event) => encoder.encode(new Float32Array(event.inputBuffer.getChannelData(0)));
  const input = context.createMediaStreamSource(mic);
  input.connect(node);
  node.connect(context.destination);
  const started = performance.now();
  for (let left = seconds; left > 0; left -= 1) {
    onTick(left);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  input.disconnect();
  node.disconnect();
  mic.getTracks().forEach((t) => t.stop());
  const took = (performance.now() - started) / 1000;
  const { blob } = await encoder.finish();
  void context.close();
  return {
    ...base,
    outcome: 'recorded',
    type: 'audio/webm (Opus, in-browser)',
    seconds: Math.round(took * 10) / 10,
    bytes: blob.size,
    kbps: Math.round(((blob.size * 8) / took / 1000) * 10) / 10,
    fiveMinBytes: Math.round((blob.size / took) * 300),
    reportedBitrate: OPUS_BITRATE,
    sampleRate: context.sampleRate,
    channels: 1,
  };
}

/**
 * Five minutes of a speech-like test signal (a gliding tone with syllable-like bursts and
 * noise) straight through the WebAssembly encoder: an exact 5-minute size in a few seconds,
 * identical on every device because the encoder is the same code everywhere.
 */
async function encodeTestSignal(seconds = 300): Promise<{ blob: Blob; seconds: number }> {
  const rate = 48000;
  const encoder = new OpusEncoder(rate);
  await encoder.whenReady();
  const block = 4096;
  let phase = 0;
  let seed = 1;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let start = 0; start < seconds * rate; start += block) {
    const samples = new Float32Array(block);
    for (let i = 0; i < block; i += 1) {
      const t = (start + i) / rate;
      const pitch = 140 + 40 * Math.sin(2 * Math.PI * 0.7 * t);
      phase += (2 * Math.PI * pitch) / rate;
      const syllable = Math.max(0, Math.sin(2 * Math.PI * 4 * t)) * (Math.sin(2 * Math.PI * 0.2 * t) > -0.6 ? 1 : 0.05);
      samples[i] = syllable * (0.35 * Math.sin(phase) + 0.15 * Math.sin(3 * phase) + 0.08 * random());
    }
    encoder.encode(samples);
  }
  return encoder.finish();
}

const PLAYBACK_TYPES = ['audio/webm; codecs=opus', 'audio/ogg; codecs=opus', 'audio/mp4; codecs=mp4a.40.2', 'audio/mp4; codecs=opus'];

function playbackSupport(): string {
  const audio = document.createElement('audio');
  return PLAYBACK_TYPES.map((type) => `${type}: ${audio.canPlayType(type) || 'no'}`).join(' · ');
}

type Result = {
  id: string;
  label: string;
  outcome: string;
  type?: string;
  seconds?: number;
  bytes?: number;
  kbps?: number;
  fiveMinBytes?: number;
  reportedBitrate?: number;
  sampleRate?: number;
  channels?: number;
};

const MB = 1024 * 1024;

async function openSource(source: Source): Promise<{ stream: MediaStream; close: () => void; settings: MediaTrackSettings }> {
  if (source === 'mic-exact') {
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: { exact: 1 }, sampleRate: { exact: 16000 }, echoCancellation: true, noiseSuppression: true },
    });
    return { stream: mic, settings: mic.getAudioTracks()[0]?.getSettings() ?? {}, close: () => mic.getTracks().forEach((t) => t.stop()) };
  }
  const mic = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  if (source === 'mic') {
    return { stream: mic, settings: mic.getAudioTracks()[0]?.getSettings() ?? {}, close: () => mic.getTracks().forEach((t) => t.stop()) };
  }
  // Web Audio at 16 kHz, mixed down to one channel, as the recorder's input.
  const context = new AudioContext({ sampleRate: 16000 });
  const destination = context.createMediaStreamDestination();
  destination.channelCount = 1;
  destination.channelCountMode = 'explicit';
  context.createMediaStreamSource(mic).connect(destination);
  return {
    stream: destination.stream,
    settings: { sampleRate: context.sampleRate, channelCount: 1 },
    close: () => {
      mic.getTracks().forEach((t) => t.stop());
      void context.close();
    },
  };
}

async function runOption(option: Option, seconds: number, onTick: (left: number) => void): Promise<Result> {
  if (option.wasm) return runWasm(option, seconds, onTick);
  const base = { id: option.id, label: option.label };
  if (typeof MediaRecorder === 'undefined') return { ...base, outcome: 'no MediaRecorder' };
  if (!MediaRecorder.isTypeSupported(option.type)) return { ...base, outcome: `not supported: ${option.type}` };

  let source: Awaited<ReturnType<typeof openSource>>;
  try {
    source = await openSource(option.source);
  } catch (err) {
    return { ...base, outcome: `microphone refused this setting: ${(err as Error).name}` };
  }

  const options: MediaRecorderOptions & { bitsPerSecond?: number } = { mimeType: option.type };
  if (option.bitrate) options.audioBitsPerSecond = option.bitrate;
  if (option.bitsPerSecond && option.bitrate) options.bitsPerSecond = option.bitrate;

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(source.stream, options);
  } catch (err) {
    source.close();
    return { ...base, outcome: `recorder refused these options: ${(err as Error).name}` };
  }

  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  const started = performance.now();
  recorder.start(1000);
  for (let left = seconds; left > 0; left -= 1) {
    onTick(left);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  recorder.stop();
  await stopped;
  source.close();

  const took = (performance.now() - started) / 1000;
  const blob = new Blob(chunks, { type: recorder.mimeType || option.type });
  const kbps = (blob.size * 8) / took / 1000;
  return {
    ...base,
    outcome: 'recorded',
    type: recorder.mimeType || option.type,
    seconds: Math.round(took * 10) / 10,
    bytes: blob.size,
    kbps: Math.round(kbps * 10) / 10,
    fiveMinBytes: Math.round((blob.size / took) * 300),
    reportedBitrate: recorder.audioBitsPerSecond,
    sampleRate: source.settings.sampleRate,
    channels: source.settings.channelCount,
  };
}

function summary(results: Result[], seconds: number): string {
  const lines = results.map((r) =>
    r.outcome === 'recorded'
      ? `${r.id} ${r.label}: ${r.bytes} B in ${r.seconds} s = ${r.kbps} kbps; 5 min ≈ ${((r.fiveMinBytes ?? 0) / MB).toFixed(2)} MB` +
        `${(r.fiveMinBytes ?? 0) < MB ? ' (under 1 MB)' : ' (OVER 1 MB)'}; type ${r.type}; recorder says ${r.reportedBitrate ?? '?'} bps; ` +
        `${r.sampleRate ?? '?'} Hz, ${r.channels ?? '?'} ch`
      : `${r.id} ${r.label}: ${r.outcome}`,
  );
  return [`WMT bitrate test · ${seconds} s per option`, navigator.userAgent, `Can play: ${playbackSupport()}`, ...lines].join('\n');
}

export function Bitrate() {
  const [seconds, setSeconds] = useState(30);
  const [results, setResults] = useState<Result[]>([]);
  const [running, setRunning] = useState<string | null>(null);
  const [left, setLeft] = useState(0);
  const [copied, setCopied] = useState(false);
  const stop = useRef(false);
  const [signal, setSignal] = useState<string | null>(null);

  async function measureSignal() {
    setSignal('Encoding 5 minutes of test signal…');
    try {
      const started = performance.now();
      const { blob, seconds: length } = await encodeTestSignal(300);
      const took = ((performance.now() - started) / 1000).toFixed(1);
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      const playable = await new Promise<string>((resolve) => {
        audio.onloadedmetadata = () => resolve(`plays here, length ${audio.duration.toFixed(1)} s`);
        audio.onerror = () => resolve('does NOT play here');
        setTimeout(() => resolve('no answer from the player'), 8000);
      });
      setSignal(
        `W, 5 min test signal: ${blob.size} B = ${(blob.size / MB).toFixed(2)} MB (${((blob.size * 8) / length / 1000).toFixed(1)} kbps), ` +
          `${length.toFixed(1)} s, encoded in ${took} s; ${playable}`,
      );
    } catch (err) {
      setSignal(`Encoder failed: ${(err as Error).message}`);
    }
  }

  async function run(options: Option[]) {
    stop.current = false;
    setCopied(false);
    for (const option of options) {
      if (stop.current) break;
      setRunning(option.id);
      const result = await runOption(option, seconds, setLeft);
      setResults((previous) => [...previous.filter((r) => r.id !== result.id), result].sort((a, b) => a.id.localeCompare(b.id)));
    }
    setRunning(null);
  }

  const text = summary(results, seconds);

  return (
    <div className={s.page}>
      <SubHeader title="Bitrate test (dev)" subline="Which settings keep 5 minutes under 1 MB" backTo="/dev/voice" />
      <section className={s.section}>
        <p>
          Keep talking, or let a podcast play near the phone, for the whole test: the size depends on what is recorded.
          Each option records for the time below. "Run all" takes about {Math.ceil((OPTIONS.length * seconds) / 60)} minutes.
        </p>
        <div role="radiogroup" aria-label="Length" className={s.kinds}>
          {[30, 60, 300].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={seconds === n} disabled={running !== null} onClick={() => setSeconds(n)}>
              {n === 300 ? '5 min each (measured)' : `${n} s each (projected)`}
            </button>
          ))}
        </div>
        <div className={s.kinds} style={{ marginTop: 12 }}>
          <button type="button" disabled={running !== null} onClick={() => void run(OPTIONS)}>
            Run all
          </button>
          {running && (
            <button type="button" onClick={() => (stop.current = true)}>
              Stop after this one
            </button>
          )}
        </div>
        <div className={s.kinds} style={{ marginTop: 12 }}>
          <button type="button" disabled={running !== null} onClick={() => void measureSignal()}>
            W: exact 5-minute size (test signal, no microphone)
          </button>
        </div>
        {signal && <p data-testid="signal">{signal}</p>}
        <p>Can play: {playbackSupport()}</p>
        {running && (
          <p role="status">
            Recording option {running}: {left} s left
          </p>
        )}
        <h2>Options</h2>
        {OPTIONS.map((option) => {
          const r = results.find((x) => x.id === option.id);
          return (
            <p key={option.id}>
              <strong>{option.id}</strong> {option.label}{' '}
              <button type="button" disabled={running !== null} onClick={() => void run([option])}>
                Run
              </button>
              <br />
              {r
                ? r.outcome === 'recorded'
                  ? `${r.kbps} kbps · 5 min ≈ ${((r.fiveMinBytes ?? 0) / MB).toFixed(2)} MB${(r.fiveMinBytes ?? 0) < MB ? ' ✓ under 1 MB' : ' ✗ over 1 MB'} · ${r.type} · ${r.sampleRate ?? '?'} Hz ${r.channels ?? '?'} ch`
                  : r.outcome
                : 'not run yet'}
            </p>
          );
        })}
        {results.length > 0 && (
          <>
            <h2>Results to send</h2>
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }} data-testid="results">
              {text}
            </pre>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false));
              }}
            >
              {copied ? 'Copied' : 'Copy results'}
            </button>
          </>
        )}
      </section>
    </div>
  );
}
