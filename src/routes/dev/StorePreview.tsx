import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet } from 'react-router-dom';
import { StoreContext } from '../../lib/store';
import { makeStore } from './storeSample';

/** /dev/store (G-05b): the merch store with made-up products, and no server, sign-in or Paystack (storeSample.ts). */
export function Component() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  const [store] = useState(() => ({ api: makeStore(new URLSearchParams(window.location.search)), base: '/dev/store' }));
  return <QueryClientProvider client={client}><StoreContext.Provider value={store}><Outlet /></StoreContext.Provider></QueryClientProvider>;
}
