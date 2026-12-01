import { Link } from 'react-router-dom';
import { BellIcon } from './icons';
import s from './Header.module.css';

type BellProps = { unread: number; to?: string };

/** Notification bell with a red unread count (07 A3, C13). Opens the inbox. */
export function Bell({ unread, to = '/notifications' }: BellProps) {
  const label = unread > 0 ? `Notifications, ${unread} new` : 'Notifications';
  return (
    <Link to={to} className={s.iconBtn} aria-label={label}>
      <BellIcon />
      {unread > 0 && (
        <span className={s.count} aria-hidden="true">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  );
}
