import { Link } from 'react-router-dom';
import type { StoryStatus } from './storyStatus';
import s from './StoryCircle.module.css';

const STATUS_WORD: Record<StoryStatus, string> = {
  onTrack: 'on track', behind: 'not yet', missed: 'missed', quiet: 'quiet', none: 'no ticks yet', paused: 'on pause', family: 'family',
};

type StoryCircleProps = {
  name: string;
  /** Initials, or the family percentage on the family circle. */
  face: string;
  status: StoryStatus;
  photoUrl?: string;
  /** 60px by default; 52px (sm) and 36px (xs) in lists. */
  size?: 'md' | 'sm' | 'xs';
  showName?: boolean;
  /** The status in words under the name (the ring never carries meaning alone). */
  showStatus?: boolean;
  to?: string;
  /** The member's own circle: an orange ring in Dawn and Dusk. */
  me?: boolean;
};

/** A person as a story circle with a coloured ring (07 A3). The ring never carries meaning alone. */
export function StoryCircle({ name, face, status, photoUrl, size = 'md', showName = true, showStatus = status !== 'family', to, me }: StoryCircleProps) {
  const cls = [s.story, s[status], size !== 'md' ? s[size] : '', me ? s.me : ''].filter(Boolean).join(' ');
  const label = `${name}, ${STATUS_WORD[status]}`;
  // A link whose name and status are both on screen is read by those words, so what's said is what's shown.
  const spoken = Boolean(to) && showName && showStatus;
  const inner = (
    <>
      <span className={s.ring}>
        <span className={s.face}>{photoUrl ? <img src={photoUrl} alt="" /> : <span aria-hidden="true">{face}</span>}</span>
      </span>
      {showName && <span className={s.name} aria-hidden={spoken ? undefined : true}>{name}</span>}
      {spoken && <span className={s.srOnly}>, </span>}
      {showName && showStatus && <span className={s.word} aria-hidden={spoken ? undefined : true}>{STATUS_WORD[status]}</span>}
    </>
  );
  return to ? (
    <Link to={to} className={cls} aria-label={spoken ? undefined : label}>
      {inner}
    </Link>
  ) : (
    <span className={cls} role="img" aria-label={label}>
      {inner}
    </span>
  );
}
