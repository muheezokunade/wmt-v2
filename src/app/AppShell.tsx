import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Outlet, ScrollRestoration, useLocation } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { BottomNav } from '../components/ui/BottomNav';
import { ButtonLink } from '../components/ui/Button';
import { OfflineBar } from './OfflineBar';
import { quietLazy } from './quietLazy';
import { useSpace } from './space';
import { useLaptop } from './useLaptop';
import { rememberScreen } from '../lib/problems';
import s from './AppShell.module.css';

// Only for people who run a group, on admin screens: its code isn't in what every opening downloads (Today's size).
const AdminNav = lazy(() => import('./AdminNav').then((m) => ({ default: m.AdminNav })));

// COACH-BUTTON: asked for once the page is up, so it's in nobody's first download.
const CoachDock = quietLazy(() => import('../components/CoachDock').then((m) => m.CoachDock));

/** The member app: one column, the tab's screen, and the five-tab bottom navigation (07 Part B). */
export function AppShell() {
  const { pathname } = useLocation();
  const { role } = useSpace();
  // Dec-58: a problem report says which screen the member came from.
  useEffect(() => rememberScreen(pathname), [pathname]);
  // TEN-MINUTES: a voice note nobody came back for in 7 days is deleted from this phone.
  useEffect(() => { void import('../lib/keptNote').then((kept) => kept.forgetOldNotes()).catch(() => undefined); }, []);
  // UI audit finding 7: admin screens get a desktop console from 1024px (sidebar, wide content,
  // no member tab bar); on a phone they stay in the app's column.
  const adminPage = /^\/(admin(\/|$)|community\/moderation)/.test(pathname);
  // M-06 (UX audit): only for people who can use it. Anyone else gets the page's own "Only…" line and a way back.
  const admin = adminPage && (role === 'owner' || role === 'admin' || role === 'moderator');
  // Short flows with their own way out and no tab bar: the Qur'an reader (finding 10) and
  // Close your day, with its sticky button (finding 30).
  // GOAL-LOOK (#27, 20 Dec): Add and Edit goal pin their Save button to the bottom, so they have no tab bar either.
  const flow = pathname === '/grow/quran/read' || pathname === '/today/close' || /^\/goals\/(?:new|[^/]+\/edit)$/.test(pathname)
    || (import.meta.env.VITE_ADHKAAR === 'true' && /^\/grow\/adhkaar\/(?!everyday$)/.test(pathname)); // ADHKAAR: the counting button is at the bottom
  // LEFT-MENU (M-02; Muheez, 22 Dec): from 1024px the five tabs are a menu on the left, first for the keyboard too. An
  // admin page has its own menu there, never both. The menu covers nothing, so the short flows keep it and the page doesn't
  // jump sideways; only the Mushaf has the whole screen.
  const laptop = useLaptop();
  const rail = laptop && !admin && pathname !== '/grow/quran/read';
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    // Safari has no requestIdleCallback: there the wait alone does it.
    const later = window.setTimeout(() => { if (window.requestIdleCallback) window.requestIdleCallback(() => setSettled(true), { timeout: 4000 }); else setSettled(true); }, 1200);
    return () => window.clearTimeout(later);
  }, []);
  return (
    <div className={`${s.shell} ${admin ? s.adminShell : ''} ${rail ? s.laptopShell : ''}`}>
      {/* Its place in the grid is kept while it loads, so the screen beside it doesn't jump. */}
      {admin && <Suspense fallback={<div className={s.adminNav} />}><AdminNav /></Suspense>}
      {rail && (
        <header className={s.rail}>
          <Link to="/today" className={s.railLogo} aria-label="We Move Tomorrow, Today">
            <span className={s.logoLight}><Logo variant="coloured-on-light" height={48} alt="" /></span>
            <span className={s.logoDark}><Logo variant="coloured" height={48} alt="" /></span>
          </Link>
          <BottomNav rail />
          <div className={s.railOffline}><OfflineBar on="device" /></div>
        </header>
      )}
      <main className={s.main} id="main" data-wmt-app-main="" data-beside-menu={rail ? '' : undefined}>
        <Suspense fallback={<div className={s.loading} aria-busy="true" />}>
          <Outlet />
        </Suspense>
        {adminPage && !admin && <div className={s.wayBack}><ButtonLink to="/today" variant="secondary" block>Back to Today</ButtonLink></div>}
      </main>
      {!flow && !laptop && (
        <div className={s.nav}>
          <OfflineBar />
          <BottomNav />
        </div>
      )}
      {settled && <CoachDock />}
      <ScrollRestoration />
    </div>
  );
}
