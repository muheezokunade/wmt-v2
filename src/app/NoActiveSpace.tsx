import { Outlet, useLocation } from 'react-router-dom';
import { useInactiveSpaces } from '../lib/deactivate';
import { addressSlug } from '../lib/spaces';
import { Waiting } from '../routes/auth/Waiting';
import { RouteFocus } from './RouteFocus';
import { NoLine, quietLazy } from './quietLazy';

const InactiveMembership = quietLazy(() => import('../routes/auth/InactiveMembership').then((m) => m.InactiveMembership), NoLine);
const NotThisSpaceScreen = quietLazy(() => import('../routes/auth/Gate').then((m) => m.NotThisSpace), NoLine);
const NoSpace = quietLazy(() => import('../routes/auth/NoSpace').then((m) => m.NoSpace), NoLine);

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
  if (away) return <InactiveMembership space={away} onRefresh={() => { onRefresh(); void inactive.refetch(); }} />;
  return addressSlug() ? <NotThisSpaceScreen elsewhere={elsewhere} /> : <NoSpace />;
}

