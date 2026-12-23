import { useState } from 'react';
import { SubHeader } from '../../components/ui';
import { PaymentsScreen } from '../admin/Payments';
import { previewPayments, previewReport } from './paymentsFixture';

export function Component() {
  const [data, setData] = useState(previewPayments);
  return <>
    <SubHeader title="Payments" subline="Membership fees and refunds" />
    {/* REFUND-UI: ?live shows it as production does, with Paystack's live keys. */}
    <PaymentsScreen owner testMode={!new URLSearchParams(window.location.search).has('live')} data={data} sortOut={{ report: previewReport }} onExport={() => undefined} actions={{
      mark: async (member) => setData((prior) => ({ ...prior, members: prior.members.map((item) =>
        item.id === member ? { ...item, subscription: 'active' } : item) })),
      refund: async (id) => {
        setData((prior) => ({ ...prior, payments: prior.payments.map((item) =>
          item.id === id ? { ...item, refund: 'processing' } : item) }));
        return 'processing';
      },
      settle: async (id, settlement) => setData((prior) => ({ ...prior, exits: prior.exits.map((item) =>
        item.id === id ? { ...item, settlement, settled_at: '2026-12-18' } : item) })),
    }} />
  </>;
}
