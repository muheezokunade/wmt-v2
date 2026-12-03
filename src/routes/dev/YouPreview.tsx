import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { mySpacesKey } from '../../lib/spaces';
import { profileKey, type Profile } from '../../lib/you';

/**
 * /dev/you: the G-10 screens with sample data and no sign-in (canvas You).
 * /dev/you (You), /dev/you/settings, /dev/you/delete, /dev/you/free-days and /dev/you/missed-days. Nothing talks to Supabase.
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
    const hoursFromNow = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
    const lagos = { time_zone: 'Africa/Lagos' };
    const item = (id: string, name: string, extra: Record<string, unknown>) => ({
      id, owner_id: id, member_id: id, day: ahead(-1), kind: 'reflection_note', due_at: hoursFromNow(-2), min_seconds: 300, amount_kobo: null,
      status: 'open', note: null, submitted_at: null, bailed_at: null, confirmed_at: null, file_id: null, file: null,
      owner: { first_name: name, ...lagos }, member: { first_name: name }, pct: 52, ...extra,
    });
    qc.setQueryData(['admin-missed', SPACE.id], {
      items: [
        item('h', 'Halimah', { status: 'submitted', submitted_at: hoursFromNow(-1), file_id: 'f1', file: { duration_seconds: 312, mime: 'audio/webm' } }),
        item('z', 'Zainab', { kind: 'buddy_note', min_seconds: 120, member: { first_name: 'Halimah' } }),
        item('t', 'Tunde', { kind: 'donation', min_seconds: null, amount_kobo: 500000, due_at: hoursFromNow(6), status: 'submitted', submitted_at: hoursFromNow(-3), file_id: 'f2', file: { duration_seconds: null, mime: 'image/jpeg' } }),
        item('k', 'Kareem', { kind: 'donation', min_seconds: null, amount_kobo: 500000, status: 'bailed_out', bailed_at: hoursFromNow(-20) }),
      ],
      blocked3: [{ user_id: 'k', first_name: 'Kareem' }],
    });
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
