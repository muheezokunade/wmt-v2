import { lazy, Suspense, useEffect } from 'react';
import { Outlet, ScrollRestoration, useLocation } from 'react-router-dom';
import { BottomNav, ButtonLink } from '../components/ui';
import { OfflineBar } from './OfflineBar';
import { useSpace } from './space';
import { offlineOn } from '../lib/offline';
import { rememberScreen } from '../lib/problems';
import s from './AppShell.module.css';

/** OFFLINE-3: one bar, never two. With the switch on, this one says what waits as well. */
const PhoneLine = offlineOn ? lazy(() => import('../routes/offline/PhoneLine').then((m) => ({ default: m.PhoneLine }))) : OfflineBar;
// Only for people who run a group, on admin screens: its code isn't in what every opening downloads (Today's size).
const AdminNav = lazy(() => import('./AdminNav').then((m) => ({ default: m.AdminNav })));

/** The member app: one column, the tab's screen, and the five-tab bottom navigation (07 Part B). */
export function AppShell() {
  const { pathname } = useLocation();
  const { role } = useSpace();
  // Dec-58: a problem report says which screen the member came from.
  useEffect(() => rememberScreen(pathname), [pathname]);
  // UI audit finding 7: admin screens get a desktop console from 1024px (sidebar, wide content,
  // no member tab bar); on a phone they stay in the app's column.
  const adminPage = /^\/(admin(\/|$)|community\/moderation)/.test(pathname);
  // M-06 (UX audit): only for people who can use it. Anyone else gets the page's own "Only…" line and a way back.
  const admin = adminPage && (role === 'owner' || role === 'admin' || role === 'moderator');
  // Short flows with their own way out and no tab bar: the Qur'an reader (finding 10) and
  // Close your day, with its sticky button (finding 30).
  // GOAL-LOOK (#27, 20 Dec): Add and Edit goal pin their Save button to the bottom, so they have no tab bar either.
  const flow = pathname === '/grow/quran/read' || pathname === '/today/close' || /^\/goals\/(?:new|[^/]+\/edit)$/.test(pathname);
  return (
    <div className={`${s.shell} ${admin ? s.adminShell : ''}`}>
      {/* Its place in the grid is kept while it loads, so the screen beside it doesn't jump. */}
      {admin && <Suspense fallback={<div className={s.adminNav} />}><AdminNav /></Suspense>}
      <main className={s.main} id="main" data-wmt-app-main="">
        <Suspense fallback={<div className={s.loading} aria-busy="true" />}>
          <Outlet />
        </Suspense>
        {adminPage && !admin && <div className={s.wayBack}><ButtonLink to="/today" variant="secondary" block>Back to Today</ButtonLink></div>}
      </main>
      {!flow && (
        <div className={s.nav}>
          <Suspense><PhoneLine /></Suspense>
          <BottomNav />
        </div>
      )}
      <ScrollRestoration />
    </div>
  );
}
