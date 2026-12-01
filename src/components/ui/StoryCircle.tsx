import { Link } from 'react-router-dom';
import s from './StoryCircle.module.css';

export type StoryStatus = 'onTrack' | 'missed' | 'quiet' | 'family';
const STATUS_WORD: Record<StoryStatus, string> = { onTrack: 'on track', missed: 'missed', quiet: 'quiet', family: 'family' };

type StoryCircleProps = {
  name: string;
  /** Initials, or the family percentage on the family circle. */
  face: string;
  status: StoryStatus;
  photoUrl?: string;
  /** 60px by default; 52px (sm) and 36px (xs) in lists. */
  size?: 'md' | 'sm' | 'xs';
  showName?: boolean;
  to?: string;
};

/** A person as a story circle with a coloured ring (07 A3). The ring never carries meaning alone. */
export function StoryCircle({ name, face, status, photoUrl, size = 'md', showName = true, to }: StoryCircleProps) {
  const cls = [s.story, s[status], size !== 'md' ? s[size] : ''].filter(Boolean).join(' ');
  const label = `${name}, ${STATUS_WORD[status]}`;
  const inner = (
    <>
      <span className={s.ring}>
        <span className={s.face}>{photoUrl ? <img src={photoUrl} alt="" /> : <span aria-hidden="true">{face}</span>}</span>
      </span>
      {showName && <span className={s.name} aria-hidden="true">{name}</span>}
    </>
  );
  return to ? (
    <Link to={to} className={cls} aria-label={label}>
      {inner}
    </Link>
  ) : (
    <span className={cls} role="img" aria-label={label}>
      {inner}
    </span>
  );
}
