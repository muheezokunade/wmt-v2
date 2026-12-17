import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { certificatesKey, type Certificate } from '../../lib/certificates';
import { myDayKey, type MyDay } from '../../lib/today';
import { profileKey } from '../../lib/you';
import { Case, One } from '../medals/Medals';

/** /dev/medals and /dev/medals/:id (G-18): made-up medals, whatever VITE_MEDALS says. ?none: nothing earned yet. */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' as const };
const USER = { id: 'me', email: 'member@example.test' };

export function Component() {
  const { id } = useParams();
  const [client] = useState(() => {
    const none = new URLSearchParams(window.location.search).has('none');
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    const of = (n: number, kind: Certificate['kind'], title: string, detail: string | null): Certificate =>
      ({ id: `sample-${n}`, kind, title, detail, code: `WMT-DEV${n}-2${n}`, issued_at: `2026-${String(11 - n).padStart(2, '0')}-12T09:00:00Z`, revoked_at: null });
    qc.setQueryData(certificatesKey(USER.id), none ? [] : [
      of(2, 'belt', 'Green belt', '4,000 XP'), of(3, 'streak', '100 days in a row', null), of(4, 'season', 'Sample season', 'Finished with the Ihsan family'), of(5, 'quran', 'Sample juz', 'Memorised and checked'),
      of(6, 'course', 'Sample course', null), of(7, 'service', 'Sample service', null), of(8, 'streak', '30 days in a row', null), of(9, 'belt', 'Yellow belt', '1,000 XP'),
    ]);
    qc.setQueryData(profileKey(USER.id), { id: USER.id, first_name: 'Halimah', gender: 'sister', time_zone: 'Africa/Lagos', created_at: '2026-01-01T09:00:00Z' });
    qc.setQueryData(myDayKey(SPACE.id, USER.id), { stats: { coins: 0, xp: none ? 640 : 5200, streak: none ? 12 : 130, best_streak: 130 } } as unknown as MyDay);
    return qc;
  });
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          <main style={{ maxWidth: 600, margin: '0 auto' }}>{id ? <One base="/dev/medals" /> : <Case base="/dev/medals" backTo="/dev/medals" />}</main>
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
