import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { planKey, type QuranPlan, type QuranPlanState } from '../../lib/quranPlan';
import { BottomNav } from '../../components/ui';
import { Change, Choose, Finished, PlanCard, Running, Waits } from '../quran/QuranPlan';
import f from './FocusNightPreview.module.css';

/**
 * /dev/plan (QURAN-PLAN): the real plan screens with made-up progress, no sign-in, nothing saved. Thursday 7 January
 * 2027; the member's khatm place is page 134 (471 left), or 139 once 5 are read; Ramadan 1448 expected 8 February to
 * 8 March. The approved pictures are at /dev/quran-plan, for comparing.
 *   /dev/plan             Choose when to finish          /dev/plan/today      Day 1 of 29, 5 of 17 read
 *   /dev/plan/prayers     The same, in five parts         /dev/plan/behind     The days left take 18 instead of 17
 *   /dev/plan/excused     An excused day: no pages        /dev/plan/over       The finish day has passed
 *   /dev/plan/change      Change the finish day           /dev/plan/waits      Before 1 Ramadan
 *   /dev/plan/finished    Finished                        /dev/plan/home       The way in (?running)
 *   /dev/plan/stop        The plan with "Stop the plan?" open
 *   /dev/plan/behind-more REPLAN: 19 instead of 17 on day 4 of Ramadan (/dev/plan/behind, one more, keeps its line)
 *   /dev/plan/behind-date REPLAN on a plan by a date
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
  // REPLAN: two or more pages a day above their own (19 instead of 17), where the choices show.
  if (screen === 'behind-more') return { ...base, page: 125, left: 480, day_no: 4, from: 125, share: 19, read: 0, parts: [] };
  // REPLAN: ?date is the same, on a plan "By a date" (Friday 26 March), so Keep my pages has no Ramadan to land after.
  if (screen === 'behind-date') return { ...base, finish: 'date' as const, last_day: '2027-03-26', days: 79, page: 300, left: 305, day_no: 64, from: 300, share: 20, planned: 18, read: 0, parts: [] };
  const parts = screen === 'prayers'
    ? [[1, 134, 137, 4, 4], [2, 138, 141, 4, 1], [3, 142, 144, 3, 0], [4, 145, 147, 3, 0], [5, 148, 150, 3, 0]].map(([n, from, to, pages, read]) => ({ n: n!, from: from!, to: to!, pages: pages!, read: read! }))
    : [];
  return { ...base, day_no: 1, from: 134, share: 17, read: 5, parts };
}

function sample(screen: string): QuranPlanState {
  const home = new URLSearchParams(window.location.search);
  const p = screen === 'choose' || (screen === 'home' && !home.has('running')) ? null : plan(screen === 'home' || screen === 'change' || screen === 'stop' ? 'today' : screen);
  // REPLAN: the behind days are inside their plans (day 4 of Ramadan; day 64 of a plan by a date).
  const day = screen === 'behind' || screen === 'behind-more' ? '2027-02-11' : screen === 'behind-date' ? '2027-03-11' : '2027-01-07';
  return { day, page: p?.page ?? 134, left: p?.left ?? 471, ramadan: RAMADAN, plan: p, action_title: "Read the Qur'an",
    // The action row (?actions): two of their own Qur'an actions, none chosen.
    actions: home.has('actions') ? [{ series: 's1', title: "Read 2 pages of Qur'an" }, { series: 's2', title: 'Listen to a surah' }] : [] };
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
          {/* The real page sits in the app's shell, with its tab bar; the preview draws the bar the same way. */}
          <div className={f.shell}>
          {screen === 'home' ? <div style={{ padding: 16, display: 'grid', gap: 14, maxWidth: 640, margin: '0 auto' }}><PlanCard data={data} /></div>
            : !x ? <Choose data={data} />
              : screen === 'change' ? <Change data={data} plan={x} />
                : x.finished ? <Finished plan={x} />
                  : x.waiting ? <Waits data={data} plan={x} />
                    : <Running data={data} plan={x} askStop={screen === 'stop'} />}
          {screen !== 'home' && <div className={f.dock}><BottomNav at="/grow" /></div>}
          </div>
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
