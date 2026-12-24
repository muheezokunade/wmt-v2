import type { ReactNode } from 'react';
import s from './GroupSwitch.module.css';

/** SPACES-EXIT: what leaving a group did, with a tick, where they'll see it once the sheet has closed. */
export const LeftNote = ({ children }: { children: ReactNode }) => (
  <p className={s.left} role="status">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
    <span>{children}</span>
  </p>
);
