import { useEffect, useRef, useState } from 'react';
import { formatDuration } from './constants';
import { PlayIcon } from './icons';
import s from './Social.module.css';

const LEVELS = [0.33, 0.58, 0.83, 0.5, 0.75, 1, 0.42, 0.67, 0.92, 0.5, 0.33, 0.58, 0.8, 0.45, 0.7, 0.55];

/** The note that's playing. Starting one pauses the one before, wherever it is on the page. */
let nowPlaying: HTMLAudioElement | null = null;

/**
 * UI audit 6 Dec, finding 25: a voice note plays in the app's own bubble (Qur'an tint, a 44px play
 * button, a waveform that fills as it plays, the time left), not the browser's audio player.
 */
export function VoiceNotePlayer({ src, label, seconds, autoPlay = false }: { src: string; label: string; seconds?: number | null; autoPlay?: boolean }) {
  const audio = useRef<HTMLAudioElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState<number | null>(seconds ?? null);
  const [at, setAt] = useState(0);

  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    const meta = () => { if (Number.isFinite(el.duration)) setDuration(el.duration); };
    const time = () => setAt(el.currentTime);
    const stop = () => { setPlaying(false); setAt(0); };
    const pause = () => setPlaying(false);
    const start = () => {
      if (nowPlaying !== el) nowPlaying?.pause();
      nowPlaying = el;
    };
    el.addEventListener('play', start);
    el.addEventListener('loadedmetadata', meta);
    el.addEventListener('timeupdate', time);
    el.addEventListener('ended', stop);
    el.addEventListener('pause', pause);
    return () => {
      if (nowPlaying === el) nowPlaying = null;
      el.removeEventListener('play', start);
      el.removeEventListener('loadedmetadata', meta);
      el.removeEventListener('timeupdate', time);
      el.removeEventListener('ended', stop);
      el.removeEventListener('pause', pause);
    };
  }, [src]);

  // For a note that was just asked for with a tap. Where the phone won't start it, Play is still there to tap.
  useEffect(() => {
    if (!autoPlay) return;
    button.current?.focus({ preventScroll: true });
    void audio.current?.play()?.then(() => setPlaying(true)).catch(() => setPlaying(false));
  }, [autoPlay, src]);

  function toggle() {
    const el = audio.current;
    if (!el) return;
    if (playing) {
      el.pause();
      return;
    }
    void el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  }

  const total = duration ?? 0;
  const done = total ? Math.min(1, at / total) : 0;
  const left = total ? Math.max(0, Math.round(total - at)) : null;
  return (
    <div className={s.player}>
      <button ref={button} type="button" className={s.playBig} onClick={toggle} aria-label={`${playing ? 'Pause' : 'Play'} ${label}`}>
        {playing ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
        ) : (
          <PlayIcon />
        )}
      </button>
      <span className={s.wave} aria-hidden="true">
        {LEVELS.map((v, i) => (
          <span key={i} className={i / LEVELS.length < done ? s.barOn : undefined} style={{ height: `${Math.round(8 + v * 16)}px` }} />
        ))}
      </span>
      <span className={s.time} aria-hidden="true">{left === null ? '' : formatDuration(left)}</span>
      <audio ref={audio} src={src} preload="metadata" aria-label={label} />
    </div>
  );
}
