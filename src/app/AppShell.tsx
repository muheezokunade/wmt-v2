import { Suspense } from 'react';
import { Outlet, ScrollRestoration, useLocation } from 'react-router-dom';
import { BottomNav } from '../components/ui';
import { AdminNav } from './AdminNav';
import s from './AppShell.module.css';

/** The member app: one column, the tab's screen, and the five-tab bottom navigation (07 Part B). */
export function AppShell() {
  // UI audit finding 7: admin screens get a desktop console from 1024px (sidebar, wide content,
  // no member tab bar); on a phone they stay in the app's column.
  const { pathname } = useLocation();
  const admin = /^\/(admin\/|community\/moderation)/.test(pathname);
  // Close your day is a short nightly flow with its own sticky button (finding 30): no tab bar.
  const flow = pathname === '/today/close';
  return (
    <div className={`${s.shell} ${admin ? s.adminShell : ''}`}>
      {admin && <AdminNav />}
      <main className={s.main} id="main">
        <Suspense fallback={<div className={s.loading} aria-busy="true" />}>
          <Outlet />
        </Suspense>
      </main>
      {!flow && (
        <div className={s.nav}>
          <BottomNav />
        </div>
      )}
      <ScrollRestoration />
    </div>
  );
}
