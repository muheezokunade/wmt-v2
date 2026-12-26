import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { profileKey } from '../../lib/you';
import { ramadanKey, type FamilyKhatm, type RamadanState } from '../../lib/ramadan';
import { BottomNav } from '../../components/ui';
import { Component as Ramadan, RamadanCard } from '../quran/Ramadan';
import f from './FocusNightPreview.module.css';

/**
 * /dev/ramadan-live (RAMADAN): the real Ramadan screens with a made-up family, no sign-in, nothing saved, to compare with
 * the approved pictures at /dev/ramadan. The same days as the pictures: Thursday 7 January 2027 for the countdown, the
 * 12th day of Ramadan for the khatm, night 23 for the nights.
 *   /dev/ramadan-live            the countdown            /dev/ramadan-live/khatm         the 30 (?take=22 opens Take)
 *   /dev/ramadan-live/juz        their juz (?freed)        /dev/ramadan-live/nights        the last ten nights
 *   /dev/ramadan-live/together   finished together         /dev/ramadan-live/home          the way in
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' as const };
const USER = { id: 'me', email: 'member@example.test' };
const FINISHED: Record<number, string> = { 1: 'Khadija', 2: 'Aisha', 3: 'Umar', 4: 'Khadija', 5: 'Aisha', 6: 'Yusuf', 8: 'Umar', 9: 'Aisha', 10: 'Khadija', 11: 'Yusuf', 12: 'Aisha', 13: 'Umar' };
const READING = new Set([14, 15, 16, 17, 18, 19, 20, 21]);
const plusDays = (day: string, n: number) => { const t = new Date(`${day}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

const useParams_juz = () => /\/khatm\/\d+/.test(window.location.pathname);
function sample(screen: string): RamadanState {
  const query = new URLSearchParams(window.location.search);
  const countdown = screen === 'countdown' || screen === 'home';
  const day = countdown ? '2027-01-07' : screen === 'nights' ? '2027-03-01' : '2027-02-19';
  const khatm: FamilyKhatm = {
    id: 'k1', family: 'Falah', finished: screen === 'together' ? 30 : 12,
    juz: Array.from({ length: 30 }, (_, i) => {
      const j = i + 1;
      if (screen === 'together' || FINISHED[j]) return { juz: j, state: 'finished' as const, name: FINISHED[j] ?? 'Yusuf' };
      return { juz: j, state: READING.has(j) || (j === 7 && !useParams_juz()) ? 'reading' as const : 'open' as const };
    }),
    // Taking a juz (khatm/22) is for someone without one: one juz at a time.
    mine: useParams_juz() ? null : { juz: 7, from: 121, to: 141, upto: 126, freed: query.has('freed'), can_take_back: true },
    finished_by_me: screen === 'together' ? [7] : [],
    together: screen === 'together' ? ['Aisha', 'Khadija', 'Me', 'Umar', 'Yusuf'] : null,
  };
  return {
    day,
    ramadan: { year: 1448, starts_on: '2027-02-08', ends_on: '2027-03-08', days_to_go: countdown ? 32 : 0, day_no: countdown ? null : screen === 'nights' ? 22 : 12, taking_open: !countdown },
    family: 'Falah',
    khatm: countdown ? null : khatm,
    nights: Array.from({ length: 9 }, (_, i) => ({ night: 21 + i, evening_of: plusDays('2027-02-27', i), odd: (21 + i) % 2 === 1 })),
    plan: { day, page: 134, left: 471, ramadan: { year: 1448, starts_on: '2027-02-08', ends_on: '2027-03-08', days: 29, started: !countdown }, plan: null, action_title: null },
  };
}

export function Component() {
  const screen = useParams().screen ?? 'countdown';
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(ramadanKey(SPACE.id, USER.id), sample(screen));
    qc.setQueryData(profileKey(USER.id), { id: USER.id, first_name: 'Me' });
    return qc;
  });
  const data = client.getQueryData<RamadanState>(ramadanKey(SPACE.id, USER.id))!;
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          <div className={f.shell}>
            {screen === 'home' ? <div style={{ padding: 16, display: 'grid', gap: 14, maxWidth: 640, margin: '0 auto' }}><RamadanCard data={data} /></div> : <Ramadan />}
            {screen !== 'home' && <div className={f.dock}><BottomNav at="/grow" /></div>}
          </div>
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
