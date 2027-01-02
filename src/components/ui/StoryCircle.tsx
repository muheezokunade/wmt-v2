import { Link } from 'react-router-dom';
import { STORY_WORD, type StoryStatus } from './storyStatus';
import s from './StoryCircle.module.css';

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
  /** Today: their % today, in place of the status word. */
  word?: string;
  /** SAYS-OTHERWISE 8: from the prayers' start date "reached 80%" in place of "on track" (a prayer may still be open). */
  onTrackWord?: string;
  /** FAMILY-FIRST-TICK: from the prayers' start date "no actions ticked yet" in place of "no ticks yet" (a prayer may be ticked). */
  noneWord?: string;
};

/** A person as a story circle with a coloured ring (07 A3). The ring never carries meaning alone. */
export function StoryCircle({ name, face, status, photoUrl, size = 'md', showName = true, showStatus = status !== 'family', to, me, word, onTrackWord, noneWord }: StoryCircleProps) {
  const cls = [s.story, s[status], size !== 'md' ? s[size] : '', me ? s.me : ''].filter(Boolean).join(' ');
  const statusWord = status === 'onTrack' && onTrackWord ? onTrackWord : status === 'none' && noneWord ? noneWord : STORY_WORD[status];
  const label = [name, status === 'none' && word ? null : statusWord, word].filter(Boolean).join(', ');
  // A link whose name and status are both on screen is read by those words, so what's said is what's shown. With a word of
  // its own (Today's %), only the ring's colour shows the status, so the label says both.
  const spoken = Boolean(to) && showName && showStatus && !word;
  const inner = (
    <>
      <span className={s.ring}>
        <span className={s.face}>{photoUrl ? <img src={photoUrl} alt="" /> : <span aria-hidden="true">{face}</span>}</span>
      </span>
      {showName && <span className={s.name} aria-hidden={spoken ? undefined : true}>{name}</span>}
      {spoken && <span className={s.srOnly}>, </span>}
      {showName && showStatus && <span className={word === undefined && statusWord !== STORY_WORD[status] ? `${s.word} ${s.wraps}` : s.word} aria-hidden={spoken ? undefined : true}>{word ?? statusWord}</span>}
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
