import { Link } from 'react-router-dom';
import { ChevronIcon } from '../../components/ui/icons';
import s from './Feed.module.css';

/** The newest announcement, one line above the posts. It opens them all, newest first. */
export function PinnedPost({ body, to }: { body: string; to: string }) {
  return (
    <Link className={s.pinned} to={to}>
      <span className={s.pinnedIcon} aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10v4h3l7 4V6l-7 4H4zM17.5 9.5a3.500 3.500 0 0 1 0 5" /></svg>
      </span>
      <span className={s.pinnedText}><b>Announcement</b><span>{body.split('\n').find((line) => line.trim()) ?? body}</span></span>
      <ChevronIcon />
    </Link>
  );
}
