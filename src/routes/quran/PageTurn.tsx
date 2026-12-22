import s from './PageTurn.module.css';

const arrow = (d: string) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

/**
 * N-70: the one way to turn a page of the Mushaf, in the reader and in Memorise. A Mushaf turns forward to the
 * left (UI audit finding 9), so Next is on the left and Previous on the right.
 */
export function PageTurn({ page, label, onNext, onPrevious }: {
  page: number;
  label: string;
  /** null when there's no page that way. */
  onNext: (() => void) | null;
  onPrevious: (() => void) | null;
}) {
  return <nav className={s.pages} aria-label={label}>
    <button type="button" className={s.turn} aria-label="Next page" disabled={!onNext} onClick={() => onNext?.()}>
      {arrow('M15 18l-6-6 6-6')}Next
    </button>
    <span className={s.pageOf}>Page {page} of 604</span>
    <button type="button" className={s.turn} aria-label="Previous page" disabled={!onPrevious} onClick={() => onPrevious?.()}>
      Previous{arrow('M9 18l6-6-6-6')}
    </button>
  </nav>;
}
