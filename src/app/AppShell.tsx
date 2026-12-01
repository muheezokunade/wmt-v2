import { Suspense } from 'react';
import { Outlet, ScrollRestoration } from 'react-router-dom';
import { BottomNav } from '../components/ui';
import s from './AppShell.module.css';

/** The member app: one column, the tab's screen, and the five-tab bottom navigation (07 Part B). */
export function AppShell() {
  return (
    <div className={s.shell}>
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
