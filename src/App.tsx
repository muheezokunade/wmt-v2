import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import { routes } from './app/routes';
import { UpdateBar } from './app/UpdateBar';
import { AuthProvider } from './lib/auth';
import { queryClient } from './lib/queryClient';

const router = createBrowserRouter(routes);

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
