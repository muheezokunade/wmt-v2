import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { challengesKey, type ChallengeDay, type MyChallenge, type QuranChallenges } from '../../lib/focusChallenges';
import { mushafAyah } from '../../lib/quranFocusMetadata';
import { ChallengeCard, Choose, Finished, Invitation, Running } from '../quran/Challenges';

/**
 * /dev/challenges (FOCUS-CHALLENGES): the real challenge screens with made-up people and progress, no sign-in, nothing
 * saved. Thursday 14 January 2027; Al-Baqarah from Monday 11, cut by the Mushaf's pages as the database cuts it.
 *   /dev/challenges                 Choose one: a photo card for each
 *   /dev/challenges/who             …then who it's with, in a sheet
 *   /dev/challenges/alone           Day 4 of 7, today's part first
 *   /dev/challenges/buddy           With a buddy who finished today, and Say salaam
 *   /dev/challenges/buddy-quiet     The same buddy before he has read: nothing in its place
 *   /dev/challenges/invited         Before the buddy says yes (and the same after a no): "Invited", and no Say salaam (new)
 *   /dev/challenges/family          With a family: who has finished, never who hasn't
 *   /dev/challenges/waited          A day that waited for her: only she sees it
 *   /dev/challenges/finished        Finished, and what comes next
 *   /dev/challenges/starts          With a buddy, before Monday: when it starts (new)
 *   /dev/challenges/invitation      Bilal's invitation, as Yusuf sees it (new)
 *   /dev/challenges/home            The way in on the Qur'an home: ?running, ?invite, or none
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' as const };
const USER = { id: 'me', email: 'member@example.test' };
const n = (surah: number, ayah: number) => mushafAyah(surah, ayah)!.ordinal;
// Al-Baqarah's seven days, as private.challenge_parts cuts them (focus_challenges.test.sql FC-1).
const PARTS = [[1, 57, 7], [58, 101, 7], [102, 145, 7], [146, 186, 6], [187, 224, 7], [225, 256, 7], [257, 286, 7]] as const;
const part = (i: number) => ({ from: n(2, PARTS[i]![0]), to: n(2, PARTS[i]![1]), pages: PARTS[i]![2] });

function challenge(screen: string): MyChallenge {
  const waited = screen === 'waited';
  const starts = screen === 'starts';
  const finished = screen === 'finished';
  const day = (d: string, num: number | null, state: ChallengeDay['state']): ChallengeDay =>
    ({ day: d, n: num, state, from: num ? part(num - 1).from : null, to: num ? part(num - 1).to : null });
  const timeline: ChallengeDay[] = starts ? [day('2027-01-11', 1, 'later')] : waited ? [
    day('2027-01-11', 1, 'done'), day('2027-01-12', 2, 'done'), day('2027-01-13', null, 'waited'), day('2027-01-14', 3, 'today'), day('2027-01-15', 4, 'later'),
  ] : [
    day('2027-01-11', 1, 'done'), day('2027-01-12', 2, 'done'), day('2027-01-13', 3, 'done'), day('2027-01-14', 4, 'today'), day('2027-01-15', 5, 'later'),
  ];
  const today = starts ? part(0) : part(waited ? 2 : 3);
  const w = screen === 'alone' ? 'alone' : screen === 'family' ? 'family' : 'buddy';
  const invited = screen === 'invited' || screen === 'starts';
  return {
    id: 'baqarah', slug: 'al-baqarah', name: 'Al-Baqarah', shape: 'split', with: w, family: w === 'family' ? 'Falah' : null,
    from: n(2, 1), to: n(2, 286), days: 7, starts_on: '2027-01-11', ends_on: waited ? '2027-01-18' : '2027-01-17',
    day_no: starts ? null : waited ? 3 : 4, upto: finished ? n(2, 286) : starts ? n(2, 1) - 1 : today.from + 11,
    finished_on: finished ? '2027-01-17' : null,
    today: finished ? null : { part: waited ? 3 : 4, ...today, upto: starts ? today.from - 1 : today.from + 11 },
    timeline,
    can_salaam: w !== 'alone' && !invited,
    people: w === 'family' ? [{ id: 'aisha', name: 'Aisha', finished_today: true }, { id: 'yusuf', name: 'Yusuf', finished_today: true }]
      : w === 'buddy' ? [{ id: 'bilal', name: 'Bilal', ...(invited ? { invited: true as const } : {}), ...(screen === 'buddy' ? { finished_today: true as const } : {}), ...(finished ? { finished_on: '2027-01-16' } : {}) }] : [],
  };
}

function sample(screen: string): QuranChallenges {
  const home = new URLSearchParams(window.location.search);
  const mine = ['alone', 'buddy', 'buddy-quiet', 'invited', 'family', 'waited', 'finished', 'starts'].includes(screen) || (screen === 'home' && home.has('running'))
    ? [challenge(screen === 'home' ? 'buddy-quiet' : screen)] : [];
  return {
    day: '2027-01-14',
    choices: [
      { id: 'c1', slug: 'al-baqarah', name: 'Al-Baqarah', line: null, shape: 'split', days: 7, pages: 48, ayat: 286 },
      { id: 'c2', slug: 'al-mulk-nightly', name: 'Al-Mulk every night', line: 'Before you sleep, 30 ayat', shape: 'every_day', days: 7, pages: 3, ayat: 30 },
      { id: 'c3', slug: 'juz-amma', name: 'Juz Amma', line: null, shape: 'split', days: 30, pages: 23, ayat: 564 },
      { id: 'c4', slug: 'a-page-a-day', name: 'A page a day', line: 'One page, from where you are in the Mushaf', shape: 'from_place', days: 30, pages: 30, ayat: null },
    ],
    mine,
    invitations: screen === 'invitation' || (screen === 'home' && home.has('invite'))
      ? [{ id: 'invite', name: 'Al-Baqarah', with: 'buddy', days: 7, starts_on: '2027-01-18', from_name: 'Bilal', family: null }] : [],
    buddy: 'Bilal', family: 'Falah',
  };
}

export function Component() {
  const screen = useParams().screen ?? 'choose';
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(challengesKey(SPACE.id, USER.id), sample(screen));
    return qc;
  });
  const data = client.getQueryData<QuranChallenges>(challengesKey(SPACE.id, USER.id))!;
  const mine = data.mine[0];
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          {screen === 'who' ? <Choose data={data} open="c1" openWith="buddy" />
            : screen === 'invitation' ? <Invitation invitation={data.invitations[0]!} />
              : screen === 'home' ? <div style={{ padding: 16, display: 'grid', gap: 14, maxWidth: 640, margin: '0 auto' }}><ChallengeCard data={data} /></div>
                : mine?.finished_on ? <Finished challenge={mine} />
                  : mine ? <Running challenge={mine} />
                    : <Choose data={data} />}
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
