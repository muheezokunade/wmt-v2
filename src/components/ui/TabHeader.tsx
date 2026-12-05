import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Bell } from './Bell';
import { GearIcon, PlusIcon } from './icons';
import s from './Header.module.css';

type TabHeaderProps = {
  title: string;
  subline?: ReactNode;
  unread: number;
  /** Shows the + button (Goals, Community). */
  add?: { label: string; onClick: () => void };
  /** The member's initials for the avatar; You shows a settings gear instead. */
  initials?: string;
  settingsTo?: string;
};

/** Header of each of the five tabs (07 A3): title, one subline, +, bell, avatar or gear. */
export function TabHeader({ title, subline, unread, add, initials, settingsTo }: TabHeaderProps) {
  return (
    <header className={s.tabHeader}>
      <div>
        <h1 className={s.title}>{title}</h1>
        {subline && <p className={s.sub}>{subline}</p>}
      </div>
      <div className={s.actions}>
        {add && (
          <button type="button" className={s.iconBtn} aria-label={add.label} onClick={add.onClick}>
            <PlusIcon />
          </button>
        )}
        <Bell unread={unread} />
        {settingsTo ? (
          <Link to={settingsTo} className={s.iconBtn} aria-label="Settings">
            <GearIcon />
          </Link>
        ) : (
          initials && (
            <Link to="/you" className={s.avatar} aria-label={initials + ' · Your profile'}>
              {initials}
            </Link>
          )
        )}
      </div>
    </header>
  );
}
