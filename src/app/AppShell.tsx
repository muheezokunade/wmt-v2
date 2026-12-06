import { Suspense } from 'react';
import { Outlet, ScrollRestoration, useLocation } from 'react-router-dom';
import { BottomNav } from '../components/ui';
import { AdminNav } from './AdminNav';
import s from './AppShell.module.css';

/** The member app: one column, the tab's screen, and the five-tab bottom navigation (07 Part B). */
export function AppShell() {
  // UI audit finding 7: admin screens get a desktop console from 1024px (sidebar, wide content,
  // no member tab bar); on a phone they stay in the app's column.
  const admin = /^\/(admin\/|community\/moderation)/.test(useLocation().pathname);
  return (
    <div className={`${s.shell} ${admin ? s.adminShell : ''}`}>
      {admin && <AdminNav />}
      <main className={s.main} id="main">
        <Suspense fallback={<div className={s.loading} aria-busy="true" />}>
          <Outlet />
        </Suspense>
      </main>
      <div className={s.nav}>
        <BottomNav />
      </div>
      <ScrollRestoration />
    </div>
  );
}
