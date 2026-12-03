import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { myDayKey, type MyDay } from '../../lib/today';
import { profileKey } from '../../lib/you';

/**
 * /dev/today: the D-02 Today screen with sample data and no sign-in (canvas "Today (chosen)").
 * ?lock=30 puts the lock 30 minutes away; ?locked shows the day after the lock. Ticks stay in
 * this browser's queue (nothing talks to Supabase).
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' as const };
const USER = { id: 'me', email: 'member@example.test' };

function sample(): MyDay {
  const params = new URLSearchParams(window.location.search);
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  // 23:00 in Lagos (22:00 UTC) today, unless ?lock=<minutes> or ?locked.
  const lockAt = params.has('locked') ? now - 5 * 60_000 : params.has('lock') ? now + Number(params.get('lock')) * 60_000 : Date.parse(`${day}T22:00:00Z`);
  const task = (id: string, title: string, anchor: MyDay['tasks'][number]['anchor'], at: string | null, done: boolean, must = false) => ({
    id, title, anchor, at_time: at, must, goal_id: 'g1', pillar: 'faith' as const, done,
  });
  return {
    day,
    now: new Date(now).toISOString(),
    lock_at: new Date(lockAt).toISOString(),
    time_zone: 'Africa/Lagos',
    standard_pct: 80,
    tasks: [
      task('t1', 'Pray Fajr on time', 'at_time', '05:20', true, true),
      task('t2', "Read 2 pages of Qur'an", 'after_fajr', null, true),
      task('t3', 'Morning adhkar', 'at_time', '06:00', true),
      task('t4', '90-minute deep work', 'at_time', '09:00', true, true),
      task('t5', 'Drink 2 litres of water', 'any_time', null, true),
      task('t6', 'Walk 6,000 steps', 'at_time', '17:00', false),
      task('t7', 'One Python lesson', 'at_time', '20:30', false),
      task('t8', 'Evening muhasabah', 'evening', null, false),
    ],
    result: params.has('locked') ? { status: 'met', pct: 80 } : null,
    yesterday: { status: 'met', pct: 88 },
    stats: { coins: 46, xp: 2860, streak: 12, best_streak: 20 },
    week: { on_track: 4, closed: 4 },
    family: {
      id: 'f1',
      name: 'Ihsan',
      members: [
        { user_id: 'me', first_name: 'Muheez', me: true, buddy: false, pct: 62 },
        { user_id: 'u1', first_name: 'Abdullah', me: false, buddy: true, pct: 90 },
        { user_id: 'u2', first_name: 'Halimah', me: false, buddy: false, pct: 100 },
        { user_id: 'u3', first_name: 'Yusuf', me: false, buddy: false, pct: 40 },
        { user_id: 'u4', first_name: 'Zainab', me: false, buddy: false, pct: null },
      ],
    },
    has_goals: true,
    plan_month: params.has('plan') ? `${day.slice(0, 8)}01` : null,
  };
}

export function TodayPreview() {
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, refetchInterval: false } } });
    qc.setQueryData(myDayKey(SPACE.id, USER.id), sample());
    qc.setQueryData(profileKey(USER.id), {
      id: 'me', first_name: 'Muheez', gender: 'brother', time_zone: 'Africa/Lagos', family_visibility_at: null,
      deletion_requested_at: null, created_at: '2026-03-02T09:00:00Z',
    });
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
