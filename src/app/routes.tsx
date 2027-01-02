import { Navigate, redirect, type RouteObject } from 'react-router-dom';
import { NotFound } from '../routes/NotFound';
import { RouteError } from '../routes/RouteError';
import type { RouteTitle } from './routeTitle';
import { devRoutes } from './devRoutes';
import { storeRoutes } from './storeRoutes';

// The website's pages load when one is opened: a member on Today never needs them.
const website = () => import('../routes/website/Website');

const growTitle: RouteTitle = ({ section }) =>
  `${{ quran: "Qur'an", learn: 'Learn', money: 'Money', ...(import.meta.env.VITE_ADHKAAR === 'true' ? { adhkaar: 'Adhkaar' } : {}) }[section ?? ''] ?? 'Grow'} · Grow`;

// GOAL-STEPS: a goal in three steps, with the switch on.
const goalPage = () => import.meta.env.VITE_GOAL_STEPS === 'true' ? import('../routes/goals/GoalStepsPage') : import('../routes/goals/GoalEditor');

// Member routes, including Today, load their own chunks; the public website does not need them.
const pages: RouteObject[] = [
  { path: '/', lazy: () => website().then((m) => ({ Component: m.Home })) },
  ...['/about', '/how-it-works', '/rules'].map((path) => ({
    path, lazy: () => website().then((m) => ({ Component: m.Info })),
  })),
  // MAN-01: the manifesto on the website.
  { path: '/manifesto', lazy: () => website().then((m) => ({ Component: m.ManifestoPage })) },
  { path: '/join/:season', lazy: () => import('../routes/website/JoinSeason').then(({ JoinSeason }) => ({ Component: JoinSeason })) },
  { path: '/2027', element: <Navigate to="/join/2027" replace /> },
  // EVENTS: every event is data (Admin › Events); Goal-Setting Night is the first.
  { path: '/events/:key', lazy: () => import('../routes/website/EventPage').then(({ EventPage }) => ({ Component: EventPage })) },
  // EVENT-RECORDING: a few questions, then the recording, with the way to join under it.
  { path: '/events/:key/recording', lazy: () => import('../routes/website/RecordingPage').then(({ RecordingPage }) => ({ Component: RecordingPage })) },
  { path: '/goal-setting-night', element: <Navigate to="/events/goal-setting-night-2027" replace /> },
  {
    // Signed-in members of a Space only (F-06); everyone else goes to sign in.
    lazy: () => import('./AppGate').then(({ AppGate }) => ({ Component: AppGate })),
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
      // MISSED-DAY-PAGE: my own missed day, whole.
      { handle: { title: "What happened" }, path: '/today/missed/:day', lazy: () => import('../routes/missed/MissedDay') },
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
      { handle: { title: "New goal" }, path: '/goals/new', lazy: goalPage },
      // CHANGE-REQUEST: ask to change or delete an action outside the month-end window.
      { handle: { title: "Request a change · Goals" }, path: '/goals/:goalId/change/:taskId', lazy: () => import('../routes/goals/ChangeRequest') },
      { handle: { title: "Plan with me" }, path: '/goals/coach', lazy: () => import('../routes/goals/CoachOpen') }, // COACH
      { handle: { title: "Plan the month" }, path: '/goals/plan', lazy: () => import('../routes/goals/PlanMonth') },
      { handle: { title: "Edit goal" }, path: '/goals/:id/edit', lazy: goalPage },
      { handle: { title: "New post · Community" }, path: '/community/new', lazy: () => import('../routes/feed/Pages').then(({ NewPost }) => ({ Component: NewPost })) },
      { handle: { title: "Post · Community" }, path: '/community/post/:id', lazy: () => import('../routes/feed/Pages').then(({ Post }) => ({ Component: Post })) },
      // RANT-LINKEDIN: Saved posts, from the feed's ⋯.
      { handle: { title: "Saved posts · Community" }, path: '/community/saved', lazy: () => import('../routes/feed/Pages').then(({ Saved }) => ({ Component: Saved })) },
      { handle: { title: "Community" }, path: '/community', lazy: () => import('../routes/tabs/Community') },
      { handle: { title: "Leaderboard · Community" }, path: '/community/leaderboard', lazy: () => import('../routes/community/Leaderboard') },
      // G-02 slice 2: a season's standings.
      { handle: { title: "Season · Community" }, path: '/community/seasons/:id', lazy: () => import('../routes/seasons/SeasonPage') },
      // D-07: the family space (07 Part B) and, for owners and admins, building families.
      { handle: { title: "Family" }, path: '/community/family', lazy: () => import('../routes/community/FamilySpace') },
      // F-10 (#263): owners and admins pass a second sign-in step (authenticator app) first.
      {
        lazy: () => import('./AdminMfaGate').then(({ AdminMfaGate }) => ({ Component: AdminMfaGate })),
        children: [
          // LAUNCH-EVENING: outside the second step, an owner or admin was told this queue is for moderators.
          { handle: { title: "Moderation queue" }, path: '/community/moderation', lazy: () => import('../routes/feed/Pages').then(({ Moderation }) => ({ Component: Moderation })) },
          // UX-ADMIN (M-63): the admin home, what needs you first, then every admin page.
          { handle: { title: "Admin" }, path: '/admin', lazy: () => import('../routes/admin/Home') },
          { handle: { title: "Families · Admin" }, path: '/admin/families', lazy: () => import('../routes/admin/Families') },
          // EVENTS: create, edit, publish and close events; who registered.
          { handle: { title: "Events · Admin" }, path: '/admin/events', lazy: () => import('../routes/admin/Events') },
          // D-12: free days (DEC-17).
          { handle: { title: "Free days · Admin" }, path: '/admin/free-days', lazy: () => import('../routes/admin/FreeDays') },
          // A-01: the missed-day queue.
          // GOAL-WINDOW-OWNER: the owner's alone. Its name isn't in the page title, which an admin would see.
          { handle: { title: "Admin" }, path: '/admin/goal-setting', lazy: () => import('../routes/admin/GoalSetting') },
          { handle: { title: "Missed days · Admin" }, path: '/admin/missed-days', lazy: () => import('../routes/admin/MissedDays') },
          // MISSED-DAY-PAGE: the same page for an owner or admin. Who and which day aren't in the address (as M-64).
          { handle: { title: "What happened · Admin" }, path: '/admin/missed-days/day', lazy: () => import('../routes/admin/MemberMissedDay') },
          // UNDO-MISS: a day that wrongly counted as missed.
          { handle: { title: "Undo a missed day · Admin" }, path: '/admin/missed-days/undo', lazy: () => import('../routes/admin/UndoMissed') },
          { handle: { title: "Ticks that arrived late · Admin" }, path: '/admin/missed-days/late', lazy: () => import('../routes/admin/LateTicks') },
          // D-20: requests for more time (only the owner decides).
          { handle: { title: "Extensions · Admin" }, path: '/admin/extensions', lazy: () => import('../routes/admin/Extensions') },
          // D-21: every "I slept off" in the Space.
          { handle: { title: "Slept-off days · Admin" }, path: '/admin/slept-off', lazy: () => import('../routes/admin/SleptOff') },
          // PAUSE-REQUEST: members' requests to pause, for an admin to approve or not.
          // CHANGE-REQUEST: one Requests list (pauses, action changes, deletes); the old address still opens it.
          { handle: { title: "Requests · Admin" }, path: '/admin/requests', lazy: () => import('../routes/admin/PauseRequests') },
          { handle: { title: "Requests · Admin" }, path: '/admin/pause-requests', lazy: () => import('../routes/admin/PauseRequests') },
          // G-05: the coin shop's requests, rewards and stock (behind the coin_shop flag).
          { handle: { title: "Coin shop · Admin" }, path: '/admin/shop', lazy: () => import('../routes/admin/Shop') },
          // G-05b: the merch store's orders, products and stock (behind the merch_store flag).
          { handle: { title: "Merch store · Admin" }, path: '/admin/store', lazy: () => import('../routes/admin/Store') },
          // ADMIN-SIGNUPS: who signed up for the season on the Join page (read-only).
          { handle: { title: "Who signed up · Admin" }, path: '/admin/signed-up', lazy: () => import('../routes/admin/SignedUp') },
          // JOIN-SWITCH: WMT's owner opens and closes sign-ups for the season.
          { handle: { title: "Sign-ups · Admin" }, path: '/admin/sign-ups', lazy: () => import('../routes/admin/SignUps') },
          // INVITE-1: who brought whom (read-only).
          { handle: { title: "Invites · Admin" }, path: '/admin/invites', lazy: () => import('../routes/admin/Invites') },
          // Dec-58: what members reported from Settings.
          { handle: { title: "Problems · Admin" }, path: '/admin/problems', lazy: () => import('../routes/admin/Problems') },
          // MT-02: the owner's settings for the Space (behind the owner_settings flag).
          { handle: { title: "Group settings · Admin" }, path: '/admin/space', lazy: () => import('../routes/admin/Space') },
          // MT-05: the platform console, for WMT's owner (behind the platform_console flag).
          { handle: { title: "All groups · Admin" }, path: '/admin/platform', lazy: () => import('../routes/admin/Platform') },
          { handle: { title: "Payments · Admin" }, path: '/admin/payments', lazy: () => import('../routes/admin/Payments') },
          { handle: { title: "Members · Admin" }, path: '/admin/members', lazy: () => import('../routes/admin/Members') },
        ],
      },
      { path: '/grow', element: <Navigate to="/grow/quran" replace /> },
      { handle: { title: 'Memorise · Grow' }, path: '/grow/quran/memorise', lazy: () => import('../routes/quran/Memorise') },
      { handle: { title: "Focus · Qur'an · Grow" }, path: '/grow/quran/focus', lazy: () => import('../routes/quran/Focus') },
      // FOCUS-NIGHT (behind VITE_FOCUS_NIGHT): tonight's recitation, one ayah at a time, and Friday's Al-Kahf.
      { handle: { title: "Tonight · Qur'an · Grow" }, path: '/grow/quran/tonight/:reading?', lazy: () => import('../routes/quran/FocusNight') },
      { handle: { title: "Friday · Qur'an · Grow" }, path: '/grow/quran/friday', lazy: () => import('../routes/quran/FocusNight') },
      // Not ".../index": Cloudflare sends any address that ends so to its folder, and a reload landed on the Qur'an's home.
      { path: '/grow/quran/index', loader: ({ request }) => redirect('/grow/quran/find' + new URL(request.url).search) },
      { handle: { title: "Find a page · Qur'an · Grow" }, path: '/grow/quran/find', lazy: () => import('../routes/quran/ReaderIndex') },
      { handle: { title: "Qur'an reader · Grow" }, path: '/grow/quran/read', lazy: () => import('../routes/quran/Reader') },
      { handle: { title: "Revision bank · Grow" }, path: '/grow/quran/revision', lazy: () => import('../routes/quran/Quran').then(({ Quran }) => ({ Component: () => <Quran screen="revision" /> })) },
      { handle: { title: "Recitation check · Grow" }, path: '/grow/quran/check', lazy: () => import('../routes/quran/Quran').then(({ Quran }) => ({ Component: () => <Quran screen="recitation" /> })) },
      ...(import.meta.env.VITE_ADHKAAR === 'true'
        ? [{ handle: { title: 'Adhkaar · Grow' }, path: '/grow/adhkaar/:set/:one?', lazy: () => import('../routes/adhkaar/AdhkaarScreen') }] : []), // ADHKAAR
      { handle: { title: 'Add a course · Learn · Grow' }, path: '/grow/learn/add', lazy: () => import('../routes/learn/AddCourse') },
      { handle: { title: "Course · Learn · Grow" }, path: '/grow/learn/:course', lazy: () => import('../routes/learn/Course') },
      { handle: { title: "Donations · Money · Grow" }, path: '/grow/money/donations', lazy: () => import('../routes/donations/History') },
      { handle: { title: "Money · Grow" }, path: '/grow/money/:screen/:entry?', lazy: () => import('../routes/money/Money') },
      { handle: { title: growTitle }, path: '/grow/:section', lazy: () => import('../routes/tabs/Grow') },
      { handle: { title: "You" }, path: '/you', lazy: () => import('../routes/tabs/You') },
      // G-10: settings, data download and account deletion (07 C18).
      { handle: { title: "Settings" }, path: '/you/settings', lazy: () => import('../routes/you/Settings') },
      // HOWTO-VIDEOS: the how-to videos (public/howto/).
      { handle: { title: "How-to videos" }, path: '/you/how-to', lazy: () => import('../routes/you/HowTo') },
      // G-05: rewards for earned coins (behind the coin_shop flag).
      // INVITE-1: Invite a friend.
      { handle: { title: "Invite a friend" }, path: '/you/invite', lazy: () => import('../routes/you/InviteFriend') },
      // FINISH-YOU: every day since she joined.
      { handle: { title: "History and insights" }, path: '/you/history', lazy: () => import('../routes/you/History') },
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
      { handle: { title: "Request a pause" }, path: '/you/grace/pause', lazy: () => import('../routes/grace/Pause') },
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
  { path: '/invite/:code', lazy: () => import('../routes/auth/Invite') },
  // Public pages. /privacy and /terms are linked from Google's sign-in screen: keep these addresses.
  { path: '/privacy', lazy: () => import('../routes/public/Privacy') },
  { path: '/terms', lazy: () => import('../routes/public/Terms') },
  // G-06: anyone can check a certificate's code.
  { path: '/verify/:code', lazy: () => import('../routes/certificates/Verify') },
  { path: '/contact', lazy: () => import('../routes/public/Contact') },
  // G-05b: the merch store, open to everyone once the merch_store flag is on.
  ...storeRoutes('/store'),
  // DEV-PROD (#27, 18 Dec): the sample pages are in previews, staging and local builds, never in production. Vite writes
  // the build's target in here, so the production build drops the whole branch and every /dev page's code with it.
  ...(import.meta.env.VITE_WMT_BUILD === 'production' ? [] : devRoutes),
  { path: '*', element: <NotFound /> },
];

// Every page has our own error screen, the join and sign-in pages too: without one, a page that doesn't load on a weak
// line shows the router's note to programmers.
export const routes: RouteObject[] = pages.map((page) => ({ ...page, errorElement: <RouteError /> }));
