import { NavLink } from 'react-router-dom';
import { TABS } from './constants';
import s from './BottomNav.module.css';

/** Five text-only tabs on every member screen except full-screen flows (07 A3). LEFT-MENU: one under the other on a laptop.
 * data-tab-bar marks the bar at the bottom only, for what sits right above it. */
export function BottomNav({ rail = false }: { rail?: boolean }) {
  return (
    <nav className={rail ? s.rail : s.nav} aria-label="Main" data-tab-bar={rail ? undefined : ''}>
      {TABS.map((t) => (
        <NavLink key={t.to} to={t.to} className={rail ? s.railItem : s.item}>
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
