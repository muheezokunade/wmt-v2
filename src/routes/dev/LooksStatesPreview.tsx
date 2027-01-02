import { lazy, Suspense, useState, type ComponentType } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Route, Routes } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { BottomNav } from '../../components/ui';
import { AuthContext } from '../../lib/auth';
import { communitySession, type CommunityFeed, type CommunityPost } from '../../lib/community';
import { goalProgressKey, goalsKey, monthStart, nextMonthStart, type Goal } from '../../lib/goals';
import { monthRecapKey, type MonthRecap } from '../../lib/monthReview';
import { defaultReaderSettings, type readerContent } from '../../lib/quranReader';
import type { Wrapped } from '../../lib/wrapped';
import { onboardingKey } from '../../lib/onboardingState';
import { wrapExtrasKey, type WrapExtras } from '../../lib/yearWrap';
import { profileKey } from '../../lib/you';
import { DetailView } from '../feed/Pages';
import { MushafReader } from '../quran/Reader';
import { PREVIEW_LAYOUT, PREVIEW_PAGES, PREVIEW_SURAHS } from './quranPreviewPages';

/**
 * /dev/looks-states/... (TH-01): states no other preview shows, with made-up data and no sign-in.
 * scripts/looks/states drives them in Plain, Dawn and Dusk. The screens are the real ones.
 *   recap/2026-11-01 and wrapped/2026   the month recap and the year's Wrapped (?long, ?review, ?early)
 *   goals, goals/g1/edit, goals/n1/edit long goal and action titles (n1: next month's)
 *   family                              long names in the family space and thread
 *   community                           Community with the family's circles and the tabs (?nofamily: not in one yet)
 *   reader                              the recitation player, with a reciter chosen (?silent: none for this page)
 *   post/:media                         a rant with photo-1, photo-2, photo-4, voice, or failed media
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' as const };
const USER = { id: 'me', email: 'member@example.test' };
const LONG_NAME = 'Abdulrahmaniyyah-Oluwaseunfunmi';
const LONG_TITLE = 'Finish memorising Surah Al-Baqarah with tajwid and revise every page with my teacher before Ramadan begins, in shaa Allah';
const LONG_WORD = 'Alhamdulillahirabbilalameenalhamdulillahirabbilalameen';

const screen = (load: () => Promise<{ Component: ComponentType }>) => lazy(() => load().then((m) => ({ default: m.Component })));
const MonthReview = screen(() => import('../goals/MonthReview'));
const WrappedScreen = screen(() => import('../goals/Wrapped'));
const Goals = screen(() => import('../tabs/Goals'));
const GoalEditor = screen(() => import('../goals/GoalEditor'));
const Community = screen(() => import('../tabs/Community'));
const FamilySpace = screen(() => import('../community/FamilySpace'));

const iso = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

function seed(qc: QueryClient, params: URLSearchParams) {
  const long = params.has('long');
  qc.setQueryData(profileKey(USER.id), {
    id: USER.id, first_name: LONG_NAME, gender: 'sister', time_zone: 'Africa/Lagos',
    family_visibility_at: iso(900), deletion_requested_at: null, created_at: params.has('new') ? '2026-12-30T09:00:00Z' : '2026-01-01T09:00:00Z',
  });
  qc.setQueryData(onboardingKey(SPACE.id, USER.id), { step: 6, focus: [], blockers: [], completed_at: iso(900), from_old_app: false });
  qc.setQueryData(['inbox-unread', USER.id], 3);

  const recap: MonthRecap = {
    month: '2026-11-01', ready: !params.has('early'), days_on_track: 24, days_counted: 30, perfect_days: 11,
    goals: [
      { id: 'g1', title: long ? LONG_TITLE : 'Pray all five on time', pillar: 'faith', target: 150, unit: 'prayers on time', progress: 141, pct: 94, hit: true },
      { id: 'g2', title: long ? LONG_WORD : 'Walk 8,000 steps a day', pillar: 'health', target: 30, unit: 'days', progress: 12, pct: 40, hit: false },
      { id: 'g3', title: 'Finish the Arabic course', pillar: 'learning', target: 12, unit: 'lessons', progress: 12, pct: 100, hit: true },
      { id: 'g4', title: 'Ship the new website', pillar: 'work', target: 1, unit: 'launch', progress: 0, pct: 0, hit: false },
    ],
    review: params.has('review')
      ? { worked: 'Fajr with my father every morning.', fell_short: 'I walked less once the rain started.', change: 'Walk straight after Asr, before dinner.', saved_at: iso(5) } : null,
  };
  qc.setQueryData(monthRecapKey(SPACE.id, USER.id, '2026-11-01'), recap);
  // ?new: someone who joined as the year was ending, with no days yet.
  const fresh = params.has('new');
  qc.setQueryData(['wrapped', SPACE.id, USER.id, 2026], (fresh
    ? { year: 2026, days_on_track: 0, days_counted: 0, perfect_days: 0, best_streak: 0, xp: 0, belts: [], goals_set: 3, goals_hit: 0 }
    : { year: 2026, days_on_track: long ? 1204 : 280, days_counted: long ? 1461 : 330, perfect_days: 64, best_streak: 41, xp: 12_480,
      belts: long ? ['yellow', 'green', 'blue', 'brown', 'black'] : ['yellow', 'green'], goals_set: 38, goals_hit: 29 }) satisfies Wrapped);
  qc.setQueryData(wrapExtrasKey(SPACE.id, USER.id, 2026), (fresh ? { ticks: 0, top: null, months: Array.from({ length: 12 }, () => 0), comebacks: 0 }
    : { ticks: long ? 12_480 : 1984, top: { title: long ? LONG_WORD : 'Read two pages of Qur’an', times: 212 },
      months: [19, 22, 17, 24, 26, 21, 25, 28, 23, 26, 25, 24], comebacks: 14 }) satisfies WrapExtras);

  const now = new Date();
  const month = monthStart(now);
  const goal = (id: string, pillar: Goal['pillar'], title: string, position: number, action: string): Goal => ({
    id, month, pillar, title, why: position === 0 ? LONG_TITLE : null, target_value: 150, target_unit: 'pages revised with my teacher', position, dropped_from: null,
    actions: [
      { id: id + 'a', title: action, schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: true },
      { id: id + 'b', title: 'Evening muhasabah', schedule: 'days', days: [1, 2, 3, 4, 5], anchor: 'at_time', at_time: '21:30', must: false },
    ],
  });
  qc.setQueryData(goalsKey(SPACE.id, USER.id, month), [
    goal('g1', 'faith', LONG_TITLE, 0, 'Revise the last ten pages aloud, then listen to the same pages once'),
    goal('g2', 'health', LONG_WORD, 1, LONG_WORD),
  ]);
  qc.setQueryData(goalProgressKey(SPACE.id, USER.id, month), new Map([['g1', 63]]));
  // Next month's goal is the one that can be changed on the month's last afternoon.
  const next = nextMonthStart(now);
  qc.setQueryData(goalsKey(SPACE.id, USER.id, next), [{ ...goal('n1', 'faith', LONG_TITLE, 0, LONG_WORD), month: next }]);
  qc.setQueryData(['goal-months', SPACE.id, USER.id, month], []);

  const members = [USER.id, 'u1', 'u2', 'u3'].map((id, i) => ({
    userId: id, firstName: i === 2 ? 'Halimah' : LONG_NAME, gender: 'sister' as const,
  }));
  const noFamily = new URLSearchParams(window.location.search).has('nofamily');
  qc.setQueryData(['my-family', SPACE.id, USER.id], noFamily ? null : {
    id: 'fam-1', name: 'Al-Muhsinina wal-Muhsinat of Lagos Island', members, pairs: [{ id: 'p1', a: USER.id, b: 'u1', kind: 'buddy' }],
  });
  qc.setQueryData(['family-space', SPACE.id, USER.id], {
    id: 'fam-1', name: 'Al-Muhsinina wal-Muhsinat of Lagos Island', target: 80, week_pct: 74,
    members: members.map((m, i) => ({
      user_id: m.userId, first_name: m.firstName, me: i === 0, buddy: i === 1, pct: [100, 80, null, 40][i] ?? null, quiet_days: i === 3 ? 4 : 0,
    })),
  });
  qc.setQueryData(['community', SPACE.id, USER.id, 'rant', 1, communitySession()], {
    more: false, can_moderate: false, prompt: "What's weighing on you today?",
    posts: [{
      id: 'sample', kind: 'rant', author: 'Aisha', anonymous: false, family: false, created_at: iso(1), me: false, followed: false,
      body: 'Work ate my whole day. Missed my walk again. Starting fresh tomorrow.', reaction_count: 14, reacted: false, reply_count: 5,
    }],
  } satisfies CommunityFeed);
  qc.setQueryData(['family-thread', 'fam-1'], [
    { id: 'p1', author_id: null, kind: 'prompt', body: "Monday check-in: what's the one thing you're focusing on this week?", created_at: iso(30) },
    { id: 'p2', author_id: 'u1', kind: 'text', body: LONG_TITLE + '. ' + LONG_WORD, created_at: iso(28) },
    { id: 'p3', author_id: USER.id, kind: 'text', body: 'https://example.test/' + LONG_WORD, created_at: iso(3) },
  ]);
}

/** A minute of silence as a WAV file, so a player has something real to load. */
function silence(seconds = 60): Blob {
  const rate = 8000;
  const size = rate * seconds;
  const view = new DataView(new ArrayBuffer(44 + size));
  const text = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + size, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate, true);
  view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, 'data'); view.setUint32(40, size, true);
  for (let i = 0; i < size; i += 1) view.setUint8(44 + i, 128);
  return new Blob([view], { type: 'audio/wav' });
}

