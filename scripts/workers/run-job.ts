// A-03 (#333): staging Workers have no cron (Workers Free allows 5 per account, and production needs
// them). This runs one Worker job once, with the Worker's own code, from the "Staging jobs" workflow.
// It refuses the production database. Usage: npx tsx scripts/workers/run-job.ts <job>
import { run as sendDue } from '../../workers/notify/src/sender';
import { paymentEmails } from '../../workers/notify/src/paymentEmail';
import { sendPush } from '../../workers/notify/src/webpush';
import { runJob, type PaymentsJob } from '../../workers/payments/src/index';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const PAYMENTS: Record<string, PaymentsJob> = {
  'payments-sweep': 'sweep', 'payments-retries': 'retries', 'payments-renewals': 'renewals', 'payments-reconcile': 'reconcile',
};

const job = process.argv[2] ?? '';
const { SUPABASE_URL = '', SUPABASE_SERVICE_KEY = '', PAYSTACK_SECRET_KEY = '', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, SEND_ENABLED } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY are needed');
if (SUPABASE_URL.includes(PRODUCTION_REF)) throw new Error('Staging only: this is the production database');

if (job === 'notify') {
  const r = await sendDue({ SUPABASE_URL, SUPABASE_SERVICE_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, SEND_ENABLED }, sendPush);
  console.log(`notify: ${r.mode}, ${r.claimed} claimed, ${r.sent} sent, ${r.failed} failed, ${r.gone} devices gone`);
} else if (job === 'payment-email') {
  // SENTRY_ENVIRONMENT "staging": it emails only the address in PAYMENT_EMAIL_ONLY, or nobody.
  const { BREVO_API_KEY, PAYMENT_EMAIL_SEND, PAYMENT_EMAIL_FROM, PAYMENT_EMAIL_REPLY_TO, PAYMENT_EMAIL_ONLY } = process.env;
  await paymentEmails({ SUPABASE_URL, SUPABASE_SERVICE_KEY, BREVO_API_KEY, PAYMENT_EMAIL_SEND, PAYMENT_EMAIL_FROM, PAYMENT_EMAIL_REPLY_TO, PAYMENT_EMAIL_ONLY, SENTRY_ENVIRONMENT: 'staging' });
  if (PAYMENT_EMAIL_SEND !== 'true') console.log('payment-email: PAYMENT_EMAIL_SEND is off');
} else if (PAYMENTS[job]) {
  if (PAYSTACK_SECRET_KEY && !PAYSTACK_SECRET_KEY.startsWith('sk_test_')) throw new Error('Staging only: Paystack test keys only');
  const ok = await runJob(PAYMENTS[job], { SUPABASE_URL, SUPABASE_SERVICE_KEY, PAYSTACK_SECRET_KEY });
  console.log(`${job}: ${ok ? 'done' : 'failed (see cron_failed above)'}`);
  if (!ok) process.exitCode = 1;
} else {
  throw new Error(`Unknown job "${job}". Jobs: notify, payment-email, ${Object.keys(PAYMENTS).join(', ')}`);
}
