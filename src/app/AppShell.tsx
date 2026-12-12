import { Suspense } from 'react';
import { Outlet, ScrollRestoration, useLocation } from 'react-router-dom';
import { BottomNav } from '../components/ui';
import s from './AppShell.module.css';

/** The member app: one column, the tab's screen, and the five-tab bottom navigation (07 Part B). */
export function AppShell() {
  // UI audit finding 10: the Qur'an reader is a quiet room, with no tab bar while reading.
  const flow = useLocation().pathname === '/grow/quran/read';
  return (
    <div className={s.shell}>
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
