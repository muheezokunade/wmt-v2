import { Link } from 'react-router-dom';
import s from './WrapCard.module.css';

/** YEAR-WRAP (Muheez, 31 Dec): the way into the year's Wrap, on Today from 31 December to 10 January. */
export function WrapCard({ year }: { year: number }) {
  return (
    <Link to={`/goals/wrapped/${year}`} className={s.card}>
      <span>
        <span className={s.title}>Your {year} Wrap is ready</span>
        <span className={s.sub}>Look back at your year in WMT</span>
      </span>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 6l6 6-6 6" />
      </svg>
    </Link>
  );
}
