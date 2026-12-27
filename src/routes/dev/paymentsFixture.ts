import type { AdminPayments, Reconciliation } from '../../lib/adminPayments';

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

const paid = samplePayments.payments[0]!;

/** A-03: one of everything the lists and filters show, for /dev/admin-payments. Synthetic names and references only. */
export const previewPayments: AdminPayments = {
  ...samplePayments,
  members: [
    ...samplePayments.members,
    { id: 'halimah', name: 'Halimah', membership: 'active', subscription: 'active', paid_until: '2027-01-12', next_payment: '2027-01-12' },
    { id: 'safiyyah', name: 'Safiyyah', membership: 'active', subscription: 'blocked', paid_until: '2026-12-02', next_payment: null },
    { id: 'abdullah', name: 'Abdullah', membership: 'left', subscription: 'cancelled', paid_until: null, next_payment: null },
    // PAYMENTS-ACTIVE: one switched off, for the "Inactive" row.
    { id: 'zainab', name: 'Zainab', membership: 'deactivated', subscription: 'paused', paid_until: '2027-02-03', next_payment: null },
  ],
  payments: [
    ...samplePayments.payments,
    { ...paid, id: 'twice-2', user: 'halimah', reference: 'fixture-second', recorded_at: '2026-12-12T09:05:00Z', possible_duplicate: true },
    { ...paid, id: 'twice-1', user: 'halimah', reference: 'fixture-first', recorded_at: '2026-12-12T09:00:00Z' },
    { ...paid, id: 'pending', user: 'safiyyah', reference: 'fixture-pending', recorded_at: '2026-12-11T09:00:00Z', status: 'pending', refundable: false },
    { ...paid, id: 'failed', user: 'yusuf', reference: 'fixture-failed', recorded_at: '2026-12-11T08:00:00Z', status: 'failed', refundable: false },
    { ...paid, id: 'disputed', user: 'yusuf', reference: 'fixture-disputed', recorded_at: '2026-11-11T08:00:00Z', dispute: 'awaiting-merchant-feedback' },
    { ...paid, id: 'refunded', user: 'abdullah', reference: 'fixture-refunded', recorded_at: '2026-11-02T08:00:00Z', status: 'reversed',
      refundable: false, refund: 'processed' },
  ],
};

/** Last night's check with Paystack, to go with the above. */
export const previewReport: Reconciliation = {
  id: 'preview-report', run_at: '2026-12-13T00:30:00Z', paystack_count: 6, wmt_count: 5, ok: false,
  missing_in_wmt: [
    { reference: 'fixture-pending', amount_kobo: 500_000, paid_at: '2026-12-11T09:02:00Z' },
    { reference: 'fixture-unknown', amount_kobo: 500_000, paid_at: '2026-12-12T18:00:00Z' },
  ],
  missing_in_paystack: [], amount_mismatch: [], status_mismatch: [],
  possible_duplicate: [{ reference: 'fixture-second', amount_kobo: 500_000, paid_at: '2026-12-12T09:05:00Z', other_reference: 'fixture-first' }],
};
