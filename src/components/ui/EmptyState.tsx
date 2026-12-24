import type { ReactNode } from 'react';
import s from './LoadError.module.css';

/** Line drawings, 64 px, in the current colour. */
const ART = {
  posts: 'M12 14h40a4 4 0 0 1 4 4v22a4 4 0 0 1-4 4H30L20 54V44h-8a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4zM20 25h24M20 33h15',
  saved: 'M20 10h24a3 3 0 0 1 3 3v41L32 43 17 54V13a3 3 0 0 1 3-3z',
  bell: 'M18 27a14 14 0 1 1 28 0c0 12 5 16 5 16H13s5-4 5-16M27 50a5 5 0 0 0 10 0',
  voice: 'M32 8a8 8 0 0 1 8 8v14a8 8 0 0 1-16 0V16a8 8 0 0 1 8-8zM16 30a16 16 0 0 0 32 0M32 46v10M24 56h16',
  season: 'M8 48h48M16 48a16 16 0 0 1 32 0M32 14v8M10 24l6 5M54 24l-6 5M18 56h28',
  family: 'M24 28a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM8 52c0-10 7-16 16-16s16 6 16 16M44 30a6 6 0 1 0 0-12M46 38c6 1 10 6 10 14',
  coins: 'M32 10a22 22 0 1 0 0 44 22 22 0 0 0 0-44zM32 20l3.5 8 8.5 1-6.3 5.8 1.7 8.5L32 39l-7.4 4.3 1.7-8.5L20 29l8.500-1z',
} as const;

/** N-05: the one way a screen says there's nothing on it yet: a drawing, a sentence, and the next step when there is one. */
export function EmptyState({ art, children, action }: { art: keyof typeof ART; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={s.box}>
      <svg className={s.art} width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={ART[art]} />
      </svg>
      <p className={s.text}>{children}</p>
      {action}
    </div>
  );
}
