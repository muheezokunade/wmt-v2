import { lazy, Suspense, useEffect, useState, type ComponentProps } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useInactiveSpaces } from '../lib/deactivate';
import { finishingLater, useOnboarding } from '../lib/onboarding';
import { addressSlug, lastSpaceId, spaceForAddress, useMySpaces } from '../lib/spaces';
import { retrySlowReads } from '../lib/slowReads';
import { useTodayStart } from '../lib/todayStart';
import { useProfile } from '../lib/you';
import { Waiting } from '../routes/auth/Waiting';
import { signedInHere } from '../lib/auth/storage';
import { AppShell } from './AppShell';
import { RouteFocus } from './RouteFocus';
import { clearNext } from './next';
import { SpaceContext } from './space';
import { useLookPrayers } from './useLookPrayers';
import { useOffline } from './useOffline';

// DEACTIVATE: few members ever see it, so it isn't in the first download.
// Today's size (#27, 23 Dec): what a member sees when something isn't right loads only then, not with Today.
const gate = () => import('../routes/auth/Gate');
const AccountDeletingScreen = lazy(() => gate().then((m) => ({ default: m.AccountDeleting })));
const LoadFailedScreen = lazy(() => gate().then((m) => ({ default: m.LoadFailed })));
const NotConfiguredScreen = lazy(() => gate().then((m) => ({ default: m.NotConfigured })));
const NotThisSpaceScreen = lazy(() => gate().then((m) => ({ default: m.NotThisSpace })));
const ReconnectingScreen = lazy(() => gate().then((m) => ({ default: m.Reconnecting })));
const SendToSignInScreen = lazy(() => gate().then((m) => ({ default: m.SendToSignIn })));
const AccountDeleting = () => <Suspense fallback={<Waiting />}><AccountDeletingScreen /></Suspense>;
const LoadFailed = (p: ComponentProps<typeof LoadFailedScreen>) => <Suspense fallback={<Waiting />}><LoadFailedScreen {...p} /></Suspense>;
const NotConfigured = () => <Suspense fallback={<Waiting />}><NotConfiguredScreen /></Suspense>;
const NotThisSpace = (p: ComponentProps<typeof NotThisSpaceScreen>) => <Suspense fallback={<Waiting />}><NotThisSpaceScreen {...p} /></Suspense>;
const Reconnecting = (p: ComponentProps<typeof ReconnectingScreen>) => <Suspense fallback={<Waiting />}><ReconnectingScreen {...p} /></Suspense>;
const SendToSignIn = (p: ComponentProps<typeof SendToSignInScreen>) => <Suspense fallback={<Waiting />}><SendToSignInScreen {...p} /></Suspense>;
const InactiveMembership = lazy(() => import('../routes/auth/InactiveMembership').then((m) => ({ default: m.InactiveMembership })));

// Almost nobody opening the app sees these two, so their code isn't in what every opening downloads (Today's size).
const NoSpace = lazy(() => import('../routes/auth/NoSpace').then((m) => ({ default: m.NoSpace })));
const PausedSpace = lazy(() => import('../routes/spaces/PausedSpace').then((m) => ({ default: m.PausedSpace })));

/** How long the app opens on a blank page before it says why: at once with no connection, after 4 seconds on a slow one. */
const SAY_AFTER_MS = 4000;
const SAY_OFFLINE_MS = 500;

/** M-01: with no connection the app opened on a blank page, for 8 seconds or for good. */
function Opening({ carriesOn = false }: { carriesOn?: boolean }) {
  const offline = useOffline();
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (late) return undefined;
    const timer = window.setTimeout(() => setLate(true), offline ? SAY_OFFLINE_MS : SAY_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [late, offline]);
  return late && signedInHere() ? <Reconnecting carriesOn={carriesOn} /> : <Waiting />;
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
  const inactive = useInactiveSpaces(userId, Boolean(spaces.data) && !space);
  const onboarding = useOnboarding(space?.id ?? 'none', space ? userId : null);

  useEffect(() => {
    if (space) clearNext();
  }, [space]);

  if (auth.status === 'unconfigured') return <NotConfigured />;
  if (auth.status === 'loading') return <Opening />;
  if (auth.status === 'reconnecting') return <Reconnecting />;
  if (auth.status === 'signed-out') return <SendToSignIn from={`${location.pathname}${location.search}`} />;
  // Data already loaded wins over a failed refresh: a dropped connection should not lock the app.
  if (!spaces.data) {
    return spaces.isError ? <LoadFailed onRetry={() => void retrySlowReads(queryClient).then(() => spaces.refetch())} /> : <Opening carriesOn />;
  }
  if (profile.data?.deletion_requested_at) return <AccountDeleting />;
  if (!space) {
    // DEACTIVATE: say so, rather than ask for an invite link. If this can't be read, the usual screen shows.
    if (inactive.isLoading) return <Waiting />;
    const away = inactive.data?.find((x) => !addressSlug() || x.slug === addressSlug());
    if (away && location.pathname === '/you/delete') return <main id="main"><RouteFocus /><Outlet /></main>;
    if (away) return <Suspense fallback={<Waiting />}><InactiveMembership space={away} onRefresh={() => { void spaces.refetch(); void inactive.refetch(); }} /></Suspense>;
  }
  if (!space) return addressSlug() ? <NotThisSpace elsewhere={spaces.data.length > 0} /> : <Suspense fallback={<Waiting />}><NoSpace /></Suspense>;
  // MT-05: WMT has paused this Space. Nothing in it opens, and the database refuses anything sent to it.
  // Deleting an account stays open to everyone.
  if (space.status && space.status !== 'active' && location.pathname !== '/you/delete') {
    return <Suspense fallback={<Waiting />}><PausedSpace space={space} others={spaces.data.filter((x) => x.id !== space.id)} onRefresh={() => void spaces.refetch()} /></Suspense>;
  }

  const inWelcome = location.pathname.startsWith('/welcome');
  const unfinished = onboarding.data !== undefined && !onboarding.data?.completed_at;
  if (unfinished && !inWelcome && !location.pathname.startsWith('/goals/new') && !finishingLater(space.id)) {
    return <Navigate to={`/welcome/${onboarding.data?.step ?? 1}`} replace />;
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
