import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { lastSpaceId, pickSpace, useMySpaces } from '../lib/spaces';
import { useProfile } from '../lib/you';
import { AccountDeleting, LoadFailed, NoSpace, NotConfigured, SendToSignIn, Waiting } from '../routes/auth/Gate';
import { AppShell } from './AppShell';
import { clearNext } from './next';
import { SpaceContext } from './space';

/**
 * The five tabs are for signed-in members of a Space. Signed out: sign in, then come back here.
 * Signed in without a Space: ask for an invite link. Otherwise: the app, in the last-used Space.
 */
export function AppGate() {
  const auth = useAuth();
  const location = useLocation();
  const spaces = useMySpaces(auth.user?.id ?? null);
  const profile = useProfile(auth.user?.id ?? null);
  const space = spaces.data ? pickSpace(spaces.data, lastSpaceId()) : null;

  useEffect(() => {
    if (space) clearNext();
  }, [space]);

  if (auth.status === 'unconfigured') return <NotConfigured />;
  if (auth.status === 'loading') return <Waiting />;
  if (auth.status === 'signed-out') return <SendToSignIn from={`${location.pathname}${location.search}`} />;
  // Data already loaded wins over a failed refresh: a dropped connection should not lock the app.
  if (!spaces.data) {
    return spaces.isError ? <LoadFailed onRetry={() => void spaces.refetch()} /> : <Waiting />;
  }
  if (profile.data?.deletion_requested_at) return <AccountDeleting />;
  if (!space) return <NoSpace />;

  return (
    <SpaceContext.Provider value={space}>
      <AppShell />
    </SpaceContext.Provider>
  );
}
