import { Link } from 'react-router-dom';
import { ChevronIcon } from '../../components/ui/icons';
import s from './Leaderboard.module.css';

/** The way into the leaderboard, on Community's feed. */
export const LeaderboardLine = ({ to }: { to: string }) => (
  <Link className={s.open} to={to}>
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20V13h5v7M9.500 20V6h5v14M15 20v-9h5v9M3 20h18" /></svg>
    <span><strong>Leaderboard</strong> <small>See how everyone’s day is going</small></span>
    <ChevronIcon />
  </Link>
);
