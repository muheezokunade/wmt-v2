import { useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import { startAppUpdates } from './app/appUpdate';
import { routes } from './app/routes';
import { SkipLink } from './app/SkipLink';
import { UpdateBar } from './app/UpdateBar';
import { AuthProvider } from './lib/auth';
import { keepSending, openOffline } from './lib/offline';
import { OfflineOpen } from './lib/offline/open/OfflineOpen';
import { queryClient } from './lib/queryClient';
import { LOOK_CHANGED_EVENT, looksEnabled, updateDocumentLook } from './lib/looks';

const router = createBrowserRouter(routes);

// First-time visitors can read the landing page without fetching the offline app.
if (window.location.pathname === '/' && !navigator.serviceWorker?.controller) {
  const unsubscribe = router.subscribe(({ location }) => {
    if (location.pathname === '/') return;
    unsubscribe();
    startAppUpdates();
  });
} else {
  startAppUpdates();
}

export function App() {
  useEffect(() => {
    if (!looksEnabled) return;
    const update = () => updateDocumentLook(router.state.location.pathname);
    updateDocumentLook(router.state.location.pathname, false);
    const unsubscribe = router.subscribe(update);
    const interval = window.setInterval(update, 60_000);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('storage', update);
    window.addEventListener(LOOK_CHANGED_EVENT, update);
    return () => {
      unsubscribe();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('storage', update);
      window.removeEventListener(LOOK_CHANGED_EVENT, update);
    };
  }, []);
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {import.meta.env.VITE_OFFLINE === 'true' ? <OfflineOpen open={openOffline} keepSending={keepSending}><SkipLink /><RouterProvider router={router} /><UpdateBar /></OfflineOpen> : <><SkipLink /><RouterProvider router={router} /><UpdateBar /></>}
      </AuthProvider>
    </QueryClientProvider>
  );
}
