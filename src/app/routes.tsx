import { Navigate, type RouteObject } from 'react-router-dom';
import { NotFound } from '../routes/NotFound';

import * as Today from '../routes/tabs/Today';
import { Home, Info as WebsiteInfo } from '../routes/website/Website';

// Today still starts with the app bundle. The other routes load their own chunks.
export const routes: RouteObject[] = [
  { path: '/', Component: Home, errorElement: <NotFound /> },
  ...['/about', '/how-it-works', '/rules'].map((path) => ({
    path, Component: WebsiteInfo,
  })),
  { path: '/join/:season', lazy: () => import('../routes/website/JoinSeason').then(({ JoinSeason }) => ({ Component: JoinSeason })) },
  { path: '/2027', element: <Navigate to="/join/2027" replace /> },
  { path: '/dev/website', Component: Home },
  { path: '/dev/join/:season', lazy: () => import('../routes/website/JoinSeason').then(({ JoinSeason }) => ({ Component: () => <JoinSeason preview /> })) },
  {
    // Signed-in members of a Space only (F-06); everyone else goes to sign in.
    lazy: () => import('./AppGate').then(({ AppGate }) => ({ Component: AppGate })),
    errorElement: <NotFound />,
    children: [
      // Keep legacy member bookmarks behind the same gate as their destinations.
      { path: '/dashboard', element: <Navigate to="/today" replace /> },
      { path: '/checklist', element: <Navigate to="/today" replace /> },
      { path: '/finance/*', element: <Navigate to="/grow/money" replace /> },
      { path: '/more', element: <Navigate to="/you" replace /> },
      { path: '/today', Component: Today.Component },
      { path: '/today/week', lazy: () => import('../routes/story/Story') },
      // D-04: Close your day.
      { path: '/today/close', lazy: () => import('../routes/close/Close') },
      // D-11: the first 10 days.
      { path: '/welcome', element: <Navigate to="/welcome/1" replace /> },
      { path: '/welcome/:step', lazy: () => import('../routes/welcome/Welcome') },
      // D-05: one missed-day item (voice note or donation proof).
      { path: '/notifications', lazy: () => import('../routes/notifications/Notifications') },
      { path: '/today/item/:id', lazy: () => import('../routes/missed/MissItem') },
      { path: '/goals', lazy: () => import('../routes/tabs/Goals') },
      { path: '/goals/year', lazy: () => import('../routes/tabs/Goals') },
      { path: '/goals/archive', lazy: () => import('../routes/tabs/Goals') },
      // D-01: add, edit and plan (07 Part B: /goals/:id/edit, /goals/plan).
      // G-13: the year Wrapped.
      { path: '/goals/wrapped/:year', lazy: () => import('../routes/goals/Wrapped') },
      // G-13: the month review.
      { path: '/goals/review/:month', lazy: () => import('../routes/goals/MonthReview') },
      { path: '/goals/new', lazy: () => import('../routes/goals/GoalEditor') },
      { path: '/goals/plan', lazy: () => import('../routes/goals/PlanMonth') },
      { path: '/goals/:id/edit', lazy: () => import('../routes/goals/GoalEditor') },
      { path: '/community/new', lazy: () => import('../routes/feed/Pages').then(({ NewPost }) => ({ Component: NewPost })) },
      { path: '/community/post/:id', lazy: () => import('../routes/feed/Pages').then(({ Post }) => ({ Component: Post })) },
      { path: '/community/moderation', lazy: () => import('../routes/feed/Pages').then(({ Moderation }) => ({ Component: Moderation })) },
      { path: '/community', lazy: () => import('../routes/tabs/Community') },
      // D-07: the family space (07 Part B) and, for owners and admins, building families.
      { path: '/community/family', lazy: () => import('../routes/community/FamilySpace') },
      { path: '/admin/families', lazy: () => import('../routes/admin/Families') },
      // D-12: free days (DEC-17).
      { path: '/admin/free-days', lazy: () => import('../routes/admin/FreeDays') },
      // A-01: the missed-day queue.
      { path: '/admin/missed-days', lazy: () => import('../routes/admin/MissedDays') },
      // D-20: requests for more time (only the owner decides).
      { path: '/admin/extensions', lazy: () => import('../routes/admin/Extensions') },
      { path: '/admin/payments', lazy: () => import('../routes/admin/Payments') },
      { path: '/admin/members', lazy: () => import('../routes/admin/Members') },
      { path: '/grow', element: <Navigate to="/grow/quran" replace /> },
      { path: '/grow/quran/focus', lazy: () => import('../routes/quran/Focus') },
      { path: '/grow/quran/index', lazy: () => import('../routes/quran/ReaderIndex') },
      { path: '/grow/quran/memorise', lazy: () => import('../routes/quran/Memorise') },
      { path: '/grow/quran/read', lazy: () => import('../routes/quran/Reader') },
      { path: '/grow/quran/revision', lazy: () => import('../routes/quran/Quran').then(({ Quran }) => ({ Component: () => <Quran screen="revision" /> })) },
      { path: '/grow/quran/check', lazy: () => import('../routes/quran/Quran').then(({ Quran }) => ({ Component: () => <Quran screen="recitation" /> })) },
      { path: '/grow/learn/:course', lazy: () => import('../routes/learn/Course') },
      { path: '/grow/money/donations', lazy: () => import('../routes/donations/History') },
      { path: '/grow/money/:screen/:entry?', lazy: () => import('../routes/money/Money') },
      { path: '/grow/:section', lazy: () => import('../routes/tabs/Grow') },
      { path: '/you', lazy: () => import('../routes/tabs/You') },
      // G-10: settings, data download and account deletion (07 C18).
      { path: '/you/settings', lazy: () => import('../routes/you/Settings') },
      // PAY-02: plan, Pay with Paystack Popup, payments.
      { path: '/you/membership', lazy: () => import('../routes/you/Membership') },
      // G-06: certificates, each printable with its public code.
      { path: '/you/certificates', lazy: () => import('../routes/certificates/Certificates') },
      { path: '/you/certificates/:id', lazy: () => import('../routes/certificates/Certificate') },
      { path: '/you/delete', lazy: () => import('../routes/you/DeleteAccount') },
      // D-06: leave and grace (07 C6).
      { path: '/you/grace', lazy: () => import('../routes/grace/Grace') },
      { path: '/you/grace/comeback', lazy: () => import('../routes/grace/Comeback') },
      { path: '/you/grace/pause', lazy: () => import('../routes/grace/Pause') },
    ],
  },
  // Sign in (07 C20) and joining a Space by invite link (F-06).
  ...['/signup', '/login', '/forgot-password'].map((path) => ({
    path, element: <Navigate to="/signin" replace />,
  })),
  { path: '/signin', lazy: () => import('../routes/auth/SignIn') },
  { path: '/signin/code', lazy: () => import('../routes/auth/SignInCode') },
  { path: '/auth/callback', lazy: () => import('../routes/auth/AuthCallback') },
  { path: '/invite/:code', lazy: () => import('../routes/auth/Invite') },
  // Public pages. /privacy and /terms are linked from Google's sign-in screen: keep these addresses.
  { path: '/privacy', lazy: () => import('../routes/public/Privacy') },
  { path: '/terms', lazy: () => import('../routes/public/Terms') },
  // G-06: anyone can check a certificate's code.
  { path: '/verify/:code', lazy: () => import('../routes/certificates/Verify') },
  { path: '/contact', lazy: () => import('../routes/public/Contact') },
  { path: '/dev/admin-payments', lazy: () => import('../routes/dev/PaymentsPreview') },
  { path: '/dev/quran-focus', lazy: () => import('../routes/dev/QuranFocusPreview') },
  { path: '/dev/quran/:screen?', lazy: () => import('../routes/dev/QuranPreview') },
  { path: '/dev/learn/:course?', lazy: () => import('../routes/dev/LearnPreview') },
  { path: '/dev/donations/:screen?', lazy: () => import('../routes/dev/DonationsPreview') },
  { path: '/dev/money/:screen?/:entry?', lazy: () => import('../routes/dev/MoneyPreview') },
  { path: '/dev/community/:screen?/:id?', lazy: () => import('../routes/dev/CommunityPreview') },
  { path: '/dev/brand', lazy: () => import('../routes/dev/Brand').then((m) => ({ Component: m.Brand })) },
  { path: '/dev/sentry', lazy: () => import('../routes/dev/Sentry').then((m) => ({ Component: m.SentryCheck })) },
  { path: '/dev/bitrate', lazy: () => import('../routes/dev/Bitrate').then((m) => ({ Component: m.Bitrate })) },
  { path: '/dev/voice', lazy: () => import('../routes/dev/Voice').then((m) => ({ Component: m.Voice })) },
  {
    path: '/dev/goals',
    lazy: () => import('../routes/dev/GoalsPreview').then((m) => ({ Component: m.GoalsPreview })),
    children: [
      { index: true, lazy: () => import('../routes/tabs/Goals') },
      { path: 'new', lazy: () => import('../routes/goals/GoalEditor') },
      { path: 'plan', lazy: () => import('../routes/goals/PlanMonth') },
      { path: ':id/edit', lazy: () => import('../routes/goals/GoalEditor') },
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
  // G-11: the share cards as images.
  { path: '/dev/share', lazy: () => import('../routes/dev/SharePreview') },
  // Muheez (6 Dec): the ayah share card, both sizes, short and long ayah.
  { path: '/dev/ayah-card', lazy: () => import('../routes/dev/AyahCardPreview') },
  {
    path: '/dev/today',
    lazy: () => import('../routes/dev/TodayPreview').then((m) => ({ Component: m.TodayPreview })),
    children: [
      { index: true, lazy: () => import('../routes/today/Today') },
      { path: 'item/:id', lazy: () => import('../routes/missed/MissItem') },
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
      { path: 'members', lazy: () => import('../routes/admin/Members') },
    ],
  },
  { path: '/dev/weekly-story', lazy: () => import('../routes/dev/StoryPreview') },
  { path: '/dev/components', lazy: () => import('../routes/dev/Components').then((m) => ({ Component: m.Components })) },
  { path: '*', element: <NotFound /> },
];
