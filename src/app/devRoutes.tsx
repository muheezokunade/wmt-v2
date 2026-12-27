import type { RouteObject } from 'react-router-dom';
import { RouteError } from '../routes/RouteError';
import { storeRoutes } from './storeRoutes';

/**
 * The /dev pages: every screen with made-up members and numbers, no sign-in, for pull request previews, staging and
 * local work (Muheez's phone tests use /dev/share-cards and /dev/weekly-story). DEV-PROD (#27, 18 Dec): the production
 * build leaves them out, routes and code, because /dev/store showed a pretend store with made-up prices to anyone on
 * the live site. src/app/routes.tsx checks too, but that alone leaves it to the build tool to notice the list is unused,
 * and Vite 8 doesn't: so the list itself is empty in production.
 */
export const devRoutes: RouteObject[] = import.meta.env.VITE_WMT_BUILD === 'production' ? [] : [
  { path: '/dev/website', lazy: async () => ({ Component: (await import('../routes/website/Website')).Home }) },
  // EVENTS: an event page with made-up data; registering saves nothing (?ended shows a closed event).
  { path: '/dev/events/:key?', lazy: () => import('../routes/dev/EventPreview') },
  { path: '/dev/admin-events', lazy: () => import('../routes/dev/AdminEventsPreview') },
  { path: '/dev/admin-sign-ups', lazy: () => import('../routes/dev/SignUpsPreview') },
  { path: '/dev/join/:season', lazy: () => import('../routes/website/JoinSeason').then(({ JoinSeason }) => ({ Component: () => <JoinSeason preview /> })) },
  { path: '/dev/paused-space', lazy: () => import('../routes/dev/PausedSpacePreview') },
  { path: '/dev/signed-up', lazy: () => import('../routes/dev/SignedUpPreview') }, // ADMIN-SIGNUPS (?none for an empty list)
  { path: '/dev/inactive', lazy: () => import('../routes/dev/InactivePreview') }, // DEACTIVATE
  { path: '/dev/new-space', lazy: () => import('../routes/dev/NewSpacePreview') },
  { path: '/dev/store', lazy: () => import('../routes/dev/StorePreview'), children: storeRoutes('/dev/store') },
  { path: '/dev/looks/*', lazy: () => import('../routes/dev/LooksPreview') },
  { path: '/dev/looks-states/*', lazy: () => import('../routes/dev/LooksStatesPreview') },
  { path: '/dev/admin-payments', lazy: () => import('../routes/dev/PaymentsPreview') },
  // FOCUS part 1: night and Al-Kahf, pictures for Muheez (no code behind them yet).
  { path: '/dev/focus-night/:screen?', lazy: async () => ({ Component: (await import('../routes/dev/FocusNightPreview')).default }) },
  // FOCUS-NIGHT: the real screens with made-up progress (?friday on /dev/tonight/home). They show with VITE_FOCUS_NIGHT on.
  { path: '/dev/tonight/:screen?', lazy: () => import('../routes/dev/TonightPreview') },
  // FOCUS-CHALLENGES: the real challenge screens with made-up people and progress. They show with VITE_FOCUS_CHALLENGES on.
  { path: '/dev/challenges/:screen?', lazy: () => import('../routes/dev/ChallengesPreview') },
  { path: '/dev/quran-focus', lazy: () => import('../routes/dev/QuranFocusPreview') },
  // FOCUS part 3 pictures: a plan to finish the Qur'an, sample data only.
  { path: '/dev/quran-plan/:screen?', lazy: () => import('../routes/dev/QuranPlanPreview') },
  // QURAN-PLAN: the real plan screens with made-up progress. They show with VITE_QURAN_PLAN on.
  { path: '/dev/plan/:screen?', lazy: () => import('../routes/dev/PlanPreview') },
  // RAMADAN: the real screens with a made-up family (the approved pictures are on c4-ramadan-pictures, /dev/ramadan).
  { path: '/dev/ramadan-live/:screen?/:juz?', lazy: () => import('../routes/dev/RamadanLivePreview') },
  { path: '/dev/quran/:screen?', lazy: () => import('../routes/dev/QuranPreview') },
  { path: '/dev/learn/:course?', lazy: () => import('../routes/dev/LearnPreview') },
  { path: '/dev/donations/:screen?', lazy: () => import('../routes/dev/DonationsPreview') },
  { path: '/dev/money/:screen?/:entry?', lazy: () => import('../routes/dev/MoneyPreview') },
  { path: '/dev/community/:screen?/:id?', lazy: () => import('../routes/dev/CommunityPreview') },
  { path: '/dev/brand', lazy: () => import('../routes/dev/Brand').then((m) => ({ Component: m.Brand })) },
  { path: '/dev/sentry', lazy: () => import('../routes/dev/Sentry').then((m) => ({ Component: m.SentryCheck })) },
  // The error screen (Reviewer, 12 Dec): a screen that always crashes, to see it.
  { path: '/dev/crash', Component: () => { throw new Error('A test crash (/dev/crash)'); }, errorElement: <RouteError /> },
  { path: '/dev/bitrate', lazy: () => import('../routes/dev/Bitrate').then((m) => ({ Component: m.Bitrate })) },
  { path: '/dev/voice', lazy: () => import('../routes/dev/Voice').then((m) => ({ Component: m.Voice })) },
  {
    path: '/dev/coach/:state?', // COACH
    lazy: () => import('../routes/dev/CoachPreview').then((m) => ({ Component: m.CoachPreview })),
    children: [{ index: true, lazy: () => import('../routes/goals/Coach') }],
  },
  {
    path: '/dev/goals',
    lazy: () => import('../routes/dev/GoalsPreview').then((m) => ({ Component: m.GoalsPreview })),
    children: [
      { index: true, lazy: () => import('../routes/tabs/Goals') },
      { path: 'year', lazy: () => import('../routes/tabs/Goals') },
      { path: 'archive', lazy: () => import('../routes/tabs/Goals') },
      { path: 'new', lazy: () => import('../routes/goals/GoalEditor') },
      { path: 'plan', lazy: () => import('../routes/goals/PlanMonth') },
      { path: ':id/edit', lazy: () => import('../routes/goals/GoalEditor') },
      { path: ':goalId/change/:taskId', lazy: () => import('../routes/goals/ChangeRequest') }, // CHANGE-REQUEST
      { path: 'week', lazy: () => import('../routes/goals/WeeklyReview') },
      { path: 'review/:month', lazy: () => import('../routes/goals/MonthReview') }, // FIRST-MONTH
    ],
  },
  {
    path: '/dev/family',
    lazy: () => import('../routes/dev/FamilyPreview').then((m) => ({ Component: m.FamilyPreview })),
    children: [
      { index: true, lazy: () => import('../routes/community/FamilySpace') },
      { path: 'admin', lazy: () => import('../routes/admin/Families') },
    ],
  },
  // G-11: every share card as the image members share, mint or ivory, fitted or at 1080×1920.
  { path: '/dev/share-cards', lazy: () => import('../routes/dev/ShareCardsPreview') },
  { path: '/dev/share', lazy: () => import('../routes/dev/ShareCardsPreview') },
  // Muheez (6 Dec): the ayah share card, both sizes, short and long ayah.
  { path: '/dev/ayah-card', lazy: () => import('../routes/dev/AyahCardPreview') },
  {
    path: '/dev/today',
    lazy: () => import('../routes/dev/TodayPreview').then((m) => ({ Component: m.TodayPreview })),
    children: [
      { index: true, lazy: () => import('../routes/today/Today') },
      { path: 'item/:id', lazy: () => import('../routes/missed/MissItem') },
      { path: 'missed/:day', lazy: () => import('../routes/missed/MissedDay') }, // MISSED-DAY-PAGE
      { path: 'slept-off/:day', lazy: () => import('../routes/grace/SleptOffDay') },
      { path: 'notifications', lazy: () => import('../routes/notifications/Notifications') },
      // D-18: Close your day with past entries.
      { path: 'close', lazy: () => import('../routes/close/Close') },
    ],
  },
  {
    path: '/dev/you',
    lazy: () => import('../routes/dev/YouPreview').then((m) => ({ Component: m.YouPreview })),
    children: [
      { index: true, lazy: () => import('../routes/tabs/You') },
      { path: 'settings', lazy: () => import('../routes/you/Settings') },
      { path: 'how-to', lazy: () => import('../routes/you/HowTo') },
      { path: 'membership', lazy: () => import('../routes/you/Membership') },
      { path: 'delete', lazy: () => import('../routes/you/DeleteAccount') },
      { path: 'free-days', lazy: () => import('../routes/admin/FreeDays') },
      { path: 'missed-days', lazy: () => import('../routes/admin/MissedDays') },
      { path: 'missed-days/day', lazy: () => import('../routes/admin/MemberMissedDay') }, // MISSED-DAY-PAGE
      { path: 'missed-days/undo', lazy: () => import('../routes/admin/UndoMissed') }, // UNDO-MISS
      { path: 'missed-days/late', lazy: () => import('../routes/admin/LateTicks') }, // SYNC-LATER part B
      { path: 'extensions', lazy: () => import('../routes/admin/Extensions') },
      { path: 'slept-off', lazy: () => import('../routes/admin/SleptOff') },
      // PAUSE-REQUEST: asking for a pause, and the admins' list.
      { path: 'pause', lazy: () => import('../routes/grace/Pause') },
      { path: 'pause-requests', lazy: () => import('../routes/admin/PauseRequests') },
      { path: 'requests', lazy: () => import('../routes/admin/PauseRequests') },
      { path: 'shop', lazy: () => import('../routes/shop/Shop') },
      { path: 'invite', lazy: () => import('../routes/you/InviteFriend') }, // INVITE-1
      { path: 'invites-admin', lazy: () => import('../routes/admin/Invites') }, // INVITE-1
      { path: 'history', lazy: () => import('../routes/you/History') }, // FINISH-YOU
      // SHOW-REWARDS: Medals and certificates.
      { path: 'certificates', lazy: () => import('../routes/certificates/Certificates') },
      // CERT-PDF: one certificate, to save as a picture.
      { path: 'certificates/:id', lazy: () => import('../routes/certificates/Certificate') },
      { path: 'shop-admin', lazy: () => import('../routes/admin/Shop') },
      { path: 'members', lazy: () => import('../routes/admin/Members') },
      { path: 'space', lazy: () => import('../routes/admin/Space') },
      { path: 'platform', lazy: () => import('../routes/admin/Platform') },
      { path: 'store-admin', lazy: () => import('../routes/admin/Store') },
      // UX-ADMIN (M-63): the admin home, its links pointing at these previews.
      { path: 'admin', lazy: () => Promise.all([import('../routes/admin/Home'), import('../routes/dev/devAdminHref')]).then(([m, f]) => ({ Component: () => <m.Component href={f.devAdminHref} /> })) },
      // MAN-01: Our manifesto.
      { path: 'manifesto', lazy: () => import('../routes/manifesto/Manifesto') },
    ],
  },
  // MAN-01: the family, then the manifesto, the last step of joining.
  {
    path: '/dev/welcome',
    lazy: () => import('../routes/dev/WelcomePreview').then((m) => ({ Component: m.WelcomePreview })),
    children: [{ path: ':step', lazy: () => import('../routes/welcome/Welcome') }],
  },
  // G-02 slice 2: the Seasons tab and a season page with sample data.
  {
    path: '/dev/seasons',
    lazy: () => import('../routes/dev/SeasonsPreview').then((m) => ({ Component: m.SeasonsPreview })),
    children: [
      { index: true, lazy: () => import('../routes/dev/SeasonsPreview').then((m) => ({ Component: m.SeasonsTabPreview })) },
      { path: ':id', lazy: () => import('../routes/seasons/SeasonPage') },
    ],
  },
  { path: '/dev/medals/:id?', lazy: () => import('../routes/dev/MedalsPreview') },
  { path: '/dev/weekly-story', lazy: () => import('../routes/dev/StoryPreview') },
  { path: '/dev/components', lazy: () => import('../routes/dev/Components').then((m) => ({ Component: m.Components })) },
  // UI-MOTION: the small animations with sample actions.
  { path: '/dev/motion', lazy: () => import('../routes/dev/MotionPreview').then((m) => ({ Component: m.default })) },
];
