import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import { queryClient } from './lib/queryClient';
import { Hello } from './routes/Hello';
import { NotFound } from './routes/NotFound';

const router = createBrowserRouter([
  {
    path: '/',
    element: <Hello />,
    errorElement: <NotFound />,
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
