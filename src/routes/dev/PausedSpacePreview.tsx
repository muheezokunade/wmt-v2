import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PausedSpace } from '../spaces/PausedSpace';

/** /dev/paused-space (MT-05): ?others: they're in another Space too; ?owner; ?closed; ?byowner: its owner closed it. */
export function Component() {
  const params = new URLSearchParams(window.location.search);
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    qc.setQueryData(['why-paused', 'dev-1'], 'Checking a report');
    qc.setQueryData(['who-runs', 'dev-1'], 'Aisha');
    qc.setQueryData(['closed-by-owner', 'dev-1'], params.has('byowner'));
    return qc;
  });
  return (
    <QueryClientProvider client={client}>
      <PausedSpace
        space={{ id: 'dev-1', slug: 'sample', name: 'Sample Circle', role: params.has('owner') ? 'owner' : 'member', status: params.has('closed') ? 'archived' : 'suspended' }}
        others={params.has('others') ? [{ id: 'dev-2', slug: 'wmt', name: 'We Move Tomorrow', role: 'member', status: 'active' }] : []}
        onRefresh={() => undefined}
      />
    </QueryClientProvider>
  );
}
