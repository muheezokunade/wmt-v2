import { lazy, Suspense } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useInactiveSpaces } from '../lib/deactivate';
import { addressSlug } from '../lib/spaces';
import { Waiting } from '../routes/auth/Waiting';
import { RouteFocus } from './RouteFocus';

const InactiveMembership = lazy(() => import('../routes/auth/InactiveMembership').then((m) => ({ default: m.InactiveMembership })));
const NotThisSpaceScreen = lazy(() => import('../routes/auth/Gate').then((m) => ({ default: m.NotThisSpace })));
const NoSpace = lazy(() => import('../routes/auth/NoSpace').then((m) => ({ default: m.NoSpace })));

/**
 * Signed in, but no group open here. Its own file, loaded only then (Today's size, #27, 23 Dec): a member in a
 * group never needs it. DEACTIVATE: someone made inactive is told so, rather than asked for an invite link. If that
 * can't be read, the usual screen shows.
 */
export function NoActiveSpace({ userId, elsewhere, onRefresh }: { userId: string | null; elsewhere: boolean; onRefresh: () => void }) {
  const location = useLocation();
  const inactive = useInactiveSpaces(userId, true);
  if (inactive.isLoading) return <Waiting />;
  const away = inactive.data?.find((x) => !addressSlug() || x.slug === addressSlug());
  if (away && location.pathname === '/you/delete') return <main id="main"><RouteFocus /><Outlet /></main>;
  if (away) return <Suspense fallback={<Waiting />}><InactiveMembership space={away} onRefresh={() => { onRefresh(); void inactive.refetch(); }} /></Suspense>;
  return (
    <Suspense fallback={<Waiting />}>
      {addressSlug() ? <NotThisSpaceScreen elsewhere={elsewhere} /> : <NoSpace />}
    </Suspense>
  );
}

