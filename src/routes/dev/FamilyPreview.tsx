import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import type { Family } from '../../lib/families';

/**
 * /dev/family: the D-07 screens with sample data and no sign-in (canvas FamilySpace).
 * /dev/family (Family space) and /dev/family/admin (building families). Nothing talks to Supabase.
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'owner' as const };
const USER = { id: 'me', email: 'member@example.test' };
const NAMES: Array<[string, 'brother' | 'sister']> = [
  ['Abdullah', 'brother'], ['Yusuf', 'brother'], ['Halimah', 'sister'], ['Zainab', 'sister'], ['Ibrahim', 'brother'],
  ['Maryam', 'sister'], ['Tunde', 'brother'], ['Aisha', 'sister'], ['Kareem', 'brother'],
];
const FAMILY: Family = {
  id: 'fam-1',
  name: 'Ihsan',
  members: [{ userId: 'me', firstName: 'Muheez', gender: 'brother' }, ...NAMES.map(([n, g], i) => ({ userId: `u${i}`, firstName: n, gender: g }))],
  pairs: [
    { id: 'p1', a: 'me', b: 'u1', kind: 'buddy' },
    { id: 'p2', a: 'u2', b: 'u3', kind: 'buddy' },
  ],
};

export function FamilyPreview() {
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    qc.setQueryData(['my-family', SPACE.id, USER.id], FAMILY);
    qc.setQueryData(['families-admin', SPACE.id], {
      families: [FAMILY, { id: 'fam-2', name: 'Noor', members: [], pairs: [] }],
      unassigned: [{ userId: 'n1', firstName: 'Bilal', gender: 'brother' }, { userId: 'n2', firstName: null, gender: null }],
    });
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
