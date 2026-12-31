import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AdminMember } from '../../lib/adminMembers';
import { deactivationKey, type Deactivation } from '../../lib/deactivate';
import { ReactivateMember } from '../admin/MemberActive';

/**
 * /dev/reactivate (REACTIVATE-FEE): the owner's panel for a made-up deactivated member, and its Reactivate sheet.
 * ?waiting: someone who came over from the old app switched off, whose rules are still waiting. Nothing is saved.
 */
export function Component() {
  const [params] = useSearchParams();
  const waiting = params.has('waiting');
  const [client] = useState(() => {
    const c = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    const record: Deactivation = waiting
      ? { reason: 'Came over from the old app, switched off', deactivated_at: '2027-01-02T10:00:00Z', family_id: null, by: null, rules_waiting: true }
      : { reason: 'Asked for a break for two weeks.', deactivated_at: '2027-01-02T10:00:00Z', family_id: null, by: { first_name: 'Hauwa' }, rules_waiting: false };
    c.setQueryData(deactivationKey('dev-space', 'dev-amina'), record);
    return c;
  });
  const member = { user_id: 'dev-amina', first_name: 'Amina', subscription_status: null } as AdminMember;
  return (
    <QueryClientProvider client={client}>
      <div style={{ padding: 16 }}>
        <ReactivateMember member={member} spaceId="dev-space" families={[]} allowed onChanged={async () => undefined} />
      </div>
    </QueryClientProvider>
  );
}
