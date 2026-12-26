import { SubHeader } from '../../components/ui';
import type { SeasonSignup } from '../../lib/seasonSignups';
import { SignedUp } from '../admin/SignedUp';
import a from '../admin/Admin.module.css';
import { SpaceContext } from '../../app/space';
import { DevAdminFrame } from './DevAdminFrame';

const NAMES = ['Aisha', 'Yusuf', 'Halimah', 'Ibrahim', 'Khadijah', 'Umar', 'Sumayyah', 'Bilal'];
/** Made-up sign-ups: 60, so the list has a second page. */
const ROWS: SeasonSignup[] = Array.from({ length: 60 }, (_, i) => {
  const name = NAMES[i % NAMES.length]!;
  return {
    id: String(i), season: '2027', first_name: name, email: `${name.toLowerCase()}${i}@example.test`, whatsapp: `+23480123456${String(i).padStart(2, '0')}`,
    focus: i % 2 ? ['Pray on time', 'Fitness'] : ['Qur’an', 'Career', 'Finances'], created_at: new Date(Date.UTC(2026, 11, 21, 12) - i * 7_200_000).toISOString(),
    invited_by: i % 5 === 0 ? 'Maryam' : null, joined: i % 4 === 1,
    // UNFINISHED-SIGN-UPS: where they stopped. Some signed in without the Join form: an email, no number.
    stage: i % 4 === 1 ? (i % 8 === 5 ? 'welcome' : null) : i === 0 ? null : (['saved', 'signed_in', null] as const)[i % 3],
    placed: true,
    ...(i % 4 !== 1 && i % 3 === 1 && i % 2 === 0 ? { whatsapp: null, focus: [], season: null, placed: false, ...(i === 22 ? { first_name: 'No name yet' } : {}) } : {}),
  };
});

/** /dev/signed-up (ADMIN-SIGNUPS); ?none for an empty list; ?admin as an admin (no contact details). */
export function Component() {
  // UX-ADMIN: ?shell shows it in the laptop admin frame, as an owner of WMT's own group.
  return (
    <SpaceContext.Provider value={{ id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'owner' }}>
      <DevAdminFrame>
        <SubHeader title="Who signed up" subline="From the 2027 Join page" backTo="/you" />
        <div className={a.body}><SignedUp rows={new URLSearchParams(window.location.search).has('none') ? [] : ROWS} onExport={() => undefined} owner={!new URLSearchParams(window.location.search).has('admin')} /></div>
      </DevAdminFrame>
    </SpaceContext.Provider>
  );
}
