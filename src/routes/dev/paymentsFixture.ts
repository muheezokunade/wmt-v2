import type { AdminPayments } from '../../lib/adminPayments';

export const samplePayments: AdminPayments = {
  members: [
    { id: 'mariam', name: 'Mariam', membership: 'active', subscription: 'active', paid_until: '2027-01-15', next_payment: '2027-01-15' },
    { id: 'yusuf', name: 'Yusuf', membership: 'active', subscription: 'past_due', paid_until: null, next_payment: null },
  ],
  payments: [{
    id: 'payment-test', user: 'mariam', reference: 'fixture-payment', amount: 500_000, currency: 'NGN', kind: 'membership',
    status: 'success', recorded_at: '2026-12-15', manual: false, refundable: true, refund: null, dispute: null, possible_duplicate: false,
  }],
  exits: [{ id: 'exit-test', user: 'yusuf', amount: 1_000_000, days: 2, voice_notes: 2, settled_at: null, settlement: null }],
};
