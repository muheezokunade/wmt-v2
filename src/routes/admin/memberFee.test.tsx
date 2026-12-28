import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { AdminMember } from '../../lib/adminMembers';
import { noFeeKey } from '../../lib/noFee';
import { MemberFee } from './MemberFee';

// NO-FEE-DOWNLOAD (20270223013000): the owner's reason is in the member's own Download my data, so the sheet says so
// under the box, and the label no longer says only the owner can read it.
const member = { user_id: 'h', first_name: 'Halimah', role: 'member', fee_free: false } as unknown as AdminMember;

function sheet() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(noFeeKey('s1', 'h'), { on: false, since: null, reason: null, paid_until: null, open_request: false, fee_block: false,
    starts_on: '2027-01-20', amount_kobo: 500000, grace_until: '2027-01-25' });
  render(<QueryClientProvider client={qc}><MemberFee member={member} spaceId="s1" owner onChanged={async () => {}} /></QueryClientProvider>);
}

describe('NO-FEE-DOWNLOAD: the reason box', () => {
  it('says the member can read the reason in their download, tied to the box', async () => {
    sheet();
    await userEvent.click(screen.getByRole('button', { name: 'Make membership free' }));
    const box = screen.getByLabelText('Why (only you see it here)');
    expect(document.getElementById(box.getAttribute('aria-describedby') ?? '')?.textContent).toBe('They can read this if they download their data.');
    expect(screen.queryByText(/only you can read it/)).toBeNull();
  });
});