function Reader() {
  const [silent] = useState(() => new URLSearchParams(window.location.search).has('silent'));
  const [audio] = useState(() => URL.createObjectURL(silence()));
  const load: typeof readerContent = async <T,>(path: string) => {
    if (path === '/v1/reciters') return [{ id: 7, name: 'Sample reciter', style: 'Murattal' }, { id: 8, name: 'Second sample reciter', style: null }] as T;
    const page = Number(/\/v1\/mushaf\/(\d+)/.exec(path)?.[1]);
    const verses = (PREVIEW_PAGES[page] ?? PREVIEW_PAGES[1]!).map((verse) => ({
      ...verse, audio: silent ? null : audio, segments: [[1, 0, 600_000]] as [number, number, number][],
    }));
    return { page, juz: page === 604 ? 30 : 1, verses, surahs: PREVIEW_SURAHS[page] ?? PREVIEW_SURAHS[1], ...(PREVIEW_LAYOUT[page] ?? PREVIEW_LAYOUT[1]) } as T;
  };
  return <MushafReader backTo="/dev/looks" load={load}
    data={{
      progress: { today: '2026-11-30', start_page: 1, page: 604, today_pages: 0, month_pages: 46, monthly_goal: 60, focus: 'Surah Al-Mulk', unit: 'ayat', target: 30, memorised: 12, streak: 4 },
      preferences: { ...defaultReaderSettings, reciter: 7 }, action: null, actions: [],
    }}
    onSettings={async () => undefined} onLink={async () => undefined} onSave={async () => undefined} onReload={() => undefined} />;
}

