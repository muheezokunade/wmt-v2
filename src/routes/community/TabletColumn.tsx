import type { ReactNode } from 'react';
import s from './CommunityHead.module.css';

/** Every Community page on a tablet: one 680px column in the middle, under a sky and above a tab bar as wide as the screen. */
export const TabletColumn = ({ children, laptop }: { children: ReactNode;
  /** The four tabs are laid out for a laptop too; a post, New post and the rest keep the phone's column there. */
  laptop?: boolean }) => <div className={s.column} data-tablet="" data-laptop={laptop ? '' : undefined}>{children}</div>;
