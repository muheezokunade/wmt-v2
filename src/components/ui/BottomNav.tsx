import { NavLink } from 'react-router-dom';
import { TABS } from './constants';
import s from './BottomNav.module.css';

/** Five text-only tabs on every member screen except full-screen flows (07 A3). */
export function BottomNav() {
  return (
    <nav className={s.nav} aria-label="Main">
      {TABS.map((t) => (
        <NavLink key={t.to} to={t.to} className={s.item}>
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
