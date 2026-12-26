import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Bell } from './Bell';
import { BuildBadge } from './BuildBadge';
import { Logo } from '../Logo';
import { GearIcon, PlusIcon } from './icons';
import { useThemed } from './sky';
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
  /** Today: the WMT logo before the title, in Dawn and Dusk only (TODAY-BACK, as before #789). */
  logo?: boolean;
  /** Community: a round link in the first slot (Saved posts). */
  link?: { label: string; to: string; icon: ReactNode };
  /** Today and You: the group's name, to switch to another. */
  groups?: ReactNode;
};

/** Header of each of the five tabs (07 A3): title, one subline, then + or gear, bell, avatar. */
export function TabHeader({ title, subline, unread, add, initials, settingsTo, link, groups, logo }: TabHeaderProps) {
  const themed = useThemed();
  return (
    <header className={s.tabHeader}>
      {logo && themed && <span className={s.logo}><Logo variant={themed === 'dusk' ? 'coloured' : 'coloured-on-light'} height={34} alt="" /></span>}
      <div>
        <div className={s.titleRow}>
          <h1 className={s.title}>{title}</h1>
          <BuildBadge />
        </div>
        {subline && <p className={s.sub}>{subline}</p>}
        {groups}
      </div>
      {/* UI audit finding 27: the same three 44px slots on every tab, so the bell never moves:
          [contextual action][bell][avatar]. P-26: with no avatar the bell sits at the edge. */}
      <div className={s.actions}>
        {add ? (
          <button type="button" className={s.iconBtn} aria-label={add.label} onClick={add.onClick}>
            <PlusIcon />
          </button>
        ) : link ? (
          <Link to={link.to} className={s.iconBtn} aria-label={link.label}>{link.icon}</Link>
        ) : settingsTo ? (
          <Link to={settingsTo} className={s.iconBtn} aria-label="Settings">
            <GearIcon />
          </Link>
        ) : (
          <span className={s.slot} aria-hidden="true" />
        )}
        <Bell unread={unread} />
        {initials && (
          <Link to="/you" className={s.avatarSlot} aria-label={initials + ' · Your profile'}>
            <span className={s.avatar}>{initials}</span>
          </Link>
        )}
      </div>
    </header>
  );
}
