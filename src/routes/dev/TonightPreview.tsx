import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { focusNightKey, type FocusNight, type FocusReading } from '../../lib/focusNight';
import { quranLanguageKey } from '../../lib/quranAyah';
import { mushafAyah } from '../../lib/quranFocusMetadata';
import { pageForAyah } from '../../lib/quranIndex';
import { defaultReaderSettings } from '../../lib/quranReader';
import { FirstNight, FocusNightOnHome, Friday, OneAyah, Settings, Tonight } from '../quran/FocusNight';
import { FOCUS_PREVIEW_AYAT } from './focusNightAyat';

/**
 * /dev/tonight (FOCUS-NIGHT): the real Focus night screens with made-up progress, no sign-in, nothing saved. Thursday
 * 7 January (Friday 8 for Al-Kahf). The ayah is a stand-in (focusNightAyat.ts).
 *   /dev/tonight            Tonight: Al-Mulk read at 9:42pm, As-Sajdah to ayah 12, the last two ayat of Al-Baqarah later
 *   /dev/tonight/ayah       As-Sajdah, ayah 13, one ayah at a time
 *   /dev/tonight/finished   As-Sajdah finished: "Next"
 *   /dev/tonight/all-done   The whole list read, and the action ticked
 *   /dev/tonight/late       The whole list read at 11:20pm, after today closed: read, but not ticked (c538 2)
 *   /dev/tonight/kahf       Friday: Al-Kahf, 45 of 110 read
 *   /dev/tonight/first      The first time: what it is, and Start (/home?first for the Qur'an home)
 *   /dev/tonight/change     Linking one of her actions, or turning it off (/list?unlinked for the list with none linked)
 *   /dev/tonight/home       The way in, on the Qur'an home (?friday for Friday's card too)
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' as const };
const USER = { id: 'me', email: 'member@example.test' };
const n = (surah: number, ayah: number) => mushafAyah(surah, ayah)!.ordinal;
const reading = (id: string, kind: 'night' | 'kahf', from: [number, number], to: [number, number], pages: number, upto: number | null, read_at: string | null): FocusReading =>
  ({ id, kind, from: n(...from), to: n(...to), pages, upto, read_at, marked_at: read_at ?? (upto ? (kind === 'kahf' ? '2027-01-08T05:20:00Z' : '2027-01-07T20:50:00Z') : null) });

function sample(screen: string | undefined): FocusNight {
  const friday = screen === 'kahf' || new URLSearchParams(window.location.search).has('friday');
  const late = screen === 'late';
  const query = new URLSearchParams(window.location.search);
  const first = screen === 'first' || query.has('first');
  const linked = !first && screen !== 'change' && !query.has('unlinked');
  const allDone = screen === 'all-done' || late;
  const sajdahDone = screen === 'finished' || allDone;
  return {
    day: friday ? '2027-01-08' : '2027-01-07', friday,
    night: first ? [] : [
      reading('mulk', 'night', [67, 1], [67, 30], 3, n(67, 30), '2027-01-07T20:42:00Z'),
      reading('sajdah', 'night', [32, 1], [32, 30], 3, sajdahDone ? n(32, 30) : n(32, 12), sajdahDone ? '2027-01-07T20:58:00Z' : null),
      reading('baqarah', 'night', [2, 285], [2, 286], 1, allDone ? n(2, 286) : null, allDone ? (late ? '2027-01-07T22:20:00Z' : '2027-01-07T21:04:00Z') : null),
    ],
    kahf: first ? null : reading('kahf', 'kahf', [18, 1], [18, 110], 12, n(18, 45), null),
    night_action: linked ? 'series-night' : null, kahf_action: linked ? 'series-kahf' : null,
    night_action_title: 'Night recitation', kahf_action_title: 'Al-Kahf on Friday',
    night_ticked: allDone && !late, kahf_ticked: false,
    closes_at: '23:00', closed: late, overdue: false,
    actions: [{ series: 'series-kahf', title: 'Al-Kahf on Friday' }, { series: 'series-night', title: 'Night recitation' }, { series: 'series-read', title: "Read 2 pages of Qur'an" }],
  };
}

export function Component() {
  const { screen } = useParams();
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(focusNightKey(SPACE.id, USER.id), sample(screen));
    qc.setQueryData(['quran-reader', SPACE.id, USER.id], { progress: null, preferences: { ...defaultReaderSettings, script: 'uthmani' }, action: null, actions: [] });
    qc.setQueryData(quranLanguageKey(SPACE.id, USER.id), 'en');
    qc.setQueryData(['quran-recitation-list'], []);
    // A stand-in for the one ayah drawn here.
    for (const [key, ayah] of Object.entries(FOCUS_PREVIEW_AYAT)) {
      const page = pageForAyah(key)!.page;
      qc.setQueryData(['mushaf-page', page, undefined, 'en'], { page, juz: 21, verses: [{ key, text: ayah.text, translation: ayah.translation, audio: null }] });
    }
    return qc;
  });
  const data = client.getQueryData<FocusNight>(focusNightKey(SPACE.id, USER.id))!;
  const sajdah = data.night[1];
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          {screen === 'ayah' && sajdah ? <OneAyah data={data} reading={sajdah} />
            : (screen === 'finished' || screen === 'all-done' || screen === 'late') && sajdah ? <OneAyah data={data} reading={screen === 'finished' ? sajdah : data.night[2]!} />
              : screen === 'kahf' ? <Friday data={data} />
                : screen === 'first' ? <FirstNight />
                  : screen === 'change' ? <Settings data={data} />
                  : screen === 'home' ? <div style={{ padding: 16, display: 'grid', gap: 14, maxWidth: 640, margin: '0 auto' }}><FocusNightOnHome space={SPACE.id} user={USER.id} /></div>
                    : <Tonight data={data} />}
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
