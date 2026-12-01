import { lazy, Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import { queryClient } from './lib/queryClient';
import { Hello } from './routes/Hello';
import { NotFound } from './routes/NotFound';

const Brand = lazy(() => import('./routes/dev/Brand').then((m) => ({ default: m.Brand })));
const Components = lazy(() => import('./routes/dev/Components').then((m) => ({ default: m.Components })));

const router = createBrowserRouter([
  {
    path: '/',
    element: <Hello />,
    errorElement: <NotFound />,
  },
  {
    path: '/dev/brand',
    element: (
      <Suspense fallback={null}>
        <Brand />
      </Suspense>
    ),
  },
  {
    path: '/dev/components',
    element: (
      <Suspense fallback={null}>
        <Components />
      </Suspense>
    ),
  },
  {
    path: '*',
    element: <NotFound />,
  },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
