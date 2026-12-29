import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { routes } from '../app/routes';
import { AuthContext, type AuthState } from '../lib/auth';
import { mySpacesKey, type MySpace } from '../lib/spaces';

export const TEST_USER = { id: 'user-1', email: 'amina@example.test' };
export const TEST_SPACE: MySpace = { id: 'space-wmt', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' };

type Options = {
  /** Default: signed in as TEST_USER. */
  auth?: AuthState;
  /** The signed-in member's Spaces, put straight into the query cache. Default: [TEST_SPACE]. null: not read yet. */
  spaces?: MySpace[] | null;
};

/** Renders the real routes with a signed-in (or signed-out) member, without Supabase. */
export function renderApp(path: string | { pathname: string; search?: string; state?: unknown }, { auth = { status: 'signed-in', user: TEST_USER }, spaces = [TEST_SPACE] }: Options = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (auth.user && spaces) queryClient.setQueryData(mySpacesKey(auth.user.id), spaces);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { ...view, router, queryClient };
}
