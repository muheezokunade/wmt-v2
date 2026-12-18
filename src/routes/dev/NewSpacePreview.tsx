import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Wizard } from '../spaces/NewSpace';

/** /dev/new-space (MT-01): the wizard with nothing behind it. ?refuse: the name is turned down; ?offline: it can't be reached. */
export function Component() {
  const params = new URLSearchParams(window.location.search);
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <Wizard make={async (space) => {
        if (params.has('refuse')) throw new Error('name_taken');
        if (params.has('offline')) throw new Error('Synthetic: no connection');
        return { space_id: 'dev-new', slug: 'sample', code: 'SampleInviteCode', charging: space.fee_kobo ? 'waiting' : 'off' };
      }} />
    </QueryClientProvider>
  );
}
