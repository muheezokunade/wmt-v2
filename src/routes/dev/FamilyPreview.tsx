import { prayersApartKey } from '../../lib/prayersApartDay';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet } from 'react-router-dom';
import { BottomNav } from '../../components/ui';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import type { Family } from '../../lib/families';
import { todayIn } from '../../lib/prayerLocation';
import { myBuddyKey, type MyBuddy } from '../../lib/myBuddy';
import { adminMembersKey, type AdminMember } from '../../lib/adminMembers';
import { shareCardsKey } from '../../lib/shareCards';
import { DevAdminFrame } from './DevAdminFrame';
import { SAMPLE_CARDS, askedForCards } from './shareCardSamples';

/**
 * /dev/family: the D-07 screens with sample data and no sign-in (canvas FamilySpace).
 * /dev/family (Family space) and /dev/family/admin (building families). Nothing talks to Supabase.
 * /dev/family?dayfailed: the family's day couldn't be loaded.
 * N-110: /dev/family/admin?shell is the laptop admin frame; ?three has a third family.
 * QA-1g: /dev/family?none, the owner with no family of her own.
 * SOLO: ?solo, a solo member with a buddy (&nobuddy: none yet); ?buddyout, a member of Ihsan whose buddy is solo. On
 * /dev/family/admin, ?find has more members waiting for a family (FIND-MEMBER), and ?solo lists two solo members, one paired with a member of Ihsan.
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
    // SAYS-OTHERWISE: ?apart, the prayers stand apart (a start date in the past).
    if (new URLSearchParams(window.location.search).has('apart')) qc.setQueryData(prayersApartKey(SPACE.id), '2026-01-01');
    const ask = new URLSearchParams(window.location.search);
    const solo = ask.has('solo'), out = ask.has('buddyout');
    qc.setQueryData(['my-family', SPACE.id, USER.id], ask.has('none') || solo ? null : out ? { ...FAMILY, pairs: FAMILY.pairs.filter((p) => p.a !== 'me') } : FAMILY);
    // SOLO: "my buddy" from the one source: in the family (Yusuf), or solo (Sulaiman).
    const mine: MyBuddy = solo
      ? { solo: true, buddy: ask.has('nobuddy') ? null : { userId: 's1', firstName: 'Sulaiman', familyName: '', pct: 80, mustLeft: null } }
      : out ? { solo: false, buddy: { userId: 's1', firstName: 'Sulaiman', familyName: '', pct: 60, mustLeft: null } }
        : { solo: false, buddy: { userId: 'u1', firstName: 'Yusuf', familyName: 'Ihsan family', pct: 80, mustLeft: null } };
    qc.setQueryData(myBuddyKey(SPACE.id, USER.id), mine);
    // NEWCOMERS: ?none&practise, no family yet and a first counted day four days away.
    qc.setQueryData(['first-counted-day', SPACE.id, USER.id], ask.has('practise') ? '2027-01-01' : null);
    // D-13: today's percentages, one quiet member, and the thread.
    qc.setQueryData(['family-space', SPACE.id, USER.id], new URLSearchParams(window.location.search).has('dayfailed') ? null : {
      id: FAMILY.id, name: FAMILY.name, target: 80, week_pct: 74,
      members: FAMILY.members.map((m, i) => ({
        user_id: m.userId, first_name: m.firstName, me: m.userId === USER.id, buddy: false,
        pct: i === 3 ? null : (new URLSearchParams(window.location.search).has('one') ? [100, 60, 67, 0, 50, 40, 33, 20, 75, 60] : [100, 80, 67, 0, 50, 100, 33, 90, 75, 60])[i] ?? null, quiet_days: i === 4 ? 2 : 0,
        // FAMILY-MUST: ?must, the member at 90% still has a MUST action open.
        must_left: new URLSearchParams(window.location.search).has('must') && i === 7 ? 1 : null,
      })),
    });
    // My buddy missed yesterday, and I owe them a voice note.
    qc.setQueryData(['miss-items', SPACE.id, USER.id], [{
      id: 'note-1', space_id: SPACE.id, owner_id: USER.id, member_id: 'u1', day: todayIn('Africa/Lagos', new Date(Date.now() - 86_400_000)),
      kind: 'buddy_note', due_at: new Date(Date.now() + 5 * 3_600_000).toISOString(), min_seconds: 120, amount_kobo: null, status: 'open', note: null, submitted_at: null,
      member: { first_name: 'Yusuf', gender: 'brother' },
    }]);
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    qc.setQueryData(['family-thread', FAMILY.id], [
      { id: 'p1', author_id: null, kind: 'prompt', body: "Monday check-in: what's the one thing you're focusing on this week?", created_at: hoursAgo(30) },
      { id: 'p2', author_id: FAMILY.members[1]?.userId ?? null, kind: 'text', body: 'Fajr on time every day this week, in shaa Allaah.', created_at: hoursAgo(28) },
      ...(new URLSearchParams(window.location.search).has('hidden') ? [{ id: 'p4', author_id: USER.id, kind: 'text', body: 'A made-up message that was hidden.', created_at: hoursAgo(5), hidden_at: hoursAgo(4) }] : []),
      { id: 'p3', author_id: USER.id, kind: 'text', body: 'Same here. Who is up for a walk after Asr?', created_at: hoursAgo(3) },
    ]);
    qc.setQueryData(['families-admin', SPACE.id], {
      families: [FAMILY, { id: 'fam-2', name: 'Noor', members: [], pairs: [] },
        ...(new URLSearchParams(window.location.search).has('three') ? [{ id: 'fam-3', name: 'Falah', members: [{ userId: 'v1', firstName: 'Khadijah', gender: 'sister' as const }, { userId: 'v2', firstName: 'Umar', gender: 'brother' as const }], pairs: [] }] : [])],
      unassigned: [{ userId: 'n1', firstName: 'Bilal', gender: 'brother' }, { userId: 'n2', firstName: null, gender: null, joinedAt: '2026-12-20T09:00:00Z' },
        // FIND-MEMBER: ?find, enough made-up members waiting to look for one.
        ...(ask.has('find') ? (['Zainab', 'Zaynab', 'Umar', 'Hafsa', 'Khalid', 'Maryam', 'Idris', 'Safiyyah', 'Musa', 'Ruqayyah'] as const)
          .map((firstName, i) => ({ userId: `w${i}`, firstName, gender: ['Umar', 'Khalid', 'Idris', 'Musa'].includes(firstName) ? 'brother' as const : 'sister' as const, joinedAt: '2026-12-28T09:00:00Z' })) : [])],
      solo: solo ? [{ userId: 's1', firstName: 'Sulaiman', gender: 'brother' }, { userId: 's2', firstName: 'Hauwa', gender: 'sister' }] : [],
    });
    if (solo) {
      // SOLO: who is whose buddy across the group: Sulaiman (solo) with Ibrahim (Ihsan); Hauwa (solo) with nobody yet.
      const row = (id: string, name: string, gender: 'brother' | 'sister', extra: Partial<AdminMember>): AdminMember => ({
        user_id: id, first_name: name, gender, email: null, role: 'member', membership_status: 'active', joined_at: '2026-12-01T00:00:00Z',
        time_zone: 'Africa/Lagos', family_id: null, family_name: null, buddy_id: null, buddy_name: null, avg7: null, missed7: 0, blocked: false,
        quiet_days: 0, xp: 0, coins: 0, streak: 0, leave_left: null, subscription_status: null, trial_ends_at: null, current_period_end: null,
        grace_ends_at: null, pardon_reviewer: false, status: 'on_track', ...extra,
      } as AdminMember);
      qc.setQueryData(adminMembersKey(SPACE.id), [
        ...FAMILY.members.map((m) => row(m.userId, m.firstName ?? 'Member', m.gender ?? 'brother', { family_id: FAMILY.id, family_name: FAMILY.name,
          ...(m.userId === 'u4' ? { buddy_id: 's1', buddy_name: 'Sulaiman' } : {}) })),
        row('s1', 'Sulaiman', 'brother', { solo: true, buddy_id: 'u4', buddy_name: 'Ibrahim' }),
        row('s2', 'Hauwa', 'sister', { solo: true }),
      ]);
    }
    if (askedForCards()) qc.setQueryData(shareCardsKey(SPACE.id, USER.id), SAMPLE_CARDS); // CARD-02
    return qc;
  });
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        {/* NEWCOMERS: ?member, the page as a member sees it (no "See all families"). */}
        <SpaceContext.Provider value={new URLSearchParams(window.location.search).has('member') ? { ...SPACE, role: 'member' as const } : SPACE}>
          {window.location.pathname.endsWith('/admin') ? <DevAdminFrame><Outlet /></DevAdminFrame> : (
            <div data-wmt-app-main="" style={{ maxWidth: 600, margin: '0 auto' }}>
              <Outlet />
              <BottomNav />
            </div>
          )}
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
