import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import { startAppUpdates } from './app/appUpdate';
import { routes } from './app/routes';
import { UpdateBar } from './app/UpdateBar';
import { AuthProvider } from './lib/auth';
import { queryClient } from './lib/queryClient';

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
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
        <UpdateBar />
      </AuthProvider>
    </QueryClientProvider>
  );
}
