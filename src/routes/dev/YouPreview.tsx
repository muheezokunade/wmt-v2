import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { mySpacesKey } from '../../lib/spaces';
import { profileKey, type Profile } from '../../lib/you';

/**
 * /dev/you: the G-10 screens with sample data and no sign-in (canvas You).
 * /dev/you (You), /dev/you/settings, /dev/you/delete and /dev/you/free-days. Nothing talks to Supabase.
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'owner' as const };
const USER = { id: 'me', email: 'member@example.test' };
const PROFILE: Profile = {
  id: 'me',
  first_name: 'Muheez',
  gender: 'brother',
  time_zone: 'Africa/Lagos',
  family_visibility_at: '2026-11-20T09:00:00Z',
  deletion_requested_at: null,
  created_at: '2026-03-02T09:00:00Z',
};

export function YouPreview() {
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    qc.setQueryData(profileKey(USER.id), PROFILE);
    qc.setQueryData(['my-family', SPACE.id, USER.id], { id: 'fam-1', name: 'Ihsan', members: [], pairs: [] });
    const ahead = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
    qc.setQueryData(['free-days', SPACE.id], [
      { day: ahead(-20), reason: 'Independence Day', created_at: '' },
      { day: ahead(12), reason: 'Eid al-Fitr', created_at: '' },
      { day: ahead(13), reason: 'Eid al-Fitr (second day)', created_at: '' },
    ]);
    qc.setQueryData(mySpacesKey(USER.id), [SPACE, { id: 'dev-2', slug: 'ramadan', name: 'Ramadan Circle', role: 'member' }]);
    return qc;
  });
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          <div style={{ maxWidth: 600, margin: '0 auto' }}>
            <Outlet />
          </div>
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
