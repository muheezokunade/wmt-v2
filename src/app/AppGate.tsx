import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { finishedJustNow, finishingLater, useOnboarding } from '../lib/onboardingState';
import { addressSlug, lastSpaceId, spaceForAddress, useMySpaces } from '../lib/spaces';
import { retrySlowReads } from '../lib/slowReads';
import { useTodayStart } from '../lib/todayStart';
import { useProfile } from '../lib/you';
import { Waiting } from '../routes/auth/Waiting';
import { signedInHere } from '../lib/auth/storage';
import { adhkaarOnThisPhone } from '../lib/adhkaarOpen';
import { AppShell } from './AppShell';
import { RouteFocus } from './RouteFocus';
import { clearNext } from './next';
import { SpaceContext } from './space';
import { useLookPrayers } from './useLookPrayers';
import { useOffline } from './useOffline';
import { NoLine, quietLazy } from './quietLazy';

// DEACTIVATE: few members ever see it, so it isn't in the first download.
// Today's size (#27, 23 Dec): what a member sees when something isn't right loads only then, not with Today.
// A file that can't come (a first visit on a weak line, before the app is saved on the phone) never shows the error
// page (quietLazy): this screen, from the first download, says what Reconnecting says, and the file is asked for
// again when the line is back.
const gate = () => import('../routes/auth/Gate');
const AccountDeleting = quietLazy(() => gate().then((m) => m.AccountDeleting), NoLine);
const LoadFailed = quietLazy(() => gate().then((m) => m.LoadFailed), NoLine);
const NotConfigured = quietLazy(() => gate().then((m) => m.NotConfigured), NoLine);
const Reconnecting = quietLazy(() => gate().then((m) => m.Reconnecting), NoLine);
const SendToSignIn = quietLazy(() => gate().then((m) => m.SendToSignIn), NoLine);
const NoActiveSpace = quietLazy(() => import('./NoActiveSpace').then((m) => m.NoActiveSpace), NoLine);

// Almost nobody opening the app sees these two, so their code isn't in what every opening downloads (Today's size).
const PausedSpace = quietLazy(() => import('../routes/spaces/PausedSpace').then((m) => m.PausedSpace), NoLine);

// ADHKAAR: everything it needs is on the phone, so it opens even while WMT can't, in place of what says so.
const Alone = import.meta.env.VITE_ADHKAAR === 'true' ? quietLazy(() => import('../routes/adhkaar/AdhkaarScreen').then((m) => m.AdhkaarAlone), NoLine) : null;
const cantOpen = (path: string, says: ReactNode) => (Alone && /^\/grow\/adhkaar(\/|$)/.test(path) && signedInHere() && adhkaarOnThisPhone() ? <Alone /> : says);

/** How long the app opens on a blank page before it says why: at once with no connection, after 4 seconds on a slow one. */
const SAY_AFTER_MS = 4000;
const SAY_OFFLINE_MS = 500;

/** M-01: with no connection the app opened on a blank page, for 8 seconds or for good. */
function Opening({ carriesOn = false }: { carriesOn?: boolean }) {
  const offline = useOffline();
  const [late, setLate] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    if (late) return undefined;
    const timer = window.setTimeout(() => setLate(true), offline ? SAY_OFFLINE_MS : SAY_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [late, offline]);
  return late && signedInHere() ? cantOpen(pathname, <Reconnecting carriesOn={carriesOn} />) : <Waiting />;
}

/**
 * The five tabs are for signed-in members of a Space. Signed out: sign in, then come back here.
 * Signed in without a Space: ask for an invite link. Otherwise: the app, in the last-used Space.
 * A member who hasn't finished the first 10 days (D-11) is taken to their step, unless they chose
 * "Save and finish later" today; the welcome steps show without the tabs.
 */
export function AppGate() {
  const auth = useAuth();
  const location = useLocation();
  const queryClient = useQueryClient();
  // TODAY-FAST: opened on Today, one read brings all of this. Ask for it separately only once that has answered.
  const started = useTodayStart(auth.user?.id ?? null);
  const userId = started ? (auth.user?.id ?? null) : null;
  const spaces = useMySpaces(userId);
  const profile = useProfile(userId);
  useLookPrayers(profile.data);
  const space = spaces.data ? spaceForAddress(spaces.data, addressSlug(), lastSpaceId()) : null;
  const onboarding = useOnboarding(space?.id ?? 'none', space ? userId : null);

  useEffect(() => {
    if (space) clearNext();
  }, [space]);

  if (auth.status === 'unconfigured') return <NotConfigured />;
  if (auth.status === 'loading') return <Opening />;
  if (auth.status === 'reconnecting') return cantOpen(location.pathname, <Reconnecting />);
  if (auth.status === 'signed-out') return <SendToSignIn from={`${location.pathname}${location.search}`} />;
  // Data already loaded wins over a failed refresh: a dropped connection should not lock the app.
  if (!spaces.data) {
    return spaces.isError ? cantOpen(location.pathname, <LoadFailed onRetry={() => void retrySlowReads(queryClient).then(() => spaces.refetch())} />) : <Opening carriesOn />;
  }
  if (profile.data?.deletion_requested_at) return <AccountDeleting />;
  if (!space) return <NoActiveSpace userId={userId} elsewhere={spaces.data.length > 0} onRefresh={() => void spaces.refetch()} />;
  // MT-05: WMT has paused this Space. Nothing in it opens, and the database refuses anything sent to it.
  // Deleting an account stays open to everyone.
  if (space.status && space.status !== 'active' && location.pathname !== '/you/delete') {
    return <Suspense fallback={<Waiting />}><PausedSpace space={space} others={spaces.data.filter((x) => x.id !== space.id)} onRefresh={() => void spaces.refetch()} /></Suspense>;
  }

  const inWelcome = location.pathname.startsWith('/welcome');
  const unfinished = onboarding.data !== undefined && !onboarding.data?.completed_at && !finishedJustNow(space.id, userId);
  if (unfinished && !inWelcome && !location.pathname.startsWith('/goals/new') && !finishingLater(space.id)) {
    // JOIN-BLANK (#830 28 Dec): keyed to the address, so a navigation that lands meanwhile (NoSpace's own to /today, just
    // after joining) can't leave it mounted, spent and showing nothing: each new location sends her on again.
    return <Navigate key={location.key} to={`/welcome/${onboarding.data?.step ?? 1}`} replace />;
  }
  if (inWelcome) {
    return (
      <SpaceContext.Provider value={space}>
        <RouteFocus />
        <Outlet />
      </SpaceContext.Provider>
    );
  }

  return (
    <SpaceContext.Provider value={space}>
      <RouteFocus />
      <AppShell />
    </SpaceContext.Provider>
  );
}
