import { useEffect, useRef, useState } from 'react';
import { formatDuration } from './constants';
import { PlayIcon } from './icons';
import s from './Social.module.css';

/** The bars of the wide player, drawn from the same shape. */
const WIDE = 32;
const SPEEDS = [1, 1.5, 2];

const LEVELS = [0.33, 0.58, 0.83, 0.5, 0.75, 1, 0.42, 0.67, 0.92, 0.5, 0.33, 0.58, 0.8, 0.45, 0.7, 0.55];

/** The note that's playing. Starting one pauses the one before, wherever it is on the page. */
let nowPlaying: HTMLAudioElement | null = null;

/**
 * UI audit 6 Dec, finding 25: a voice note plays in the app's own bubble (Qur'an tint, a 44px play
 * button, a waveform that fills as it plays, the time left), not the browser's audio player.
 */
export function VoiceNotePlayer({ src, label, seconds, autoPlay = false, wide = false, busy = false, onNeed, onExpired, onFailed }: {
  /** Null until it's asked for, with `onNeed`. */
  src: string | null;
  label: string;
  seconds?: number | null;
  autoPlay?: boolean;
  /** Community → Voice notes: the full width of the page, with the speed beside it. */
  wide?: boolean;
  busy?: boolean;
  onNeed?: () => void;
  /** The link ran out (it lasts 10 minutes, and so can a note): ask for a new one, and it goes on from the same second. */
  onExpired?: () => void;
  /** The new link didn't play either. */
  onFailed?: () => void;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState<number | null>(seconds ?? null);
  const [at, setAt] = useState(0);
  const [speed, setSpeed] = useState(1);
  /** Where it was when its link ran out. */
  const place = useRef<{ at: number; playing: boolean; speed: number } | null>(null);
  const expired = useRef(onExpired);
  expired.current = onExpired;
  const gaveUp = useRef(onFailed);
  gaveUp.current = onFailed;
  const wanted = useRef(false);

  useEffect(() => {
    const el = audio.current;
    if (!el) { setPlaying(false); return; } // its link was taken away
    const meta = () => {
      if (Number.isFinite(el.duration)) setDuration(el.duration);
      const back = place.current;
      if (!back) return;
      place.current = null;
      el.currentTime = back.at;
      el.playbackRate = back.speed;
      if (back.playing) void el.play()?.then(() => setPlaying(true)).catch(() => setPlaying(false));
    };
    const failed = () => {
      if (!expired.current || place.current) { setPlaying(false); gaveUp.current?.(); return; } // the new link didn't work either
      place.current = { at: el.currentTime, playing: wanted.current, speed: el.playbackRate };
      expired.current();
    };
    const time = () => setAt(el.currentTime);
    const stop = () => { wanted.current = false; setPlaying(false); setAt(0); };
    const pause = () => { if (!el.error) wanted.current = false; setPlaying(false); };
    const start = () => {
      wanted.current = true;
      setPlaying(true); // at once, so a slow line doesn't look like a tap that did nothing
      if (nowPlaying !== el) nowPlaying?.pause();
      nowPlaying = el;
    };
    el.addEventListener('play', start);
    el.addEventListener('loadedmetadata', meta);
    el.addEventListener('timeupdate', time);
    el.addEventListener('ended', stop);
    el.addEventListener('pause', pause);
    el.addEventListener('error', failed);
    return () => {
      if (nowPlaying === el) nowPlaying = null;
      el.removeEventListener('play', start);
      el.removeEventListener('loadedmetadata', meta);
      el.removeEventListener('timeupdate', time);
      el.removeEventListener('ended', stop);
      el.removeEventListener('pause', pause);
      el.removeEventListener('error', failed);
    };
  }, [src]);

  // For a note that was just asked for with a tap. Where the phone won't start it, Play is still there to tap.
  useEffect(() => {
    if (!autoPlay || !src) return;
    button.current?.focus({ preventScroll: true });
    void audio.current?.play()?.then(() => setPlaying(true)).catch(() => setPlaying(false));
  }, [autoPlay, src]);

  function toggle() {
    if (!src) { onNeed?.(); return; }
    const el = audio.current;
    if (!el) return;
    if (playing) {
      el.pause();
      return;
    }
    void el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  }

  function faster() {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1;
    setSpeed(next);
    if (audio.current) audio.current.playbackRate = next;
  }

  const total = duration ?? 0;
  const done = total ? Math.min(1, at / total) : 0;
  const left = total ? Math.max(0, Math.round(total - at)) : null;
  return (
    <div className={wide ? `${s.player} ${s.widePlayer}` : s.player} data-playing={playing || undefined}>
      <button ref={button} type="button" className={s.playBig} onClick={toggle} disabled={busy} aria-label={`${busy ? 'Loading' : playing ? 'Pause' : 'Play'} ${label}`}>
        {playing ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
        ) : (
          <PlayIcon />
        )}
      </button>
      <span className={s.wave} aria-hidden="true">
        {(wide ? Array.from({ length: WIDE }, (_, i) => LEVELS[(i * 5) % LEVELS.length] ?? 0.5) : LEVELS).map((v, i, bars) => (
          <span key={i} className={i / bars.length < done ? s.barOn : undefined} style={{ height: `${Math.round(8 + v * 16)}px` }} />
        ))}
      </span>
      <span className={s.time} aria-hidden="true">{busy ? 'Loading…' : left === null ? '' : wide && at > 0 ? `${formatDuration(Math.floor(at))} of ${formatDuration(Math.round(total))}` : formatDuration(left)}</span>
      {wide && src && <button type="button" className={s.speed} aria-label={`Speed ${speed}×, ${label}`} onClick={faster}>{speed}×</button>}
      {src && <audio ref={audio} src={src} preload="metadata" aria-label={label} />}
    </div>
  );
}
