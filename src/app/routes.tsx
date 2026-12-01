import { Navigate, type RouteObject } from 'react-router-dom';
import { NotFound } from '../routes/NotFound';
import { AppShell } from './AppShell';
import * as Today from '../routes/tabs/Today';

// Each tab is its own chunk, loaded when first opened (route-level code splitting, 01 Engineering Design 12).
// Today is the start screen, so it ships with the main bundle: no extra round trip before the first paint.
export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/today" replace />, errorElement: <NotFound /> },
  {
    element: <AppShell />,
    errorElement: <NotFound />,
    children: [
      { path: '/today', Component: Today.Component },
      { path: '/goals', lazy: () => import('../routes/tabs/Goals') },
      { path: '/goals/year', lazy: () => import('../routes/tabs/Goals') },
      { path: '/goals/archive', lazy: () => import('../routes/tabs/Goals') },
      { path: '/community', lazy: () => import('../routes/tabs/Community') },
      { path: '/grow', element: <Navigate to="/grow/quran" replace /> },
      { path: '/grow/:section', lazy: () => import('../routes/tabs/Grow') },
      { path: '/you', lazy: () => import('../routes/tabs/You') },
    ],
  },
  // Public pages. /privacy and /terms are linked from Google's sign-in screen: keep these addresses.
  { path: '/privacy', lazy: () => import('../routes/public/Privacy') },
  { path: '/terms', lazy: () => import('../routes/public/Terms') },
  { path: '/contact', lazy: () => import('../routes/public/Contact') },
  { path: '/dev/brand', lazy: () => import('../routes/dev/Brand').then((m) => ({ Component: m.Brand })) },
  { path: '/dev/components', lazy: () => import('../routes/dev/Components').then((m) => ({ Component: m.Components })) },
  { path: '*', element: <NotFound /> },
];
