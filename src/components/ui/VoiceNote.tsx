import { formatDuration } from './constants';
import { PlayIcon } from './icons';
import s from './Social.module.css';

type VoiceNoteProps = {
  from: string;
  seconds: number;
  /** Levels 0 to 1 from the recording; 12 bars are drawn. */
  levels?: number[];
  onPlay: () => void;
};

const DEFAULT_LEVELS = [0.33, 0.58, 0.83, 0.5, 0.75, 1, 0.42, 0.67, 0.92, 0.5, 0.33, 0.58];

/** Teal pill that plays a voice note: play, waveform, duration (07 A3). */
export function VoiceNote({ from, seconds, levels = DEFAULT_LEVELS, onPlay }: VoiceNoteProps) {
  const bars = Array.from({ length: 12 }, (_, i) => levels[Math.floor((i * levels.length) / 12)] ?? 0.5);
  return (
    <button type="button" className={s.voice} onClick={onPlay} aria-label={`Play voice note from ${from}, ${formatDuration(seconds)}`}>
      <span className={s.play} aria-hidden="true">
        <PlayIcon />
      </span>
      <span className={s.wave} aria-hidden="true">
        {bars.map((v, i) => (
          <span key={i} style={{ height: `${Math.round(8 + Math.max(0, Math.min(1, v)) * 16)}px` }} />
        ))}
      </span>
      <span className={s.time} aria-hidden="true">
        {formatDuration(seconds)}
      </span>
    </button>
  );
}
