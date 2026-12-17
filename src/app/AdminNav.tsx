import { NavLink } from 'react-router-dom';
import { useOwnerSettingsOpen } from '../lib/ownerSettings';
import { usePlatformConsoleOpen } from '../lib/platform';
import { useSpace } from './space';
import s from './AppShell.module.css';

const LINKS = [
  { to: '/admin/members', label: 'Members' },
  { to: '/admin/payments', label: 'Payments' },
  { to: '/admin/families', label: 'Families' },
  { to: '/admin/free-days', label: 'Free days' },
  { to: '/admin/missed-days', label: 'Missed days' },
  { to: '/admin/extensions', label: 'Extensions' },
  { to: '/admin/slept-off', label: 'I slept off' },
  { to: '/admin/problems', label: 'Problems' },
];

/** UI audit 6 Dec, finding 7: the admin console's own sidebar from 1024px (hidden on phones). */
export function AdminNav() {
  const space = useSpace();
  const moderator = space.role === 'moderator';
  const settings = useOwnerSettingsOpen(space.id, space.role === 'owner').data === true;
  const platform = usePlatformConsoleOpen(space).data === true;
  return (
    <nav className={s.adminNav} aria-label="Admin">
      <p className={s.adminTitle}>Admin</p>
      {!moderator && LINKS.map((l) => (
        <NavLink key={l.to} to={l.to} className={s.adminLink}>
          {l.label}
        </NavLink>
      ))}
      {settings && <NavLink to="/admin/space" className={s.adminLink}>Space settings</NavLink>}
      {platform && <NavLink to="/admin/platform" className={s.adminLink}>All Spaces</NavLink>}
      <NavLink to="/community/moderation" className={s.adminLink}>Moderation queue</NavLink>
      <NavLink to="/you" end className={`${s.adminLink} ${s.adminBack}`}>Back to the app</NavLink>
    </nav>
  );
}
