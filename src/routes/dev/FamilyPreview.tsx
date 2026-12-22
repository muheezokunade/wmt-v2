import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import type { Family } from '../../lib/families';
import { sharedWithMeKey, type SharedEntry } from '../../lib/journal';
import { shareCardsKey } from '../../lib/shareCards';
import { SAMPLE_CARDS, askedForCards } from './shareCardSamples';

/**
 * /dev/family: the D-07 screens with sample data and no sign-in (canvas FamilySpace).
 * /dev/family (Family space) and /dev/family/admin (building families). Nothing talks to Supabase.
 * QA-1g: /dev/family?none, the owner with no family of her own.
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
    qc.setQueryData(['my-family', SPACE.id, USER.id], new URLSearchParams(window.location.search).has('none') ? null : FAMILY);
    // D-13: today's percentages, one quiet member, and the thread.
    qc.setQueryData(['family-space', SPACE.id, USER.id], {
      id: FAMILY.id, name: FAMILY.name, target: 80, week_pct: 74,
      members: FAMILY.members.map((m, i) => ({
        user_id: m.userId, first_name: m.firstName, me: m.userId === USER.id, buddy: false,
        pct: i === 3 ? null : [100, 80, 67, 0, 50, 100, 33, 90, 75, 60][i] ?? null, quiet_days: i === 4 ? 2 : 0,
      })),
    });
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    qc.setQueryData(['family-thread', FAMILY.id], [
      { id: 'p1', author_id: null, kind: 'prompt', body: "Monday check-in: what's the one thing you're focusing on this week?", created_at: hoursAgo(30) },
      { id: 'p2', author_id: FAMILY.members[1]?.userId ?? null, kind: 'text', body: 'Fajr on time every day this week, in shaa Allaah.', created_at: hoursAgo(28) },
      { id: 'p3', author_id: USER.id, kind: 'text', body: 'Same here. Who is up for a walk after Asr?', created_at: hoursAgo(3) },
    ]);
    qc.setQueryData(['families-admin', SPACE.id], {
      families: [FAMILY, { id: 'fam-2', name: 'Noor', members: [], pairs: [] }],
      unassigned: [{ userId: 'n1', firstName: 'Bilal', gender: 'brother' }, { userId: 'n2', firstName: null, gender: null, joinedAt: '2026-12-20T09:00:00Z' }],
    });
    // SHARED-WITH-YOU: /dev/family?shared shows the row; /dev/family/shared the page (?nothing: nothing yet).
    const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    const shared = (id: string, i: number, ago: number, extra: Partial<SharedEntry>): SharedEntry => ({
      id, user_id: `u${i}`, first_name: NAMES[i]![0], day: day(ago), mood: 4, gratitude: null, reflection: null, voice_file_id: null, prompt: null, share_with: ['family'], voice: null, ...extra,
    });
    const query = new URLSearchParams(window.location.search);
    qc.setQueryData(sharedWithMeKey(SPACE.id, USER.id), query.has('nothing') || !(window.location.pathname.endsWith('/shared') || query.has('shared')) ? [] : [
      shared('e1', 2, 1, { mood: 5, gratitude: 'Praying Fajr with my mother.', prompt: 'What small win today deserves a quiet alhamdulillah?', reflection: 'I read my portion before work, for the first time this week.' }),
      shared('e2', 1, 1, { mood: 2, prompt: 'What drained me today, and what refilled me?', share_with: ['buddy'], voice_file_id: 'f1', voice: { duration_seconds: 42 } }),
      shared('e3', 4, 3, { gratitude: 'A quiet evening.' }),
    ]);
    if (askedForCards()) qc.setQueryData(shareCardsKey(SPACE.id, USER.id), SAMPLE_CARDS); // CARD-02
    return qc;
  });
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          <div data-wmt-app-main="" style={{ maxWidth: 600, margin: '0 auto' }}>
            <Outlet />
          </div>
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
