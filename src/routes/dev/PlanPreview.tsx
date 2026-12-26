import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { planKey, type QuranPlan, type QuranPlanState } from '../../lib/quranPlan';
import { Change, Choose, Finished, PlanCard, Running, Waits } from '../quran/QuranPlan';

/**
 * /dev/plan (QURAN-PLAN): the real plan screens with made-up progress, no sign-in, nothing saved. Thursday 7 January
 * 2027; the member's khatm place is page 134 (471 left), or 139 once 5 are read; Ramadan 1448 expected 8 February to
 * 8 March. The approved pictures are at /dev/quran-plan, for comparing.
 *   /dev/plan             Choose when to finish          /dev/plan/today      Day 1 of 29, 5 of 17 read
 *   /dev/plan/prayers     The same, in five parts         /dev/plan/behind     The days left take 18 instead of 17
 *   /dev/plan/excused     An excused day: no pages        /dev/plan/over       The finish day has passed
 *   /dev/plan/change      Change the finish day           /dev/plan/waits      Before 1 Ramadan
 *   /dev/plan/finished    Finished                        /dev/plan/home       The way in (?running)
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' as const };
const USER = { id: 'me', email: 'member@example.test' };
const RAMADAN = { year: 1448, starts_on: '2027-02-08', ends_on: '2027-03-08', days: 29, started: false };

function plan(screen: string): QuranPlan | null {
  const base = {
    id: 'plan', finish: 'ramadan' as const, split: screen === 'prayers', action: 'series', from_page: 134, starts_on: '2027-01-07',
    page: 139, left: 466, first_day: '2027-02-08', last_day: '2027-03-08', days: 29, planned: 17, finished: false, finished_on: null,
  };
  if (screen === 'waits') return { ...base, page: 134, left: 471, waiting: true, share: 17 };
  if (screen === 'finished') return { ...base, page: 1, left: 0, finished: true, finished_on: '2027-03-06', starts_on: '2027-02-08' };
  if (screen === 'over') return { ...base, page: 420, left: 185, over: true, day_no: 29 };
  if (screen === 'excused') return { ...base, page: 185, left: 420, excused: true, day_no: 4, read: 0 };
  if (screen === 'behind') return { ...base, page: 151, left: 454, day_no: 4, from: 151, share: 18, read: 0, parts: [] };
  const parts = screen === 'prayers'
    ? [[1, 134, 137, 4, 4], [2, 138, 141, 4, 1], [3, 142, 144, 3, 0], [4, 145, 147, 3, 0], [5, 148, 150, 3, 0]].map(([n, from, to, pages, read]) => ({ n: n!, from: from!, to: to!, pages: pages!, read: read! }))
    : [];
  return { ...base, day_no: 1, from: 134, share: 17, read: 5, parts };
}

function sample(screen: string): QuranPlanState {
  const home = new URLSearchParams(window.location.search);
  const p = screen === 'choose' || (screen === 'home' && !home.has('running')) ? null : plan(screen === 'home' ? 'today' : screen === 'change' ? 'today' : screen);
  return { day: '2027-01-07', page: p?.page ?? 134, left: p?.left ?? 471, ramadan: RAMADAN, plan: p, action_title: "Read the Qur'an" };
}

export function Component() {
  const screen = useParams().screen ?? 'choose';
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(planKey(SPACE.id, USER.id), sample(screen));
    return qc;
  });
  const data = client.getQueryData<QuranPlanState>(planKey(SPACE.id, USER.id))!;
  const x = data.plan;
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          {screen === 'home' ? <div style={{ padding: 16, display: 'grid', gap: 14, maxWidth: 640, margin: '0 auto' }}><PlanCard data={data} /></div>
            : !x ? <Choose data={data} />
              : screen === 'change' ? <Change data={data} plan={x} />
                : x.finished ? <Finished plan={x} />
                  : x.waiting ? <Waits data={data} plan={x} />
                    : <Running data={data} plan={x} />}
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
