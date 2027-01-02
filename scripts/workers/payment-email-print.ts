// PAYMENT-EMAIL: prints one payment email for a made-up member, exactly as the Worker builds it. It sends nothing and needs no key.
// Usage: npx --yes tsx@4.19.2 scripts/workers/payment-email-print.ts <which> <html|text|subject> [address of the pictures' folder]
// The pictures are live only once the app is released with them. Before that, give the folder on a pushed commit:
//   https://raw.githubusercontent.com/muheezokunade/wmt-v2/<commit>/public/email
import { paymentEmail, type PaymentFacts } from '../../workers/notify/src/paymentEmailWords';

const VISA = { brand: 'visa', last4: '4242' };
const card: PaymentFacts = {
  id: 'made-up', email: 'maryam@example.test', name: 'Maryam', amount_kobo: 500000, currency: 'NGN', months: 1, paid_on: '2027-01-01', channel: 'card', by_hand: false, card: VISA,
  from: '2027-01-01', to: '2027-01-31', paid_up_to: '2027-01-31', free_days_waiting: null,
  next: { on: '2027-02-01', at: null, amount_kobo: 500000, currency: 'NGN', months: 1, new_plan: false, days: 5, card: VISA },
};
const transfer: PaymentFacts = {
  ...card, amount_kobo: 1350000, months: 3, channel: 'bank_transfer', card: null, to: '2027-03-31', paid_up_to: '2027-03-31',
  next: { ...card.next!, on: '2027-04-01', amount_kobo: 1350000, months: 3, card: null },
};
const samples: Record<string, PaymentFacts> = {
  card, transfer,
  // What the database gives for these is proved in supabase/tests/database/payment_email.test.sql.
  hand: { ...transfer, paid_on: '2026-12-31', channel: 'other', by_hand: true },
  free: { ...card, paid_on: '2027-01-03', from: '2027-01-11', to: '2027-02-10', paid_up_to: '2027-02-10', next: { ...card.next!, on: '2027-02-10', at: '23:00' } },
  longer: { ...card, next: { ...card.next!, amount_kobo: 1350000, months: 3, new_plan: true } },
  ending: { ...card, next: undefined, ends_on: '2027-01-31' },
};
const [which = '', part = 'text', pictures] = process.argv.slice(2);
const facts = samples[which];
if (!facts || !['html', 'text', 'subject'].includes(part)) throw new Error(`Usage: <${Object.keys(samples).join('|')}> <html|text|subject> [pictures]`);
process.stdout.write(paymentEmail(facts, 'https://app.wemovetomorrow.com', pictures)[part as 'html']);
