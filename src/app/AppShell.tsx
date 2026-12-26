import { lazy, Suspense, useEffect } from 'react';
import { Link, Outlet, ScrollRestoration, useLocation } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { BottomNav, ButtonLink } from '../components/ui';
import { OfflineBar } from './OfflineBar';
import { useSpace } from './space';
import { useLaptop } from './useLaptop';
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
  const flow = pathname === '/grow/quran/read' || pathname === '/today/close' || /^\/goals\/(?:new|[^/]+\/edit)$/.test(pathname);
  // LEFT-MENU (M-02; Muheez, 22 Dec): from 1024px the five tabs are a menu on the left, first for the keyboard too. An
  // admin page has its own menu there, never both. The menu covers nothing, so the short flows keep it and the page doesn't
  // jump sideways; only the Mushaf has the whole screen.
  const laptop = useLaptop();
  const rail = laptop && !admin && pathname !== '/grow/quran/read';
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
          {/* OFFLINE: on a laptop the phone's line sits at the foot of the menu too (it says what waits, and See why). */}
          <div className={s.railOffline}>{offlineOn ? <Suspense><PhoneLine /></Suspense> : <OfflineBar on="device" />}</div>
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
          <Suspense><PhoneLine /></Suspense>
          <BottomNav />
        </div>
      )}
      <ScrollRestoration />
    </div>
  );
}
