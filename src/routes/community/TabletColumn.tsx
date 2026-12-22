import type { ReactNode } from 'react';
import s from './CommunityHead.module.css';

/** Every Community page on a tablet: one 680px column in the middle, under a sky and above a tab bar as wide as the screen. */
export const TabletColumn = ({ children }: { children: ReactNode }) => <div className={s.column} data-tablet="">{children}</div>;
