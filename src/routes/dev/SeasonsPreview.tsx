import f from '../feed/Feed.module.css';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, useNavigate } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { leaderboardKey, seasonsKey, standingsKey, type Season, type SeasonStandings } from '../../lib/seasons';
import { profileKey } from '../../lib/you';
import { CommunityHead } from '../community/CommunityHead';
import { SeasonsTab } from '../seasons/SeasonsTab';

/**
 * /dev/seasons: G-02 slice 2 with sample data and no sign-in. /dev/seasons (the Seasons tab),
 * /dev/seasons/s-now (a running season, me 12th of many), /dev/seasons/s-old (an ended season I
 * finished, with Share). Nothing talks to Supabase.
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' as const };
const USER = { id: 'me', email: 'member@example.test' };
const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const NOW: Season = { id: 's-now', title: 'Ramadan push', rule: 'Every day on track counts, and families climb together.', starts_on: day(-20), ends_on: day(12) };
const OLD: Season = { id: 's-old', title: 'Autumn season', rule: null, starts_on: day(-120), ends_on: day(-30) };
const names = ['Aisha', 'Yusuf', 'A member', 'Halimah', 'Zainab', 'Ibrahim', 'Maryam', 'Tunde', 'Abdullahi Oluwaseun', 'Kareem'];
const standings = (season: Season, ended: boolean): SeasonStandings => ({
  season: { ...season, points_on_track: 10, points_finish: 200 },
  days_left: ended ? 0 : 12,
  families: [
    { id: 'f1', name: 'Ihsan family', avg_points: 162, place: 1, members: 9 },
    { id: 'f2', name: 'Sabr family', avg_points: 140, place: 2, members: 10 },
    { id: 'f3', name: 'Himmah family', avg_points: 121, place: 3, members: 8 },
  ],
  top_members: names.map((name, i) => ({ name, points: 200 - i * 8 + (ended ? 700 : 0), place: i + 1, me: false })),
  me: ended
    ? { points: 910, on_track: 71, finished: true, place: 4, family_place: 1, family_avg: 862 }
    : { points: 110, on_track: 11, finished: false, place: 12, family_place: 1, family_avg: 162 },
});

export function SeasonsPreview() {
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    qc.setQueryData(profileKey(USER.id), { id: USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos', deletion_requested_at: null, created_at: '' });
    qc.setQueryData(seasonsKey(SPACE.id), new URLSearchParams(window.location.search).has('empty') ? [] : [NOW, OLD]);
    qc.setQueryData(standingsKey(NOW.id), standings(NOW, false));
    qc.setQueryData(standingsKey(OLD.id), standings(OLD, true));
    qc.setQueryData(leaderboardKey(USER.id), false);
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

export function SeasonsTabPreview() {
  const navigate = useNavigate();
  return (
    <CommunityHead tab="seasons" onTab={(id) => navigate({ feed: '/dev/community', rants: '/dev/community/rants', family: '/dev/family', voices: '/dev/community/voices', seasons: '/dev/seasons' }[id])} unread={3} initials="AM">
      <div className={f.season}><SeasonsTab spaceId={SPACE.id} userId={USER.id} /></div>
    </CommunityHead>
  );
}
