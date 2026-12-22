import { NavLink } from 'react-router-dom';
import { useOwnerSettingsOpen } from '../lib/ownerSettings';
import { runsWmt, usePlatformConsoleOpen } from '../lib/platform';
import { useShopFlag } from '../lib/shop';
import { WMT_SLUG } from '../lib/seasonSignups';
import { useSpace } from './space';
import s from './AppShell.module.css';

const LINKS = [
  { to: '/admin/members', label: 'Members' },
  { to: '/admin/payments', label: 'Payments' },
  { to: '/admin/families', label: 'Families' },
  { to: '/admin/free-days', label: 'Free days' },
  { to: '/admin/missed-days', label: 'Missed days' },
  { to: '/admin/extensions', label: 'Extensions' },
  { to: '/admin/slept-off', label: 'Slept-off days' },
  { to: '/admin/problems', label: 'Problems' },
];

/** UI audit 6 Dec, finding 7: the admin console's own sidebar from 1024px (hidden on phones). */
export function AdminNav() {
  const space = useSpace();
  const moderator = space.role === 'moderator';
  const settings = useOwnerSettingsOpen(space.id, space.role === 'owner').data === true;
  const platform = usePlatformConsoleOpen(space).data === true;
  // G-05: the coin shop's page is listed only once the shop is open.
  const shop = useShopFlag(space.id, !moderator).data === true;
  const links = shop ? [...LINKS, { to: '/admin/shop', label: 'Coin shop' }] : LINKS;
  return (
    <nav className={s.adminNav} aria-label="Admin">
      <p className={s.adminTitle}>Admin</p>
      {!moderator && links.map((l) => (
        <NavLink key={l.to} to={l.to} className={s.adminLink}>
          {l.label}
        </NavLink>
      ))}
      {!moderator && space.slug === WMT_SLUG && <NavLink to="/admin/signed-up" className={s.adminLink}>Who signed up</NavLink>}
      {runsWmt(space) && <NavLink to="/admin/sign-ups" className={s.adminLink}>Sign-ups</NavLink>}
      {settings && <NavLink to="/admin/space" className={s.adminLink}>Group settings</NavLink>}
      {platform && <NavLink to="/admin/platform" className={s.adminLink}>All groups</NavLink>}
      <NavLink to="/community/moderation" className={s.adminLink}>Moderation queue</NavLink>
      <NavLink to="/you" end className={`${s.adminLink} ${s.adminBack}`}>Back to the app</NavLink>
    </nav>
  );
}
