import { Navigate, type RouteObject } from 'react-router-dom';
import { NotFound } from '../routes/NotFound';
import { RouteError } from '../routes/RouteError';
import type { RouteTitle } from './RouteFocus';

import { Home, Info as WebsiteInfo, ManifestoPage } from '../routes/website/Website';

const growTitle: RouteTitle = ({ section }) =>
  `${{ quran: "Qur'an", learn: 'Learn', money: 'Money' }[section ?? ''] ?? 'Grow'} · Grow`;

const storeRoutes = (base: string): RouteObject[] => [
  { path: base, lazy: () => import('../routes/store/Store') },
  { path: `${base}/bag`, lazy: () => import('../routes/store/Bag') },
  { path: `${base}/order/:code`, lazy: () => import('../routes/store/Order') },
  { path: `${base}/:slug`, lazy: () => import('../routes/store/Product') },
];

// Member routes, including Today, load their own chunks; the public website does not need them.
export const routes: RouteObject[] = [
  { path: '/', Component: Home, errorElement: <RouteError /> },
  ...['/about', '/how-it-works', '/rules'].map((path) => ({
    path, Component: WebsiteInfo,
  })),
  // MAN-01: the manifesto on the website.
  { path: '/manifesto', Component: ManifestoPage },
  { path: '/join/:season', lazy: () => import('../routes/website/JoinSeason').then(({ JoinSeason }) => ({ Component: JoinSeason })) },
  { path: '/2027', element: <Navigate to="/join/2027" replace /> },
  { path: '/dev/website', Component: Home },
  { path: '/dev/join/:season', lazy: () => import('../routes/website/JoinSeason').then(({ JoinSeason }) => ({ Component: () => <JoinSeason preview /> })) },
  {
    // Signed-in members of a Space only (F-06); everyone else goes to sign in.
    lazy: () => import('./AppGate').then(({ AppGate }) => ({ Component: AppGate })),
    errorElement: <RouteError />,
    children: [
      // Keep legacy member bookmarks behind the same gate as their destinations.
      { path: '/dashboard', element: <Navigate to="/today" replace /> },
      { path: '/checklist', element: <Navigate to="/today" replace /> },
      { path: '/finance/*', element: <Navigate to="/grow/money" replace /> },
      { path: '/more', element: <Navigate to="/you" replace /> },
      { handle: { title: "Today" }, path: '/today', lazy: () => import('../routes/tabs/Today') },
      { handle: { title: "Your week" }, path: '/today/week', lazy: () => import('../routes/story/Story') },
      // D-04: Close your day.
      { handle: { title: "Close your day" }, path: '/today/close', lazy: () => import('../routes/close/Close') },
      // D-11: the first 10 days.
      { path: '/welcome', element: <Navigate to="/welcome/1" replace /> },
      { handle: { title: "Welcome" }, path: '/welcome/:step', lazy: () => import('../routes/welcome/Welcome') },
      // D-05: one missed-day item (voice note or donation proof).
      { handle: { title: "Notifications" }, path: '/notifications', lazy: () => import('../routes/notifications/Notifications') },
      { handle: { title: "Missed day" }, path: '/today/item/:id', lazy: () => import('../routes/missed/MissItem') },
      // D-21: a missed day reopened by "I slept off".
      { handle: { title: "I slept off" }, path: '/today/slept-off/:day', lazy: () => import('../routes/grace/SleptOffDay') },
      { handle: { title: "Goals" }, path: '/goals', lazy: () => import('../routes/tabs/Goals') },
      { handle: { title: "Year · Goals" }, path: '/goals/year', lazy: () => import('../routes/tabs/Goals') },
      { handle: { title: "Past goals" }, path: '/goals/archive', lazy: () => import('../routes/tabs/Goals') },
      // D-01: add, edit and plan (07 Part B: /goals/:id/edit, /goals/plan).
      // G-13: the year Wrapped.
      { handle: { title: "Your year" }, path: '/goals/wrapped/:year', lazy: () => import('../routes/goals/Wrapped') },
      // G-13: the month review.
      { handle: { title: "Month review" }, path: '/goals/review/:month', lazy: () => import('../routes/goals/MonthReview') },
      // G-WR: the weekly goals review (switched off per Space until Muheez turns it on).
      { handle: { title: "Weekly review" }, path: '/goals/week', lazy: () => import('../routes/goals/WeeklyReview') },
      { handle: { title: "New goal" }, path: '/goals/new', lazy: () => import('../routes/goals/GoalEditor') },
      { handle: { title: "Plan the month" }, path: '/goals/plan', lazy: () => import('../routes/goals/PlanMonth') },
      { handle: { title: "Edit goal" }, path: '/goals/:id/edit', lazy: () => import('../routes/goals/GoalEditor') },
      { handle: { title: "New post · Community" }, path: '/community/new', lazy: () => import('../routes/feed/Pages').then(({ NewPost }) => ({ Component: NewPost })) },
      { handle: { title: "Post · Community" }, path: '/community/post/:id', lazy: () => import('../routes/feed/Pages').then(({ Post }) => ({ Component: Post })) },
      { handle: { title: "Moderation queue" }, path: '/community/moderation', lazy: () => import('../routes/feed/Pages').then(({ Moderation }) => ({ Component: Moderation })) },
      { handle: { title: "Community" }, path: '/community', lazy: () => import('../routes/tabs/Community') },
      // G-02 slice 2: a season's standings.
      { handle: { title: "Season · Community" }, path: '/community/seasons/:id', lazy: () => import('../routes/seasons/SeasonPage') },
      // D-07: the family space (07 Part B) and, for owners and admins, building families.
      { handle: { title: "Family" }, path: '/community/family', lazy: () => import('../routes/community/FamilySpace') },
      // F-10 (#263): owners and admins pass a second sign-in step (authenticator app) first.
      {
        lazy: () => import('./AdminMfaGate').then(({ AdminMfaGate }) => ({ Component: AdminMfaGate })),
        children: [
          { handle: { title: "Families · Admin" }, path: '/admin/families', lazy: () => import('../routes/admin/Families') },
          // D-12: free days (DEC-17).
          { handle: { title: "Free days · Admin" }, path: '/admin/free-days', lazy: () => import('../routes/admin/FreeDays') },
          // A-01: the missed-day queue.
          { handle: { title: "Missed days · Admin" }, path: '/admin/missed-days', lazy: () => import('../routes/admin/MissedDays') },
          // D-20: requests for more time (only the owner decides).
          { handle: { title: "Extensions · Admin" }, path: '/admin/extensions', lazy: () => import('../routes/admin/Extensions') },
          // D-21: every "I slept off" in the Space.
          { handle: { title: "I slept off · Admin" }, path: '/admin/slept-off', lazy: () => import('../routes/admin/SleptOff') },
          // G-05: the coin shop's requests, rewards and stock (behind the coin_shop flag).
          { handle: { title: "Coin shop · Admin" }, path: '/admin/shop', lazy: () => import('../routes/admin/Shop') },
          // G-05b: the merch store's orders, products and stock (behind the merch_store flag).
          { handle: { title: "Merch store · Admin" }, path: '/admin/store', lazy: () => import('../routes/admin/Store') },
          // Dec-58: what members reported from Settings.
          { handle: { title: "Problems · Admin" }, path: '/admin/problems', lazy: () => import('../routes/admin/Problems') },
          // MT-02: the owner's settings for the Space (behind the owner_settings flag).
          { handle: { title: "Space settings · Admin" }, path: '/admin/space', lazy: () => import('../routes/admin/Space') },
          // MT-05: the platform console, for WMT's owner (behind the platform_console flag).
          { handle: { title: "All Spaces · Admin" }, path: '/admin/platform', lazy: () => import('../routes/admin/Platform') },
          { handle: { title: "Payments · Admin" }, path: '/admin/payments', lazy: () => import('../routes/admin/Payments') },
          { handle: { title: "Members · Admin" }, path: '/admin/members', lazy: () => import('../routes/admin/Members') },
        ],
      },
      { path: '/grow', element: <Navigate to="/grow/quran" replace /> },
      { handle: { title: 'Memorise · Grow' }, path: '/grow/quran/memorise', lazy: () => import('../routes/quran/Memorise') },
      { handle: { title: "Focus · Qur'an · Grow" }, path: '/grow/quran/focus', lazy: () => import('../routes/quran/Focus') },
      { handle: { title: "Find a page · Qur'an · Grow" }, path: '/grow/quran/index', lazy: () => import('../routes/quran/ReaderIndex') },
      { handle: { title: "Qur'an reader · Grow" }, path: '/grow/quran/read', lazy: () => import('../routes/quran/Reader') },
      { handle: { title: "Revision bank · Grow" }, path: '/grow/quran/revision', lazy: () => import('../routes/quran/Quran').then(({ Quran }) => ({ Component: () => <Quran screen="revision" /> })) },
      { handle: { title: "Recitation check · Grow" }, path: '/grow/quran/check', lazy: () => import('../routes/quran/Quran').then(({ Quran }) => ({ Component: () => <Quran screen="recitation" /> })) },
      { handle: { title: "Course · Learn · Grow" }, path: '/grow/learn/:course', lazy: () => import('../routes/learn/Course') },
      { handle: { title: "Donations · Money · Grow" }, path: '/grow/money/donations', lazy: () => import('../routes/donations/History') },
      { handle: { title: "Money · Grow" }, path: '/grow/money/:screen/:entry?', lazy: () => import('../routes/money/Money') },
      { handle: { title: growTitle }, path: '/grow/:section', lazy: () => import('../routes/tabs/Grow') },
      { handle: { title: "You" }, path: '/you', lazy: () => import('../routes/tabs/You') },
      // G-10: settings, data download and account deletion (07 C18).
      { handle: { title: "Settings" }, path: '/you/settings', lazy: () => import('../routes/you/Settings') },
      // G-05: rewards for earned coins (behind the coin_shop flag).
      { handle: { title: "Coin shop" }, path: '/you/shop', lazy: () => import('../routes/shop/Shop') },
      // MAN-01: the manifesto, from Settings → About.
      { handle: { title: "Our manifesto" }, path: '/you/manifesto', lazy: () => import('../routes/manifesto/Manifesto') },
      // PAY-02: plan, Pay with Paystack Popup, payments.
      { handle: { title: "Membership" }, path: '/you/membership', lazy: () => import('../routes/you/Membership') },
      // G-06: certificates, each printable with its public code.
      { handle: { title: "Certificates" }, path: '/you/certificates', lazy: () => import('../routes/certificates/Certificates') },
      { handle: { title: "Certificate" }, path: '/you/certificates/:id', lazy: () => import('../routes/certificates/Certificate') },
      // G-18: a medal for each certificate, to turn over in 3D (behind VITE_MEDALS).
      { handle: { title: "Medals" }, path: '/you/medals', lazy: () => import('../routes/medals/Medals').then((m) => ({ Component: m.MedalsRoute })) },
      { handle: { title: "Medal" }, path: '/you/medals/:id', lazy: () => import('../routes/medals/Medals').then((m) => ({ Component: m.MedalRoute })) },
      { handle: { title: "Delete account" }, path: '/you/delete', lazy: () => import('../routes/you/DeleteAccount') },
      // D-06: leave and grace (07 C6).
      { handle: { title: "Leave and grace" }, path: '/you/grace', lazy: () => import('../routes/grace/Grace') },
      { handle: { title: "Come back" }, path: '/you/grace/comeback', lazy: () => import('../routes/grace/Comeback') },
      { handle: { title: "Pause" }, path: '/you/grace/pause', lazy: () => import('../routes/grace/Pause') },
    ],
  },
  // Sign in (07 C20) and joining a Space by invite link (F-06).
  ...['/signup', '/login', '/forgot-password'].map((path) => ({
    path, element: <Navigate to="/signin" replace />,
  })),
  { path: '/signin', lazy: () => import('../routes/auth/SignIn') },
  { path: '/signin/code', lazy: () => import('../routes/auth/SignInCode') },
  { path: '/auth/callback', lazy: () => import('../routes/auth/AuthCallback') },
  // MT-01: start a Space of your own, with or without one already (behind the create_space flag).
  { path: '/spaces/new', lazy: () => import('../routes/spaces/NewSpace') },
  { path: '/dev/paused-space', lazy: () => import('../routes/dev/PausedSpacePreview') },
  { path: '/dev/new-space', lazy: () => import('../routes/dev/NewSpacePreview') },
  { path: '/invite/:code', lazy: () => import('../routes/auth/Invite') },
  // Public pages. /privacy and /terms are linked from Google's sign-in screen: keep these addresses.
  { path: '/privacy', lazy: () => import('../routes/public/Privacy') },
  { path: '/terms', lazy: () => import('../routes/public/Terms') },
  // G-06: anyone can check a certificate's code.
  { path: '/verify/:code', lazy: () => import('../routes/certificates/Verify') },
  { path: '/contact', lazy: () => import('../routes/public/Contact') },
  // G-05b: the merch store, open to everyone once the merch_store flag is on.
  ...storeRoutes('/store'),
  { path: '/dev/store', lazy: () => import('../routes/dev/StorePreview'), children: storeRoutes('/dev/store') },
  { path: '/dev/looks/*', lazy: () => import('../routes/dev/LooksPreview') },
  { path: '/dev/looks-states/*', lazy: () => import('../routes/dev/LooksStatesPreview') },
  { path: '/dev/admin-payments', lazy: () => import('../routes/dev/PaymentsPreview') },
  { path: '/dev/quran-focus', lazy: () => import('../routes/dev/QuranFocusPreview') },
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
    path: '/dev/goals',
    lazy: () => import('../routes/dev/GoalsPreview').then((m) => ({ Component: m.GoalsPreview })),
    children: [
      { index: true, lazy: () => import('../routes/tabs/Goals') },
      { path: 'year', lazy: () => import('../routes/tabs/Goals') },
      { path: 'archive', lazy: () => import('../routes/tabs/Goals') },
      { path: 'new', lazy: () => import('../routes/goals/GoalEditor') },
      { path: 'plan', lazy: () => import('../routes/goals/PlanMonth') },
      { path: ':id/edit', lazy: () => import('../routes/goals/GoalEditor') },
      { path: 'week', lazy: () => import('../routes/goals/WeeklyReview') },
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
      { path: 'membership', lazy: () => import('../routes/you/Membership') },
      { path: 'delete', lazy: () => import('../routes/you/DeleteAccount') },
      { path: 'free-days', lazy: () => import('../routes/admin/FreeDays') },
      { path: 'missed-days', lazy: () => import('../routes/admin/MissedDays') },
      { path: 'extensions', lazy: () => import('../routes/admin/Extensions') },
      { path: 'slept-off', lazy: () => import('../routes/admin/SleptOff') },
      { path: 'shop', lazy: () => import('../routes/shop/Shop') },
      { path: 'shop-admin', lazy: () => import('../routes/admin/Shop') },
      { path: 'members', lazy: () => import('../routes/admin/Members') },
      { path: 'space', lazy: () => import('../routes/admin/Space') },
      { path: 'platform', lazy: () => import('../routes/admin/Platform') },
      { path: 'store-admin', lazy: () => import('../routes/admin/Store') },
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
  { path: '*', element: <NotFound /> },
];
