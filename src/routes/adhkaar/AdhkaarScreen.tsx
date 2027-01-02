import { matchPath, Navigate, useLocation, useParams } from 'react-router-dom';
import { SubHeader } from '../../components/ui';
import { isSet, SET_NAME } from '../../lib/adhkaar';
import { useSpace } from '../../app/space';
import { useAdhkaarOpen } from '../../lib/adhkaarPeople';
import { useAuth } from '../../lib/auth';
import { savedUserId } from '../../lib/auth/storage';
import { Adhkaar, Everyday } from './Adhkaar';
import { Counter } from './Counter';
import { Say } from './Say';

const BASE = '/grow/adhkaar';

function AdhkaarScreen({ user, set, one }: { user: string; set: string | undefined; one: string | undefined }) {
  const { dua, find } = (useLocation().state as { dua?: string; find?: string } | null) ?? {};
  if (!isSet(set)) return <Navigate to={BASE} replace />;
  if (set !== 'everyday') return <Say key={set} user={user} set={set} />;
  if (one === 'counter') return <Counter user={user} base={BASE} />;
  if (one && dua) return <Say key={dua} user={user} set={set} only={dua} find={find} />;
  return <><SubHeader title={SET_NAME.everyday} backTo={BASE} /><Everyday user={user} base={BASE} /></>;
}

/** /grow/adhkaar/:set, and /grow/adhkaar/everyday/one for the du'a that was tapped, and /grow/adhkaar/everyday/counter. */
export function Component() {
  const user = useAuth().user?.id;
  const { set, one } = useParams();
  const open = useAdhkaarOpen(useSpace());
  if (open === null) return <div aria-busy="true" />;
  if (!open) return <Navigate to="/grow/quran" replace />;
  return user ? <AdhkaarScreen user={user} set={set} one={one} /> : null;
}

/**
 * The same screens while WMT itself can't open (AppGate): opened with no connection, the app can't read the member's
 * Space, but everything here is on the phone. Once WMT can be reached the ordinary screens take over at the same place.
 */
export function AdhkaarAlone() {
  const { pathname } = useLocation();
  const user = savedUserId();
  const { set, one } = matchPath('/grow/adhkaar/:set/:one?', pathname)?.params ?? {};
  if (!user) return null;
  return (
    <main id="main">
      {set ? <AdhkaarScreen user={user} set={set} one={one} /> : <><SubHeader title="Adhkaar" backTo="/today" /><Adhkaar user={user} /></>}
    </main>
  );
}
