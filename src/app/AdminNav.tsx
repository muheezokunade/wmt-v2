import { NavLink } from 'react-router-dom';
import { adminGroupsFor } from '../lib/adminPages';
import { useAdminWho } from './adminWho';
import s from './AppShell.module.css';

/**
 * UI audit 6 Dec, finding 7: the admin console's own menu from 1024px (hidden on phones).
 * UX-ADMIN (M-60): every admin page, grouped, with the page you're on highlighted. `href` lets a sample-data
 * preview point the same menu at its own pages.
 */
export function AdminNav({ href = (to: string) => to }: { href?: (to: string) => string }) {
  const who = useAdminWho();
  const groups = adminGroupsFor(who);
  return (
    <nav className={s.adminNav} aria-label="Admin">
      {who.admin ? (
        <NavLink to={href('/admin')} end className={`${s.adminLink} ${s.adminHome}`}>Admin home</NavLink>
      ) : (
        <p className={s.adminTitle}>Admin</p>
      )}
      {groups.map((g) => (
        <div key={g.title} className={s.adminGroup} role="group" aria-labelledby={`admin-nav-${g.title}`}>
          <p className={s.adminTitle} id={`admin-nav-${g.title}`}>{g.title}</p>
          {g.pages.map((p) => (
            <NavLink key={p.to} to={href(p.to)} className={s.adminLink}>{p.label}</NavLink>
          ))}
        </div>
      ))}
      <NavLink to={href('/you')} end className={`${s.adminLink} ${s.adminBack}`}>Back to the app</NavLink>
    </nav>
  );
}
