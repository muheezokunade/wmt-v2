import { useState } from 'react';
import { myBuddyKey } from '../../lib/myBuddy';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { familyConsentKey, onboardingKey, spaceRulesKey, type Onboarding, type SpaceRules } from '../../lib/onboarding';
import { startingGoalMonths } from '../../lib/goals';
import { profileKey, type Profile } from '../../lib/you';

/**
 * MAN-01: /dev/welcome/6 (the family) and /dev/welcome/manifesto (the last step of joining) with sample data;
 * WHATSAPP-LAST-STEP: /dev/welcome/whatsapp, Message us on WhatsApp
 * and no sign-in, for the screens in Plain, Dawn and Dusk. Nothing talks to Supabase.
 * QA-1f: /dev/welcome/6?none, no family yet (what happens next starts with "Within 24 hours").
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' as const };
const USER = { id: 'me', email: 'member@example.test' };
const PROFILE: Profile = {
  id: 'me', first_name: 'Maryam', gender: 'sister', time_zone: 'Africa/Lagos', family_visibility_at: null,
  deletion_requested_at: null, created_at: '2026-12-17T09:00:00Z',
};
const NAMES = ['Halimah', 'Zainab', 'Safiya', 'Aisha', 'Khadijah', 'Ruqayyah', 'Sumayyah', 'Hafsah', 'Asma'];

export function WelcomePreview() {
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    qc.setQueryData(profileKey(USER.id), PROFILE);
    // WHATSAPP-LAST-STEP: /dev/welcome/whatsapp is the page after the manifesto, so joining is finished there.
    const lastStep = window.location.pathname.endsWith('/whatsapp');
    qc.setQueryData(onboardingKey(SPACE.id, USER.id), { step: 6, focus: ['quran'], blockers: [], completed_at: lastStep ? '2026-12-26T09:00:00Z' : null } satisfies Onboarding);
    qc.setQueryData(['goals', 'titles', SPACE.id, USER.id, startingGoalMonths(PROFILE.time_zone).join()], ["Read Qur'an every day", 'Walk every day', 'Sleep earlier']); // what she chose on step 4
    qc.setQueryData(spaceRulesKey(SPACE.id), { standard: 80, lockTime: '23:00:00', mustFails: true, reflectionMinutes: 5, notesDue: '09:00:00', buddyMinutes: 2, pledgeKobo: 500_000, pledgeHours: 72, leave: 1, pardon: true, prayersMust: false } satisfies SpaceRules);
    qc.setQueryData(['rules-accepted', SPACE.id, USER.id], new Date().toISOString());
    // NEWCOMERS: ?practise, a first counted day on 1 January (the season's first day); else none (their days count).
    qc.setQueryData(['first-counted-day', SPACE.id, USER.id], new URLSearchParams(window.location.search).has('practise') ? '2027-01-01' : null);
    // ?ask: she hasn't agreed yet, so /dev/welcome/6 asks first (the "I agree, my family and buddy can see my day" button).
    qc.setQueryData(familyConsentKey(SPACE.id, USER.id), { perSpace: true, at: new URLSearchParams(window.location.search).has('ask') ? null : '2026-12-17T09:05:00Z' });
    // SOLO: ?solo, she's solo, with Sumayyah as her buddy: Welcome 5 and 6 say her buddy sees her day, not a family.
    if (new URLSearchParams(window.location.search).has('solo')) qc.setQueryData(myBuddyKey(SPACE.id, USER.id), { solo: true, buddy: { userId: 'so', firstName: 'Sumayyah', familyName: '', pct: 80, mustLeft: null } });
    qc.setQueryData(['my-family', SPACE.id, USER.id], new URLSearchParams(window.location.search).has('none') || new URLSearchParams(window.location.search).has('solo') ? null : {
      id: 'fam-1', name: 'Ihsan',
      members: [{ userId: 'me', firstName: 'Maryam', gender: 'sister' }, ...NAMES.map((n, i) => ({ userId: `s${i}`, firstName: n, gender: 'sister' }))],
      pairs: [{ id: 'p1', a: 'me', b: 's0', kind: 'buddy' }],
    });
    return qc;
  });
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          <Outlet />
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