/** A made-up picture: a sky, a hill and a sun, drawn here. No photograph of anyone or anywhere. */
async function picture(n: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 800; canvas.height = [1000, 600, 800, 1200][n] ?? 1000;
  const c = canvas.getContext('2d')!;
  const sky = c.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, ['#23395d', '#ffffff', '#101010', '#f4b860'][n] ?? '#23395d');
  sky.addColorStop(1, ['#f2a65a', '#dfe7ec', '#3d3d3d', '#b04a2f'][n] ?? '#f2a65a');
  c.fillStyle = sky; c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#ffd98a'; c.fillRect(500, canvas.height * 0.3, 120, 120);
  c.fillStyle = '#1f4d3a'; c.fillRect(0, canvas.height * 0.75, canvas.width, canvas.height * 0.25);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no picture'))), 'image/png'));
}

function Post({ media }: { media: string }) {
  const photos = Number(/^photo-([124])$/.exec(media)?.[1] ?? (media === 'failed' ? 2 : 0));
  const post: CommunityPost = {
    id: 'sample-media', kind: 'rant', author: LONG_NAME, anonymous: false, family: false, created_at: iso(2),
    body: LONG_TITLE + '. Rain all morning, so we walked after Asr instead and it was worth the wait.', me: false, followed: true,
    reaction_count: 1204, reacted: true, reply_count: 1, images: photos, attachment: photos ? 'post_image' : 'community_voice_note',
  };
  return <div style={{ maxWidth: 850, margin: '0 auto' }}>
    <DetailView base="/dev/community" write={async () => undefined}
      detail={{ post, replies: [{ id: 'r1', parent_id: null, author: LONG_NAME, body: 'Ma shaa Allah. ' + LONG_WORD }] }}
      loadMedia={async (_post, n) => {
        if (media === 'failed') throw new Error('No sample attachment');
        return photos ? picture(n) : silence();
      }} />
    <BottomNav />
  </div>;
}

export function Component() {
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, refetchInterval: false, retry: false } } });
    seed(qc, new URLSearchParams(window.location.search));
    return qc;
  });
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          <Suspense fallback={null}>
            <Routes>
              <Route path="reader" element={<Reader />} />
              {['photo-1', 'photo-2', 'photo-4', 'voice', 'failed'].map((media) => <Route key={media} path={'post/' + media} element={<Post media={media} />} />)}
              <Route path="*" element={<div data-wmt-app-main="" style={{ maxWidth: 600, margin: '0 auto' }}><Screens /></div>} />
            </Routes>
          </Suspense>
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

function Screens() {
  return (
    <Routes>
      <Route path="recap/:month" element={<MonthReview />} />
      <Route path="wrapped/:year" element={<WrappedScreen />} />
      <Route path="goals" element={<><Goals /><BottomNav /></>} />
      <Route path="goals/:id/edit" element={<GoalEditor />} />
      <Route path="family" element={<FamilySpace />} />
      <Route path="community" element={<><Community /><BottomNav /></>} />
    </Routes>
  );
}
